import {
  ALLOWED_ADMIN_EMAIL,
  clearSessionCookie,
  createSessionCookie,
  createSessionToken,
  getAdminSession,
  googleOAuthConfigured,
  isAllowedAdminEmail,
  isGmailAddress,
  normalizeEmail,
  passwordConfigured,
  verifyPassword,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

// Limitación simple de intentos por IP (mejor esfuerzo, en memoria del proceso).
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() ?? "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  return !!entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS;
}

function registerFailure(ip: string): void {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count += 1;
}

export async function GET(request: Request) {
  const session = getAdminSession(request);
  // Nunca devolvemos el correo autorizado a sesiones no autenticadas.
  return Response.json(
    {
      authenticated: session !== null,
      email: session?.email ?? null,
      provider: session?.provider ?? null,
      token: session ? createSessionToken(session.email, session.provider) : null,
      googleOAuthConfigured: googleOAuthConfigured(),
      configured: googleOAuthConfigured() || passwordConfigured(),
    },
    { headers: noStore },
  );
}

export async function POST(request: Request) {
  if (googleOAuthConfigured() && process.env.ALLOW_PASSWORD_FALLBACK !== "true") {
    return Response.json(
      { error: "El acceso privado exige iniciar sesión directamente con Google (Gmail)." },
      { status: 403, headers: noStore },
    );
  }
  if (!passwordConfigured()) {
    return Response.json(
      { error: "El acceso privado no está configurado en el servidor." },
      { status: 503, headers: noStore },
    );
  }
  const ip = clientIp(request);
  if (rateLimited(ip)) {
    return Response.json(
      { error: "Demasiados intentos. Probá de nuevo en unos minutos." },
      { status: 429, headers: noStore },
    );
  }
  let email = "";
  let password = "";
  try {
    const body = (await request.json()) as { email?: unknown; password?: unknown };
    email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400, headers: noStore });
  }
  if (!email) {
    return Response.json(
      { error: "Debés ingresar una cuenta de Gmail para acceder al panel privado." },
      { status: 400, headers: noStore },
    );
  }
  if (!isGmailAddress(email)) {
    registerFailure(ip);
    return Response.json(
      { error: "Solo se permite el acceso mediante una cuenta @gmail.com." },
      { status: 403, headers: noStore },
    );
  }
  // Respuesta genérica: nunca revela cuál es el correo autorizado.
  const allowed = isAllowedAdminEmail(email);
  const validPass = verifyPassword(password);
  if (!allowed || !validPass) {
    registerFailure(ip);
    return Response.json(
      { error: "Acceso denegado. Cuenta de Gmail no autorizada o clave incorrecta." },
      { status: allowed ? 401 : 403, headers: noStore },
    );
  }
  attempts.delete(ip);
  const token = createSessionToken(ALLOWED_ADMIN_EMAIL, "gmail-verified");
  return Response.json(
    {
      authenticated: true,
      email: ALLOWED_ADMIN_EMAIL,
      provider: "gmail-verified",
      token,
    },
    { headers: { ...noStore, "Set-Cookie": createSessionCookie(ALLOWED_ADMIN_EMAIL, "gmail-verified") } },
  );
}

export async function DELETE() {
  return Response.json(
    { authenticated: false, email: null, provider: null, token: null },
    { headers: { ...noStore, "Set-Cookie": clearSessionCookie() } },
  );
}
