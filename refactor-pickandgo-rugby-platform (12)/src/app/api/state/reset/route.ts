import { extractBodyToken, isAdminRequest } from "@/lib/auth";
import { getActiveStorageLabel, resetState } from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isAdminRequest(request, extractBodyToken(body))) {
    return Response.json({ error: "Se requiere acceso privado." }, { status: 401, headers: noStore });
  }
  try {
    const state = await resetState();
    const storageLabel = await getActiveStorageLabel();
    return Response.json({ ...state, storageLabel }, { headers: noStore });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo restablecer la información." },
      { status: 500, headers: noStore },
    );
  }
}
