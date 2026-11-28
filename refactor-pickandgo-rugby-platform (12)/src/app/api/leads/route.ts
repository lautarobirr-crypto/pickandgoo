import { getActiveDb } from "@/db";
import { leads } from "@/db/schema";
import { isAdminRequest } from "@/lib/auth";
import { ensureAllTables } from "@/lib/state-repository";
import { desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Lead } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

const MAX_LEN = 400;
const emailOk = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

function clip(value: unknown, max = MAX_LEN): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET(request: Request) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const { activeDb } = await getActiveDb();
    await ensureAllTables(activeDb);
    const rows = await activeDb.select().from(leads).orderBy(desc(leads.createdAt)).limit(100);
    const entries = rows.map((row) => {
      try {
        const parsed = JSON.parse(row.data) as Lead;
        return { ...parsed, id: row.id, at: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt) };
      } catch {
        return null;
      }
    }).filter((item): item is Lead & { id: string } => item !== null);
    return Response.json({ leads: entries }, { headers: noStore });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No se pudieron leer las consultas." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400, headers: noStore });
  }
  const r = (payload ?? {}) as Record<string, unknown>;
  const name = clip(r.name, 120);
  const brand = clip(r.brand, 160);
  const email = clip(r.email, 160);
  const phone = clip(r.phone, 60);
  const message = clip(r.message, MAX_LEN);
  if (clip(r.website, 10)) return Response.json({ ok: true }, { headers: noStore });
  if (!name || !brand || !email || !emailOk(email)) {
    return Response.json({ error: "Completá nombre, marca y un email válido." }, { status: 400, headers: noStore });
  }
  const lead: Lead = { id: randomUUID(), at: new Date().toISOString(), name, brand, email, phone, message };
  try {
    const { activeDb } = await getActiveDb();
    await ensureAllTables(activeDb);
    await activeDb.insert(leads).values({ id: lead.id, data: JSON.stringify(lead), createdAt: new Date() });
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No se pudo guardar la consulta." }, { status: 500, headers: noStore });
  }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json()) as { id?: unknown; _sessionToken?: unknown };
    if (!isAdminRequest(request, typeof body._sessionToken === "string" ? body._sessionToken : null)) {
      return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
    }
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return Response.json({ error: "Falta el identificador." }, { status: 400, headers: noStore });
    const { activeDb } = await getActiveDb();
    await ensureAllTables(activeDb);
    await activeDb.delete(leads).where(eq(leads.id, id));
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No se pudo eliminar la consulta." }, { status: 500, headers: noStore });
  }
}
