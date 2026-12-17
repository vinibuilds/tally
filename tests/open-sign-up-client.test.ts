import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/lib/db";
import { fillTimeZone, requestAccountDeletion, saveSettings } from "../src/lib/repo";
import { ensureSeed } from "../src/lib/seed";
import { type SyncTransport, syncOnce } from "../src/lib/sync";
import { MAX_REQUEST_BYTES } from "../src/lib/sync-core";
import { handleSyncRequest } from "../src/server/handler";
import { createStandIn, type StandIn } from "./support/standin";

// Intent (FOCU-16 part open, review of its client side): a device that moves between accounts never
// carries one account's deletion request to the next, a zone read from a device never beats the one
// the account holds, and a large outbox goes out in requests the server accepts.

let server: StandIn;
let n = 0;
beforeAll(async () => {
  server = await createStandIn();
}, 60_000);
afterAll(() => server.pg.close());

const transportFor =
  (user: { token: string }, sizes: number[] = []): SyncTransport =>
  async (request) => {
    const body = JSON.stringify(request);
    sizes.push(Buffer.byteLength(body));
    const res = await handleSyncRequest(
      new Request("http://focus.test/api/sync", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}` },
        body,
      }),
      { store: server.store, auth: server.auth },
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
  };

const serverSettings = async (userId: string) =>
  (
    await server.pg.query<{ data: Record<string, unknown> }>(
      "select data from focus.records where user_id = $1 and kind = 'settings' and id = 'main'",
      [userId],
    )
  ).rows[0]?.data;

describe("moving between accounts", () => {
  it("does not hand one account's deletion request to the next", async () => {
    const a = await server.signUp("first-account@example.org");
    const b = await server.signUp("second-account@example.org");
    const db = createDb(`client-${++n}`);
    await ensureSeed(db);
    await syncOnce(db, a.id, transportFor(a));
    const stored = await db.settings.get("main");
    if (!stored) throw new Error("no settings");
    await requestAccountDeletion(stored, db);
    await syncOnce(db, a.id, transportFor(a));
    expect((await serverSettings(a.id))?.deletionRequestedAt).toEqual(expect.any(Number));

    await syncOnce(db, b.id, transportFor(b));
    expect((await serverSettings(b.id))?.deletionRequestedAt).toBeUndefined();
    expect((await db.settings.get("main"))?.deletionRequestedAt ?? null).toBeNull();
  });
});

describe("the time zone read from a device", () => {
  it("never replaces a zone the account holds from a hand-set edit", async () => {
    const user = await server.signUp("zone-keeper@example.org");
    const first = createDb(`client-${++n}`);
    await ensureSeed(first);
    await syncOnce(first, user.id, transportFor(user));
    const s = await first.settings.get("main");
    if (!s) throw new Error("no settings");
    await saveSettings(s, { timeZone: "Pacific/Auckland" }, first);
    await syncOnce(first, user.id, transportFor(user));

    const fresh = createDb(`client-${++n}`);
    await ensureSeed(fresh);
    await fillTimeZone("Europe/Berlin", fresh);
    await syncOnce(fresh, user.id, transportFor(user));
    expect((await fresh.settings.get("main"))?.timeZone).toBe("Pacific/Auckland");
    expect((await serverSettings(user.id))?.timeZone).toBe("Pacific/Auckland");
  });

  it("is stored when the account has none", async () => {
    const user = await server.signUp("zone-new@example.org");
    const db = createDb(`client-${++n}`);
    await ensureSeed(db);
    await fillTimeZone("Europe/Berlin", db);
    await syncOnce(db, user.id, transportFor(user));
    expect((await serverSettings(user.id))?.timeZone).toBe("Europe/Berlin");
  });
});

describe("a large outbox", () => {
  it("goes out in requests under the server's byte limit, all of it arriving", async () => {
    const user = await server.signUp("long-notes@example.org");
    const db = createDb(`client-${++n}`);
    await db.meta.put({ key: "syncUser", value: user.id });
    for (let i = 0; i < 4; i++)
      await db.outbox.add({
        kind: "task",
        id: `long-${i}`,
        fields: { title: `Task ${i}`, notes: "x".repeat(400_000) },
        t: 1000 + i,
      });
    const sizes: number[] = [];
    await syncOnce(db, user.id, transportFor(user, sizes));
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_REQUEST_BYTES);
    const { rows } = await server.pg.query<{ id: string }>(
      "select id from focus.records where user_id = $1 and kind = 'task' order by id",
      [user.id],
    );
    expect(rows.map((r) => r.id)).toEqual(["long-0", "long-1", "long-2", "long-3"]);
    expect(await db.outbox.count()).toBe(0);
  });
});
