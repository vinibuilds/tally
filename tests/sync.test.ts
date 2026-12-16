import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type FocusDb } from "../src/lib/db";
import {
  addTask,
  moveCategory,
  removeTask,
  saveSettings,
  tick,
  untick,
  updateTask,
} from "../src/lib/repo";
import { ensureSeed, SEED_COMPLETIONS, SEED_TASKS } from "../src/lib/seed";
import { exportData, type SyncTransport, syncOnce } from "../src/lib/sync";
import { DEFAULT_SETTINGS } from "../src/lib/types";
import { verifyBearer } from "../src/server/auth";
import { applySync, handleSyncRequest } from "../src/server/handler";
import { createStandIn, type StandIn } from "./support/standin";

let server: StandIn;
let n = 0;
// Starting PGlite (Postgres in WASM) took over the 10 s default once the machine was busy.
beforeAll(async () => {
  server = await createStandIn();
}, 60_000);
afterAll(() => server.pg.close());

/** A device that talks to the server through the real request handler, bearing a real signed token. */
function device(user: { id: string; token: string }) {
  const db = createDb(`sync-${++n}`);
  const transport: SyncTransport = async (request) => {
    const res = await handleSyncRequest(
      new Request("http://focus.test/api/sync", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}` },
        body: JSON.stringify(request),
      }),
      { store: server.store, auth: server.auth },
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
  };
  return { db, sync: () => syncOnce(db, user.id, transport) };
}

const dump = async (db: FocusDb) => ({
  tasks: (await db.tasks.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
  completions: (await db.completions.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
  settings: await db.settings.toArray(),
});

const rowCount = async (kind: string, userId: string) =>
  Number(
    (
      await server.pg.query<{ n: string }>(
        "select count(*) n from focus.records where kind = $1 and user_id = $2",
        [kind, userId],
      )
    ).rows[0]?.n,
  );

// Intent (FOCU-2 sync): on first sign-in the local data uploads once with no duplicates.
describe("first sign-in upload", () => {
  it("uploads the seeded data once, and a repeat or a second seeded device adds nothing", async () => {
    const user = await server.signUp("owner@example.com");
    const phone = device(user);
    await ensureSeed(phone.db);
    await phone.sync();
    expect(await rowCount("task", user.id)).toBe(SEED_TASKS.length);
    expect(await rowCount("completion", user.id)).toBe(SEED_COMPLETIONS.length);

    await phone.sync();
    const laptop = device(user);
    await ensureSeed(laptop.db);
    await laptop.sync();
    expect(await rowCount("task", user.id)).toBe(3);
    expect(await rowCount("completion", user.id)).toBe(5);
    expect(await rowCount("settings", user.id)).toBe(1);
    expect(await laptop.db.tasks.count()).toBe(3);
    expect(await laptop.db.outbox.count()).toBe(0);
    // What comes back from the server is the same record the phone sent, empty maps included.
    expect((await laptop.db.tasks.toArray()).sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...SEED_TASKS].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await laptop.db.settings.get("main")).toMatchObject({
      categoryAreas: DEFAULT_SETTINGS.categoryAreas,
    });
  });

  it("a second device that seeded later does not undo an edit made on the first", async () => {
    const user = await server.signUp("owner2@example.com");
    const phone = device(user);
    await ensureSeed(phone.db);
    await phone.sync();
    await updateTask("seed-gym", { title: "Gym (legs)" }, phone.db);
    await phone.sync();

    const laptop = device(user);
    await ensureSeed(laptop.db);
    await laptop.sync();
    expect((await laptop.db.tasks.get("seed-gym"))?.title).toBe("Gym (legs)");
  });

  it("repeating an upload whose answer was lost adds no duplicates", async () => {
    const user = await server.signUp("owner3@example.com");
    const phone = device(user);
    await ensureSeed(phone.db);
    const lost: SyncTransport = async (req) => {
      await applySync(server.store, { sub: user.id, role: "authenticated" }, req);
      throw new Error("network dropped after the server saved it");
    };
    await expect(syncOnce(phone.db, user.id, lost)).rejects.toThrow();
    expect(await phone.db.outbox.count()).toBeGreaterThan(0);
    await phone.sync();
    expect(await rowCount("task", user.id)).toBe(3);
    expect(await rowCount("completion", user.id)).toBe(5);
  });
});

// Intent (FOCU-2 sync): "tasks and settings merge last-write-wins per field", also when two devices
// were both used before either signed in and each still holds its own copy of the seed.
describe("two devices both used before signing in", () => {
  async function bothUsedFirst(firstToSignIn: "phone" | "laptop") {
    const user = await server.signUp(`${firstToSignIn}-${++n}@example.com`);
    const phone = device(user);
    const laptop = device(user);
    await ensureSeed(phone.db);
    await ensureSeed(laptop.db);
    // The phone edits first; the laptop's seed copy is older but is uploaded later or earlier.
    await updateTask("seed-gym", { cue: "after coffee", minutes: 45 }, phone.db);
    await saveSettings(DEFAULT_SETTINGS, { peakStart: "08:00" }, phone.db);
    await new Promise((r) => setTimeout(r, 5));
    await updateTask("seed-gym", { importance: 3 }, laptop.db);
    await removeTask("seed-instagram", laptop.db);
    await saveSettings(DEFAULT_SETTINGS, { language: "pt-BR" }, laptop.db);
    const order = firstToSignIn === "phone" ? [phone, laptop, phone] : [laptop, phone, laptop];
    for (const d of order) await d.sync();
    return { phone, laptop };
  }

  for (const first of ["phone", "laptop"] as const) {
    it(`keeps every edit when the ${first} signs in first`, async () => {
      const { phone, laptop } = await bothUsedFirst(first);
      expect(await dump(phone.db)).toEqual(await dump(laptop.db));
      const gym = await phone.db.tasks.get("seed-gym");
      expect(gym).toMatchObject({ cue: "after coffee", minutes: 45, importance: 3 });
      expect((await phone.db.tasks.get("seed-instagram"))?.deletedAt).not.toBeNull();
      expect(await phone.db.settings.get("main")).toMatchObject({
        peakStart: "08:00",
        language: "pt-BR",
      });
    });
  }
});

// Intent (FOCU-2 sync): two devices edit offline and both sync with nothing lost.
describe("two devices edit offline", () => {
  it("merges fields, keeps every completion and new task, and converges", async () => {
    const user = await server.signUp("two@example.com");
    const phone = device(user);
    const laptop = device(user);
    await ensureSeed(phone.db);
    await phone.sync();
    await laptop.sync();

    // Offline on both: the phone renames and re-times Gym, the laptop edits Gym's length and importance.
    await updateTask("seed-gym", { title: "Gym (legs)", time: "07:00" }, phone.db);
    await updateTask("seed-gym", { minutes: 45, importance: 3 }, laptop.db);
    // The same field on both: the later write must win.
    await updateTask("seed-instagram", { cue: "phone cue" }, phone.db);
    await new Promise((r) => setTimeout(r, 5));
    await updateTask("seed-instagram", { cue: "laptop cue" }, laptop.db);
    // New work, ticks and an untick on each side.
    const p = await addTask(draft("Call mum"), phone.db);
    const l = await addTask(draft("Pay rent"), laptop.db);
    await tick("seed-gym", "2026-12-16", phone.db);
    const lt = await tick("seed-instagram", "2026-12-16", laptop.db);
    await untick(lt, laptop.db);
    await removeTask("seed-jiujitsu", phone.db);
    await updateTask("seed-jiujitsu", { minutes: 120 }, laptop.db); // an edit racing the delete
    await saveSettings(DEFAULT_SETTINGS, { peakStart: "08:00" }, phone.db);
    await moveCategory("gym", "work", laptop.db);

    await phone.sync();
    await laptop.sync();
    await phone.sync();

    const [a, b] = [await dump(phone.db), await dump(laptop.db)];
    expect(a).toEqual(b);

    const gym = a.tasks.find((t) => t.id === "seed-gym");
    expect(gym).toMatchObject({ title: "Gym (legs)", time: "07:00", minutes: 45, importance: 3 });
    expect(a.tasks.find((t) => t.id === "seed-instagram")?.cue).toBe("laptop cue");
    expect(a.tasks.map((t) => t.id)).toEqual(expect.arrayContaining([p.id, l.id]));
    expect(a.tasks.find((t) => t.id === "seed-jiujitsu")).toMatchObject({ minutes: 120 });
    expect(a.tasks.find((t) => t.id === "seed-jiujitsu")?.deletedAt).not.toBeNull();
    // Both devices' ticks survive; the laptop's was unticked and stays so.
    const today = a.completions.filter((c) => c.day === "2026-12-16");
    expect(today).toHaveLength(2);
    expect(today.find((c) => c.taskId === "seed-instagram")?.undoneAt).not.toBeNull();
    expect(today.find((c) => c.taskId === "seed-gym")?.undoneAt).toBeNull();
    expect(a.settings[0]?.peakStart).toBe("08:00");
    expect(a.settings[0]?.categoryAreas.gym).toBe("work");

    const stored = await server.pg.query(
      "select count(*) n from focus.records where user_id = $1",
      [user.id],
    );
    expect(Number((stored.rows[0] as { n: string }).n)).toBe(
      a.tasks.length + a.completions.length + 1,
    );
  });

  it("keeps an edit made while a sync request is in flight, even when the answer carries an older value", async () => {
    const user = await server.signUp("flight@example.com");
    const phone = device(user);
    const other = device(user);
    await ensureSeed(phone.db);
    await phone.sync();
    await other.sync();
    await updateTask("seed-gym", { title: "Gym (other)" }, other.db);
    await other.sync();
    const slow: SyncTransport = async (req) => {
      const res = await handleSyncRequest(
        new Request("http://focus.test/api/sync", {
          method: "POST",
          headers: { authorization: `Bearer ${user.token}` },
          body: JSON.stringify(req),
        }),
        { store: server.store, auth: server.auth },
      );
      const answer = await res.json();
      // The user edits after the request left but before the answer is applied.
      await new Promise((r) => setTimeout(r, 5));
      await updateTask("seed-gym", { title: "Gym mid-flight" }, phone.db);
      return answer;
    };
    await syncOnce(phone.db, user.id, slow);
    expect((await phone.db.tasks.get("seed-gym"))?.title).toBe("Gym mid-flight");
    expect(await phone.db.outbox.count()).toBe(1);
    await phone.sync();
    await other.sync();
    expect((await other.db.tasks.get("seed-gym"))?.title).toBe("Gym mid-flight");
  });
});

function draft(title: string) {
  return {
    title,
    category: "other" as const,
    area: "routine" as const,
    weekdays: null,
    day: "2026-12-16",
    time: null,
    deadline: null,
    importance: 2 as const,
    minutes: 30,
    cue: "",
    notes: "",
  };
}

// Intent (FOCU-2 sync): Postgres with RLS and Supabase Auth; single-user sign-in.
describe("who can read and write", () => {
  const call = (
    token: string | null,
    body: unknown = { since: 0, changes: [] },
    auth = server.auth,
  ) =>
    handleSyncRequest(
      new Request("http://focus.test/api/sync", {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: JSON.stringify(body),
      }),
      { store: server.store, auth },
    );

  it("refuses a missing, forged or expired token", async () => {
    const u = await server.signUp("auth@example.com");
    expect((await call(null)).status).toBe(401);
    expect((await call(`${u.token.slice(0, -4)}AAAA`)).status).toBe(401);
    expect((await call(await server.tokenFor(u.id, "auth@example.com", -60))).status).toBe(401);
  });

  it("refuses an account outside the allow list", async () => {
    const u = await server.signUp("stranger@example.com");
    const res = await call(u.token, undefined, {
      ...server.auth,
      allowedEmails: ["me@example.com"],
    });
    expect(res.status).toBe(403);
    await expect(
      verifyBearer(`Bearer ${u.token}`, {
        ...server.auth,
        allowedEmails: ["stranger@example.com"],
      }),
    ).resolves.toMatchObject({ sub: u.id });
  });

  it("never shows one user's rows to another", async () => {
    const a = await server.signUp("a@example.com");
    const b = await server.signUp("b@example.com");
    const alice = device(a);
    await ensureSeed(alice.db);
    await alice.sync();
    const bob = device(b);
    await bob.sync();
    expect(await bob.db.tasks.count()).toBe(0);
  });

  it("blocks a cross-user write at the database even if the handler forgot its filter", async () => {
    const a = await server.signUp("rls-a@example.com");
    const b = await server.signUp("rls-b@example.com");
    await server.store.transaction(async (sql) => {
      await sql.query("set local role authenticated");
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: a.id }),
      ]);
      await sql.query("insert into focus.records (kind, id) values ('task', 'mine')");
    });
    const seen = await server.store.transaction(async (sql) => {
      await sql.query("set local role authenticated");
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: b.id }),
      ]);
      return (await sql.query("select * from focus.records")).rows;
    });
    expect(seen).toEqual([]);
    await expect(
      server.store.transaction(async (sql) => {
        await sql.query("set local role authenticated");
        await sql.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: b.id }),
        ]);
        await sql.query(
          "insert into focus.records (user_id, kind, id) values ($1, 'task', 'theft')",
          [a.id],
        );
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it("refuses every account while no address is allowed", async () => {
    const u = await server.signUp("nobody@example.com");
    expect((await call(u.token, undefined, { ...server.auth, allowedEmails: [] })).status).toBe(
      403,
    );
  });

  it("keeps the same value when two writes tie on time, in either arrival order", async () => {
    const a = await server.signUp("tie-a@example.com");
    const b = await server.signUp("tie-b@example.com");
    const write = (title: string) => ({
      since: 0,
      changes: [{ kind: "task", id: "t", fields: { title }, t: 500 }],
    });
    const title = async (u: { token: string }, order: string[]) => {
      let last: { records: { data: { title: string } }[] } = { records: [] };
      for (const t of order) last = await (await call(u.token, write(t))).json();
      return last.records[0]?.data.title;
    };
    expect(await title(a, ["Alpha", "Beta"])).toBe("Beta");
    expect(await title(b, ["Beta", "Alpha"])).toBe("Beta");
  });

  it("keeps the table out of reach of the public anon role", async () => {
    await expect(
      server.store.transaction(async (sql) => {
        await sql.query("set local role anon");
        await sql.query("select * from focus.records");
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it("rejects malformed bodies", async () => {
    const u = await server.signUp("bad@example.com");
    expect(
      (await call(u.token, { since: 0, changes: [{ kind: "nope", id: "x", fields: {}, t: 1 }] }))
        .status,
    ).toBe(400);
    expect((await call(u.token, { since: "x" })).status).toBe(400);
  });
});

// Intent (FOCU-2 sync): "Export my data" saves everything as JSON.
describe("export", () => {
  it("includes deleted tasks and unticked completions", async () => {
    const db = createDb(`export-${++n}`);
    await ensureSeed(db);
    await removeTask("seed-gym", db);
    const out = await exportData(db, new Date("2026-12-16T12:00:00Z"));
    expect(out).toMatchObject({ app: "focus", version: 1, exportedAt: "2026-12-16T12:00:00.000Z" });
    expect(out.tasks).toHaveLength(3);
    expect(out.tasks.find((t) => t.id === "seed-gym")?.deletedAt).not.toBeNull();
    expect(out.completions).toHaveLength(5);
    expect(out.settings).toHaveLength(1);
  });
});
