import { useLiveQuery } from "dexie-react-hooks";
import { type FormEvent, useState } from "react";
import { db } from "../lib/db";
import { updateTask } from "../lib/repo";
import type { Task } from "../lib/types";
import { useStrings } from "../strings-context";

const askedKey = (id: string) => `cueAsked:${id}`;

/** Asks each routine once for its cue; "Not now" counts as an answer so it never nags. */
export function CuePrompt({ tasks }: { tasks: Task[] }) {
  const t = useStrings();
  const asked = useLiveQuery(() => db.meta.where("key").startsWith("cueAsked:").primaryKeys(), []);
  const [time, setTime] = useState("");
  const [place, setPlace] = useState("");
  if (!asked) return null;
  const task = tasks.find(
    (x) => x.deletedAt === null && x.weekdays !== null && !x.cue && !asked.includes(askedKey(x.id)),
  );
  if (!task) return null;

  async function finish(e?: FormEvent) {
    e?.preventDefault();
    if (!task) return;
    if (e) await updateTask(task.id, { cue: place.trim(), time: time || task.time });
    await db.meta.put({ key: askedKey(task.id), value: "1" });
    setTime("");
    setPlace("");
  }

  return (
    <form
      key={task.id}
      onSubmit={finish}
      aria-labelledby="cue-h"
      className="rounded-md border-[1.5px] border-line bg-surface p-4"
    >
      <h3 id="cue-h" className="font-semibold">
        {t.cue.title}
      </h3>
      <p className="mt-1 text-sm text-muted">{t.cue.intro(task.title)}</p>
      <label className="mt-3 block text-sm font-medium text-muted" htmlFor="cue-time">
        {t.cue.time}
      </label>
      <input
        id="cue-time"
        type="time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        className="mt-1 min-h-11 w-full rounded-md border-[1.5px] border-line bg-bg px-3"
      />
      <label className="mt-3 block text-sm font-medium text-muted" htmlFor="cue-place">
        {t.cue.place}
      </label>
      <input
        id="cue-place"
        value={place}
        onChange={(e) => setPlace(e.target.value)}
        placeholder={t.cue.placeholder}
        className="mt-1 min-h-11 w-full rounded-md border-[1.5px] border-line bg-bg px-3"
      />
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          className="min-h-11 flex-1 rounded-md bg-strong font-semibold text-bg"
        >
          {t.cue.save}
        </button>
        <button
          type="button"
          onClick={() => finish()}
          className="min-h-11 flex-1 rounded-md border-[1.5px] border-line font-medium"
        >
          {t.cue.skip}
        </button>
      </div>
    </form>
  );
}
