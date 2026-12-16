import { useEffect, useRef, useState } from "react";
import { addDays } from "../lib/day";
import type { YearGrid } from "../lib/stats";
import { completesFive, tallyGroups } from "../lib/tally";

const STEP = 6;
const SIZE = 24;

/** One bundle: up to four strokes, and the slash across them once there are five. */
function Bundle({ strokes, slash, draw }: { strokes: number; slash: boolean; draw: boolean }) {
  return (
    <svg
      width={SIZE + 4}
      height={SIZE}
      viewBox={`-2 0 ${SIZE + 4} ${SIZE}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {Array.from({ length: strokes }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: strokes have no identity, only a position
        <path key={i} d={`M${3 + i * STEP} 3v18`} />
      ))}
      {slash && <path d="M0 18L24 6" className={draw ? "slash-draw" : undefined} />}
    </svg>
  );
}

/**
 * The day's count drawn as tally marks in groups of five. It is decoration: callers give the
 * count as text too. The fifth mark draws its slash once, and vibrates briefly where the device can.
 */
export function TallyMarks({ count, animate = false }: { count: number; animate?: boolean }) {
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

  const { full, rest } = tallyGroups(count);
  return (
    <span aria-hidden="true" className="flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-1">
      {Array.from({ length: full }, (_, i) => (
        <Bundle
          // biome-ignore lint/suspicious/noArrayIndexKey: bundles have no identity, only a position
          key={i}
          strokes={4}
          slash
          draw={drawing && rest === 0 && i === full - 1}
        />
      ))}
      {rest > 0 && <Bundle strokes={rest} slash={false} draw={false} />}
      {count === 0 && (
        <span className="text-line">
          <Bundle strokes={4} slash={false} draw={false} />
        </span>
      )}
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
            className="size-4 rounded-[3px]"
            style={{
              background: d ? SHADE[d.level] : "transparent",
              border: d
                ? isToday
                  ? "1.5px solid var(--strong)"
                  : "1.5px solid transparent"
                : "1.5px dashed var(--line)",
            }}
          />
        );
      })}
    </ul>
  );
}
