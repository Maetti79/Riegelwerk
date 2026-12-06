import { createRemoteJWKSet, jwtVerify } from "jose";
import { fail } from "../framework/storage.mjs";

let cachedIssuer, cachedKeys;
function keysFor(issuer) {
  if (issuer !== cachedIssuer) {
    cachedKeys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
    cachedIssuer = issuer;
  }
  return cachedKeys;
}

export async function accessIdentity(request, env, resolveKeys = keysFor) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.WA_ACCESS_ISSUER || !env.WA_ACCESS_AUD) return null;
  const issuer = env.WA_ACCESS_ISSUER;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)) fail("authConfig", 503);
  try {
    const {payload} = await jwtVerify(token, resolveKeys(issuer), {
      issuer, audience: env.WA_ACCESS_AUD, algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "email", "type"]
    });
    if (payload.type !== "app" || typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.email !== "string" || !payload.email) fail("login", 401);
    return {id: payload.sub, email: payload.email, expires: payload.exp * 1000};
  } catch {
    fail("login", 401);
  }
}
