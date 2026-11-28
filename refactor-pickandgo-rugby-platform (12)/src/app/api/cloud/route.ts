import { extractBodyToken, isAdminRequest } from "@/lib/auth";
import {
  connectExternalCloud,
  createCloudSnapshot,
  disconnectExternalCloud,
  getCloudDiagnostics,
  readState,
  testRemotePostgres,
} from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const status = await getCloudDiagnostics();
    return Response.json(status, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo consultar la base de datos." },
      { status: 503, headers: noStore },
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

  const action = typeof body.action === "string" ? body.action : "";

  try {
    if (action === "test") {
      const uri = typeof body.uri === "string" ? body.uri : "";
      const result = await testRemotePostgres(uri);
      if (!result.ok) {
        return Response.json({ error: result.error }, { status: 400, headers: noStore });
      }
      return Response.json(result, { headers: noStore });
    }

    if (action === "connect") {
      const uri = typeof body.uri === "string" ? body.uri : "";
      const direction = body.direction === "pull" ? "pull" : "push";
      const result = await connectExternalCloud(uri, direction);
      const status = await getCloudDiagnostics();
      return Response.json({ ...result, status }, { headers: noStore });
    }

    if (action === "disconnect") {
      const result = await disconnectExternalCloud();
      const status = await getCloudDiagnostics();
      return Response.json({ ...result, status }, { headers: noStore });
    }

    if (action === "sync") {
      const current = await readState();
      const snapshot = await createCloudSnapshot(current, `Sincronización manual (rev ${current.revision})`);
      const status = await getCloudDiagnostics();
      return Response.json({ ok: true, snapshot, status, state: current }, { headers: noStore });
    }

    return Response.json({ error: "Acción no reconocida." }, { status: 400, headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo completar la operación en la nube." },
      { status: 500, headers: noStore },
    );
  }
}
