import { extractBodyToken, isAdminRequest } from "@/lib/auth";
import {
  createCloudSnapshot,
  deleteCloudSnapshot,
  getActiveStorageLabel,
  listCloudSnapshots,
  readState,
  restoreCloudSnapshot,
} from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const snapshots = await listCloudSnapshots();
    return Response.json({ snapshots }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudieron listar los puntos de restauración." },
      { status: 500, headers: noStore },
    );
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400, headers: noStore });
  }

  if (!isAdminRequest(request, extractBodyToken(body))) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }

  const action = typeof body.action === "string" ? body.action : "create";
  try {
    if (action === "restore") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "Falta el identificador del respaldo." }, { status: 400, headers: noStore });
      const state = await restoreCloudSnapshot(id);
      const [snapshots, storageLabel] = await Promise.all([listCloudSnapshots(), getActiveStorageLabel()]);
      return Response.json({ state, snapshots, storageLabel }, { headers: noStore });
    }

    const label = typeof body.label === "string" && body.label.trim() ? body.label.trim() : "Punto de restauración manual";
    const current = await readState();
    const snapshot = await createCloudSnapshot(current, label);
    const snapshots = await listCloudSnapshots();
    return Response.json({ snapshot, snapshots }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo procesar el respaldo en la nube." },
      { status: 500, headers: noStore },
    );
  }
}

export async function DELETE(request: Request) {
  let body: { id?: unknown; _sessionToken?: unknown };
  try {
    body = (await request.json()) as { id?: unknown; _sessionToken?: unknown };
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400, headers: noStore });
  }
  if (!isAdminRequest(request, extractBodyToken(body))) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return Response.json({ error: "Falta el identificador." }, { status: 400, headers: noStore });
    await deleteCloudSnapshot(id);
    const snapshots = await listCloudSnapshots();
    return Response.json({ ok: true, snapshots }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo eliminar el respaldo." },
      { status: 500, headers: noStore },
    );
  }
}
