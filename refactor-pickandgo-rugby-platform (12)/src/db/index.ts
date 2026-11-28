import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { appSettings } from "./schema";

// Acepta las variables habituales de Netlify/Neon/Supabase además de DATABASE_URL.
const databaseUrl =
  process.env.DATABASE_URL ||
  process.env.NETLIFY_DATABASE_URL ||
  process.env.NETLIFY_DATABASE_URL_UNPOOLED ||
  process.env.NEON_DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  "";

if (!databaseUrl) {
  throw new Error(
    "Falta la variable DATABASE_URL (o NETLIFY_DATABASE_URL / NEON_DATABASE_URL). Configurala en Netlify → Site configuration → Environment variables.",
  );
}

const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);

const REMOTE_CONFIG_KEY = "cloud_remote_config";

export function isLocalPostgresUrl(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "postgres" || host === "db";
  } catch {
    return true;
  }
}

export function needsSsl(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const sslmode = (parsed.searchParams.get("sslmode") || "").toLowerCase();
    if (sslmode === "disable") return false;
    if (sslmode === "require" || sslmode === "verify-ca" || sslmode === "verify-full" || sslmode === "prefer") return true;
    return !isLocalPostgresUrl(uri);
  } catch {
    return false;
  }
}

export function maskPostgresHost(uri: string): string {
  try {
    const parsed = new URL(uri);
    const dbName = parsed.pathname.replace(/^\//, "") || "postgres";
    return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}/${dbName}`;
  } catch {
    return "servidor-postgresql";
  }
}

export function validatePostgresUri(uri: string): { ok: true; clean: string } | { ok: false; error: string } {
  const clean = uri.trim();
  if (!clean) return { ok: false, error: "Pegá la cadena de conexión PostgreSQL." };
  if (!/^postgres(ql)?:\/\//i.test(clean)) {
    return { ok: false, error: "La URL debe comenzar con postgresql:// o postgres://." };
  }
  try {
    const parsed = new URL(clean);
    if (!parsed.hostname) return { ok: false, error: "La URL no contiene un host válido." };
    return { ok: true, clean };
  } catch {
    return { ok: false, error: "El formato de la URL de PostgreSQL no es válido." };
  }
}

export function createPgPool(uri: string, timeoutMs = 8000): Pool {
  const ssl = needsSsl(uri) ? { rejectUnauthorized: false } : undefined;
  return new Pool({
    connectionString: uri,
    ssl,
    // En funciones serverless (Netlify/Vercel) cada instancia debe usar pocas conexiones.
    max: isServerless ? 2 : 6,
    idleTimeoutMillis: isServerless ? 5_000 : 20_000,
    connectionTimeoutMillis: timeoutMs,
    allowExitOnIdle: true,
  });
}

function cipherKey(): Buffer {
  const seed = process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || process.env.DATABASE_URL || "pickandgo-cloud-key";
  return createHash("sha256").update(`pgo-cloud-v1:${seed}`).digest();
}

function encryptUri(uri: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(uri, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function decryptUri(token: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = token.split(".");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv("aes-256-gcm", cipherKey(), Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]);
    return plain.toString("utf8");
  } catch {
    return null;
  }
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __pgoRemotePool?: Pool | null;
  __pgoRemoteDb?: NodePgDatabase | null;
  __pgoRemoteUri?: string | null;
  __pgoRemoteLoaded?: boolean;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ?? createPgPool(databaseUrl, 10_000);

// Reutilizar el pool entre invocaciones (también en producción serverless) evita agotar conexiones.
globalForDb.__arenaNextJsPostgresqlPool = pool;

export const db = drizzle(pool);

async function ensureLocalSettingsTable(): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
}

async function loadSavedRemoteUri(): Promise<string | null> {
  if (globalForDb.__pgoRemoteLoaded) return globalForDb.__pgoRemoteUri ?? null;
  try {
    await ensureLocalSettingsTable();
    const rows = await db.select().from(appSettings).where(eq(appSettings.key, REMOTE_CONFIG_KEY));
    const row = rows[0];
    if (row) {
      const parsed = JSON.parse(row.data) as { encryptedUri?: string };
      const decrypted = parsed.encryptedUri ? decryptUri(parsed.encryptedUri) : null;
      if (decrypted) {
        globalForDb.__pgoRemoteUri = decrypted;
        globalForDb.__pgoRemotePool = createPgPool(decrypted, 8000);
        globalForDb.__pgoRemoteDb = drizzle(globalForDb.__pgoRemotePool);
      }
    }
  } catch {
    // Continuar con PostgreSQL principal si no hay configuración remota.
  } finally {
    globalForDb.__pgoRemoteLoaded = true;
  }
  return globalForDb.__pgoRemoteUri ?? null;
}

export async function getActiveDb(): Promise<{
  activeDb: NodePgDatabase;
  localDb: NodePgDatabase;
  isExternal: boolean;
  activeUri: string;
}> {
  const remoteUri = await loadSavedRemoteUri();
  if (remoteUri && globalForDb.__pgoRemoteDb) {
    return {
      activeDb: globalForDb.__pgoRemoteDb,
      localDb: db,
      isExternal: true,
      activeUri: remoteUri,
    };
  }
  return {
    activeDb: db,
    localDb: db,
    isExternal: false,
    activeUri: databaseUrl!,
  };
}

export async function activateRemoteCloudUri(uri: string): Promise<void> {
  const validated = validatePostgresUri(uri);
  if (!validated.ok) throw new Error(validated.error);
  await ensureLocalSettingsTable();
  const payload = JSON.stringify({
    encryptedUri: encryptUri(validated.clean),
    hostMasked: maskPostgresHost(validated.clean),
    activatedAt: new Date().toISOString(),
  });
  await db.insert(appSettings)
    .values({ key: REMOTE_CONFIG_KEY, data: payload, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { data: payload, updatedAt: new Date() } });

  if (globalForDb.__pgoRemotePool) {
    void globalForDb.__pgoRemotePool.end().catch(() => undefined);
  }
  globalForDb.__pgoRemoteUri = validated.clean;
  globalForDb.__pgoRemotePool = createPgPool(validated.clean, 8000);
  globalForDb.__pgoRemoteDb = drizzle(globalForDb.__pgoRemotePool);
  globalForDb.__pgoRemoteLoaded = true;
}

export async function disconnectRemoteCloudUri(): Promise<void> {
  await ensureLocalSettingsTable();
  await db.delete(appSettings).where(eq(appSettings.key, REMOTE_CONFIG_KEY));
  if (globalForDb.__pgoRemotePool) {
    void globalForDb.__pgoRemotePool.end().catch(() => undefined);
  }
  globalForDb.__pgoRemoteUri = null;
  globalForDb.__pgoRemotePool = null;
  globalForDb.__pgoRemoteDb = null;
  globalForDb.__pgoRemoteLoaded = true;
}

export async function getCloudStorageLabel(): Promise<{
  mode: "external-cloud" | "env-cloud" | "server-postgres";
  storageLabel: string;
  hostMasked: string;
  sslEnabled: boolean;
  remoteConfigured: boolean;
}> {
  const { isExternal, activeUri } = await getActiveDb();
  const sslEnabled = needsSsl(activeUri);
  const hostMasked = maskPostgresHost(activeUri);
  if (isExternal) {
    return {
      mode: "external-cloud",
      storageLabel: `Nube externa PostgreSQL${sslEnabled ? " (SSL)" : ""} · respaldo automático`,
      hostMasked,
      sslEnabled,
      remoteConfigured: true,
    };
  }
  if (!isLocalPostgresUrl(activeUri)) {
    return {
      mode: "env-cloud",
      storageLabel: `Base de datos en la nube PostgreSQL${sslEnabled ? " (SSL)" : ""} · respaldo automático`,
      hostMasked,
      sslEnabled,
      remoteConfigured: false,
    };
  }
  return {
    mode: "server-postgres",
    storageLabel: "Base de datos PostgreSQL activa · Puntos de restauración + IndexedDB",
    hostMasked,
    sslEnabled,
    remoteConfigured: false,
  };
}
