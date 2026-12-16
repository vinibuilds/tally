import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { addDays, dayLabel } from "../lib/day";
import { type OrderReason, type Ranked, rankTemporary } from "../lib/order";
import { activeCompletion, isDueOn, isMissed } from "../lib/recurrence";
import { reTick, tick, untick } from "../lib/repo";
import { localeOf } from "../lib/strings";
import type { Area, Completion, Settings, Task } from "../lib/types";
import { AREAS } from "../lib/types";
import { useStrings } from "../strings-context";
import { useToast } from "./Toasts";
import { CheckIcon, Chip, Ring } from "./ui";

export interface TodayProps {
  tasks: Task[];
  completions: Completion[];
  settings: Settings;
  today: string;
  viewDay: string;
  setViewDay: (d: string) => void;
  onEdit: (t: Task) => void;
}

export function TodayTab({
  tasks,
  completions,
  settings,
  today,
  viewDay,
  setViewDay,
  onEdit,
}: TodayProps) {
  const t = useStrings();
  const toast = useToast();
  const [area, setArea] = useState<Area | "all">("all");
  const [why, setWhy] = useState(false);
  const isToday = viewDay === today;

  const planned = tasks.filter((x) => isDueOn(x, completions, viewDay, today));
  const dayTasks = planned.filter((x) => area === "all" || x.area === area);
  const doneRows = dayTasks
    .map((task) => ({ task, c: activeCompletion(completions, task.id, viewDay) }))
    .filter((r): r is { task: Task; c: Completion } => r.c !== undefined);
  const todo = rankTemporary(
    dayTasks.filter((x) => !activeCompletion(completions, x.id, viewDay)),
    viewDay,
  );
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

  const reasonText = (r: Ranked) =>
    (
      ({
        fixedTime: t.today.reasonFixedTime(r.time ?? ""),
        dueToday: t.today.reasonDueToday,
        importance: t.today.reasonImportance,
      }) satisfies Record<OrderReason, string>
    )[r.reason];

  const loc = localeOf(settings.language);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <Ring done={doneAll} total={planned.length} label={t.today.ring(doneAll, planned.length)} />
        <div className="flex-1">
          <h2 className="text-xl font-semibold capitalize">{dayLabel(viewDay, loc)}</h2>
          <fieldset className="m-0 mt-1 flex min-w-0 gap-2 border-0 p-0">
            <legend className="sr-only">{t.today.today}</legend>
            <Chip active={!isToday} onClick={() => setViewDay(addDays(today, -1))}>
              {t.today.yesterday}
            </Chip>
            <Chip active={isToday} onClick={() => setViewDay(today)}>
              {t.today.today}
            </Chip>
          </fieldset>
        </div>
      </div>

      <fieldset className="m-0 flex min-w-0 gap-2 overflow-x-auto border-0 p-0 pb-1">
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

      {first ? (
        <section
          aria-labelledby="first-h"
          className="rounded-2xl border-2 border-accent bg-accent-soft p-4"
        >
          <h3 id="first-h" className="text-xs font-semibold tracking-wide text-accent uppercase">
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
              <span className="block text-lg font-semibold">{first.task.title}</span>
              <span className="block text-sm text-muted">
                {reasonText(first)} · {t.today.minutes(first.task.minutes)}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setWhy(true)}
            className="mt-1 min-h-11 text-sm font-medium text-accent underline"
          >
            {t.today.whyFirst}
          </button>
        </section>
      ) : (
        <p className="rounded-2xl border border-line bg-surface p-4 text-muted">
          {planned.length > 0 && doneAll === planned.length
            ? t.today.nothingLeft
            : isToday
              ? t.today.empty
              : t.today.nothingLeftPast}
        </p>
      )}

      <Dialog.Root open={why} onOpenChange={setWhy}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="sheet fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-xl rounded-t-3xl bg-bg p-5 pb-8">
            <Dialog.Title className="text-lg font-semibold">{t.today.whyTitle}</Dialog.Title>
            <Dialog.Description className="mt-2 text-muted">{t.today.whyBody}</Dialog.Description>
            <Dialog.Close className="mt-4 min-h-12 w-full rounded-xl bg-accent font-semibold text-on-accent">
              OK
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <section aria-labelledby="todo-h">
        <h3 id="todo-h" className="mb-2 text-sm font-semibold text-muted">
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
              ]}
              onToggle={() => toggle(r.task)}
              onEdit={() => onEdit(r.task)}
              done={false}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="done-h">
        <h3 id="done-h" className="mb-2 text-sm font-semibold text-muted">
          {isToday ? t.today.done : t.today.doneOn} · {doneRows.length}
        </h3>
        <ul className="flex flex-col gap-2">
          {doneRows.map(({ task, c }) => (
            <Row
              key={task.id}
              task={task}
              meta={[t.today.minutes(task.minutes), t.areas[task.area]]}
              onToggle={() => toggle(task, c)}
              onEdit={() => onEdit(task)}
              done
            />
          ))}
        </ul>
      </section>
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
  onEdit,
  done,
}: {
  task: Task;
  meta: (string | null)[];
  onToggle: () => void;
  onEdit: () => void;
  done: boolean;
}) {
  const t = useStrings();
  return (
    <li className="flex items-center rounded-xl border border-line bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-label={done ? t.today.untick(task.title) : t.today.tick(task.title)}
        aria-pressed={done}
        className="grid min-h-14 min-w-14 place-items-center"
      >
        <CheckIcon on={done} />
      </button>
      <button type="button" onClick={onEdit} className="min-h-14 flex-1 py-2 pr-4 text-left">
        <span className={`block font-medium ${done ? "text-muted line-through" : ""}`}>
          {task.title}
        </span>
        <span className="block text-xs text-muted">{meta.filter(Boolean).join(" · ")}</span>
      </button>
    </li>
  );
}
