import { activeCompletion, isDueOn } from "../lib/recurrence";
import type { Completion, Task } from "../lib/types";
import { useStrings } from "../strings-context";
import { Ring } from "./ui";

/** Placeholder until the Progress part: only today's ring is real. */
export function ProgressTab({
  tasks,
  completions,
  today,
}: {
  tasks: Task[];
  completions: Completion[];
  today: string;
}) {
  const t = useStrings();
  const planned = tasks.filter((x) => isDueOn(x, completions, today, today));
  const done = planned.filter((x) => activeCompletion(completions, x.id, today)).length;
  return (
    <div className="flex flex-col items-center gap-5 pt-6 text-center">
      <h2 className="sr-only">{t.progress.title}</h2>
      <Ring
        done={done}
        total={planned.length}
        size={140}
        label={t.today.ring(done, planned.length)}
      />
      <p className="text-sm font-medium">{t.progress.todayRing}</p>
      <p className="max-w-xs text-muted">{t.progress.soon}</p>
    </div>
  );
}
