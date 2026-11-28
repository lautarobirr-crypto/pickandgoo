import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "pgo_admin";
const OAUTH_STATE_COOKIE = "pgo_google_state";
const SESSION_HEADER = "x-pgo-session";
const SESSION_SECONDS = 60 * 60 * 24 * 30; // 30 días
const OAUTH_STATE_SECONDS = 60 * 10;

// Único Gmail autorizado para el acceso privado (sobrescribible con ADMIN_ALLOWED_EMAIL).
export const ALLOWED_ADMIN_EMAIL = (process.env.ADMIN_ALLOWED_EMAIL || "lautarobirr@gmail.com").trim().toLowerCase();

// Contraseña de respaldo local mientras no estén configuradas las credenciales de Google OAuth.
// En producción con GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET se exige inicio de sesión con Google.
const DEMO_ADMIN_PASSWORD = "pickandgo";

function secret(): string {
  const configured = process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || process.env.GOOGLE_CLIENT_SECRET;
  return configured && configured.length > 0 ? configured : DEMO_ADMIN_PASSWORD;
}

function passwordSecret(): string {
  return process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0
    ? process.env.ADMIN_PASSWORD
    : DEMO_ADMIN_PASSWORD;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isGmailAddress(email: string): boolean {
  const clean = normalizeEmail(email);
  return /^[^\s@]+@gmail\.com$/.test(clean);
}

export function isAllowedAdminEmail(email: string): boolean {
  const clean = normalizeEmail(email);
  return isGmailAddress(clean) && safeEqual(clean, ALLOWED_ADMIN_EMAIL);
}

export function googleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function googleClientId(): string {
  return process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
}

export function googleClientSecret(): string {
  return process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
}

export function passwordConfigured(): boolean {
  return passwordSecret().length > 0;
}

export function verifyPassword(password: string): boolean {
  const expected = passwordSecret();
  if (!expected) return false;
  return safeEqual(
    createHmac("sha256", "pgo-password").update(password).digest("hex"),
    createHmac("sha256", "pgo-password").update(expected).digest("hex"),
  );
}

export interface AdminSession {
  role: "admin";
  email: string;
  provider: "google" | "gmail-verified";
  exp: number;
}

export function createSessionToken(email: string, provider: "google" | "gmail-verified" = "google"): string {
  const cleanEmail = normalizeEmail(email);
  if (!isAllowedAdminEmail(cleanEmail)) {
    throw new Error("Correo no autorizado para iniciar sesión.");
  }
  const session: AdminSession = {
    role: "admin",
    email: cleanEmail,
    provider,
    exp: Date.now() + SESSION_SECONDS * 1000,
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function cookieSecurityAttributes(): string {
  if (process.env.NODE_ENV === "production") {
    return "; SameSite=None; Secure; Partitioned";
  }
  return "; SameSite=Lax";
}

export function createSessionCookie(email: string, provider: "google" | "gmail-verified" = "google"): string {
  const token = createSessionToken(email, provider);
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; Max-Age=${SESSION_SECONDS}${cookieSecurityAttributes()}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0${cookieSecurityAttributes()}`;
}

export function createOAuthStateCookie(): { state: string; cookie: string } {
  const nonce = randomBytes(24).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ nonce, exp: Date.now() + OAUTH_STATE_SECONDS * 1000 })).toString("base64url");
  const state = `${payload}.${sign(`oauth:${payload}`)}`;
  const cookie = `${OAUTH_STATE_COOKIE}=${state}; HttpOnly; Path=/; Max-Age=${OAUTH_STATE_SECONDS}${cookieSecurityAttributes()}`;
  return { state, cookie };
}

export function clearOAuthStateCookie(): string {
  return `${OAUTH_STATE_COOKIE}=; HttpOnly; Path=/; Max-Age=0${cookieSecurityAttributes()}`;
}

export function verifyOAuthState(request: Request, returnedState: string): boolean {
  const cookieState = readCookie(request, OAUTH_STATE_COOKIE);
  if (!cookieState || !returnedState || !safeEqual(cookieState, returnedState)) return false;
  const [payload, signature] = returnedState.split(".");
  if (!payload || !signature || !safeEqual(signature, sign(`oauth:${payload}`))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: number };
    return typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function getPublicOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim() || process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const proto = request.headers.get("x-forwarded-proto") || new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host;
  return `${proto}://${host}`;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function readCustomHeaderToken(request: Request): string | null {
  const value = request.headers.get(SESSION_HEADER)?.trim();
  return value || null;
}

function readBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    return token || null;
  }
  return null;
}

export function extractBodyToken(body: unknown): string | null {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const token = (body as { _sessionToken?: unknown })._sessionToken;
    if (typeof token === "string" && token.trim()) return token.trim();
  }
  return null;
}

export function verifySessionToken(token: string | null): AdminSession | null {
  if (!token) return null;
  const clean = token.trim();
  const [payload, signature] = clean.split(".");
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<AdminSession>;
    if (
      parsed.role === "admin" &&
      typeof parsed.email === "string" &&
      isAllowedAdminEmail(parsed.email) &&
      typeof parsed.exp === "number" &&
      parsed.exp > Date.now()
    ) {
      return {
        role: "admin",
        email: normalizeEmail(parsed.email),
        provider: parsed.provider === "google" ? "google" : "gmail-verified",
        exp: parsed.exp,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function getAdminSession(request: Request, bodyToken?: string | null): AdminSession | null {
  return (
    verifySessionToken(readCustomHeaderToken(request)) ??
    verifySessionToken(readBearerToken(request)) ??
    verifySessionToken(bodyToken ?? null) ??
    verifySessionToken(readCookie(request, COOKIE_NAME))
  );
}

export function isAdminRequest(request: Request, bodyToken?: string | null): boolean {
  return getAdminSession(request, bodyToken) !== null;
}
