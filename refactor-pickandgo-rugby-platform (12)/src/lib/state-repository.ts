import {
  activateRemoteCloudUri,
  createPgPool,
  db as localDb,
  disconnectRemoteCloudUri,
  getActiveDb,
  getCloudStorageLabel,
  maskPostgresHost,
  needsSsl,
  validatePostgresUri,
} from "@/db";
import { appSettings, auditLog, cloudSnapshots, clubs, competitions, leads, sponsors } from "@/db/schema";
import { desc, eq, notInArray, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { normalizeState } from "./normalize";
import { createSeedState } from "./seed";
import type {
  AppState,
  AuditEntry,
  BrandSettings,
  CloudSnapshotMeta,
  CloudStatus,
  Club,
  Commercial,
  Competition,
  Fixture,
  Sponsor,
} from "./types";

type Tx = Parameters<Parameters<typeof localDb.transaction>[0]>[0];

export const STORAGE_LABEL = "Base de datos PostgreSQL activa · Puntos de restauración + IndexedDB";
const MAX_SNAPSHOTS = 25;

type DataRow = { id: string; data: string };
type SettingRow = { key: string; data: string };

function decode<T>(rows: DataRow[]): T[] {
  return rows.flatMap((row) => {
    try {
      const parsed = JSON.parse(row.data) as T;
      return parsed && typeof parsed === "object" ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

function decodeSetting<T>(rows: SettingRow[], key: string, fallback: T): T {
  const row = rows.find((item) => item.key === key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.data) as T;
  } catch {
    return fallback;
  }
}

async function putSetting(tx: Tx, key: string, value: unknown): Promise<void> {
  const data = JSON.stringify(value);
  await tx.insert(appSettings)
    .values({ key, data, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { data, updatedAt: new Date() } });
}

async function syncRows<T extends { id: string }>(
  tx: Tx,
  table: typeof clubs | typeof competitions | typeof sponsors,
  rows: T[],
): Promise<void> {
  const ids = rows.map((row) => row.id);
  if (ids.length) {
    await tx.delete(table).where(notInArray(table.id, ids));
  } else {
    await tx.delete(table);
  }
  for (const row of rows) {
    const data = JSON.stringify(row);
    await tx.insert(table)
      .values({ id: row.id, data, updatedAt: new Date() })
      .onConflictDoUpdate({ target: table.id, set: { data, updatedAt: new Date() } });
  }
}

function buildState(
  clubRows: DataRow[],
  competitionRows: DataRow[],
  sponsorRows: DataRow[],
  settingRows: SettingRow[],
): AppState {
  const fallback = createSeedState();
  const meta = decodeSetting(settingRows, "meta", {
    revision: 1,
    updatedAt: new Date().toISOString(),
  });
  return normalizeState({
    version: 3,
    revision: meta.revision,
    updatedAt: meta.updatedAt,
    clubs: decode<Club>(clubRows),
    competitions: decode<Competition>(competitionRows),
    sponsors: decode<Sponsor>(sponsorRows),
    commercial: decodeSetting<Commercial>(settingRows, "commercial", fallback.commercial),
    settings: decodeSetting<BrandSettings>(settingRows, "brand", fallback.settings),
    agenda: decodeSetting<Fixture[]>(settingRows, "agenda", fallback.agenda),
  });
}

/** Garantiza que todas las tablas existan en cualquier PostgreSQL nuevo (Neon, Supabase, Railway, local). */
export async function ensureAllTables(targetDb: NodePgDatabase = localDb): Promise<void> {
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS clubs (id text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS competitions (id text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS sponsors (id text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS leads (id text PRIMARY KEY, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS audit_log (id text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), action text NOT NULL, detail text NOT NULL)`);
  await targetDb.execute(sql`CREATE TABLE IF NOT EXISTS cloud_snapshots (id text PRIMARY KEY, revision text NOT NULL, label text NOT NULL, summary text NOT NULL, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
}

export async function ensureAuxiliaryTables(): Promise<void> {
  const { activeDb } = await getActiveDb();
  await ensureAllTables(activeDb);
}

export async function logAudit(action: string, detail: string, targetDb?: NodePgDatabase): Promise<void> {
  try {
    const dbRef = targetDb ?? (await getActiveDb()).activeDb;
    await ensureAllTables(dbRef);
    await dbRef.insert(auditLog).values({ id: randomUUID(), action, detail: detail.slice(0, 500), at: new Date() });
  } catch {
    // La auditoría no debe impedir el guardado principal.
  }
}

export async function listAudit(limit = 30): Promise<AuditEntry[]> {
  const { activeDb } = await getActiveDb();
  await ensureAllTables(activeDb);
  const rows = await activeDb.select().from(auditLog).orderBy(desc(auditLog.at)).limit(Math.max(1, Math.min(limit, 100)));
  return rows.map((row) => ({ id: row.id, at: row.at instanceof Date ? row.at.toISOString() : String(row.at), action: row.action, detail: row.detail }));
}

function summarizeState(state: AppState): string {
  const rowsCount = state.competitions.reduce(
    (sum, comp) => sum + comp.groups.reduce((gSum, group) => gSum + group.standings.length, 0),
    0,
  );
  return `${state.clubs.length} clubes · ${state.competitions.length} competiciones · ${rowsCount} filas · ${state.sponsors.length} auspiciantes · ${state.agenda.length} fechas`;
}

export async function createCloudSnapshot(
  state: AppState,
  label = "Respaldo automático en la nube",
  targetDb?: NodePgDatabase,
): Promise<CloudSnapshotMeta> {
  const dbRef = targetDb ?? (await getActiveDb()).activeDb;
  await ensureAllTables(dbRef);
  const id = randomUUID();
  const payload = JSON.stringify(state);
  const summary = summarizeState(state);
  const now = new Date();
  await dbRef.insert(cloudSnapshots).values({
    id,
    revision: String(state.revision),
    label: label.trim().slice(0, 140) || "Respaldo en la nube",
    summary,
    data: payload,
    createdAt: now,
  });

  // Conservar los últimos MAX_SNAPSHOTS puntos para mantener la base ágil.
  const allRows = await dbRef
    .select({ id: cloudSnapshots.id })
    .from(cloudSnapshots)
    .orderBy(desc(cloudSnapshots.createdAt));
  if (allRows.length > MAX_SNAPSHOTS) {
    const keepIds = allRows.slice(0, MAX_SNAPSHOTS).map((row) => row.id);
    await dbRef.delete(cloudSnapshots).where(notInArray(cloudSnapshots.id, keepIds));
  }

  return {
    id,
    revision: state.revision,
    label: label.trim().slice(0, 140) || "Respaldo en la nube",
    summary,
    bytes: Buffer.byteLength(payload, "utf8"),
    createdAt: now.toISOString(),
  };
}

export async function listCloudSnapshots(): Promise<CloudSnapshotMeta[]> {
  const { activeDb } = await getActiveDb();
  await ensureAllTables(activeDb);
  const rows = await activeDb
    .select({
      id: cloudSnapshots.id,
      revision: cloudSnapshots.revision,
      label: cloudSnapshots.label,
      summary: cloudSnapshots.summary,
      bytes: sql<number>`octet_length(${cloudSnapshots.data})`,
      createdAt: cloudSnapshots.createdAt,
    })
    .from(cloudSnapshots)
    .orderBy(desc(cloudSnapshots.createdAt))
    .limit(MAX_SNAPSHOTS);
  return rows.map((row) => ({
    id: row.id,
    revision: Number(row.revision) || 1,
    label: row.label,
    summary: row.summary,
    bytes: Number(row.bytes) || 0,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  }));
}

export async function deleteCloudSnapshot(id: string): Promise<void> {
  const { activeDb } = await getActiveDb();
  await ensureAllTables(activeDb);
  await activeDb.delete(cloudSnapshots).where(eq(cloudSnapshots.id, id));
}

async function ensureSeedOn(targetDb: NodePgDatabase): Promise<void> {
  await ensureAllTables(targetDb);
  await targetDb.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(918273645)`);
    const settings = await tx.select().from(appSettings);
    if (settings.some((row) => row.key === "meta")) return;

    const existingClubs = await tx.select().from(clubs);
    const existingCompetitions = await tx.select().from(competitions);
    const existingSponsors = await tx.select().from(sponsors);
    const seed = createSeedState();
    if (!existingClubs.length && !existingCompetitions.length && !existingSponsors.length) {
      for (const club of seed.clubs) {
        await tx.insert(clubs).values({ id: club.id, data: JSON.stringify(club), updatedAt: new Date() });
      }
      for (const competition of seed.competitions) {
        await tx.insert(competitions).values({ id: competition.id, data: JSON.stringify(competition), updatedAt: new Date() });
      }
    }
    await putSetting(tx, "commercial", decodeSetting(settings, "commercial", seed.commercial));
    await putSetting(tx, "brand", decodeSetting(settings, "brand", seed.settings));
    await putSetting(tx, "agenda", decodeSetting(settings, "agenda", seed.agenda));
    await putSetting(tx, "meta", { revision: 1, updatedAt: new Date().toISOString() });
  });
}

async function readStateFrom(targetDb: NodePgDatabase): Promise<AppState> {
  await ensureSeedOn(targetDb);
  const [clubRows, competitionRows, sponsorRows, settingRows] = await Promise.all([
    targetDb.select().from(clubs),
    targetDb.select().from(competitions),
    targetDb.select().from(sponsors),
    targetDb.select().from(appSettings),
  ]);
  return buildState(clubRows, competitionRows, sponsorRows, settingRows);
}

async function writeStateOn(
  targetDb: NodePgDatabase,
  incoming: unknown,
  expectedRevision: number,
  force = false,
): Promise<{ ok: true; state: AppState } | { ok: false; conflict: AppState }> {
  await ensureAllTables(targetDb);
  const candidate = normalizeState(incoming);
  return targetDb.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(918273645)`);
    const settingRows = await tx.select().from(appSettings);
    const meta = decodeSetting(settingRows, "meta", { revision: 1, updatedAt: new Date().toISOString() });
    if (!force && meta.revision !== expectedRevision) {
      const clubRows = await tx.select().from(clubs);
      const competitionRows = await tx.select().from(competitions);
      const sponsorRows = await tx.select().from(sponsors);
      return { ok: false as const, conflict: buildState(clubRows, competitionRows, sponsorRows, settingRows) };
    }

    const next: AppState = {
      ...candidate,
      revision: (meta.revision ?? 1) + 1,
      updatedAt: new Date().toISOString(),
    };
    await syncRows(tx, clubs, next.clubs);
    await syncRows(tx, competitions, next.competitions);
    await syncRows(tx, sponsors, next.sponsors);
    await putSetting(tx, "commercial", next.commercial);
    await putSetting(tx, "brand", next.settings);
    await putSetting(tx, "agenda", next.agenda ?? []);
    await putSetting(tx, "meta", { revision: next.revision, updatedAt: next.updatedAt });
    return { ok: true as const, state: next };
  });
}

async function maybeCreateAutoSnapshot(targetDb: NodePgDatabase, state: AppState, forceLabel?: string): Promise<void> {
  try {
    if (forceLabel) {
      await createCloudSnapshot(state, forceLabel, targetDb);
      return;
    }
    const latest = await targetDb
      .select({ createdAt: cloudSnapshots.createdAt, revision: cloudSnapshots.revision })
      .from(cloudSnapshots)
      .orderBy(desc(cloudSnapshots.createdAt))
      .limit(1);
    const last = latest[0];
    const shouldSnap =
      !last ||
      state.revision - (Number(last.revision) || 0) >= 5 ||
      Date.now() - new Date(last.createdAt).getTime() >= 10 * 60 * 1000;
    if (shouldSnap) {
      await createCloudSnapshot(state, `Auto-respaldo rev ${state.revision}`, targetDb);
    }
  } catch {
    // El auto-respaldo nunca debe interrumpir el guardado principal.
  }
}

export async function readState(): Promise<AppState> {
  const { activeDb } = await getActiveDb();
  return readStateFrom(activeDb);
}

export async function getActiveStorageLabel(): Promise<string> {
  const info = await getCloudStorageLabel();
  return info.storageLabel;
}

export async function replaceState(
  incoming: unknown,
  expectedRevision: number,
  force = false,
): Promise<{ ok: true; state: AppState } | { ok: false; conflict: AppState }> {
  const { activeDb, isExternal } = await getActiveDb();
  const result = await writeStateOn(activeDb, incoming, expectedRevision, force);
  if (result.ok) {
    const next = result.state;
    // Espejar copia de seguridad en la base local si estamos escribiendo en nube externa.
    if (isExternal) {
      void writeStateOn(localDb, next, next.revision, true).catch(() => undefined);
    }
    await logAudit(
      force ? "estado.restablecido" : "estado.guardado",
      `${summarizeState(next)} · rev ${next.revision}`,
      activeDb,
    );
    await maybeCreateAutoSnapshot(activeDb, next, force ? "Antes/después de restablecimiento" : undefined);
  }
  return result;
}

export async function resetState(): Promise<AppState> {
  const { activeDb } = await getActiveDb();
  const current = await readStateFrom(activeDb);
  // Guardamos un punto de restauración automático antes de restablecer para que nada se pierda.
  await createCloudSnapshot(current, `Respaldo previo a restablecer (rev ${current.revision})`, activeDb).catch(() => undefined);
  const seed = createSeedState();
  const result = await replaceState({ ...seed, revision: current.revision }, current.revision, true);
  if (!result.ok) throw new Error("No se pudo restablecer el estado");
  return result.state;
}

export async function restoreCloudSnapshot(id: string): Promise<AppState> {
  const { activeDb } = await getActiveDb();
  await ensureAllTables(activeDb);
  const rows = await activeDb.select().from(cloudSnapshots).where(eq(cloudSnapshots.id, id));
  const row = rows[0];
  if (!row) throw new Error("No se encontró el punto de restauración seleccionado.");
  const current = await readStateFrom(activeDb);
  await createCloudSnapshot(current, `Respaldo de seguridad antes de restaurar rev ${row.revision}`, activeDb).catch(() => undefined);
  const parsed = JSON.parse(row.data) as unknown;
  const result = await replaceState(parsed, current.revision, true);
  if (!result.ok) throw new Error("No se pudo restaurar el punto seleccionado.");
  await logAudit("nube.restaurado", `Restaurado punto "${row.label}" (rev original ${row.revision} → nueva rev ${result.state.revision})`, activeDb);
  return result.state;
}

export async function testRemotePostgres(uri: string): Promise<{
  ok: true;
  hostMasked: string;
  sslEnabled: boolean;
  latencyMs: number;
  hasExistingData: boolean;
  remoteSummary: { revision: number; clubs: number; competitions: number; sponsors: number } | null;
} | { ok: false; error: string }> {
  const validated = validatePostgresUri(uri);
  if (!validated.ok) return validated;
  const testPool = createPgPool(validated.clean, 6000);
  const started = Date.now();
  try {
    const testDb = drizzle(testPool);
    await testDb.execute(sql`select 1`);
    const latencyMs = Date.now() - started;

    // Verificar si ya existen datos de PickandGo en la base remota.
    let hasExistingData = false;
    let remoteSummary: { revision: number; clubs: number; competitions: number; sponsors: number } | null = null;
    try {
      const check = await testDb.execute(sql`select to_regclass('public.app_settings') as tbl`);
      const hasTable = Boolean((check.rows[0] as { tbl?: string | null } | undefined)?.tbl);
      if (hasTable) {
        const metaRows = await testDb.select().from(appSettings).where(eq(appSettings.key, "meta"));
        if (metaRows.length > 0) {
          const [cRows, compRows, sRows] = await Promise.all([
            testDb.select({ id: clubs.id }).from(clubs),
            testDb.select({ id: competitions.id }).from(competitions),
            testDb.select({ id: sponsors.id }).from(sponsors),
          ]);
          const meta = JSON.parse(metaRows[0].data) as { revision?: number };
          hasExistingData = true;
          remoteSummary = {
            revision: meta.revision ?? 1,
            clubs: cRows.length,
            competitions: compRows.length,
            sponsors: sRows.length,
          };
        }
      }
    } catch {
      // Base nueva vacía: es perfectamente válida.
    }

    return {
      ok: true,
      hostMasked: maskPostgresHost(validated.clean),
      sslEnabled: needsSsl(validated.clean),
      latencyMs,
      hasExistingData,
      remoteSummary,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? `No se pudo conectar a la base remota: ${error.message}` : "Error de conexión remota.",
    };
  } finally {
    await testPool.end().catch(() => undefined);
  }
}

export async function connectExternalCloud(
  uri: string,
  direction: "push" | "pull" = "push",
): Promise<{ state: AppState; storageLabel: string }> {
  const validated = validatePostgresUri(uri);
  if (!validated.ok) throw new Error(validated.error);

  const currentLocal = await readState();
  const remotePool = createPgPool(validated.clean, 8000);
  try {
    const remoteDb = drizzle(remotePool);
    await ensureAllTables(remoteDb);

    let finalState: AppState;
    if (direction === "pull") {
      finalState = await readStateFrom(remoteDb);
      await writeStateOn(localDb, finalState, finalState.revision, true);
    } else {
      const pushed = await writeStateOn(remoteDb, currentLocal, currentLocal.revision, true);
      if (!pushed.ok) throw new Error("No se pudieron migrar los datos a la nube externa.");
      finalState = pushed.state;
      await createCloudSnapshot(finalState, "Migración inicial a nube externa", remoteDb).catch(() => undefined);
    }
    await logAudit(
      "nube.conectada",
      `Nube externa activada (${maskPostgresHost(validated.clean)}) · modo ${direction === "pull" ? "descarga desde nube" : "subida a nube"}`,
      remoteDb,
    );
    await activateRemoteCloudUri(validated.clean);
    const labelInfo = await getCloudStorageLabel();
    return { state: finalState, storageLabel: labelInfo.storageLabel };
  } finally {
    await remotePool.end().catch(() => undefined);
  }
}

export async function disconnectExternalCloud(): Promise<{ state: AppState; storageLabel: string }> {
  try {
    const latest = await readState();
    await writeStateOn(localDb, latest, latest.revision, true);
  } catch {
    // Si la nube externa estaba caída, conservar la última copia local.
  }
  await disconnectRemoteCloudUri();
  const state = await readStateFrom(localDb);
  await logAudit("nube.desconectada", "Se volvió a la base PostgreSQL del servidor conservando los datos.", localDb);
  const labelInfo = await getCloudStorageLabel();
  return { state, storageLabel: labelInfo.storageLabel };
}

export async function getCloudDiagnostics(): Promise<CloudStatus> {
  const started = Date.now();
  const { activeDb } = await getActiveDb();
  const info = await getCloudStorageLabel();
  await ensureAllTables(activeDb);
  const state = await readStateFrom(activeDb);
  const [leadRows, snapRows] = await Promise.all([
    activeDb.select({ id: leads.id }).from(leads),
    activeDb.select({ id: cloudSnapshots.id }).from(cloudSnapshots),
  ]);
  const latencyMs = Date.now() - started;

  return {
    connected: true,
    mode: info.mode,
    storageLabel: info.storageLabel,
    hostMasked: info.hostMasked,
    sslEnabled: info.sslEnabled,
    latencyMs,
    revision: state.revision,
    counts: {
      clubs: state.clubs.length,
      competitions: state.competitions.length,
      sponsors: state.sponsors.length,
      agenda: state.agenda.length,
      leads: leadRows.length,
      snapshots: snapRows.length,
    },
    remoteConfigured: info.remoteConfigured,
    lastUpdatedAt: state.updatedAt,
  };
}

export async function getRevision(): Promise<number> {
  const { activeDb } = await getActiveDb();
  const rows = await activeDb.select().from(appSettings).where(eq(appSettings.key, "meta"));
  return decodeSetting(rows, "meta", { revision: 1, updatedAt: new Date().toISOString() }).revision;
}
