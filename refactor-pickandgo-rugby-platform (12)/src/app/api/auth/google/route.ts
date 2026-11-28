import {
  createOAuthStateCookie,
  getPublicOrigin,
  googleClientId,
  googleOAuthConfigured,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = getPublicOrigin(request);
  if (!googleOAuthConfigured()) {
    return Response.redirect(`${origin}/?tab=administracion&auth_error=google_not_configured`, 302);
  }

  const { state, cookie } = createOAuthStateCookie();
  const redirectUri = `${origin}/api/auth/google/callback`;
  // No enviamos login_hint para no exponer la cuenta autorizada en la URL de redirección.
  const params = new URLSearchParams({
    client_id: googleClientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      "Set-Cookie": cookie,
      "Cache-Control": "no-store",
    },
  });
}
