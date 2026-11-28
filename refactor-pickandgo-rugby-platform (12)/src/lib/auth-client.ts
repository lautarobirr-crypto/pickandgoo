"use client";

const TOKEN_KEY = "pgo_admin_session_token";
let memoryToken: string | null = null;

type GlobalWithToken = typeof globalThis & { __pgoAdminToken?: string | null };

export function getAdminToken(): string | null {
  if (memoryToken) return memoryToken;
  const g = globalThis as GlobalWithToken;
  if (g.__pgoAdminToken) {
    memoryToken = g.__pgoAdminToken;
    return memoryToken;
  }
  if (typeof window === "undefined") return null;
  try {
    const fromSession = window.sessionStorage.getItem(TOKEN_KEY);
    if (fromSession) {
      memoryToken = fromSession;
      g.__pgoAdminToken = fromSession;
      return fromSession;
    }
  } catch {
    // sessionStorage puede estar restringido en algunos iframes.
  }
  try {
    const fromLocal = window.localStorage.getItem(TOKEN_KEY);
    if (fromLocal) {
      memoryToken = fromLocal;
      g.__pgoAdminToken = fromLocal;
      return fromLocal;
    }
  } catch {
    // localStorage puede estar restringido en algunos iframes.
  }
  return null;
}

export function setAdminToken(token: string | null): void {
  const clean = token && token.trim() ? token.trim() : null;
  memoryToken = clean;
  const g = globalThis as GlobalWithToken;
  g.__pgoAdminToken = clean;
  if (typeof window === "undefined") return;
  try {
    if (clean) window.sessionStorage.setItem(TOKEN_KEY, clean);
    else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Fallback silencioso.
  }
  try {
    if (clean) window.localStorage.setItem(TOKEN_KEY, clean);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Fallback silencioso.
  }
}

export function clearAdminToken(): void {
  setAdminToken(null);
}

/**
 * Envía el token firmado por cookie, X-Pgo-Session, Authorization: Bearer y (en JSON) _sessionToken,
 * asegurando que las escrituras funcionen en cualquier navegador, proxy inverso o vista embebida (iframe).
 */
export function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getAdminToken();
  let body = init.body;

  if (token) {
    headers.set("X-Pgo-Session", token);
    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    const method = (init.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      if (typeof body === "string" && body.trim().startsWith("{")) {
        try {
          const parsed = JSON.parse(body) as Record<string, unknown>;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            parsed._sessionToken = token;
            body = JSON.stringify(parsed);
          }
        } catch {
          // Si no es JSON válido, se envía tal cual.
        }
      } else if (body === undefined && (method === "POST" || method === "PUT" || method === "DELETE")) {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify({ _sessionToken: token });
      }
    }
  }

  return fetch(input, {
    ...init,
    body,
    credentials: "include",
    headers,
  });
}
