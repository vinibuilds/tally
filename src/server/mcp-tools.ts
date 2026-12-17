import type { McpServer } from "@modelcontextprotocol/server";
import type { JWTPayload } from "jose";
import { z } from "zod";
import { dayKey, minutesOfDay, wallClockIn } from "../lib/day";
import { rank } from "../lib/rank";
import { reasonLine } from "../lib/reason";
import { activeCompletion, isDueOn } from "../lib/recurrence";
import { daysBetween, habitStats, habitsOf, tallyDays } from "../lib/stats";
import { dictionaries, type Strings } from "../lib/strings";
import { changedFields, flatten } from "../lib/sync-core";
import {
  AREAS,
  type Area,
  CATEGORIES,
  type CategoryId,
  CLAUDE_USE_ID,
  type ClaudeLog,
  type Completion,
  type DayNote,
  type Importance,
  MAX_NOTE,
  type Task,
} from "../lib/types";
import { asUser, change, type FocusData, loadAll, writeChange } from "./focus-data";
import type { Sql, Store } from "./handler";
import { LimitError } from "./limits";

/** Reads one picture's bytes from the private bucket as the signed-in person. Null when it is not there. */
export type PictureReader = (args: {
  userId: string;
  pictureId: string;
  token: string;
}) => Promise<{ data: string; mimeType: string } | null>;

/** Most pictures get_task returns, so one answer stays small. */
export const MAX_TOOL_PICTURES = 4;

export interface ToolContext {
  store: Store;
  /** Absent when the server has no storage address: get_task then returns no pictures. */
  readPicture?: PictureReader;
  /** The moment the call happens; tests pin it. */
  now: () => Date;
}

const EFFORT: Record<string, number> = { S: 15, M: 30, L: 60 };
const IMPORTANCE: Record<string, Importance> = { low: 1, normal: 2, high: 3 };
const IMPORTANCE_NAME = ["", "low", "normal", "high"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MAX_LIST = 200;
const MAX_RANGE_DAYS = 366;

const dayString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a day as YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Not a real day");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time as HH:MM");
const area = z.enum(AREAS as [Area, ...Area[]]);
const category = z.enum(CATEGORIES as [CategoryId, ...CategoryId[]]);
const effort = z.enum(["S", "M", "L"]);
const importance = z.enum(["low", "normal", "high"]);
const title = z.string().trim().min(1).max(200);
const notes = z
  .string()
  .max(4000)
  .describe(
    "Markdown: headings, bold, lists, links, quotes and task lists (- [ ] step). Raw HTML and web images are not shown.",
  );
const projectField = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe("Where the code or work lives, such as owner/repo or a folder path");

class ToolError extends Error {}

type CallContext = { http?: { authInfo?: { token?: string; extra?: Record<string, unknown> } } };

function claimsOf(ctx: CallContext): JWTPayload {
  const claims = ctx.http?.authInfo?.extra?.claims as JWTPayload | undefined;
  if (!claims?.sub) throw new ToolError("Not signed in.");
  return claims;
}

/** An answer that carries images beside its JSON. */
class WithImages {
  constructor(
    readonly value: unknown,
    readonly images: { data: string; mimeType: string }[],
  ) {}
}

const reply = (value: unknown) =>
  value instanceof WithImages
    ? {
        content: [
          { type: "text" as const, text: JSON.stringify(value.value, null, 2) },
          ...value.images.map((i) => ({ type: "image" as const, ...i })),
        ],
      }
    : { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
const fail = (message: string) => ({
  isError: true,
  content: [{ type: "text" as const, text: message }],
});

function schedule(task: Task): string {
  if (task.weekdays)
    return task.weekdays.length === 7
      ? "every day"
      : `every ${task.weekdays.map((d) => WEEKDAYS[d]).join(", ")}`;
  return task.day ? `once, on ${task.day}` : "once";
}

function view(task: Task) {
  const effortName = Object.entries(EFFORT).find(([, m]) => m === task.minutes)?.[0];
  return {
    id: task.id,
    title: task.title,
    category: task.category,
    area: task.area,
    schedule: schedule(task),
    time: task.time,
    deadline: task.deadline,
    importance: IMPORTANCE_NAME[task.importance],
    effort: effortName ?? null,
    minutes: task.minutes,
    cue: task.cue,
    notes: task.notes,
    source: task.source,
    externalId: task.externalId,
    project: task.project,
    deleted: task.deletedAt !== null,
  };
}

function moment(ctx: ToolContext, data: FocusData) {
  const now = ctx.now();
  const clock = wallClockIn(now, data.settings.timeZone);
  return { now, today: dayKey(clock, data.settings.dayStart), nowMinutes: minutesOfDay(clock) };
}

function todayList(data: FocusData, when: ReturnType<typeof moment>, only?: Area) {
  const planned = data.tasks.filter(
    (x) => isDueOn(x, data.completions, when.today, when.today) && (!only || x.area === only),
  );
  const open = planned.filter((x) => !activeCompletion(data.completions, x.id, when.today));
  const done = planned.filter((x) => activeCompletion(data.completions, x.id, when.today));
  const todo = rank({
    tasks: open,
    completions: data.completions,
    day: when.today,
    nowMinutes: when.nowMinutes,
    settings: data.settings,
  });
  return { todo, done };
}

/** The reason is the line the app shows under "Do this first", in the person's own language. */
const ranked = (r: ReturnType<typeof rank>[number], position: number, t: Strings) => ({
  position,
  ...view(r.task),
  step: r.step,
  reason: reasonLine(r, t),
});

const wordsOf = (data: FocusData) => dictionaries[data.settings.language];

const isOpen = (task: Task, completions: Completion[]) =>
  task.deletedAt === null &&
  (task.weekdays !== null || !completions.some((c) => c.taskId === task.id && c.undoneAt === null));

/** Writes what a change did, with the old values, in the same transaction as the change itself. */
async function logChange(
  sql: Sql,
  entry: Pick<ClaudeLog, "batch" | "op" | "taskId" | "day" | "at"> &
    Partial<Pick<ClaudeLog, "completionId" | "before" | "after">>,
) {
  const row: ClaudeLog = {
    id: crypto.randomUUID(),
    completionId: null,
    before: null,
    after: null,
    undoneAt: null,
    ...entry,
  };
  await writeChange(sql, change("claude", row.id, row, row.at));
}

function find(data: FocusData, id: string): Task {
  const task = data.tasks.find((x) => x.id === id);
  if (!task) throw new ToolError(`No task with id ${id}. Use list_tasks to find ids.`);
  return task;
}

/** Remembers when Claude last called a tool, so Settings can say so. One row per person. */
async function touch(store: Store, claims: JWTPayload, at: number) {
  const use: ClaudeLog = {
    id: CLAUDE_USE_ID,
    batch: "",
    op: "use",
    taskId: "",
    completionId: null,
    day: "",
    at,
    before: null,
    after: null,
    undoneAt: null,
  };
  await asUser(store, claims, (sql) => writeChange(sql, change("claude", use.id, use, at)));
}

function guardWith<A, C extends CallContext>(
  tools: ToolContext,
  run: (args: A, claims: JWTPayload, token: string) => Promise<unknown>,
) {
  return async (args: A, ctx: C) => {
    try {
      const claims = claimsOf(ctx);
      // Before the tool, so a failed stamp never reports an already-committed write as an error.
      await touch(tools.store, claims, tools.now().getTime());
      return reply(await run(args, claims, ctx.http?.authInfo?.token ?? ""));
    } catch (e) {
      if (e instanceof ToolError || e instanceof LimitError) return fail(e.message);
      throw e;
    }
  };
}

/** Every tool reads and writes the signed-in person's Focus records and nothing else. */
export function registerFocusTools(server: McpServer, ctx: ToolContext) {
  const guard = <A, C extends CallContext>(
    run: (args: A, claims: JWTPayload, token: string) => Promise<unknown>,
  ) => guardWith<A, C>(ctx, run);
  const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  server.registerTool(
    "list_today",
    {
      title: "List today's tasks",
      description:
        "Lists everything planned for today in Tally, in the order Tally would do it, with the reason for each position, plus what is already done today. Changes nothing. Optional area filter: work, routine or hobby.",
      inputSchema: z.strictObject({ area: area.optional() }),
      annotations: read,
    },
    guard(async ({ area: only }, claims) => {
      const data = await asUser(ctx.store, claims, loadAll);
      const when = moment(ctx, data);
      const { todo, done } = todayList(data, when, only);
      const t = wordsOf(data);
      return {
        day: when.today,
        todo: todo.map((r, i) => ranked(r, i + 1, t)),
        done: done.map(view),
      };
    }),
  );

  server.registerTool(
    "what_next",
    {
      title: "What to do next",
      description:
        "Says which single task to do first right now, with the reason, using Tally's four-step order (fixed time soon, don't miss twice, due today, most value per minute), and the next three under after. Changes nothing.",
      inputSchema: z.strictObject({}),
      annotations: read,
    },
    guard(async (_args, claims) => {
      const data = await asUser(ctx.store, claims, loadAll);
      const when = moment(ctx, data);
      const { todo } = todayList(data, when);
      const first = todo[0];
      const t = wordsOf(data);
      if (!first) return { day: when.today, next: null, message: t.today.nothingLeft };
      return {
        day: when.today,
        next: ranked(first, 1, t),
        after: todo.slice(1, 4).map((r, i) => ranked(r, i + 2, t)),
      };
    }),
  );

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description:
        "Lists tasks stored in Tally, newest first, at most 200. status open (default) means not deleted and not finished; done means a one-off task that was ticked; deleted; or all. Changes nothing.",
      inputSchema: z.strictObject({
        area: area.optional(),
        status: z.enum(["open", "done", "deleted", "all"]).optional(),
        source: z.enum(["local", "notion", "claude"]).optional(),
      }),
      annotations: read,
    },
    guard(async ({ area: only, status = "open", source }, claims) => {
      const data = await asUser(ctx.store, claims, loadAll);
      const rows = data.tasks
        .filter((x) => !only || x.area === only)
        .filter((x) => !source || x.source === source)
        .filter((x) => {
          if (status === "all") return true;
          if (status === "deleted") return x.deletedAt !== null;
          const open = isOpen(x, data.completions);
          return status === "open" ? open : x.deletedAt === null && !open;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      return { total: rows.length, tasks: rows.slice(0, MAX_LIST).map(view) };
    }),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get one task",
      description:
        "Returns one task with its notes (Markdown), its recent completions and progress notes, and the streak when it repeats. When pictures are synced, up to 4 of the task's pictures come back as images, newest first. Changes nothing.",
      inputSchema: z.strictObject({ id: z.string().min(1).max(100) }),
      annotations: read,
    },
    guard(async ({ id }, claims, token) => {
      const data = await asUser(ctx.store, claims, loadAll);
      const task = find(data, id);
      const pictureRows = data.pictures
        .filter((p) => p.taskId === id && p.removedAt === null)
        .sort((a, b) => b.createdAt - a.createdAt);
      const images: { data: string; mimeType: string }[] = [];
      if (ctx.readPicture)
        for (const p of pictureRows.slice(0, MAX_TOOL_PICTURES)) {
          const got = await ctx
            .readPicture({ userId: String(claims.sub), pictureId: p.id, token })
            .catch(() => null);
          if (got) images.push(got);
        }
      const when = moment(ctx, data);
      const history = data.completions
        .filter((c) => c.taskId === id && (c.log || c.undoneAt === null))
        .sort((a, b) => b.doneAt - a.doneAt)
        .slice(0, 20)
        .map((c) => ({
          day: c.day,
          at: new Date(c.doneAt).toISOString(),
          kind: c.log ? "progress note" : "done",
          note: c.note,
        }));
      const stats = task.weekdays
        ? habitStats(task, {
            tasks: data.tasks,
            completions: data.completions,
            today: when.today,
            dayStart: data.settings.dayStart,
          })
        : null;
      return new WithImages(
        {
          ...view(task),
          history,
          streak: stats && { current: stats.streak, best: stats.best, atRisk: stats.atRisk },
          pictures: { total: pictureRows.length, shown: images.length },
        },
        images,
      );
    }),
  );

  server.registerTool(
    "add_task",
    {
      title: "Add a task",
      description:
        "Creates a new task in Tally with source claude. It shows up on the person's phone after the next sync. Give weekdays (0 = Sunday … 6 = Saturday) to repeat it; otherwise it is planned once on day (default today). Changes Tally data only.",
      inputSchema: z.strictObject({
        title,
        category: category.optional(),
        area: area.optional().describe("Defaults to the category's area"),
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
        day: dayString.optional(),
        time: clock.optional(),
        deadline: dayString.optional(),
        importance: importance.optional(),
        effort: effort.optional().describe("S = 15 min, M = 30 min, L = 60 min"),
        cue: z.string().max(200).optional(),
        notes: notes.optional(),
        project: projectField.optional(),
      }),
      annotations: write,
    },
    guard(async (args, claims) => {
      return asUser(ctx.store, claims, async (sql) => {
        const data = await loadAll(sql);
        const when = moment(ctx, data);
        const batch = crypto.randomUUID();
        const cat = args.category ?? "other";
        const now = when.now.getTime();
        const task: Task = {
          id: crypto.randomUUID(),
          title: args.title,
          category: cat,
          area: args.area ?? data.settings.categoryAreas[cat],
          weekdays: args.weekdays ? [...new Set(args.weekdays)].sort() : null,
          day: args.weekdays ? null : (args.day ?? when.today),
          time: args.time ?? null,
          deadline: args.deadline ?? null,
          importance: IMPORTANCE[args.importance ?? "normal"] ?? 2,
          minutes: EFFORT[args.effort ?? "M"] ?? 30,
          cue: args.cue ?? "",
          notes: args.notes ?? "",
          source: "claude",
          externalId: null,
          project: args.project ?? null,
          overrides: {},
          batch,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        await writeChange(sql, change("task", task.id, task, now));
        await logChange(sql, { batch, op: "add", taskId: task.id, day: when.today, at: now });
        return { added: view(task) };
      });
    }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update a task",
      description:
        "Changes the given fields of one existing task in Tally: title, notes, effort, importance, deadline (null removes it) or project (null removes it). Fields you leave out stay as they are. Changes Tally data only.",
      inputSchema: z.strictObject({
        id: z.string().min(1).max(100),
        title: title.optional(),
        notes: notes.optional(),
        effort: effort.optional(),
        importance: importance.optional(),
        deadline: dayString.nullable().optional(),
        project: projectField.nullable().optional(),
      }),
      annotations: { ...write, idempotentHint: true },
    },
    guard(async (args, claims) => {
      return asUser(ctx.store, claims, async (sql) => {
        const data = await loadAll(sql);
        const before = find(data, args.id);
        if (before.deletedAt !== null) throw new ToolError("That task was deleted.");
        const now = ctx.now().getTime();
        const after: Task = { ...before };
        if (args.title !== undefined) after.title = args.title;
        if (args.notes !== undefined) after.notes = args.notes;
        if (args.effort !== undefined) after.minutes = EFFORT[args.effort] ?? before.minutes;
        if (args.importance !== undefined) after.importance = IMPORTANCE[args.importance] ?? 2;
        if (args.deadline !== undefined) after.deadline = args.deadline;
        if (args.project !== undefined) after.project = args.project;
        const fields = changedFields(before, after);
        if (!Object.keys(fields).length) return { unchanged: view(before) };
        after.updatedAt = now;
        await writeChange(sql, {
          kind: "task",
          id: after.id,
          fields: { ...fields, updatedAt: now },
          t: now,
        });
        const was = flatten(before);
        await logChange(sql, {
          batch: crypto.randomUUID(),
          op: "change",
          taskId: after.id,
          day: moment(ctx, data).today,
          at: now,
          before: Object.fromEntries(Object.keys(fields).map((k) => [k, was[k] ?? null])),
          after: fields,
        });
        return { updated: view(after) };
      });
    }),
  );

  server.registerTool(
    "complete_task",
    {
      title: "Complete a task",
      description:
        "Ticks one task as done for today in Tally, with an optional note about what was done. Does nothing if it is already ticked today. Changes Tally data only.",
      inputSchema: z.strictObject({
        id: z.string().min(1).max(100),
        note: z.string().max(1000).optional(),
      }),
      annotations: write,
    },
    guard(async ({ id, note }, claims) => {
      return asUser(ctx.store, claims, async (sql) => {
        const data = await loadAll(sql);
        const task = find(data, id);
        if (task.deletedAt !== null) throw new ToolError("That task was deleted.");
        const when = moment(ctx, data);
        // A one-off is done once, whatever day it was ticked; a habit is done once per day.
        const existing = task.weekdays
          ? activeCompletion(data.completions, id, when.today)
          : data.completions.find((c) => c.taskId === id && c.undoneAt === null);
        if (existing) return { alreadyDone: { day: existing.day, note: existing.note } };
        const batch = crypto.randomUUID();
        const done: Completion = {
          id: crypto.randomUUID(),
          taskId: id,
          day: when.today,
          doneAt: when.now.getTime(),
          note: note ?? "",
          undoneAt: null,
          source: "claude",
          batch,
        };
        // The app matches a one-off's tick to its planned day, so a task planned for later moves to today first.
        if (!task.weekdays && task.day && task.day > when.today)
          await writeChange(sql, {
            kind: "task",
            id,
            fields: { day: when.today, updatedAt: done.doneAt },
            t: done.doneAt,
          });
        await writeChange(sql, change("completion", done.id, done, done.doneAt));
        if (!task.weekdays && task.day && task.day > when.today)
          await logChange(sql, {
            batch,
            op: "change",
            taskId: id,
            day: when.today,
            at: done.doneAt,
            before: { day: task.day },
            after: { day: when.today },
          });
        await logChange(sql, {
          batch,
          op: "tick",
          taskId: id,
          completionId: done.id,
          day: when.today,
          at: done.doneAt,
        });
        return { completed: { task: task.title, day: done.day, note: done.note } };
      });
    }),
  );

  server.registerTool(
    "log_progress",
    {
      title: "Log progress on a task",
      description:
        "Saves a progress note on a task without ticking it, for work that is under way. Notes show in get_task and get_progress. Changes Tally data only.",
      inputSchema: z.strictObject({
        id: z.string().min(1).max(100),
        note: z.string().trim().min(1).max(1000),
      }),
      annotations: write,
    },
    guard(async ({ id, note }, claims) => {
      return asUser(ctx.store, claims, async (sql) => {
        const data = await loadAll(sql);
        const task = find(data, id);
        if (task.deletedAt !== null) throw new ToolError("That task was deleted.");
        const when = moment(ctx, data);
        const at = when.now.getTime();
        const entry: Completion = {
          id: crypto.randomUUID(),
          taskId: id,
          day: when.today,
          doneAt: at,
          note,
          undoneAt: at,
          log: true,
          source: "claude",
          batch: crypto.randomUUID(),
        };
        await writeChange(sql, change("completion", entry.id, entry, at));
        return { logged: { task: task.title, day: entry.day, note } };
      });
    }),
  );

  server.registerTool(
    "write_day_note",
    {
      title: "Write today's note",
      description: `Leaves one short note (at most ${MAX_NOTE} characters) for a day, shown in Tally above "Do this first" and signed Claude. Replaces that day's note. The person can clear it. day (YYYY-MM-DD) defaults to today. Changes Tally data only.`,
      inputSchema: z.strictObject({
        text: z.string().trim().min(1).max(MAX_NOTE),
        day: dayString.optional(),
      }),
      annotations: { ...write, idempotentHint: true },
    },
    guard(async ({ text, day }, claims) => {
      return asUser(ctx.store, claims, async (sql) => {
        const data = await loadAll(sql);
        const when = moment(ctx, data);
        const at = when.now.getTime();
        const note: DayNote = {
          id: day ?? when.today,
          text,
          by: "claude",
          at,
          updatedAt: at,
        };
        await writeChange(sql, change("note", note.id, note, at));
        return { noted: { day: note.id, text } };
      });
    }),
  );

  server.registerTool(
    "get_day_note",
    {
      title: "Read a day's note",
      description:
        'Returns the note shown above "Do this first" for a day (default today), or null when there is none or the person cleared it. Changes nothing.',
      inputSchema: z.strictObject({ day: dayString.optional() }),
      annotations: read,
    },
    guard(async ({ day }, claims) => {
      const data = await asUser(ctx.store, claims, loadAll);
      const key = day ?? moment(ctx, data).today;
      const note = data.notes.find((n) => n.id === key);
      return {
        day: key,
        note: note?.text
          ? { text: note.text, by: "Claude", at: new Date(note.at).toISOString() }
          : null,
      };
    }),
  );

  server.registerTool(
    "get_progress",
    {
      title: "Get progress between two days",
      description:
        "Reports what was done and noted from one day to another (YYYY-MM-DD, at most 366 days), the planned versus done count, and each habit's streak today. Changes nothing.",
      inputSchema: z.strictObject({ from: dayString, to: dayString }),
      annotations: read,
    },
    guard(async ({ from, to }, claims) => {
      if (from > to) throw new ToolError("from must not be after to.");
      if (daysBetween(from, to).length > MAX_RANGE_DAYS)
        throw new ToolError(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
      const data = await asUser(ctx.store, claims, loadAll);
      const when = moment(ctx, data);
      const stats = {
        tasks: data.tasks,
        completions: data.completions,
        today: when.today,
        dayStart: data.settings.dayStart,
      };
      const titleOf = new Map(data.tasks.map((x) => [x.id, x.title]));
      const days = daysBetween(from, to).map((day) => {
        const on = data.completions.filter((c) => c.day === day);
        const entry = (c: Completion) => ({
          taskId: c.taskId,
          task: titleOf.get(c.taskId) ?? "(unknown task)",
          note: c.note,
        });
        return {
          day,
          done: on.filter((c) => c.undoneAt === null).map(entry),
          notes: on.filter((c) => c.log).map(entry),
        };
      });
      const tally = tallyDays(stats, daysBetween(from, to));
      return {
        from,
        to,
        planned: tally.planned,
        resolved: tally.resolved,
        done: tally.done,
        habits: habitsOf(stats).map((h) => {
          const s = habitStats(h, stats);
          return {
            id: h.id,
            title: h.title,
            streak: s.streak,
            best: s.best,
            atRisk: s.atRisk,
            doneLast30: s.done30,
            dueLast30: s.due30,
          };
        }),
        days: days.filter((d) => d.done.length || d.notes.length),
      };
    }),
  );
}
