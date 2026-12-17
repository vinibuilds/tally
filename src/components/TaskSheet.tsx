import * as Dialog from "@radix-ui/react-dialog";
import { type FormEvent, useRef, useState } from "react";
import { db } from "../lib/db";
import { keepStorage, resizePicture } from "../lib/pictures";
import {
  addPicture,
  addTask,
  overrideDay,
  removePicture,
  removeTask,
  restorePicture,
  restoreTask,
  updateTask,
} from "../lib/repo";
import {
  ALL_WEEKDAYS,
  AREAS,
  CATEGORIES,
  type CategoryId,
  type Importance,
  type Picture,
  type Settings,
  type Task,
} from "../lib/types";
import { livePictures, usePictureUrl } from "../lib/usePictureUrl";
import { useStrings } from "../strings-context";
import { useToast } from "./Toasts";
import { Chip } from "./ui";

export type SheetState = { kind: "add" } | { kind: "edit"; task: Task } | null;

const EFFORTS = [
  { key: "S", minutes: 15 },
  { key: "M", minutes: 30 },
  { key: "L", minutes: 60 },
] as const;

const field = "w-full min-h-11 rounded-xl border border-line bg-g0 px-3 text-strong";
const label = "mb-2 block text-sm font-medium text-muted";

export function TaskSheet({
  state,
  onClose,
  day,
  dayText,
  settings,
  tasks,
  pictures,
}: {
  state: SheetState;
  onClose: () => void;
  day: string;
  dayText: string;
  settings: Settings;
  tasks: Task[];
  pictures: Picture[];
}) {
  return (
    <Dialog.Root open={state !== null} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim fixed inset-0 z-40" />
        {state && (
          <TaskForm
            key={state.kind === "edit" ? state.task.id : "add"}
            state={state}
            onClose={onClose}
            day={day}
            dayText={dayText}
            settings={settings}
            tasks={tasks}
            pictures={pictures}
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
  pictures,
}: {
  state: NonNullable<SheetState>;
  onClose: () => void;
  day: string;
  dayText: string;
  settings: Settings;
  tasks: Task[];
  pictures: Picture[];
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

  const [pictureError, setPictureError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const mine = editing ? livePictures(pictures, editing.id) : [];

  async function pick(files: FileList | null) {
    if (!editing || !files) return;
    setPictureError(null);
    for (const file of files) {
      try {
        const small = await resizePicture(file);
        await keepStorage(db);
        const result = await addPicture(editing.id, small);
        if ("refused" in result) {
          setPictureError(result.refused === "cap" ? t.page.cap : t.page.tooBig);
          break;
        }
      } catch {
        setPictureError(t.page.unreadable);
      }
    }
    if (picker.current) picker.current.value = "";
  }

  async function dropPicture(id: string) {
    await removePicture(id);
    toast(t.page.pictureRemoved, () => restorePicture(id));
  }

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
      // Notes and pictures belong to the task, not to a day, so they save either way.
      if (notes !== editing.notes) await updateTask(editing.id, { notes });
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
      className="sheet max-h-[92dvh] glass-sheet fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-xl overflow-y-auto rounded-t-[30px] p-5 pb-8 before:mx-auto before:-mt-1 before:mb-3 before:block before:h-1 before:w-10 before:rounded-full before:bg-line before:content-[''] lg:top-1/2 lg:bottom-auto lg:left-1/2 lg:mx-0 lg:w-[560px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:border-b lg:p-7 lg:shadow-[0_40px_90px_-30px_rgb(0_0_0/60%)] lg:before:hidden"
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <Dialog.Title className="text-[22px] font-semibold tracking-tight text-strong">
            {editing ? t.add.editTitle : t.add.title}
            <span className="ml-2 text-sm font-normal text-muted">{t.add.forDay(dayText)}</span>
          </Dialog.Title>
          <Dialog.Close
            className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line bg-surface text-muted"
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
          </>
        )}

        {editing && (
          <>
            <div>
              <label className={label} htmlFor="task-notes">
                {t.add.notes}
              </label>
              <textarea
                id="task-notes"
                rows={6}
                maxLength={4000}
                aria-describedby="task-notes-hint"
                className={`${field} py-2 font-mono text-sm`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <p id="task-notes-hint" className="mt-1 text-xs text-muted">
                {t.page.markdownHint}
              </p>
            </div>
            <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
              <legend className={label}>{t.page.pictures}</legend>
              {mine.length > 0 && (
                <ul className="grid grid-cols-3 gap-2">
                  {mine.map((p) => (
                    <li key={p.id}>
                      <EditThumb picture={p} onRemove={() => dropPicture(p.id)} />
                    </li>
                  ))}
                </ul>
              )}
              <input
                ref={picker}
                id="task-picture"
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-label={t.page.addPicture}
                onChange={(e) => pick(e.target.files)}
              />
              <button
                type="button"
                onClick={() => picker.current?.click()}
                className="min-h-11 self-start rounded-full border border-line bg-surface px-4 text-[13px] font-medium"
              >
                {t.page.addPicture}
              </button>
              {pictureError && (
                <p role="alert" className="text-sm text-muted">
                  {pictureError}
                </p>
              )}
            </fieldset>
          </>
        )}

        <div className="flex gap-3">
          {editing && (
            <button
              type="button"
              onClick={remove}
              className="min-h-12 rounded-2xl border border-line px-5 font-medium text-muted"
            >
              {t.add.delete}
            </button>
          )}
          <button
            type="submit"
            className="min-h-12 flex-1 rounded-2xl bg-strong px-5 font-semibold text-bg"
          >
            {editing ? t.add.save : t.add.saveAdd}
          </button>
        </div>
      </form>
    </Dialog.Content>
  );
}

function EditThumb({ picture, onRemove }: { picture: Picture; onRemove: () => void }) {
  const t = useStrings();
  const url = usePictureUrl(picture.blob);
  return (
    <div className="relative aspect-square overflow-hidden rounded-[14px] border border-line">
      {url ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <p className="grid size-full place-items-center p-2 text-center text-xs text-muted">
          {t.page.otherDevice}
        </p>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={t.page.removePicture}
        className="absolute top-1 right-1 grid min-h-11 min-w-11 place-items-center rounded-full bg-fg text-bg"
      >
        ✕
      </button>
    </div>
  );
}
