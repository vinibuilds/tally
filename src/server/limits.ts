import { MAX_REQUEST_BYTES } from "../lib/sync-core";
import type { Sql } from "./handler";

export { MAX_REQUEST_BYTES };

/** Per person. Supabase Auth keeps its own sign-in and sign-up rate limits on top of these. */
export const MAX_RECORDS = 20_000;
export const MAX_SYNCS_PER_MINUTE = 60;

/** Carries a message written for the person, who sees it as is. */
export class LimitError extends Error {
  constructor(
    readonly status: 413 | 429,
    message: string,
  ) {
    super(message);
  }
}

export const TOO_BIG = "That request is too big (over 1 MB). Tally sends changes in smaller parts.";
export const TOO_MANY = "Too many syncs this minute. Wait a moment, then try again.";
export const FULL = `Your account holds the most Tally can keep (${MAX_RECORDS.toLocaleString("en")} items). New items stay on this device, and Export my data keeps a copy.`;

/** Counts the last 60 seconds of this person's syncs. Older rows are cleared on their next sync, after 2 minutes. */
export async function takeSyncSlot(sql: Sql): Promise<void> {
  await sql.query("delete from focus.sync_hits where at < now() - interval '2 minutes'");
  const { rows } = await sql.query(
    "select count(*)::int as n from focus.sync_hits where at > now() - interval '1 minute'",
  );
  if (Number(rows[0]?.n) >= MAX_SYNCS_PER_MINUTE) throw new LimitError(429, TOO_MANY);
  await sql.query("insert into focus.sync_hits default values");
}

/** The production Sql is a pooled client reused across requests, so the mark is cleared when a person's transaction starts. */
const grew = new WeakSet<Sql>();
/** Marks that this transaction added a row, so the cap is checked once, at its end. */
export const noteNewRow = (sql: Sql) => void grew.add(sql);
export const forgetNewRows = (sql: Sql) => void grew.delete(sql);

/** Called at the end of a request; one that only changed existing rows is never refused. */
export async function assertRoomIfGrew(sql: Sql): Promise<void> {
  if (grew.has(sql)) await assertRoom(sql);
}

async function assertRoom(sql: Sql): Promise<void> {
  const { rows } = await sql.query("select count(*)::int as n from focus.records");
  if (Number(rows[0]?.n) > MAX_RECORDS) throw new LimitError(413, FULL);
}
