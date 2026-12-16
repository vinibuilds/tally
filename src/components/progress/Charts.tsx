import type { Bucket, CalendarCell, CellState, Range, Tally } from "../../lib/stats";
import { useStrings } from "../../strings-context";
import { fmt } from "./format";

const W = 340;
const TOP = 22;
const BASE = 128;

function labelFor(b: Bucket, range: Range, locale: string): string {
  if (range === "week") return fmt(b.from, locale, { weekday: "short" });
  if (range === "month") return fmt(b.from, locale, { day: "numeric", month: "short" });
  return fmt(b.from, locale, { month: "narrow" });
}

function spoken(b: Bucket, range: Range, locale: string, t: ReturnType<typeof useStrings>) {
  const label =
    range === "week"
      ? fmt(b.from, locale, { weekday: "long", day: "numeric", month: "short" })
      : range === "month"
        ? t.progress.barMonth(fmt(b.from, locale, { day: "numeric", month: "short" }))
        : fmt(b.from, locale, { month: "long", year: "numeric" });
  if (b.state === "untracked") return t.progress.barUntracked(label);
  if (b.state === "none") return t.progress.barNone(label);
  return t.progress.barLabel(label, b.done, b.planned);
}

/** Bars of done ÷ planned. Untracked buckets are dashed, never zero-height, so a missing history is not read as a miss. */
export function BarChart({
  buckets,
  range,
  locale,
}: {
  buckets: Bucket[];
  range: Range;
  locale: string;
}) {
  const t = useStrings();
  const slot = W / buckets.length;
  const barW = Math.min(slot * 0.62, 34);
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} 156`} width="100%" aria-hidden="true" className="block">
        <title>{t.progress.history}</title>
        {buckets.map((b, i) => {
          const x = i * slot + (slot - barW) / 2;
          const h = BASE - TOP;
          const fill = b.state === "tracked" && b.planned > 0 ? (b.done / b.planned) * h : 0;
          const top =
            b.state !== "tracked"
              ? "–"
              : range === "year"
                ? `${Math.round((b.done / b.planned) * 100)}%`
                : `${b.done}/${b.planned}`;
          return (
            <g key={b.key}>
              {b.state === "untracked" ? (
                <rect
                  x={x}
                  y={TOP}
                  width={barW}
                  height={h}
                  rx="6"
                  fill="none"
                  stroke="var(--muted)"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
              ) : (
                <rect x={x} y={TOP} width={barW} height={h} rx="6" fill="var(--line)" />
              )}
              {fill > 0 && (
                <rect
                  x={x}
                  y={BASE - fill}
                  width={barW}
                  height={fill}
                  rx="6"
                  fill="var(--accent)"
                />
              )}
              {b.isCurrent && (
                <rect
                  x={x - 2}
                  y={TOP - 2}
                  width={barW + 4}
                  height={h + 4}
                  rx="8"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="1.5"
                />
              )}
              <text
                x={x + barW / 2}
                y={14}
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill={b.state === "tracked" ? "var(--fg)" : "var(--muted)"}
              >
                {top}
              </text>
              <text
                x={x + barW / 2}
                y={148}
                textAnchor="middle"
                fontSize="11"
                fill={b.isCurrent ? "var(--fg)" : "var(--muted)"}
                fontWeight={b.isCurrent ? "700" : "400"}
              >
                {labelFor(b, range, locale)}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="sr-only">
        {buckets.map((b) => (
          <li key={b.key}>{spoken(b, range, locale, t)}</li>
        ))}
      </ul>
      {buckets.some((b) => b.state === "untracked") && (
        <figcaption className="mt-1 text-xs text-muted">{t.progress.untrackedHelp}</figcaption>
      )}
    </figure>
  );
}

export function Meter({ done, total, label }: { done: number; total: number; label: string }) {
  const frac = total === 0 ? 0 : done / total;
  return (
    <svg
      viewBox="0 0 100 8"
      preserveAspectRatio="none"
      width="100%"
      height="8"
      role="img"
      aria-label={label}
      className="block"
    >
      <rect width="100" height="8" rx="4" fill="var(--line)" />
      {frac > 0 && <rect width={100 * frac} height="8" rx="4" fill="var(--accent)" />}
    </svg>
  );
}

export function AreaSplit({ split }: { split: Record<"work" | "routine" | "hobby", Tally> }) {
  const t = useStrings();
  return (
    <ul className="m-0 flex list-none flex-col gap-4 p-0">
      {(["work", "routine", "hobby"] as const).map((a) => {
        const v = split[a];
        return (
          <li key={a}>
            <div className="mb-1 flex items-baseline justify-between text-sm">
              <span className="font-medium">{t.areas[a]}</span>
              <span className="text-muted">
                {v.resolved === 0 ? t.progress.areaEmpty : `${v.done}/${v.resolved}`}
              </span>
            </div>
            <Meter
              done={v.done}
              total={v.resolved}
              label={t.progress.areaRow(t.areas[a], v.done, v.resolved)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Glyph shape carries the state as well as colour: filled, half, dashed or open ring. */
export function Glyph({ state }: { state: CellState }) {
  const t = useStrings();
  const title =
    state in t.progress.legend ? t.progress.legend[state as keyof typeof t.progress.legend] : "";
  const common = { width: 14, height: 14, viewBox: "0 0 14 14", "aria-hidden": true as const };
  if (state === "all")
    return (
      <svg {...common}>
        <title>{title}</title>
        <circle cx="7" cy="7" r="6" fill="var(--accent)" />
        <path
          d="M4 7.2l2 2 4-4.4"
          fill="none"
          stroke="var(--on-accent)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  if (state === "some")
    return (
      <svg {...common}>
        <title>{title}</title>
        <circle cx="7" cy="7" r="5.6" fill="none" stroke="var(--accent)" strokeWidth="1.4" />
        <path d="M7 1.4a5.6 5.6 0 0 0 0 11.2z" fill="var(--accent)" />
      </svg>
    );
  if (state === "missed")
    return (
      <svg {...common}>
        <title>{title}</title>
        <circle
          cx="7"
          cy="7"
          r="5.6"
          fill="none"
          stroke="var(--muted)"
          strokeWidth="1.4"
          strokeDasharray="2.4 2"
        />
      </svg>
    );
  if (state === "open")
    return (
      <svg {...common}>
        <title>{title}</title>
        <circle cx="7" cy="7" r="5.6" fill="none" stroke="var(--accent)" strokeWidth="2" />
      </svg>
    );
  return <span className="block h-3.5" />;
}

export function MonthCalendar({
  cells,
  weekdays,
  locale,
  today,
}: {
  cells: (CalendarCell | null)[];
  weekdays: string[];
  locale: string;
  today: string;
}) {
  const t = useStrings();
  return (
    <div>
      <div className="grid grid-cols-7 text-center text-xs text-muted" aria-hidden="true">
        {weekdays.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <ul className="m-0 mt-1 grid list-none grid-cols-7 gap-y-1 p-0">
        {cells.map((c, i) => {
          // biome-ignore lint/suspicious/noArrayIndexKey: leading blanks have no identity, only a position
          if (!c) return <li key={`blank-${i}`} aria-hidden="true" />;
          const day = fmt(c.day, locale, { weekday: "long", day: "numeric", month: "long" });
          const spokenText =
            c.state === "untracked"
              ? t.progress.cellUntracked(day)
              : c.state === "none"
                ? t.progress.cellNone(day)
                : t.progress.cell(day, c.tally.done, c.tally.planned);
          return (
            <li
              key={c.day}
              aria-label={spokenText}
              className="flex min-h-11 flex-col items-center justify-center gap-0.5"
            >
              <span
                aria-hidden="true"
                className={`text-sm ${c.day === today ? "font-bold text-fg" : c.state === "untracked" || c.state === "none" ? "text-muted" : "text-fg"}`}
              >
                {Number(c.day.slice(8))}
              </span>
              <Glyph state={c.state} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const monthLabel = (first: string, locale: string) =>
  fmt(first, locale, { month: "long", year: "numeric" });

export const shiftMonth = (first: string, n: number) => {
  const [y = 0, m = 1] = first.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
};
