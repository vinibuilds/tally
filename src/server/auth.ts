import { createRemoteJWKSet, errors, type JWTPayload, jwtVerify } from "jose";

export interface AuthConfig {
  /** Legacy Supabase projects sign tokens with a shared secret (HS256). */
  jwtSecret?: string;
  /** Newer projects publish public keys; this is `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`. */
  jwksUrl?: string;
  issuer?: string;
  /** Lower-case addresses allowed in. Empty means any signed-in user, which is only safe while sign-ups are off. */
  allowedEmails: string[];
}

export class AuthError extends Error {
  constructor(
    readonly status: 401 | 403,
    message: string,
  ) {
    super(message);
  }
}

export function authConfigFromEnv(env: Record<string, string | undefined>): AuthConfig {
  const url = env.SUPABASE_URL?.replace(/\/$/, "");
  return {
    jwtSecret: env.SUPABASE_JWT_SECRET || undefined,
    jwksUrl: url ? `${url}/auth/v1/.well-known/jwks.json` : undefined,
    issuer: url ? `${url}/auth/v1` : undefined,
    allowedEmails: (env.FOCUS_ALLOWED_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns the verified claims, or throws AuthError. The claims later drive row-level security. */
export async function verifyBearer(
  header: string | null,
  config: AuthConfig,
): Promise<JWTPayload & { sub: string }> {
  const token = header?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new AuthError(401, "missing token");
  let payload: JWTPayload;
  try {
    const options = { issuer: config.issuer, audience: "authenticated" };
    if (config.jwtSecret) {
      ({ payload } = await jwtVerify(token, new TextEncoder().encode(config.jwtSecret), {
        ...options,
        algorithms: ["HS256"],
      }));
    } else if (config.jwksUrl) {
      ({ payload } = await jwtVerify(token, createRemoteJWKSet(new URL(config.jwksUrl)), {
        ...options,
        algorithms: ["RS256", "ES256", "EdDSA"],
      }));
    } else throw new AuthError(401, "server has no key to check tokens");
  } catch (e) {
    if (e instanceof AuthError) throw e;
    throw new AuthError(401, e instanceof errors.JWTExpired ? "token expired" : "invalid token");
  }
  if (payload.role !== "authenticated" || !payload.sub || !UUID.test(payload.sub))
    throw new AuthError(401, "not a signed-in user");
  if (config.allowedEmails.length) {
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (!config.allowedEmails.includes(email))
      throw new AuthError(403, "this account is not allowed");
  }
  return payload as JWTPayload & { sub: string };
}
