import { useState } from "react";
import { addDays, dayLabel, minutesOfDay } from "../lib/day";
import { rank } from "../lib/rank";
import { reasonLine } from "../lib/reason";
import { activeCompletion, isDueOn, isMissed } from "../lib/recurrence";
import { clearNote, redoClaude, reTick, tick, undoClaude, untick, updateTask } from "../lib/repo";
import { type Ctx, yearGrid } from "../lib/stats";
import { stepCount, toggleStep } from "../lib/steps";
import { localeOf } from "../lib/strings";
import type { Area, ClaudeLog, Completion, DayNote, Picture, Settings, Task } from "../lib/types";
import { AREAS } from "../lib/types";
import { livePictures, usePictureUrl } from "../lib/usePictureUrl";
import { useStrings } from "../strings-context";
import { CuePrompt } from "./CuePrompt";
import { TallyMarks, WeekStrip } from "./Tally";
import { TaskPage } from "./TaskPage";
import { useToast } from "./Toasts";
import { CheckIcon, Chip } from "./ui";
import { WhySheet } from "./WhySheet";

export interface TodayProps {
  tasks: Task[];
  completions: Completion[];
  settings: Settings;
  today: string;
  now: Date;
  viewDay: string;
  setViewDay: (d: string) => void;
  onEdit: (t: Task) => void;
  yesterdayTally: number | null;
  pictures: Picture[];
  userId: string | null;
  notes: DayNote[];
  claudeLog: ClaudeLog[];
}

export function TodayTab({
  tasks,
  completions,
  settings,
  today,
  now,
  viewDay,
  setViewDay,
  onEdit,
  yesterdayTally,
  pictures,
  userId,
  notes,
  claudeLog,
}: TodayProps) {
  const t = useStrings();
  const toast = useToast();
  const [area, setArea] = useState<Area | "all">("all");
  const [why, setWhy] = useState(false);
  const [pageId, setPageId] = useState<string | null>(null);
  const isToday = viewDay === today;

  const planned = tasks.filter((x) => isDueOn(x, completions, viewDay, today));
  const dayTasks = planned.filter((x) => area === "all" || x.area === area);
  const doneRows = dayTasks
    .map((task) => ({ task, c: activeCompletion(completions, task.id, viewDay) }))
    .filter((r): r is { task: Task; c: Completion } => r.c !== undefined);
  const todo = rank({
    tasks: dayTasks.filter((x) => !activeCompletion(completions, x.id, viewDay)),
    completions,
    day: viewDay,
    nowMinutes: isToday ? minutesOfDay(now) : null,
    settings,
  });
  const first = todo[0];
  const doneAll = planned.filter((x) => activeCompletion(completions, x.id, viewDay)).length;

  async function toggle(task: Task, c?: Completion) {
    if (c) {
      await untick(c.id);
      toast(t.toast.unticked(task.title), () => reTick(c.id));
    } else {
      const id = await tick(task.id, viewDay);
      toast(t.toast.ticked(task.title), () => untick(id));
    }
  }

  const pageTask = tasks.find((x) => x.id === pageId && x.deletedAt === null) ?? null;
  const pageDone = pageTask ? activeCompletion(completions, pageTask.id, viewDay) : undefined;

  const mine = claudeLog.filter((r) => r.op !== "use" && r.day === today && r.undoneAt === null);
  const count = (op: ClaudeLog["op"]) => mine.filter((r) => r.op === op).length;
  const note = notes.find((n) => n.id === viewDay && n.text !== "");

  async function undoClaudeToday() {
    const ids = await undoClaude(today);
    if (ids.length) toast(t.claude.undone, () => redoClaude(ids));
  }

  const loc = localeOf(settings.language);
  const ctx: Ctx = { tasks, completions, today, dayStart: settings.dayStart };
  const grid = yearGrid(ctx);

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-x-7 lg:gap-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
        <h2 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-strong capitalize">
          {dayLabel(viewDay, loc)}
        </h2>
        <fieldset className="m-0 flex min-w-0 gap-1 rounded-full border border-line bg-surface p-[3px]">
          <legend className="sr-only">{t.today.today}</legend>
          <Chip active={!isToday} onClick={() => setViewDay(addDays(today, -1))}>
            {t.today.yesterday}
          </Chip>
          <Chip active={isToday} onClick={() => setViewDay(today)}>
            {t.today.today}
          </Chip>
        </fieldset>
      </div>

      <section
        aria-label={t.today.tallyTitle}
        className="card flex items-center justify-between gap-4 p-4 lg:col-span-2"
      >
        <div className="min-w-0">
          <TallyMarks count={doneAll} total={planned.length} animate />
          <p className="mt-2 font-mono text-[13px] text-fg">
            {t.today.ring(doneAll, planned.length)}
          </p>
        </div>
        <WeekStrip
          grid={grid}
          today={today}
          label={t.today.week}
          dayLabel={(day, n) => t.progress.gridDay(day, n)}
        />
      </section>

      {isToday && mine.length > 0 && (
        <p
          data-claude-line
          className="claude-card flex items-center justify-between gap-3 px-4 py-1 text-sm lg:col-span-2"
        >
          <span>{t.claude.line(count("add"), count("tick"), count("change"))}</span>
          <button
            type="button"
            onClick={undoClaudeToday}
            className="min-h-11 text-xs font-medium text-claude underline"
          >
            {t.claude.undo}
          </button>
        </p>
      )}

      {isToday && yesterdayTally !== null && (
        <p className="font-mono text-sm text-muted lg:col-span-2">
          {t.today.yesterdayTally(yesterdayTally)}
        </p>
      )}

      <fieldset className="m-0 flex min-w-0 gap-2 overflow-x-auto border-0 p-0 pb-1 lg:col-span-2">
        <legend className="sr-only">{t.add.area}</legend>
        <Chip active={area === "all"} onClick={() => setArea("all")}>
          {t.chips.all}
        </Chip>
        {AREAS.map((a) => (
          <Chip key={a} active={area === a} onClick={() => setArea(a)}>
            {t.areas[a]}
          </Chip>
        ))}
      </fieldset>

      <div className="flex flex-col gap-5">
        {note && (
          <figure
            data-day-note
            className="claude-card m-0 flex items-start justify-between gap-3 p-4"
          >
            <blockquote className="m-0 min-w-0">
              <p className="break-words text-sm text-strong">{note.text}</p>
              <figcaption className="mt-1 font-mono text-[11px] font-medium text-claude">
                {t.claude.noteBy(
                  new Date(note.at).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }),
                )}
              </figcaption>
            </blockquote>
            <button
              type="button"
              onClick={() => clearNote(note.id)}
              aria-label={t.claude.noteClear}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-muted"
            >
              ✕
            </button>
          </figure>
        )}
        {first ? (
          <section aria-labelledby="first-h" className="hero-card relative px-[18px] pt-4 pb-2">
            <h3
              id="first-h"
              className="inline-block rounded-full bg-accent px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.08em] text-on-accent uppercase"
            >
              {t.today.doFirst}
            </h3>
            <button
              type="button"
              onClick={() => toggle(first.task)}
              aria-label={t.today.tick(first.task.title)}
              className="mt-2 flex min-h-14 w-full items-center gap-3 text-left"
            >
              <CheckIcon on={false} />
              <span className="flex-1">
                <span className="block text-[22px] leading-tight font-semibold tracking-tight text-strong">
                  {first.task.title}
                </span>
                <span className="block text-sm text-muted">{reasonLine(first, t)}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setWhy(true)}
              className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-strong underline underline-offset-[3px]"
            >
              {t.today.whyFirst}
            </button>
            <kbd className="kbd absolute top-4 right-4 hidden text-muted lg:block">
              {t.keys.first}
            </kbd>
          </section>
        ) : (
          <p className="card p-4 text-muted">
            {planned.length > 0 && doneAll === planned.length
              ? t.today.nothingLeft
              : isToday
                ? t.today.empty
                : t.today.nothingLeftPast}
          </p>
        )}

        <WhySheet open={why} onOpenChange={setWhy} />
        <TaskPage
          task={pageTask}
          done={pageDone !== undefined}
          meta={
            pageTask
              ? [
                  pageTask.time,
                  t.today.minutes(pageTask.minutes),
                  t.areas[pageTask.area],
                  pageTask.deadline,
                ]
              : []
          }
          pictures={pageTask ? livePictures(pictures, pageTask.id) : []}
          userId={userId}
          onToggle={() => pageTask && toggle(pageTask, pageDone)}
          onToggleStep={(line) =>
            pageTask && updateTask(pageTask.id, { notes: toggleStep(pageTask.notes, line) })
          }
          onEdit={() => {
            if (pageTask) onEdit(pageTask);
            setPageId(null);
          }}
          onClose={() => setPageId(null)}
        />

        {isToday && <CuePrompt tasks={tasks} />}
      </div>

      <div className="flex flex-col gap-5">
        <section aria-labelledby="todo-h">
          <h3
            id="todo-h"
            className="mb-2 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase"
          >
            {t.today.todo} · {todo.length}
          </h3>
          <ul className="flex flex-col gap-2">
            {todo.map((r) => (
              <Row
                key={r.task.id}
                task={r.task}
                meta={[
                  r.time,
                  t.today.minutes(r.task.minutes),
                  t.areas[r.task.area],
                  isMissedHere(r.task) ? t.today.missed : null,
                  r.reason.kind === "dontMissTwice" ? t.today.atRisk : null,
                ]}
                onToggle={() => toggle(r.task)}
                onOpen={() => setPageId(r.task.id)}
                pictures={pictures}
                done={false}
              />
            ))}
          </ul>
        </section>

        <section aria-labelledby="done-h">
          <h3
            id="done-h"
            className="mb-2 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase"
          >
            {isToday ? t.today.done : t.today.doneOn} · {doneRows.length}
          </h3>
          <ul className="flex flex-col gap-2">
            {doneRows.map(({ task, c }) => (
              <Row
                key={task.id}
                task={task}
                meta={[t.today.minutes(task.minutes), t.areas[task.area]]}
                onToggle={() => toggle(task, c)}
                onOpen={() => setPageId(task.id)}
                pictures={pictures}
                done
              />
            ))}
          </ul>
        </section>
      </div>
    </div>
  );

  function isMissedHere(task: Task) {
    return !isToday && isMissed(task, completions, viewDay, today);
  }
}

function Row({
  task,
  meta,
  onToggle,
  onOpen,
  pictures,
  done,
}: {
  task: Task;
  meta: (string | null)[];
  onToggle: () => void;
  onOpen: () => void;
  pictures: Picture[];
  done: boolean;
}) {
  const t = useStrings();
  const steps = stepCount(task.notes);
  const thumb = usePictureUrl(livePictures(pictures, task.id)[0]?.blob ?? null);
  const details = [...meta, steps.total > 0 ? `${steps.done}/${steps.total}` : null];
  return (
    <li data-done={done || undefined} className="row-card flex items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-label={done ? t.today.untick(task.title) : t.today.tick(task.title)}
        aria-pressed={done}
        className="grid min-h-14 min-w-14 place-items-center"
      >
        <CheckIcon on={done} />
      </button>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t.page.open(task.title)}
        className="min-h-14 min-w-0 flex-1 py-2 pr-4 text-left"
      >
        <span
          className={`block text-base font-medium ${done ? "text-muted line-through decoration-[1.5px]" : ""}`}
        >
          {task.title}
        </span>
        <span className="block font-mono text-xs text-muted">
          {details.filter(Boolean).join(" · ")}
          {task.source === "claude" && (
            <span
              data-via-claude
              className="ml-2 rounded-full border border-claude px-1.5 py-px text-[10px] font-medium text-claude"
            >
              {t.claude.via}
            </span>
          )}
        </span>
      </button>
      {thumb && (
        <img
          src={thumb}
          alt=""
          className="mr-2 size-10 shrink-0 rounded-xl border border-line object-cover"
        />
      )}
    </li>
  );
}
