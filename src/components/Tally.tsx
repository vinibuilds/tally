import { useEffect, useRef, useState } from "react";
import { addDays } from "../lib/day";
import type { YearGrid } from "../lib/stats";
import { completesFive } from "../lib/tally";

const STEP = 11;
const WIDTH = 46;
const HEIGHT = 34;

type Cell = { slash: boolean; lit: boolean; draw: boolean };

/** One bundle: up to four strokes, and the slash across them once the fifth cell exists. */
function Bundle({ cells }: { cells: Cell[] }) {
  const paths = cells.map((c, i) => ({
    ...c,
    d: c.slash ? `M1 27L${WIDTH - 1} 7` : `M${3 + i * STEP} 3v28`,
  }));
  // Dim strokes go first so a lit one is never covered by a dim neighbour.
  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      fill="none"
      strokeWidth="3.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {[false, true].flatMap((lit) =>
        paths
          .map((c, i) => ({ c, i }))
          .filter(({ c }) => c.lit === lit)
          .map(({ c, i }) => (
            <path
              key={i}
              d={c.d}
              className={`${lit ? "mark-lit" : "mark-dim"}${c.draw ? " slash-draw" : ""}`}
            />
          )),
      )}
    </svg>
  );
}

/**
 * The day's count drawn as light: lit strokes for what is done, dim ones for what is left, in groups
 * of five (four strokes and a slash). `total` is how many there will be; without it every mark is lit.
 * It is decoration: callers give the count as text too. The fifth mark draws its slash once, and
 * vibrates briefly where the device can.
 */
export function TallyMarks({
  count,
  total,
  animate = false,
}: {
  count: number;
  total?: number;
  animate?: boolean;
}) {
  const before = useRef(count);
  // Held in state so the class survives re-renders at the same count; the CSS animation then runs once.
  const [slashAt, setSlashAt] = useState<number | null>(null);
  const fifth = animate && completesFive(before.current, count);
  useEffect(() => {
    const landed = animate && completesFive(before.current, count);
    if (landed && typeof navigator.vibrate === "function") navigator.vibrate(10);
    setSlashAt(landed ? count : null);
    before.current = count;
  }, [count, animate]);
  const drawing = fifth || (animate && slashAt === count);

  const cells = Math.max(total ?? count, count, 4 * Number(count === 0));
  const bundles = Array.from({ length: Math.ceil(cells / 5) }, (_, g) =>
    Array.from({ length: Math.min(5, cells - g * 5) }, (_, j): Cell => {
      const i = g * 5 + j;
      return { slash: j === 4, lit: i < count, draw: drawing && j === 4 && i === count - 1 };
    }),
  );
  return (
    <span aria-hidden="true" className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
      {bundles.map((group, g) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bundles have no identity, only a position
        <Bundle key={g} cells={group} />
      ))}
    </span>
  );
}

const SHADE = ["var(--g0)", "var(--g1)", "var(--g2)", "var(--g3)", "var(--g4)"];

/** This week's seven days, Monday first: future days hollow, today outlined, darker with more ticks. */
export function WeekStrip({
  grid,
  today,
  label,
  dayLabel,
}: {
  grid: YearGrid;
  today: string;
  label: string;
  dayLabel: (day: string, done: number) => string;
}) {
  const week = grid.weeks[grid.weeks.length - 1] ?? [];
  const monday = week[0]?.day ?? today;
  return (
    <ul aria-label={label} className="m-0 flex list-none gap-1 p-0">
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(monday, i);
        const d = week[i];
        const isToday = day === today;
        return (
          <li
            key={day}
            aria-label={d ? dayLabel(day, d.done) : undefined}
            className="size-[15px] rounded-[5px]"
            style={{
              background: d ? SHADE[d.level] : "transparent",
              border: d
                ? isToday
                  ? "1.5px solid var(--strong)"
                  : "1.5px solid transparent"
                : "1.5px dashed var(--muted)",
            }}
          />
        );
      })}
    </ul>
  );
}
