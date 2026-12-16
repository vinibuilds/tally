import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED_COMPLETIONS, SEED_TASKS } from "../src/lib/seed";
import { asUser, change, writeChange } from "../src/server/focus-data";
import { mcpHandler, metadataHandler } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";
import { createStandIn, type StandIn } from "./support/standin";

// Intent (FOCU-2 part mcp): Claude Code, claude.ai and Infinitary reach Focus through a protected MCP
// endpoint. Every tool is called here through a real MCP client against a real HTTP server.

/** Wednesday 16 Dec 2026, 12:40: the spec's worked example for the order. */
const NOW = new Date(2026, 11, 16, 12, 40);

/** Each call is a second later, so a write never ties with the one before it. */
let calls = 0;
const clock = () => new Date(NOW.getTime() + calls++ * 1000);

let standIn: StandIn;
let http: Server;
let url: string;
let owner: { id: string; token: string };
let other: { id: string; token: string };

beforeAll(async () => {
  standIn = await createStandIn();
  owner = await standIn.signUp("owner@example.com");
  other = await standIn.signUp("other@example.com");
  // The owner's data as the app uploads it on first sign-in.
  await asUser(standIn.store, { sub: owner.id, role: "authenticated" }, async (sql) => {
    for (const task of SEED_TASKS) await writeChange(sql, change("task", task.id, task, 0));
    for (const c of SEED_COMPLETIONS)
      await writeChange(sql, change("completion", c.id, c, c.doneAt));
  });
  http = createServer(
    webToNode(mcpHandler({ store: standIn.store, auth: standIn.auth, now: clock })),
  );
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/mcp`;
}, 60_000);

afterAll(async () => {
  http.close();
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
  // A refused argument list may come back as an error result or as a protocol error; both are a refusal.
  const res = (await client
    .callTool({ name, arguments: args })
    .catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }))) as {
    isError?: boolean;
    content: { text: string }[];
  };
  const text = res.content[0]?.text ?? "";
  return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
}

const rawCall = (headers: Record<string, string>) =>
  fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "add_task", arguments: { title: "Sneaky" } },
    }),
  });

const recordCount = async () =>
  Number(
    (await standIn.pg.query<{ n: string }>("select count(*) n from focus.records")).rows[0]?.n,
  );

describe("refused calls", () => {
  it("answers 401 with the metadata address when there is no token, a bad one or an expired one", async () => {
    const before = await recordCount();
    const expired = await standIn.tokenFor(owner.id, "owner@example.com", -60);
    const refused: Record<string, string>[] = [
      {},
      { authorization: "Bearer not-a-token" },
      { authorization: `Bearer ${expired}` },
    ];
    for (const headers of refused) {
      const res = await rawCall(headers);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain(
        `resource_metadata="http://127.0.0.1:${new URL(url).port}/.well-known/oauth-protected-resource"`,
      );
    }
    expect(await recordCount()).toBe(before);
  });

  it("answers 403 for a valid sign-in whose address is not allowed", async () => {
    const stranger = await standIn.tokenFor(crypto.randomUUID(), "stranger@example.com");
    const res = await rawCall({ authorization: `Bearer ${stranger}` });
    expect(res.status).toBe(403);
  });
});

describe("discovery", () => {
  it("names Supabase Auth as the authorization server", async () => {
    const issuer = "https://abc.supabase.co/auth/v1";
    const res = metadataHandler({ allowedEmails: [], issuer })(
      new Request("https://focus.test/.well-known/oauth-protected-resource"),
    );
    expect(await res.json()).toMatchObject({
      resource: "https://focus.test/api/mcp",
      authorization_servers: [issuer],
    });
  });
});

describe("tools", () => {
  let client: Client;
  beforeAll(async () => {
    client = await connect(owner.token);
  });
  afterAll(() => client.close());

  it("lists the nine tools, each saying what it changes", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((x) => x.name).sort()).toEqual([
      "add_task",
      "complete_task",
      "get_progress",
      "get_task",
      "list_tasks",
      "list_today",
      "log_progress",
      "update_task",
      "what_next",
    ]);
    const reads = ["list_today", "what_next", "list_tasks", "get_task", "get_progress"];
    for (const tool of tools) {
      expect(tool.description).toContain(
        reads.includes(tool.name) ? "Changes nothing." : "Changes Focus data only.",
      );
      expect(tool.annotations?.readOnlyHint).toBe(reads.includes(tool.name));
    }
  });

  it("puts Post on Instagram first, then Gym, then Jiu-jitsu at 12:40 on 16 Dec 2026", async () => {
    const next = (await call(client, "what_next")).json;
    expect(next.next).toMatchObject({
      title: "Post on Instagram",
      step: 2,
      reason: "You missed it last time. Doing it today keeps your 2-day streak going",
    });
    expect(next.after.map((x: { title: string }) => x.title)).toEqual(["Gym", "Jiu-jitsu"]);
    const today = (await call(client, "list_today")).json;
    expect(today.day).toBe("2026-12-16");
    expect(today.todo.map((x: { title: string }) => x.title)).toEqual([
      "Post on Instagram",
      "Gym",
      "Jiu-jitsu",
    ]);
    expect(today.done).toEqual([]);
  });

  it("filters list_today by area", async () => {
    const hobby = (await call(client, "list_today", { area: "hobby" })).json;
    expect(hobby.todo.map((x: { title: string }) => x.title)).toEqual([
      "Post on Instagram",
      "Jiu-jitsu",
    ]);
  });

  it("adds, lists, reads and updates a code task that carries its repository", async () => {
    const added = (
      await call(client, "add_task", {
        title: "Fix login redirect",
        category: "work",
        importance: "high",
        effort: "S",
        deadline: "2026-12-18",
        project: "vinicius/focus",
        notes: "Redirect loops on Safari",
      })
    ).json.added;
    expect(added).toMatchObject({
      area: "work",
      source: "claude",
      project: "vinicius/focus",
      importance: "high",
      effort: "S",
      minutes: 15,
      schedule: "once, on 2026-12-16",
    });

    const listed = (await call(client, "list_tasks", { source: "claude", area: "work" })).json;
    expect(listed.tasks.map((x: { id: string }) => x.id)).toEqual([added.id]);

    const updated = (
      await call(client, "update_task", {
        id: added.id,
        title: "Fix login redirect on Safari",
        effort: "L",
        importance: "low",
        deadline: null,
        project: "vinicius/focus-web",
      })
    ).json.updated;
    expect(updated).toMatchObject({
      title: "Fix login redirect on Safari",
      minutes: 60,
      importance: "low",
      deadline: null,
      project: "vinicius/focus-web",
      notes: "Redirect loops on Safari",
    });
    expect((await call(client, "get_task", { id: added.id })).json).toMatchObject(updated);
    const again = await call(client, "update_task", { id: added.id, effort: "L" });
    expect(again.json.unchanged.id).toBe(added.id);

    // The app syncs this row: the same record carries the fields it expects.
    const { rows } = await standIn.pg.query<{ data: Record<string, unknown> }>(
      "select data from focus.records where id = $1",
      [added.id],
    );
    expect(rows[0]?.data).toMatchObject({
      source: "claude",
      project: "vinicius/focus-web",
      minutes: 60,
      deadline: null,
    });
  });

  it("completes a task once, with a note, and what_next moves on", async () => {
    const first = (
      await call(client, "complete_task", { id: "seed-instagram", note: "Reel posted" })
    ).json;
    expect(first.completed).toEqual({
      task: "Post on Instagram",
      day: "2026-12-16",
      note: "Reel posted",
    });
    const second = (await call(client, "complete_task", { id: "seed-instagram" })).json;
    expect(second.alreadyDone).toMatchObject({ note: "Reel posted" });

    expect((await call(client, "what_next")).json.next.title).toBe("Gym");
    const today = (await call(client, "list_today")).json;
    expect(today.done.map((x: { title: string }) => x.title)).toEqual(["Post on Instagram"]);
    const rows = await standIn.pg.query(
      "select 1 from focus.records where kind = 'completion' and data->>'taskId' = 'seed-instagram' and data->>'day' = '2026-12-16'",
    );
    expect(rows.rows).toHaveLength(1);
  });

  let later = { id: "" };
  it("ticks a one-off once, and moves one planned for later to today first", async () => {
    later = (await call(client, "add_task", { title: "Renew passport", day: "2026-12-20" })).json
      .added;
    expect((await call(client, "complete_task", { id: later.id })).json.completed.day).toBe(
      "2026-12-16",
    );
    expect((await call(client, "get_task", { id: later.id })).json.schedule).toBe(
      "once, on 2026-12-16",
    );
    expect((await call(client, "complete_task", { id: later.id })).json.alreadyDone.day).toBe(
      "2026-12-16",
    );

    // Done on an earlier day: ticking again does not add a second tick.
    await asUser(standIn.store, { sub: owner.id, role: "authenticated" }, async (sql) => {
      const task = {
        ...SEED_TASKS[0],
        id: "old-one-off",
        title: "Old",
        weekdays: null,
        day: "2026-12-10",
      };
      await writeChange(sql, change("task", task.id, task, 1));
      const done = {
        id: "old-done",
        taskId: task.id,
        day: "2026-12-10",
        doneAt: 2,
        note: "",
        undoneAt: null,
      };
      await writeChange(sql, change("completion", done.id, done, 2));
    });
    expect((await call(client, "complete_task", { id: "old-one-off" })).json.alreadyDone.day).toBe(
      "2026-12-10",
    );
  });

  it("logs progress without ticking the task, and get_progress reports it", async () => {
    const logged = (
      await call(client, "log_progress", { id: "seed-gym", note: "Warm-up only, knee hurt" })
    ).json;
    expect(logged.logged.day).toBe("2026-12-16");
    const task = (await call(client, "get_task", { id: "seed-gym" })).json;
    expect(task.history[0]).toMatchObject({
      kind: "progress note",
      note: "Warm-up only, knee hurt",
    });
    // Still open: not ticked, streak unchanged.
    expect((await call(client, "what_next")).json.next.title).toBe("Gym");
    expect(task.streak).toEqual({ current: 2, best: 2, atRisk: true });

    const progress = (await call(client, "get_progress", { from: "2026-12-13", to: "2026-12-16" }))
      .json;
    expect(progress).toMatchObject({ planned: 12, resolved: 9, done: 7 });
    const last = progress.days.at(-1);
    expect(last).toEqual({
      day: "2026-12-16",
      done: [
        { taskId: "seed-instagram", task: "Post on Instagram", note: "Reel posted" },
        { taskId: later.id, task: "Renew passport", note: "" },
      ],
      notes: [{ taskId: "seed-gym", task: "Gym", note: "Warm-up only, knee hurt" }],
    });
    const gym = progress.habits.find((h: { id: string }) => h.id === "seed-gym");
    expect(gym).toMatchObject({ streak: 2, best: 2, atRisk: true });
  });

  it("answers plainly and writes nothing when a call is wrong", async () => {
    const before = await recordCount();
    expect((await call(client, "get_task", { id: "nope" })).text).toContain("No task with id nope");
    expect((await call(client, "complete_task", { id: "nope" })).isError).toBe(true);
    expect((await call(client, "log_progress", { id: "nope", note: "x" })).isError).toBe(true);
    expect((await call(client, "update_task", { id: "nope", title: "x" })).isError).toBe(true);
    expect(
      (await call(client, "get_progress", { from: "2026-12-16", to: "2026-12-13" })).text,
    ).toContain("must not be after");
    expect(
      (await call(client, "get_progress", { from: "2020-01-01", to: "2026-12-13" })).text,
    ).toContain("at most 366");
    expect((await call(client, "add_task", { title: "x", deadline: "tomorrow" })).isError).toBe(
      true,
    );
    expect((await call(client, "add_task", { title: "" })).isError).toBe(true);
    expect((await call(client, "add_task", { title: "x".repeat(201) })).isError).toBe(true);
    expect(
      (await call(client, "complete_task", { id: "seed-gym", note: "x".repeat(1001) })).isError,
    ).toBe(true);
    expect((await call(client, "update_task", { id: "seed-gym", day: "2026-12-20" })).isError).toBe(
      true,
    );
    expect((await call(client, "add_task", { title: "x", projekt: "a/b" })).isError).toBe(true);
    expect(await recordCount()).toBe(before);
  });

  it("says plainly that nothing is left once every task planned today is ticked", async () => {
    const solo = await standIn.signUp("solo@example.com");
    const mine = await connect(solo.token);
    try {
      expect((await call(mine, "what_next")).json).toEqual({
        day: "2026-12-16",
        next: null,
        message: "All done for today. Nice work.",
      });
      const added = (await call(mine, "add_task", { title: "Water the plants" })).json.added;
      expect((await call(mine, "what_next")).json.next.title).toBe("Water the plants");
      await call(mine, "complete_task", { id: added.id });
      expect((await call(mine, "what_next")).json.next).toBeNull();
      expect((await call(mine, "list_today")).json.todo).toEqual([]);
    } finally {
      await mine.close();
    }
  });

  it("shows another signed-in person none of it and lets them change none of it", async () => {
    const stranger = await connect(other.token);
    try {
      expect((await call(stranger, "list_tasks", { status: "all" })).json.total).toBe(0);
      expect((await call(stranger, "get_task", { id: "seed-gym" })).isError).toBe(true);
      expect((await call(stranger, "complete_task", { id: "seed-gym" })).isError).toBe(true);
      expect(
        (await call(stranger, "update_task", { id: "seed-gym", title: "Mine now" })).isError,
      ).toBe(true);
      const mine = (await call(client, "get_task", { id: "seed-gym" })).json;
      expect(mine.title).toBe("Gym");
    } finally {
      await stranger.close();
    }
  });
});
