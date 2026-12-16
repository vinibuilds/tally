import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { SignJWT } from "jose";
import type { AuthConfig } from "../../src/server/auth";
import type { Store } from "../../src/server/handler";

export const JWT_SECRET = "stand-in-secret-at-least-32-characters-long";

/** What Supabase provides around our table: auth.users, auth.uid() and the authenticated role. */
const SUPABASE_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`;

export interface StandIn {
  pg: PGlite;
  store: Store;
  auth: AuthConfig;
  signUp(email: string): Promise<{ id: string; token: string }>;
  tokenFor(id: string, email: string, ttlSeconds?: number): Promise<string>;
}

/** A real Postgres (PGlite) holding the real migration, so row-level security is the real policy. */
export async function createStandIn(): Promise<StandIn> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_SHIM);
  await pg.exec(readFileSync("supabase/migrations/0001_focus_sync.sql", "utf8"));
  // Every account signed up through the stand-in is on the allow list, like the owner's address in production.
  const allowedEmails: string[] = [];
  const store: Store = { transaction: (fn) => pg.transaction((tx) => fn(tx)) };
  const tokenFor = (id: string, email: string, ttlSeconds = 3600) =>
    new SignJWT({ role: "authenticated", email })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setAudience("authenticated")
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
      .sign(new TextEncoder().encode(JWT_SECRET));
  return {
    pg,
    store,
    auth: { jwtSecret: JWT_SECRET, allowedEmails },
    tokenFor,
    async signUp(email) {
      const id = crypto.randomUUID();
      await pg.query("insert into auth.users (id) values ($1)", [id]);
      allowedEmails.push(email.toLowerCase());
      return { id, token: await tokenFor(id, email) };
    },
  };
}
