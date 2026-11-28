import { extractBodyToken, isAdminRequest } from "@/lib/auth";
import { getActiveStorageLabel, readState, replaceState } from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const [state, storageLabel] = await Promise.all([readState(), getActiveStorageLabel()]);
    return Response.json({ ...state, storageLabel }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo leer la base de datos." },
      { status: 503, headers: noStore },
    );
  }
}

export async function PUT(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "El respaldo no contiene JSON válido." }, { status: 400, headers: noStore });
  }
  if (!isAdminRequest(request, extractBodyToken(payload))) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  const expectedRevision = typeof (payload as { revision?: unknown })?.revision === "number"
    ? (payload as { revision: number }).revision
    : -1;
  try {
    const result = await replaceState(payload, expectedRevision);
    if (!result.ok) {
      return Response.json(
        { error: "Otra sesión guardó cambios más recientes. Se recargó el estado actual.", conflict: result.conflict },
        { status: 409, headers: noStore },
      );
    }
    const storageLabel = await getActiveStorageLabel();
    return Response.json({ ...result.state, storageLabel }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo guardar el estado." },
      { status: 500, headers: noStore },
    );
  }
}
