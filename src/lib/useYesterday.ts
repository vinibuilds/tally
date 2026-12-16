import { useEffect, useState } from "react";
import { addDays } from "./day";
import { db } from "./db";
import { doneOn } from "./tally";

/**
 * Yesterday's tally, offered once per day on the first open of that day. Reads the database
 * itself rather than the screen's lists, which are still empty while they load.
 */
export function useYesterdayTally(today: string): number | null {
  const [shown, setShown] = useState<{ day: string; count: number } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const seen = await db.meta.get("tallyShown");
      if (!live || seen?.value === today) return;
      await db.meta.put({ key: "tallyShown", value: today });
      const [tasks, completions] = await Promise.all([
        db.tasks.toArray(),
        db.completions.toArray(),
      ]);
      const alive = new Set(tasks.filter((t) => t.deletedAt === null).map((t) => t.id));
      const count = doneOn(completions, alive, addDays(today, -1));
      if (live && count > 0) setShown({ day: today, count });
    })();
    return () => {
      live = false;
    };
  }, [today]);
  return shown?.day === today ? shown.count : null;
}
