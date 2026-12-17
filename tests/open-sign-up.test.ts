import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayKey, wallClockIn } from "../src/lib/day";
import type { SyncRequest } from "../src/lib/sync-core";
import {
  deleteAccountsHandler,
  dueAccounts,
  GRACE_DAYS,
  removePictures,
} from "../src/server/accounts";
import { handleSyncRequest } from "../src/server/handler";
import { FULL, MAX_RECORDS, MAX_SYNCS_PER_MINUTE, TOO_BIG, TOO_MANY } from "../src/server/limits";
import { mcpHandler } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";
import { createStandIn, type StandIn } from "./support/standin";

// Intent (FOCU-16 part open): anyone may make an account. Row-level security keeps two strangers apart
// through both endpoints, each person's use is bounded with plain-word errors, and the day Claude sees
// follows the person's own time zone.

let server: StandIn;
let http: Server;
let mcpUrl: string;
let clockNow = new Date(Date.UTC(2026, 11, 16, 22, 30));

beforeAll(async () => {
  server = await createStandIn();
  http = createServer(
    webToNode(mcpHandler({ store: server.store, auth: server.auth, now: () => clockNow })),
  );
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  mcpUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/mcp`;
}, 60_000);

afterAll(async () => {
  http.close();
  await server.pg.close();
});

const sync = (token: string, body: SyncRequest | string, extra: Record<string, string> = {}) =>
  handleSyncRequest(
    new Request("http://focus.test/api/sync", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, ...extra },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { store: server.store, auth: server.auth },
  );

async function mcp(token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(mcpUrl), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    const text = res.content[0]?.text ?? "";
    return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
  };
}

const stored = async (userId: string, kind: string, id: string) =>
  (
    await server.pg.query<{ data: Record<string, unknown> }>(
      "select data from focus.records where user_id = $1 and kind = $2 and id = $3",
      [userId, kind, id],
    )
  ).rows[0]?.data;

const taskChange = (id: string, title: string, t = 1000): SyncRequest => ({
  since: 0,
  changes: [
    { kind: "task", id, fields: { title, weekdays: [0, 1, 2, 3, 4, 5, 6], deletedAt: null }, t },
  ],
});

describe("two strangers on /api/sync", () => {
  it("neither reads, changes or undoes the other's rows", async () => {
    const a = await server.signUp("never-listed-a@example.org");
    const b = await server.signUp("never-listed-b@example.org");
    const writes = await sync(a.token, {
      since: 0,
      changes: [
        { kind: "task", id: "shared-id", fields: { title: "A's task", deletedAt: null }, t: 1000 },
        { kind: "completion", id: "c1", fields: { taskId: "shared-id", undoneAt: null }, t: 1000 },
        { kind: "claude", id: "l1", fields: { op: "add", undoneAt: null }, t: 1000 },
      ],
    });
    expect(writes.status).toBe(200);

    const read = await (await sync(b.token, { since: 0, changes: [] })).json();
    expect(read.records).toEqual([]);

    const attack = await sync(b.token, {
      since: 0,
      changes: [
        {
          kind: "task",
          id: "shared-id",
          fields: { title: "B's takeover", deletedAt: 5000 },
          t: 9000,
        },
        { kind: "completion", id: "c1", fields: { undoneAt: 9000 }, t: 9000 },
        { kind: "claude", id: "l1", fields: { undoneAt: 9000 }, t: 9000 },
      ],
    });
    expect(attack.status).toBe(200);

    expect(await stored(a.id, "task", "shared-id")).toMatchObject({
      title: "A's task",
      deletedAt: null,
    });
    expect(await stored(a.id, "completion", "c1")).toMatchObject({ undoneAt: null });
    expect(await stored(a.id, "claude", "l1")).toMatchObject({ undoneAt: null });
    expect(await stored(b.id, "task", "shared-id")).toMatchObject({ title: "B's takeover" });
    const again = await (await sync(a.token, { since: 0, changes: [] })).json();
    expect(again.records).toHaveLength(3);
  });
});

describe("two strangers on /api/mcp", () => {
  it("neither reads, changes or undoes the other's rows", async () => {
    const a = await server.signUp("mcp-a@example.org");
    const b = await server.signUp("mcp-b@example.org");
    const asA = await mcp(a.token);
    const asB = await mcp(b.token);
    const added = (await asA("add_task", { title: "A's secret plan" })).json.task ?? {};
    const id = String(added.id ?? (await asA("list_tasks")).json.tasks[0].id);
    expect((await asA("get_task", { id })).isError).toBe(false);

    expect((await asB("list_tasks")).json.tasks).toEqual([]);
    expect((await asB("get_task", { id })).isError).toBe(true);
    expect((await asB("update_task", { id, title: "B's takeover" })).isError).toBe(true);
    expect((await asB("complete_task", { id })).isError).toBe(true);

    expect((await asA("get_task", { id })).json.title).toBe("A's secret plan");
    expect(
      (
        await server.pg.query(
          "select 1 from focus.records where user_id = $1 and kind = 'completion'",
          [a.id],
        )
      ).rows,
    ).toEqual([]);
  });
});

describe("limits", () => {
  it("refuses a request over 1 MB in plain words, by header and by body", async () => {
    const u = await server.signUp("big@example.org");
    const huge = JSON.stringify(taskChange("t", "x".repeat(1_000_001)));
    const byBody = await sync(u.token, huge);
    expect(byBody.status).toBe(413);
    expect(await byBody.json()).toEqual({ error: TOO_BIG });
    const byHeader = await sync(u.token, "{}", { "content-length": "1000001" });
    expect(byHeader.status).toBe(413);
  });

  it("refuses the 61st sync in a minute and leaves another person alone", async () => {
    const u = await server.signUp("busy@example.org");
    const other = await server.signUp("calm@example.org");
    for (let i = 0; i < MAX_SYNCS_PER_MINUTE; i++)
      expect((await sync(u.token, { since: 0, changes: [] })).status).toBe(200);
    const refused = await sync(u.token, { since: 0, changes: [] });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: TOO_MANY });
    expect((await sync(other.token, { since: 0, changes: [] })).status).toBe(200);
  }, 60_000);

  it("refuses new records past 20,000 a person but still lets existing ones change", async () => {
    const u = await server.signUp("hoarder@example.org");
    await sync(u.token, taskChange("keep", "kept"));
    await server.pg.query(
      `insert into focus.records (user_id, kind, id)
       select $1, 'completion', 'bulk-' || g from generate_series(1, $2) g`,
      [u.id, MAX_RECORDS - 1],
    );
    const refused = await sync(u.token, taskChange("one-too-many", "x"));
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({ error: FULL });
    expect(await stored(u.id, "task", "one-too-many")).toBeUndefined();
    const edit = await sync(u.token, taskChange("keep", "edited", 2000));
    expect(edit.status).toBe(200);
    expect(await stored(u.id, "task", "keep")).toMatchObject({ title: "edited" });
  }, 60_000);
});

describe("a day in the person's own zone", () => {
  // 22:30 UTC on 16 Dec is 23:30 in Berlin but already 11:30 on the 17th in Auckland.
  const todayFor = async (zone: string | undefined) => {
    const u = await server.signUp(`zone-${zone ?? "none"}@example.org`);
    if (zone)
      await sync(u.token, {
        since: 0,
        changes: [{ kind: "settings", id: "main", fields: { timeZone: zone }, t: 1000 }],
      });
    return (await (await mcp(u.token))("list_today")).json.day;
  };

  it("gives Claude each person's own today", async () => {
    clockNow = new Date(Date.UTC(2026, 11, 16, 22, 30));
    expect(await todayFor("Europe/Berlin")).toBe("2026-12-16");
    expect(await todayFor("Pacific/Auckland")).toBe("2026-12-17");
    expect(await todayFor(undefined)).toBe("2026-12-16");
  });

  it("keeps the 4 AM day start in that zone", () => {
    const at = new Date(Date.UTC(2026, 11, 16, 2, 30));
    expect(dayKey(wallClockIn(at, "Europe/Berlin"), "04:00")).toBe("2026-12-15");
    expect(dayKey(wallClockIn(at, "America/Sao_Paulo"), "04:00")).toBe("2026-12-15");
    expect(dayKey(wallClockIn(at, "Asia/Tokyo"), "04:00")).toBe("2026-12-16");
    expect(dayKey(wallClockIn(at, "not/a-zone"), "04:00")).toBe("2026-12-15");
  });
});

describe("deleting an account", () => {
  const DAY = 86_400_000;
  const T0 = Date.UTC(2026, 11, 1);
  const request = async (token: string, at: number | null) =>
    sync(token, {
      since: 0,
      changes: [
        { kind: "settings", id: "main", fields: { deletionRequestedAt: at }, t: Date.now() },
      ],
    });
  const forget = (...ids: string[]) =>
    server.pg.query("delete from auth.users where id = any($1)", [ids]);

  it("is due 7 days after the request, and Undo cancels it", async () => {
    const gone = await server.signUp("leaving@example.org");
    const stays = await server.signUp("changed-mind@example.org");
    const fresh = await server.signUp("just-asked@example.org");
    await request(gone.token, T0);
    await request(stays.token, T0);
    await request(stays.token, null);
    await request(fresh.token, T0 + 3 * DAY);
    const due = await dueAccounts(server.store, T0 + GRACE_DAYS * DAY);
    expect(due).toContain(gone.id);
    expect(due).not.toContain(stays.id);
    expect(due).not.toContain(fresh.id);
    // Cascades from auth.users, so no later test finds these accounts still due.
    await forget(gone.id, stays.id, fresh.id);
  });

  /** Supabase Storage and its admin API, recording each call with its body. */
  function stand(userId: string, listing: Record<string, { name: string; id: string | null }[]>) {
    const calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
    const f: typeof fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ method: String(init?.method), path, body });
      if (path === "/storage/v1/object/list/pictures") {
        const key = String(body.prefix);
        const items = listing[key] ?? [];
        listing[key] = [];
        return Response.json(items);
      }
      if (path.startsWith("/auth/v1/admin/users/")) {
        await server.pg.query("delete from auth.users where id = $1", [userId]);
        return Response.json({});
      }
      return Response.json([]);
    };
    return { f, calls };
  }
  const cron = (f: typeof fetch) =>
    deleteAccountsHandler({
      store: server.store,
      admin: { supabaseUrl: "https://x.supabase.co", serviceKey: "svc", fetch: f },
      secret: "cron-secret",
      now: () => T0 + 8 * DAY,
    })(
      new Request("http://x/api/delete-accounts", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
  const rows = async (id: string) =>
    (await server.pg.query("select 1 from focus.records where user_id = $1", [id])).rows;

  it("removes the person's pictures first, then the account, and refuses a caller without the secret", async () => {
    const u = await server.signUp("goodbye@example.org");
    await request(u.token, T0);
    const { f, calls } = stand(u.id, { [`${u.id}/`]: [{ name: "p1.webp", id: "obj-1" }] });
    const handler = deleteAccountsHandler({
      store: server.store,
      admin: { supabaseUrl: "https://x.supabase.co", serviceKey: "svc", fetch: f },
      secret: "cron-secret",
      now: () => T0 + 8 * DAY,
    });
    expect((await handler(new Request("http://x/api/delete-accounts"))).status).toBe(401);
    expect(calls).toEqual([]);

    const res = await cron(f);
    expect(await res.json()).toEqual({ due: 1, deleted: 1, failed: 0 });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /storage/v1/object/list/pictures",
      "DELETE /storage/v1/object/pictures",
      "POST /storage/v1/object/list/pictures",
      `DELETE /auth/v1/admin/users/${u.id}`,
    ]);
    expect(calls[0]?.body).toMatchObject({ prefix: `${u.id}/` });
    expect(calls[1]?.body).toEqual({ prefixes: [`${u.id}/p1.webp`] });
    expect(await rows(u.id)).toEqual([]);
  });

  it("keeps the account, and says so, when Storage refuses", async () => {
    const u = await server.signUp("kept@example.org");
    await request(u.token, T0);
    const calls: string[] = [];
    const failing: typeof fetch = async (input, init) => {
      calls.push(`${init?.method} ${new URL(String(input)).pathname}`);
      return new Response("no", { status: 500 });
    };
    expect(await (await cron(failing)).json()).toEqual({ due: 1, deleted: 0, failed: 1 });
    expect(calls.some((c) => c.includes("/admin/users/"))).toBe(false);
    expect(await rows(u.id)).not.toEqual([]);
    await forget(u.id);
  });

  it("removes objects nested in the person's folder and finishes", async () => {
    const id = crypto.randomUUID();
    const { f, calls } = stand(id, {
      [`${id}/`]: [{ name: "a", id: null }],
      [`${id}/a/`]: [{ name: "deep.webp", id: "obj-2" }],
    });
    const removed = await removePictures(
      { supabaseUrl: "https://x.supabase.co", serviceKey: "k", fetch: f },
      id,
    );
    expect(removed).toBe(1);
    expect(calls.find((c) => c.method === "DELETE")?.body).toEqual({
      prefixes: [`${id}/a/deep.webp`],
    });
  });

  it("gives up on an entry it cannot remove instead of looping", async () => {
    const id = crypto.randomUUID();
    const stuck: typeof fetch = async (input) =>
      new URL(String(input)).pathname.endsWith("/list/pictures")
        ? Response.json([{ name: "ghost", id: null }])
        : Response.json([]);
    await expect(
      removePictures({ supabaseUrl: "https://x.supabase.co", serviceKey: "k", fetch: stuck }, id),
    ).rejects.toThrow(/nested too deep|could not be removed/);
  });
});

describe("/api/mcp size", () => {
  it("answers 413 for a body over 1 MB", async () => {
    const u = await server.signUp("big-mcp@example.org");
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${u.token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: "x".repeat(1_000_001),
    });
    expect(res.status).toBe(413);
  });
});
