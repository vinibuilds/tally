import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createMcpHandler, protectedResourceHandler, withMcpAuth } from "mcp-handler";
import { type AuthConfig, AuthError, verifyBearer } from "./auth";
import type { Store } from "./handler";
import { registerFocusTools } from "./mcp-tools";

export const MCP_PATH = "/api/mcp";
export const METADATA_PATH = "/.well-known/oauth-protected-resource";

export interface McpDeps {
  store: Store;
  auth: AuthConfig;
  /** Public address of this site, when the request cannot say it (a proxy that hides the host). */
  siteUrl?: string;
  now?: () => Date;
}

/**
 * The MCP endpoint. Supabase Auth is the OAuth 2.1 authorization server: it issues the token, and this
 * side only checks it with the same rules as the sync API (signature, issuer, allowed address).
 */
export function mcpHandler(deps: McpDeps): (req: Request) => Promise<Response> {
  const tools = createMcpHandler(
    (server) =>
      registerFocusTools(server, { store: deps.store, now: deps.now ?? (() => new Date()) }),
    { serverInfo: { name: "focus", version: "1.0.0" } },
  );
  return withMcpAuth(
    tools,
    async (_req, bearer) => {
      if (!bearer) return undefined;
      try {
        const claims = await verifyBearer(`Bearer ${bearer}`, deps.auth);
        return {
          token: bearer,
          clientId: String(claims.client_id ?? "claude"),
          scopes: [],
          expiresAt: claims.exp,
          extra: { claims },
        };
      } catch (e) {
        if (e instanceof AuthError && e.status === 403)
          throw new OAuthError(OAuthErrorCode.InsufficientScope, e.message);
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          e instanceof AuthError ? e.message : "invalid token",
        );
      }
    },
    { required: true, resourceMetadataPath: METADATA_PATH, resourceUrl: deps.siteUrl },
  );
}

/** Tells a client which authorization server to send the person to. */
export function metadataHandler(auth: AuthConfig, siteUrl?: string) {
  const issuer = auth.issuer;
  return (req: Request) => {
    if (!issuer)
      return Response.json({ error: "server has no authorization server" }, { status: 500 });
    return protectedResourceHandler({
      authServerUrls: [issuer],
      resourceUrl: siteUrl
        ? `${siteUrl}${MCP_PATH}`
        : new URL(MCP_PATH, new URL(req.url).origin).toString(),
    })(req);
  };
}
