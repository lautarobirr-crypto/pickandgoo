import { isAdminRequest } from "@/lib/auth";
import { listAudit } from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const entries = await listAudit(40);
    return Response.json({ entries }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo leer el registro de cambios." },
      { status: 500, headers: noStore },
    );
  }
}
