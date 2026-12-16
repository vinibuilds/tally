import "fake-indexeddb/auto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb } from "../src/lib/db";
import { clearNote, redoClaude, removeTask, undoClaude, untick, updateTask } from "../src/lib/repo";
import { ensureSeed } from "../src/lib/seed";
import { type SyncTransport, syncOnce } from "../src/lib/sync";
import { applySync, handleSyncRequest } from "../src/server/handler";
import { mcpHandler } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";
import { createStandIn, type StandIn } from "./support/standin";

// Intent (FOCU-16 part claude): everything Claude writes through MCP is stamped with its batch, shows on
// Today as one line, and Undo reverses it with the app's own rules, synced. One person never sees or
// changes another's batch or note.

const DAY = "2026-12-16";
/** The app's own clock, pinned and moved forward by hand so its writes always come after Claude's. */
const APP_AT = new Date(2026, 11, 16, 13, 0);
let appMinutes = 0;
const appLater = () => vi.setSystemTime(new Date(APP_AT.getTime() + ++appMinutes * 60_000));

let calls = 0;
const clock = () => new Date(new Date(2026, 11, 16, 12, 40).getTime() + calls++ * 1000);

let standIn: StandIn;
let http: Server;
let url: string;
let n = 0;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  appLater();
  standIn = await createStandIn();
  http = createServer(
    webToNode(mcpHandler({ store: standIn.store, auth: standIn.auth, now: clock })),
  );
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/mcp`;
}, 60_000);

afterEach(() => appLater());
afterAll(async () => {
  http.close();
  vi.useRealTimers();
  await standIn.pg.close();
});

async function connect(token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args }).catch((e: Error) => ({
    isError: true,
    content: [{ text: e.message }],
  }))) as { isError?: boolean; content: { text: string }[] };
  const text = res.content[0]?.text ?? "";
  return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
}

function device(user: { id: string; token: string }) {
  const db = createDb(`claude-${++n}`);
  const transport: SyncTransport = async (request) => {
    const res = await handleSyncRequest(
      new Request("http://focus.test/api/sync", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}` },
        body: JSON.stringify(request),
      }),
      { store: standIn.store, auth: standIn.auth },
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
  };
  return { db, sync: () => syncOnce(db, user.id, transport) };
}

async function ownerWithSeed(email: string) {
  const user = await standIn.signUp(email);
  const phone = device(user);
  await ensureSeed(phone.db);
  await phone.sync();
  return { user, phone, claude: await connect(user.token) };
}

describe("undoing a batch of Claude's changes", () => {
  it("soft-deletes what it added, unticks what it ticked and restores what it changed, then syncs", async () => {
    const { user, phone, claude } = await ownerWithSeed("undo@example.com");
    try {
      await call(claude, "add_task", { title: "Book dentist" });
      await call(claude, "add_task", { title: "Renew passport" });
      await call(claude, "complete_task", { id: "seed-gym" });
      await call(claude, "update_task", { id: "seed-gym", title: "Gym (Claude's name)" });
      await phone.sync();

      const added = (await phone.db.tasks.toArray()).filter((t) => t.source === "claude");
      expect(added.map((t) => t.title).sort()).toEqual(["Book dentist", "Renew passport"]);
      expect(added.every((t) => t.batch)).toBe(true);
      const ticked = (await phone.db.completions.toArray()).find(
        (c) => c.taskId === "seed-gym" && c.day === DAY,
      );
      expect(ticked).toMatchObject({ source: "claude", undoneAt: null });
      expect(ticked?.batch).toBeTruthy();
      expect((await phone.db.claudeLog.toArray()).filter((r) => r.op !== "use")).toHaveLength(4);

      appLater();
      const reversed = await undoClaude(DAY, phone.db);
      expect(reversed).toHaveLength(4);
      expect((await phone.db.tasks.get("seed-gym"))?.title).toBe("Gym");
      expect((await phone.db.completions.get(ticked?.id ?? ""))?.undoneAt).not.toBeNull();
      for (const t of added) expect((await phone.db.tasks.get(t.id))?.deletedAt).not.toBeNull();

      await phone.sync();
      const laptop = device(user);
      await laptop.sync();
      expect((await laptop.db.tasks.get("seed-gym"))?.title).toBe("Gym");
      expect((await laptop.db.completions.get(ticked?.id ?? ""))?.undoneAt).not.toBeNull();
      expect(
        (await laptop.db.tasks.toArray()).filter((t) => t.source === "claude" && !t.deletedAt),
      ).toEqual([]);
      expect(
        (await laptop.db.claudeLog.toArray()).filter((r) => r.op !== "use" && r.undoneAt === null),
      ).toEqual([]);

      // A second press finds nothing left to reverse.
      expect(await undoClaude(DAY, phone.db)).toEqual([]);
    } finally {
      await claude.close();
    }
  });

  it("leaves a field alone that the person edited after Claude changed it", async () => {
    const { phone, claude } = await ownerWithSeed("undo-edit@example.com");
    try {
      await call(claude, "update_task", {
        id: "seed-gym",
        title: "Gym (Claude)",
        importance: "high",
      });
      await phone.sync();
      appLater();
      await updateTask("seed-gym", { title: "Gym (mine)" }, phone.db);
      appLater();
      await undoClaude(DAY, phone.db);
      const gym = await phone.db.tasks.get("seed-gym");
      expect(gym?.title).toBe("Gym (mine)");
      expect(gym?.importance).toBe(2);
    } finally {
      await claude.close();
    }
  });

  it("moves a one-off planned for later back to its day when its tick is undone", async () => {
    const { phone, claude } = await ownerWithSeed("undo-later@example.com");
    try {
      const later = (await call(claude, "add_task", { title: "Later", day: "2026-12-20" })).json
        .added;
      await call(claude, "complete_task", { id: later.id });
      await phone.sync();
      expect((await phone.db.tasks.get(later.id))?.day).toBe(DAY);
      appLater();
      await undoClaude(DAY, phone.db);
      const task = await phone.db.tasks.get(later.id);
      expect(task?.day).toBe("2026-12-20");
      expect(task?.deletedAt).not.toBeNull();
    } finally {
      await claude.close();
    }
  });
});

describe("taking back an Undo", () => {
  // Intent (captain, FOCU-23 review): Undo on Claude's line can itself be undone from a toast.
  it("puts back added tasks, ticks and changes, keeps a later edit, and syncs", async () => {
    const { user, phone, claude } = await ownerWithSeed("redo@example.com");
    try {
      await call(claude, "add_task", { title: "Book dentist" });
      await call(claude, "complete_task", { id: "seed-gym" });
      await call(claude, "update_task", {
        id: "seed-instagram",
        title: "Insta (Claude)",
        importance: "high",
      });
      await phone.sync();
      appLater();
      const ids = await undoClaude(DAY, phone.db);
      expect(ids).toHaveLength(3);
      // The person edits the title between the Undo and taking it back.
      appLater();
      await updateTask("seed-instagram", { title: "Insta (mine)" }, phone.db);
      appLater();
      await redoClaude(ids, phone.db);
      await phone.sync();

      const laptop = device(user);
      await laptop.sync();
      for (const db of [phone.db, laptop.db]) {
        const added = (await db.tasks.toArray()).find((t) => t.title === "Book dentist");
        expect(added?.deletedAt).toBeNull();
        const gym = (await db.completions.toArray()).find(
          (c) => c.taskId === "seed-gym" && c.day === DAY,
        );
        expect(gym?.undoneAt).toBeNull();
        const insta = await db.tasks.get("seed-instagram");
        expect(insta).toMatchObject({ title: "Insta (mine)", importance: 3 });
        expect(
          (await db.claudeLog.toArray()).filter((r) => r.op !== "use" && r.undoneAt !== null),
        ).toEqual([]);
      }
      // Taking it back twice changes nothing more.
      await redoClaude(ids, phone.db);
      expect(await undoClaude(DAY, phone.db)).toHaveLength(3);
    } finally {
      await claude.close();
    }
  });
});

describe("taking back an Undo after the person removed things by hand", () => {
  it("leaves a task they deleted and a tick they unticked removed", async () => {
    const { phone, claude } = await ownerWithSeed("redo-hand@example.com");
    try {
      const added = (await call(claude, "add_task", { title: "Book dentist" })).json.added;
      await call(claude, "add_task", { title: "Renew passport" });
      await call(claude, "complete_task", { id: "seed-gym" });
      await phone.sync();
      appLater();
      await removeTask(added.id, phone.db);
      const gym = (await phone.db.completions.toArray()).find(
        (c) => c.taskId === "seed-gym" && c.day === DAY,
      );
      await untick(gym?.id ?? "", phone.db);
      appLater();
      const ids = await undoClaude(DAY, phone.db);
      // Only the task still standing was removed by the Undo.
      expect(ids).toHaveLength(1);
      appLater();
      await redoClaude(ids, phone.db);
      const titles = (await phone.db.tasks.toArray())
        .filter((t) => t.source === "claude" && t.deletedAt === null)
        .map((t) => t.title);
      expect(titles).toEqual(["Renew passport"]);
      expect((await phone.db.completions.get(gym?.id ?? ""))?.undoneAt).not.toBeNull();
    } finally {
      await claude.close();
    }
  });
});

describe("taking back an Undo after the person reverted one field of a change", () => {
  it("re-applies only the field Undo restored", async () => {
    const { phone, claude } = await ownerWithSeed("redo-field@example.com");
    try {
      await call(claude, "update_task", {
        id: "seed-gym",
        title: "Gym (Claude)",
        deadline: "2026-12-30",
      });
      await phone.sync();
      appLater();
      // The person removes the deadline Claude set before pressing Undo.
      await updateTask("seed-gym", { deadline: null }, phone.db);
      appLater();
      const undone = await undoClaude(DAY, phone.db);
      expect(undone).toEqual([{ id: expect.any(String), fields: ["title"] }]);
      expect(await phone.db.tasks.get("seed-gym")).toMatchObject({ title: "Gym", deadline: null });
      appLater();
      await redoClaude(undone, phone.db);
      expect(await phone.db.tasks.get("seed-gym")).toMatchObject({
        title: "Gym (Claude)",
        deadline: null,
      });
    } finally {
      await claude.close();
    }
  });
});

describe("the day note", () => {
  it("round trips through Claude and the app, and the person can clear it", async () => {
    const { user, phone, claude } = await ownerWithSeed("note@example.com");
    try {
      const text = "x".repeat(140);
      expect((await call(claude, "write_day_note", { text })).json.noted).toEqual({
        day: DAY,
        text,
      });
      expect((await call(claude, "get_day_note")).json.note).toMatchObject({
        text,
        by: "Claude",
      });
      expect((await call(claude, "write_day_note", { text: "x".repeat(141) })).isError).toBe(true);
      expect((await call(claude, "write_day_note", { text: "" })).isError).toBe(true);
      expect((await call(claude, "write_day_note", { text: "hi", day: "soon" })).isError).toBe(
        true,
      );

      await phone.sync();
      expect(await phone.db.notes.get(DAY)).toMatchObject({ text, by: "claude" });

      appLater();
      await clearNote(DAY, phone.db);
      await phone.sync();
      expect((await call(claude, "get_day_note")).json).toEqual({ day: DAY, note: null });
      const laptop = device(user);
      await laptop.sync();
      expect((await laptop.db.notes.get(DAY))?.text).toBe("");
    } finally {
      await claude.close();
    }
  });

  it("writes for another day when asked and replaces that day's note", async () => {
    const { claude } = await ownerWithSeed("note-day@example.com");
    try {
      await call(claude, "write_day_note", { text: "first", day: "2026-12-17" });
      await call(claude, "write_day_note", { text: "second", day: "2026-12-17" });
      expect((await call(claude, "get_day_note", { day: "2026-12-17" })).json.note.text).toBe(
        "second",
      );
      expect((await call(claude, "get_day_note")).json.note).toBeNull();
    } finally {
      await claude.close();
    }
  });
});

describe("another account", () => {
  it("cannot read the first person's note or batch, and a write to their ids lands in its own rows", async () => {
    const first = await ownerWithSeed("first@example.com");
    const second = await standIn.signUp("second@example.com");
    const stranger = await connect(second.token);
    try {
      await call(first.claude, "write_day_note", { text: "private plan" });
      await call(first.claude, "add_task", { title: "First's task" });
      await first.phone.sync();
      const log = (await first.phone.db.claudeLog.toArray()).find((r) => r.op === "add");
      const taskId = log?.taskId ?? "";
      expect(log).toBeDefined();

      expect((await call(stranger, "get_day_note")).json.note).toBeNull();
      expect((await call(stranger, "list_tasks", { status: "all" })).json.total).toBe(0);

      // The stranger's device never receives the first person's rows, so there is nothing to undo.
      const theirs = device(second);
      await theirs.sync();
      expect((await theirs.db.claudeLog.toArray()).filter((r) => r.op !== "use")).toEqual([]);
      expect(await undoClaude(DAY, theirs.db)).toEqual([]);

      // Forging the first person's log and task ids only creates rows under the stranger's own account.
      await applySync(
        standIn.store,
        { sub: second.id, role: "authenticated" },
        {
          since: 0,
          changes: [
            { kind: "claude", id: log?.id ?? "", fields: { undoneAt: 9_999_999_999_999 }, t: 9e12 },
            { kind: "task", id: taskId, fields: { deletedAt: 9_999_999_999_999 }, t: 9e12 },
          ],
        },
      );
      const rows = await standIn.pg.query<{ user_id: string; id: string }>(
        "select user_id, id from focus.records where id = any($1)",
        [[log?.id, taskId]],
      );
      expect(rows.rows.filter((r) => r.user_id === first.user.id)).toHaveLength(2);
      expect(
        rows.rows
          .filter((r) => r.user_id === second.id)
          .map((r) => r.id)
          .sort(),
      ).toEqual([log?.id, taskId].sort());
      appLater();
      await first.phone.sync();
      expect((await first.phone.db.tasks.get(taskId))?.deletedAt).toBeNull();
      expect((await first.phone.db.claudeLog.get(log?.id ?? ""))?.undoneAt).toBeNull();
      expect(await undoClaude(DAY, first.phone.db)).toHaveLength(1);
    } finally {
      await first.claude.close();
      await stranger.close();
    }
  });
});

describe("the reason Claude is given", () => {
  it("is the line Today shows, in the person's language", async () => {
    const { phone, claude } = await ownerWithSeed("reason@example.com");
    try {
      const { saveSettings } = await import("../src/lib/repo");
      await saveSettings(
        (await phone.db.settings.get("main")) ?? ({} as never),
        { language: "pt-BR" },
        phone.db,
      );
      await phone.sync();
      expect((await call(claude, "what_next")).json.next.reason).toBe(
        "Ficou de fora da última vez. Marcar hoje mantém sua sequência de 2 dias · 15 min",
      );
    } finally {
      await claude.close();
    }
  });
});
