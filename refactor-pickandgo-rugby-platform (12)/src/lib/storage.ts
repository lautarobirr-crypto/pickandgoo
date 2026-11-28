import { normalizeState } from "./normalize";
import type { AppState } from "./types";

const DB_NAME = "pickandgo-cache";
const DB_VERSION = 1;
const STORE = "snapshots";
const CURRENT_KEY = "current";
const LEGACY_KEYS = [
  "pickandgoData",
  "pickandgo_state",
  "pickandgo-state",
  "pickandgo_v1",
  "pickandgo_v2",
  "pickandgo",
  "pickandgoBackup",
];

function withTimeout<T>(promise: Promise<T>, ms = 2500): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Tiempo de espera agotado")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function openDb(): Promise<IDBDatabase> {
  return withTimeout(new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB no disponible"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("No se pudo abrir IndexedDB"));
    request.onblocked = () => reject(new Error("IndexedDB bloqueada"));
  }));
}

function idbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function parseMaybeJson(value: string): unknown {
  try {
    const parsed = JSON.parse(value) as unknown;
    // Algunos respaldos antiguos guardaban el JSON como cadena dentro de un campo.
    if (typeof parsed === "string") return parseMaybeJson(parsed);
    return parsed;
  } catch {
    return null;
  }
}

function findLegacyState(): { raw: unknown; key: string } | null {
  if (typeof localStorage === "undefined") return null;
  for (const key of LEGACY_KEYS) {
    const value = localStorage.getItem(key);
    if (!value) continue;
    const raw = parseMaybeJson(value);
    if (raw) return { raw, key };
  }
  return null;
}

export async function writeCachedState(state: AppState): Promise<void> {
  if (typeof window === "undefined") return;
  const serialized = JSON.stringify(state);
  // Las imágenes ya se comprimen antes de guardarse. Este límite evita llenar la caché del navegador.
  if (serialized.length > 8_000_000) return;
  try {
    const db = await openDb();
    try {
      await withTimeout(idbPut(db, CURRENT_KEY, state));
    } finally {
      db.close();
    }
  } catch {
    try {
      localStorage.setItem("pickandgo_emergency_cache", serialized);
    } catch {
      // La caché es opcional: la base de datos sigue siendo la fuente principal.
    }
  }
}

export async function readCachedState(): Promise<{
  state: AppState | null;
  migrated: boolean;
  notice: string | null;
}> {
  if (typeof window === "undefined") return { state: null, migrated: false, notice: null };
  let notice: string | null = null;
  try {
    const db = await openDb();
    let stored: unknown;
    try {
      stored = await withTimeout(idbGet(db, CURRENT_KEY));
    } finally {
      db.close();
    }
    if (stored) return { state: normalizeState(stored), migrated: false, notice };
  } catch (error) {
    notice = `Caché local no disponible: ${error instanceof Error ? error.message : "error desconocido"}.`;
  }

  try {
    const legacy = findLegacyState();
    if (legacy) {
      const state = normalizeState(legacy.raw);
      await writeCachedState(state);
      return {
        state,
        migrated: true,
        notice: `Se migraron datos anteriores desde «${legacy.key}» sin borrar el original.`,
      };
    }
    const emergency = localStorage.getItem("pickandgo_emergency_cache");
    if (emergency) {
      return { state: normalizeState(parseMaybeJson(emergency)), migrated: true, notice: "Se recuperó el respaldo de emergencia local." };
    }
  } catch {
    notice = `${notice ?? ""} No se pudo migrar el almacenamiento anterior.`.trim();
  }
  return { state: null, migrated: false, notice };
}

export async function clearCachedState(): Promise<void> {
  try {
    const db = await openDb();
    try {
      await withTimeout(idbPut(db, CURRENT_KEY, null));
    } finally {
      db.close();
    }
  } catch {
    // No es bloqueante.
  }
  try {
    localStorage.removeItem("pickandgo_emergency_cache");
  } catch {
    // No es bloqueante.
  }
}
