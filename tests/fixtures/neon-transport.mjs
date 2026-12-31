// Loaded only by the disposable connected smoke test using node --import.
// Exercise the real Neon SDK and Next handlers without live provider credentials.
const url = new URL(process.env.DATABASE_URL);
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== process.env.CULINA_CI_PORT ||
  !/^\/template_[a-f0-9]{12}$/.test(url.pathname) ||
  process.env.NEON_AUTH_BASE_URL !== "https://fixture.invalid/db/auth"
)
  throw Error("Disposable test only");
const original = globalThis.fetch;
const token = "__Secure-neon-auth.session_token=fixture";
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "baker@example.invalid",
  name: "Test owner",
  emailVerified: true,
};
let active = false;
globalThis.fetch = async function localNeon(input, init) {
  const dest = new URL(input instanceof Request ? input.url : input);
  if (dest.origin !== "https://fixture.invalid") return original(input, init);
  const h = new Headers(init?.headers ?? input.headers);
  const payload = {
    user,
    session: {
      id: "fictional",
      userId: user.id,
      token: "fixture",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    },
  };
  const cookie = (session, maxAge) => ({
    "Set-Cookie": session + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge,
  });
  if (dest.pathname === "/db/auth/sign-in/email-otp") {
    active = true;
    return Response.json(payload, { headers: cookie(token, 60) });
  }
  if (dest.pathname === "/db/auth/sign-out") {
    active = false;
    return Response.json({ success: true }, { headers: cookie(token, 0) });
  }
  if (dest.pathname === "/db/auth/get-session")
    return Response.json(active && h.get("cookie")?.includes(token) ? payload : null);
  if (dest.pathname === "/db/auth/email-otp/send-verification-otp")
    return Response.json({ success: true });
  throw Error("Unexpected test request");
};
