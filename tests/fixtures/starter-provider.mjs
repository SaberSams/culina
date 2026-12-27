// Test process only: intercept the two fixed OAuth provider destinations.
// This file is never copied to the exported starter or referenced by its application.
import { createHash } from "node:crypto";
const realFetch = globalThis.fetch;
globalThis.fetch = async (resource, init) => {
  const url = String(resource instanceof Request ? resource.url : resource);
  if (url === "https://github.com/login/oauth/access_token") {
    const body = new URLSearchParams(init?.body);
    if (
      body.get("client_id") !== process.env.GITHUB_CLIENT_ID ||
      body.get("client_secret") !== process.env.GITHUB_CLIENT_SECRET ||
      body.get("redirect_uri") !== process.env.APP_ORIGIN + "/auth/callback"
    )
      return Response.json({}, { status: 400 });
    const [code, challenge] = (body.get("code") ?? "").split(".");
    if (
      createHash("sha256")
        .update(body.get("code_verifier") ?? "")
        .digest("base64url") !== challenge
    )
      return Response.json({}, { status: 400 });
    return Response.json(
      code === "owner-code"
        ? { access_token: "synthetic_owner_token", token_type: "bearer", expires_in: 28800 }
        : code === "outsider-code"
          ? { access_token: "synthetic_outsider_token", token_type: "bearer", expires_in: 28800 }
          : {},
      { status: 200 },
    );
  }
  if (url === "https://api.github.com/user") {
    const value = new Headers(init?.headers).get("authorization");
    if (value === "Bearer synthetic_owner_token")
      return Response.json({ id: Number(process.env.CULINA_TEST_OWNER) });
    if (value === "Bearer synthetic_outsider_token") return Response.json({ id: 999999 });
    return Response.json({}, { status: 401 });
  }
  if (url.startsWith("https://github.com/") || url.startsWith("https://api.github.com/"))
    throw Error("Unexpected live provider request in starter smoke");
  return realFetch(resource, init);
};
