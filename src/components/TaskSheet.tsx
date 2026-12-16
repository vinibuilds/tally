import * as Dialog from "@radix-ui/react-dialog";
import { type FormEvent, useState } from "react";
import { addTask, overrideDay, removeTask, restoreTask, updateTask } from "../lib/repo";
import {
  ALL_WEEKDAYS,
  AREAS,
  CATEGORIES,
  type CategoryId,
  type Importance,
  type Settings,
  type Task,
} from "../lib/types";
import { useStrings } from "../strings-context";
import { useToast } from "./Toasts";
import { Chip } from "./ui";

export type SheetState = { kind: "add" } | { kind: "edit"; task: Task } | null;

const EFFORTS = [
  { key: "S", minutes: 15 },
  { key: "M", minutes: 30 },
  { key: "L", minutes: 60 },
] as const;

const field = "w-full min-h-11 rounded-xl border border-line bg-surface px-3";
const label = "mb-2 block text-sm font-medium text-muted";

export function TaskSheet({
  state,
  onClose,
  day,
  dayText,
  settings,
  tasks,
}: {
  state: SheetState;
  onClose: () => void;
  day: string;
  dayText: string;
  settings: Settings;
  tasks: Task[];
}) {
  return (
    <Dialog.Root open={state !== null} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        {state && (
          <TaskForm
            key={state.kind === "edit" ? state.task.id : "add"}
            state={state}
            onClose={onClose}
            day={day}
            dayText={dayText}
            settings={settings}
            tasks={tasks}
          />
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TaskForm({
  state,
  onClose,
  day,
  dayText,
  settings,
  tasks,
}: {
  state: NonNullable<SheetState>;
  onClose: () => void;
  day: string;
  dayText: string;
  settings: Settings;
  tasks: Task[];
}) {
  const t = useStrings();
  const toast = useToast();
  const editing = state.kind === "edit" ? state.task : null;
  const recurring = editing?.weekdays != null;
  const [scope, setScope] = useState<"today" | "always">(recurring ? "today" : "always");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [category, setCategory] = useState<CategoryId>(editing?.category ?? "other");
  const [area, setArea] = useState(editing?.area ?? settings.categoryAreas.other);
  const [minutes, setMinutes] = useState(editing?.minutes ?? 30);
  const [importance, setImportance] = useState<Importance>(editing?.importance ?? 2);
  const [time, setTime] = useState(editing?.time ?? "");
  const [weekdays, setWeekdays] = useState<number[]>(editing?.weekdays ?? []);
  const [deadline, setDeadline] = useState(editing?.deadline ?? "");
  const [cue, setCue] = useState(editing?.cue ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");

  const justToday = recurring && scope === "today";
  const recents = [
    ...new Map(
      tasks
        .filter((x) => x.deletedAt === null)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((x) => [x.title, x]),
    ).values(),
  ]
    .filter((x) => x.title !== title)
    .slice(0, 5);

  const pickCategory = (c: CategoryId) => {
    setCategory(c);
    setArea(settings.categoryAreas[c]);
    if (!title.trim() && c !== "other") setTitle(t.categories[c]);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = title.trim();
    if (!name) return;
    if (editing && justToday) {
      await overrideDay(editing, day, { time: time || null, importance });
    } else if (editing) {
      await updateTask(editing.id, {
        title: name,
        category,
        area,
        minutes,
        importance,
        time: time || null,
        weekdays: weekdays.length ? weekdays : null,
        day: weekdays.length ? null : (editing.day ?? day),
        deadline: deadline || null,
        cue,
        notes,
      });
    } else {
      const created = await addTask({
        title: name,
        category,
        area,
        minutes,
        importance,
        time: time || null,
        weekdays: weekdays.length ? weekdays : null,
        day: weekdays.length ? null : day,
        deadline: deadline || null,
        cue,
        notes,
      });
      toast(t.toast.added(name), () => removeTask(created.id));
    }
    onClose();
  }

  async function remove() {
    if (!editing) return;
    if (justToday) {
      const before = editing.overrides[day];
      await overrideDay(editing, day, { skip: true });
      toast(t.toast.deleted(editing.title), () =>
        overrideDay(
          { ...editing, overrides: { ...editing.overrides, [day]: { ...before, skip: true } } },
          day,
          { skip: false },
        ),
      );
    } else {
      await removeTask(editing.id);
      toast(t.toast.deleted(editing.title), () => restoreTask(editing.id));
    }
    onClose();
  }

  return (
    <Dialog.Content
      onOpenAutoFocus={(e) => {
        const el = document.getElementById("task-title");
        if (el) {
          e.preventDefault();
          el.focus();
        }
      }}
      className="sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-bg p-5 pb-8 shadow-2xl"
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <Dialog.Title className="text-lg font-semibold">
            {editing ? t.add.editTitle : t.add.title}
            <span className="ml-2 text-sm font-normal text-muted">{t.add.forDay(dayText)}</span>
          </Dialog.Title>
          <Dialog.Close
            className="min-h-11 min-w-11 rounded-full text-muted"
            aria-label={t.add.close}
          >
            ✕
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">{t.add.text}</Dialog.Description>

        {recurring && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className={label}>{t.add.scope}</legend>
            <Chip active={scope === "today"} onClick={() => setScope("today")}>
              {t.add.justToday}
            </Chip>
            <Chip active={scope === "always"} onClick={() => setScope("always")}>
              {t.add.everyTime}
            </Chip>
          </fieldset>
        )}

        {!justToday && (
          <div>
            <label className={label} htmlFor="task-title">
              {t.add.text}
            </label>
            <input
              id="task-title"
              className={field}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.add.placeholder}
            />
            {!editing && recents.length > 0 && (
              <fieldset className="m-0 mt-2 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
                <legend className="sr-only">{t.add.recent}</legend>
                {recents.map((r) => (
                  <Chip
                    key={r.id}
                    onClick={() => {
                      setTitle(r.title);
                      setCategory(r.category);
                      setArea(r.area);
                      setMinutes(r.minutes);
                    }}
                  >
                    {r.title}
                  </Chip>
                ))}
              </fieldset>
            )}
          </div>
        )}

        {!justToday && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className={label}>{t.add.category}</legend>
            {CATEGORIES.map((c) => (
              <Chip key={c} active={category === c} onClick={() => pickCategory(c)}>
                {t.categories[c]}
              </Chip>
            ))}
          </fieldset>
        )}

        {!justToday && category === "other" && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className={label}>{t.add.area}</legend>
            {AREAS.map((a) => (
              <Chip key={a} active={area === a} onClick={() => setArea(a)}>
                {t.areas[a]}
              </Chip>
            ))}
          </fieldset>
        )}

        {!justToday && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className={label}>{t.add.effort}</legend>
            {EFFORTS.map((e) => (
              <Chip
                key={e.key}
                active={minutes === e.minutes}
                onClick={() => setMinutes(e.minutes)}
              >
                {t.add[e.key]}
              </Chip>
            ))}
            {!EFFORTS.some((e) => e.minutes === minutes) && (
              <Chip active>{t.today.minutes(minutes)}</Chip>
            )}
          </fieldset>
        )}

        <fieldset className="flex flex-wrap gap-2">
          <legend className={label}>{t.add.importance}</legend>
          {([1, 2, 3] as const).map((i) => (
            <Chip key={i} active={importance === i} onClick={() => setImportance(i)}>
              {i === 1 ? t.add.low : i === 2 ? t.add.normal : t.add.high}
            </Chip>
          ))}
        </fieldset>

        <div>
          <label className={label} htmlFor="task-time">
            {t.add.time}
          </label>
          <div className="flex gap-2">
            <input
              id="task-time"
              type="time"
              className={field}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
            {time && <Chip onClick={() => setTime("")}>{t.add.noTime}</Chip>}
          </div>
        </div>

        {!justToday && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className={label}>{t.add.repeat}</legend>
            <Chip active={weekdays.length === 0} onClick={() => setWeekdays([])}>
              {t.add.repeatNone}
            </Chip>
            {ALL_WEEKDAYS.map((d) => (
              <Chip
                key={d}
                active={weekdays.includes(d)}
                onClick={() =>
                  setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()))
                }
              >
                {t.add.weekdays[d]}
              </Chip>
            ))}
          </fieldset>
        )}

        {editing && !justToday && (
          <>
            <div>
              <label className={label} htmlFor="task-deadline">
                {t.add.deadline}
              </label>
              <input
                id="task-deadline"
                type="date"
                className={field}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>
            <div>
              <label className={label} htmlFor="task-cue">
                {t.add.cue}
              </label>
              <input
                id="task-cue"
                className={field}
                value={cue}
                onChange={(e) => setCue(e.target.value)}
                placeholder={t.add.cuePlaceholder}
              />
            </div>
            <div>
              <label className={label} htmlFor="task-notes">
                {t.add.notes}
              </label>
              <textarea
                id="task-notes"
                rows={3}
                className={`${field} py-2`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="flex gap-3">
          {editing && (
            <button
              type="button"
              onClick={remove}
              className="min-h-12 rounded-xl border border-line px-5 font-medium text-muted"
            >
              {t.add.delete}
            </button>
          )}
          <button
            type="submit"
            className="min-h-12 flex-1 rounded-xl bg-accent px-5 font-semibold text-on-accent"
          >
            {editing ? t.add.save : t.add.saveAdd}
          </button>
        </div>
      </form>
    </Dialog.Content>
  );
}
