import { getActiveDb } from "@/db";
import { sql } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { activeDb, isExternal } = await getActiveDb();
    await activeDb.execute(sql`select 1`);
    return Response.json({ ok: true, cloudMode: isExternal ? "external-cloud" : "server-postgres" });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
