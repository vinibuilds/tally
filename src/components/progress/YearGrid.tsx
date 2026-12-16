import { useEffect, useRef, useState } from "react";
import { addDays } from "../../lib/day";
import type { YearGrid as Grid, GridDay, Level } from "../../lib/stats";
import { useStrings } from "../../strings-context";
import { TallyMarks } from "../Tally";
import { fmt } from "./format";

const CELL = 11;
const PITCH = 14;
const GAP = PITCH - CELL;
const TOP = 18;
/** Room around the outer squares for the picked day's outline. */
const EDGE = 2;
const LABELS = 30;
const SHADE = ["var(--g0)", "var(--g1)", "var(--g2)", "var(--g3)", "var(--g4)"];
const xOf = (col: number) => EDGE + col * PITCH;
const yOf = (row: number) => TOP + row * PITCH;

/** Untracked days are hollow and a zero day is a solid grey square, so a gap in history never reads as a day off. */
function Square({
  x,
  y,
  level,
  tracked,
}: {
  x: number;
  y: number;
  level: Level;
  tracked: boolean;
}) {
  if (!tracked)
    return (
      <rect
        x={x + 0.5}
        y={y + 0.5}
        width={CELL - 1}
        height={CELL - 1}
        rx="2"
        fill="none"
        stroke="var(--muted)"
        strokeOpacity="0.3"
      />
    );
  return <rect x={x} y={y} width={CELL} height={CELL} rx="2" fill={SHADE[level]} />;
}

const KEY_STEP: Record<string, number> = {
  ArrowLeft: -7,
  ArrowRight: 7,
  ArrowUp: -1,
  ArrowDown: 1,
};

/**
 * The whole grid is one control: a tap picks the square under the finger (squares are far below
 * 44 px, so the line under the grid says which day was picked). Left and right arrows move a
 * week, up and down a day, following the squares on screen.
 */
export function YearGrid({ grid, locale, today }: { grid: Grid; locale: string; today: string }) {
  const t = useStrings();
  const [picked, setPicked] = useState(today);
  const scroller = useRef<HTMLDivElement>(null);
  const first = grid.weeks[0]?.[0]?.day ?? today;
  const byDay = new Map<string, GridDay>();
  for (const week of grid.weeks) for (const d of week) if (d) byDay.set(d.day, d);
  const width = xOf(grid.weeks.length) - GAP + EDGE;
  const height = yOf(7) - GAP + EDGE;

  // Opens on the current week, the way GitHub's graph does on a narrow screen.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);

  const pick = (day: string) => {
    setPicked(day);
    const el = scroller.current;
    if (!el) return;
    const col = grid.weeks.findIndex((w) => w.some((d) => d?.day === day));
    const left = xOf(col);
    if (left < el.scrollLeft) el.scrollLeft = left - PITCH;
    else if (left + CELL > el.scrollLeft + el.clientWidth)
      el.scrollLeft = left + CELL - el.clientWidth + PITCH;
  };

  const pickAt = (e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // Half a gap on each side of a square still counts as that square.
    const col = Math.floor((e.clientX - box.left - EDGE + GAP / 2) / PITCH);
    const row = Math.min(6, Math.max(0, Math.floor((e.clientY - box.top - TOP + GAP / 2) / PITCH)));
    const day = grid.weeks[col]?.[row];
    if (day) setPicked(day.day);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = KEY_STEP[e.key];
    let next: string | null = null;
    if (step !== undefined) next = addDays(picked, step);
    else if (e.key === "Home") next = first;
    else if (e.key === "End") next = today;
    if (next === null) return;
    e.preventDefault();
    // ISO day keys sort as dates.
    pick(next < first ? first : next > today ? today : next);
  };

  const shown = byDay.get(picked);
  const label = fmt(picked, locale, { weekday: "long", day: "numeric", month: "short" });
  const readout = !shown?.tracked
    ? t.progress.cellUntracked(label)
    : t.progress.gridDay(label, shown.done);

  const months: { col: number; text: string }[] = [];
  grid.weeks.forEach((week, col) => {
    const monday = week[0]?.day;
    const before = grid.weeks[col - 1]?.[0]?.day;
    if (monday && (!before || monday.slice(0, 7) !== before.slice(0, 7)))
      months.push({ col, text: fmt(monday, locale, { month: "short" }) });
  });
  // The first column's month is cut short; its label would run into the next one.
  if (months.length > 1 && (months[1]?.col ?? 0) - (months[0]?.col ?? 0) < 3) months.shift();

  return (
    <div>
      <div className="flex">
        <svg
          width={LABELS}
          height={height}
          aria-hidden="true"
          className="block shrink-0"
          viewBox={`0 0 ${LABELS} ${height}`}
        >
          {[0, 2, 4].map((row) => (
            <text
              key={row}
              x="0"
              y={yOf(row) + 9}
              fontSize="10"
              fontFamily="var(--font-mono)"
              fill="var(--muted)"
            >
              {fmt(addDays("2026-12-14", row), locale, { weekday: "short" })}
            </text>
          ))}
        </svg>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset groups form fields; this is one picture of days */}
        <div
          ref={scroller}
          role="group"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the grid takes arrow keys, so it needs focus
          tabIndex={0}
          aria-label={t.progress.gridLabel}
          aria-describedby="grid-readout"
          onKeyDown={onKey}
          className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden rounded-sm pb-1"
        >
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            aria-hidden="true"
            className="block cursor-pointer"
            onClick={pickAt}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse") pickAt(e);
            }}
          >
            {months.map((m) => (
              <text
                key={m.col}
                x={xOf(m.col)}
                y="11"
                fontSize="11"
                fontFamily="var(--font-mono)"
                fill="var(--muted)"
              >
                {m.text}
              </text>
            ))}
            {grid.weeks.map((week, col) =>
              week.map((d, row) =>
                d ? (
                  <g key={d.day} data-day={d.day}>
                    <Square x={xOf(col)} y={yOf(row)} level={d.level} tracked={d.tracked} />
                    {d.day === picked && (
                      <rect
                        x={xOf(col) - 1.5}
                        y={yOf(row) - 1.5}
                        width={CELL + 3}
                        height={CELL + 3}
                        rx="3"
                        fill="none"
                        stroke="var(--strong)"
                        strokeWidth="1.5"
                      />
                    )}
                  </g>
                ) : null,
              ),
            )}
          </svg>
        </div>
      </div>
      <p id="grid-readout" aria-live="polite" className="mt-2 font-mono text-sm font-medium">
        {readout}
      </p>
      {shown?.tracked && shown.done > 0 && (
        <div className="mt-1">
          <TallyMarks count={shown.done} />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <svg width={CELL} height={CELL} aria-hidden="true">
            <Square x={0} y={0} level={0} tracked={false} />
          </svg>
          {t.progress.untracked}
        </span>
        <span className="flex items-center gap-1">
          {t.progress.less}
          <svg width={5 * PITCH - GAP} height={CELL} aria-hidden="true" className="mx-0.5">
            {([0, 1, 2, 3, 4] as const).map((l) => (
              <Square key={l} x={l * PITCH} y={0} level={l} tracked />
            ))}
          </svg>
          {t.progress.more}
        </span>
      </div>
    </div>
  );
}
