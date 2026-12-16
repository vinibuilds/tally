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
import { Ring } from "./ui";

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
    <section aria-labelledby={id} className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 id={id} className="text-base font-semibold">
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

  const todayTally = tallyDays(ctx, [today]);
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
    <div className="flex flex-col gap-4 pt-2">
      <h2 className="sr-only">{t.progress.title}</h2>

      <section
        aria-label={t.progress.todayRing}
        className="flex items-center gap-5 rounded-2xl border border-line bg-surface p-4"
      >
        <Ring
          done={todayTally.done}
          total={todayTally.planned}
          size={96}
          label={t.progress.ringLabel(todayTally.done, todayTally.planned)}
        />
        <div className="min-w-0">
          <p className="text-lg font-semibold">{t.progress.headline(running)}</p>
          <p className="text-sm text-muted">
            {overall && overall.resolved > 0 && first
              ? t.progress.consistency(
                  overall.done,
                  overall.resolved,
                  fmt(first, locale, { day: "numeric", month: "short" }),
                )
              : t.progress.noHistory}
          </p>
        </div>
      </section>

      <Section id="habits-h" title={t.progress.habits}>
        {habits.length === 0 ? (
          <p className="text-sm text-muted">{t.progress.noHabits}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {habits.map((h) => (
              <li key={h.task.id} aria-label={h.task.title}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{h.task.title}</span>
                  <span className="text-sm font-semibold">{t.progress.streak(h.streak)}</span>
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
                className={`min-h-11 rounded-full border px-3 text-sm font-medium ${
                  range === r
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-surface text-fg"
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
        id="grid-h"
        title={t.progress.grid}
        aside={<span className="text-sm text-muted">{t.progress.gridTotal(grid.total)}</span>}
      >
        <YearGrid grid={grid} locale={locale} today={today} />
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
