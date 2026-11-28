import {
  clearOAuthStateCookie,
  clearSessionCookie,
  createSessionCookie,
  getPublicOrigin,
  googleClientId,
  googleClientSecret,
  googleOAuthConfigured,
  isAllowedAdminEmail,
  normalizeEmail,
  verifyOAuthState,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectWithCookies(location: string, cookies: string[]): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

export async function GET(request: Request) {
  const origin = getPublicOrigin(request);
  const url = new URL(request.url);
  const errorParam = url.searchParams.get("error");
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";

  if (!googleOAuthConfigured()) {
    return redirectWithCookies(`${origin}/?tab=administracion&auth_error=google_not_configured`, [clearOAuthStateCookie()]);
  }
  if (errorParam) {
    return redirectWithCookies(`${origin}/?tab=administracion&auth_error=google_cancelled`, [clearOAuthStateCookie()]);
  }
  if (!code || !verifyOAuthState(request, state)) {
    return redirectWithCookies(`${origin}/?tab=administracion&auth_error=invalid_state`, [clearOAuthStateCookie()]);
  }

  try {
    const redirectUri = `${origin}/api/auth/google/callback`;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: googleClientId(),
        client_secret: googleClientSecret(),
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) {
      return redirectWithCookies(`${origin}/?tab=administracion&auth_error=token_exchange_failed`, [clearOAuthStateCookie()]);
    }
    const tokenData = (await tokenResponse.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return redirectWithCookies(`${origin}/?tab=administracion&auth_error=token_exchange_failed`, [clearOAuthStateCookie()]);
    }

    const userInfoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!userInfoResponse.ok) {
      return redirectWithCookies(`${origin}/?tab=administracion&auth_error=userinfo_failed`, [clearOAuthStateCookie()]);
    }
    const profile = (await userInfoResponse.json()) as { email?: string; email_verified?: boolean };
    const email = typeof profile.email === "string" ? normalizeEmail(profile.email) : "";

    if (!profile.email_verified || !isAllowedAdminEmail(email)) {
      return redirectWithCookies(
        `${origin}/?tab=administracion&auth_error=unauthorized_email`,
        [clearOAuthStateCookie(), clearSessionCookie()],
      );
    }

    return redirectWithCookies(
      `${origin}/?tab=administracion&auth_ok=google`,
      [clearOAuthStateCookie(), createSessionCookie(email, "google")],
    );
  } catch {
    return redirectWithCookies(`${origin}/?tab=administracion&auth_error=google_error`, [clearOAuthStateCookie()]);
  }
}
