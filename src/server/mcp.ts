import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createMcpHandler, protectedResourceHandler, withMcpAuth } from "mcp-handler";
import { type AuthConfig, AuthError, verifyBearer } from "./auth";
import type { Store } from "./handler";
import { MAX_REQUEST_BYTES, TOO_BIG } from "./limits";
import { type PictureReader, registerFocusTools } from "./mcp-tools";

export const MCP_PATH = "/api/mcp";
export const METADATA_PATH = "/.well-known/oauth-protected-resource";

export interface McpDeps {
  store: Store;
  auth: AuthConfig;
  /** Public address of this site, when the request cannot say it (a proxy that hides the host). */
  siteUrl?: string;
  readPicture?: PictureReader;
  now?: () => Date;
}

/**
 * The MCP endpoint. Supabase Auth is the OAuth 2.1 authorization server: it issues the token, and this
 * side only checks it with the same rules as the sync API (signature, issuer). Any signed-in account may
 * connect; row-level security limits each one to its own rows.
 */
export function mcpHandler(deps: McpDeps): (req: Request) => Promise<Response> {
  const tools = createMcpHandler(
    (server) =>
      registerFocusTools(server, {
        store: deps.store,
        readPicture: deps.readPicture,
        now: deps.now ?? (() => new Date()),
      }),
    { serverInfo: { name: "tally", version: "1.0.0" } },
  );
  const authed = withMcpAuth(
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
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          e instanceof AuthError ? e.message : "invalid token",
        );
      }
    },
    { required: true, resourceMetadataPath: METADATA_PATH, resourceUrl: deps.siteUrl },
  );
  return async (req) =>
    Number(req.headers.get("content-length")) > MAX_REQUEST_BYTES
      ? Response.json({ error: TOO_BIG }, { status: 413 })
      : authed(req);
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

/**
 * Reads a picture through Supabase Storage with the person's own token, so the bucket's rules (their
 * own folder only) decide what Claude can see, not this server. Null without a storage address.
 */
export function storageReader(
  supabaseUrl: string | undefined,
  anonKey?: string,
): PictureReader | undefined {
  if (!supabaseUrl) return undefined;
  const base = supabaseUrl.replace(/\/$/, "");
  return async ({ userId, pictureId, token }) => {
    const res = await fetch(
      `${base}/storage/v1/object/authenticated/pictures/${userId}/${pictureId}.webp`,
      {
        headers: { authorization: `Bearer ${token}`, ...(anonKey ? { apikey: anonKey } : {}) },
      },
    );
    if (!res.ok) return null;
    return {
      data: Buffer.from(await res.arrayBuffer()).toString("base64"),
      mimeType: res.headers.get("content-type")?.split(";")[0] || "image/webp",
    };
  };
}
