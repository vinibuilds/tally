import { useState } from "react";
import { addDays } from "../lib/day";
import {
  areaSplit,
  bucketsFor,
  type Ctx,
  daysBetween,
  firstTracked,
  habitStats,
  habitsOf,
  monthGrid,
  monthStart,
  type Range,
  tallyDays,
  yearGrid,
} from "../lib/stats";
import { localeOf } from "../lib/strings";
import type { Completion, Settings, Task } from "../lib/types";
import { useStrings } from "../strings-context";
import {
  AreaSplit,
  BarChart,
  Glyph,
  Meter,
  MonthCalendar,
  monthLabel,
  shiftMonth,
} from "./progress/Charts";
import { fmt } from "./progress/format";
import { YearGrid } from "./progress/YearGrid";
import { TallyMarks } from "./Tally";

const RANGES: Range[] = ["week", "month", "year"];

function Section({
  id,
  title,
  children,
  aside,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3
          id={id}
          className="font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase"
        >
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function ProgressTab({
  tasks,
  completions,
  settings,
  today,
}: {
  tasks: Task[];
  completions: Completion[];
  settings: Settings;
  today: string;
}) {
  const t = useStrings();
  const locale = localeOf(settings.language);
  const ctx: Ctx = { tasks, completions, today, dayStart: settings.dayStart };
  const [range, setRange] = useState<Range>("week");
  const [month, setMonth] = useState(() => monthStart(today));

  const first = firstTracked(ctx);
  const overall = first ? tallyDays(ctx, daysBetween(first, today)) : null;
  const habits = habitsOf(ctx).map((h) => habitStats(h, ctx));
  const running = habits.filter((h) => h.streak > 0).length;
  const buckets = bucketsFor(range, ctx);
  const split = areaSplit(range, ctx);
  const grid = yearGrid(ctx);
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    fmt(addDays("2026-12-14", i), locale, { weekday: "narrow" }),
  );
  const chartTitle = {
    week: t.progress.chartWeek,
    month: t.progress.chartMonth,
    year: t.progress.chartYear,
  }[range];

  return (
    <div className="flex flex-col gap-4 pt-2 lg:grid lg:grid-cols-2 lg:items-start">
      <h2 className="sr-only">{t.progress.title}</h2>

      <section aria-labelledby="grid-h" className="card p-4 lg:col-span-2">
        <h3 id="grid-h" className="sr-only">
          {t.progress.grid}
        </h3>
        <p id="year-total" className="m-0 flex items-baseline gap-3">
          <span className="text-[54px] leading-[0.9] font-semibold tracking-[-0.04em] text-strong tabular-nums">
            {grid.total}
          </span>
          <span className="font-mono text-sm text-muted">{t.progress.yearTotal(grid.total)}</span>
        </p>
        <p className="mt-2 mb-4 text-sm text-muted">
          {t.progress.headline(running)}
          {overall && overall.resolved > 0 && first
            ? ` · ${t.progress.consistency(
                overall.done,
                overall.resolved,
                fmt(first, locale, { day: "numeric", month: "short" }),
              )}`
            : ` · ${t.progress.noHistory}`}
        </p>
        <YearGrid grid={grid} locale={locale} today={today} />
      </section>

      <Section id="habits-h" title={t.progress.habits}>
        {habits.length === 0 ? (
          <p className="text-sm text-muted">{t.progress.noHabits}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {habits.map((h) => (
              <li key={h.task.id} aria-label={h.task.title}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-strong">{h.task.title}</span>
                  <span className="font-mono text-sm font-semibold">
                    {t.progress.streak(h.streak)}
                  </span>
                </div>
                <p className="mb-1 text-xs text-muted">
                  {h.atRisk
                    ? t.progress.atRisk
                    : h.streak > 0
                      ? t.progress.onTrack
                      : t.progress.freshStart}
                  {" · "}
                  {t.progress.best(h.best)}
                </p>
                {h.streak > 0 && (
                  <div className="my-1.5">
                    <TallyMarks count={h.streak} />
                  </div>
                )}
                <Meter
                  done={h.done30}
                  total={h.due30}
                  label={h.due30 === 0 ? t.progress.noDays : t.progress.ofDays(h.done30, h.due30)}
                />
                <p className="mt-1 text-xs text-muted">
                  {h.due30 === 0 ? t.progress.noDays : t.progress.ofDays(h.done30, h.due30)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        id="history-h"
        title={chartTitle}
        aside={
          <fieldset className="m-0 flex min-w-0 gap-1 border-0 p-0">
            <legend className="sr-only">{t.progress.range}</legend>
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={`min-h-11 rounded-full border px-3.5 text-[13px] font-medium ${
                  range === r ? "border-strong bg-strong text-bg" : "border-line bg-surface text-fg"
                }`}
              >
                {t.progress[r]}
              </button>
            ))}
          </fieldset>
        }
      >
        <BarChart buckets={buckets} range={range} locale={locale} />
      </Section>

      <Section id="areas-h" title={t.progress.areas}>
        <AreaSplit split={split} />
      </Section>

      <Section
        id="calendar-h"
        title={monthLabel(month, locale)}
        aside={
          <div className="flex gap-1">
            <button
              type="button"
              aria-label={t.progress.prevMonth}
              onClick={() => setMonth(shiftMonth(month, -1))}
              className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label={t.progress.nextMonth}
              onClick={() => setMonth(shiftMonth(month, 1))}
              className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line"
            >
              ›
            </button>
          </div>
        }
      >
        <MonthCalendar
          cells={monthGrid(month, ctx)}
          weekdays={weekdays}
          locale={locale}
          today={today}
        />
        <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted">
          {(["all", "some", "missed", "open"] as const).map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <Glyph state={k} />
              {t.progress.legend[k]}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
