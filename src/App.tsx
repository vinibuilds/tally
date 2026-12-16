import { useLiveQuery } from "dexie-react-hooks";
import { type ReactNode, useEffect, useState } from "react";
import { AreasTab } from "./components/AreasTab";
import { CalendarIcon, GridIcon, PlusIcon, SlidersIcon, TagIcon } from "./components/Icons";
import { ProgressTab } from "./components/ProgressTab";
import { SettingsSheet } from "./components/SettingsSheet";
import { type SheetState, TaskSheet } from "./components/TaskSheet";
import { ToastProvider } from "./components/Toasts";
import { TodayTab } from "./components/TodayTab";
import { dayKey, dayLabel } from "./lib/day";
import { db } from "./lib/db";
import { ensureSeed } from "./lib/seed";
import { dictionaries, localeOf } from "./lib/strings";
import { DEFAULT_SETTINGS } from "./lib/types";
import { useSync } from "./lib/useSync";
import { useYesterdayTally } from "./lib/useYesterday";
import { StringsContext } from "./strings-context";

type Tab = "today" | "areas" | "progress";

export function App() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the seed after a retry
  useEffect(() => {
    ensureSeed().then(
      () => setReady(true),
      () => setFailed(true),
    );
  }, [attempt]);

  const sync = useSync();
  const tasks = useLiveQuery(() => db.tasks.toArray(), [], []);
  const completions = useLiveQuery(() => db.completions.toArray(), [], []);
  const pictures = useLiveQuery(() => db.pictures.toArray(), [], []);
  const notes = useLiveQuery(() => db.notes.toArray(), [], []);
  const claudeLog = useLiveQuery(() => db.claudeLog.toArray(), [], []);
  const stored = useLiveQuery(() => db.settings.get("main"), []);
  const settings = stored ?? DEFAULT_SETTINGS;
  const t = dictionaries[settings.language];

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const today = dayKey(now, settings.dayStart);

  const yesterdayTally = useYesterdayTally(today);
  const [tab, setTab] = useState<Tab>("today");
  const [viewDay, setViewDay] = useState<string | null>(null);
  const shown = viewDay ?? today;
  const [sheet, setSheet] = useState<SheetState>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    document.documentElement.lang = settings.language === "pt-BR" ? "pt-BR" : "en";
  }, [settings.language]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        el.closest("input, textarea, select, [role=dialog]")
      )
        return;
      if (e.key === "n") {
        e.preventDefault();
        setTab("today");
        setSheet({ kind: "add" });
      } else if (e.key === " " && el === document.body) {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>("#first-h + button")?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (failed) {
    return (
      <StringsContext.Provider value={t}>
        <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
          <p>{t.error.generic}</p>
          <button
            type="button"
            className="min-h-12 rounded-md bg-strong px-6 font-semibold text-bg"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            {t.error.retry}
          </button>
        </main>
      </StringsContext.Provider>
    );
  }
  if (!ready || !stored) return null;

  return (
    <StringsContext.Provider value={t}>
      <ToastProvider>
        <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col lg:max-w-none">
          <header className="flex items-center justify-between px-5 pt-5 pb-3 lg:fixed lg:top-0 lg:left-0 lg:z-40 lg:w-60 lg:pt-6">
            <div>
              <h1 className="font-display text-3xl font-bold">{t.appName}</h1>
              <p className="font-mono text-xs text-muted" role="status" data-sync={sync.status}>
                {sync.status === "synced" && t.status.synced}
                {sync.status === "saved" && t.status.saved}
                {sync.status === "pending" && t.status.pending}
                {sync.status === "failed" && (
                  <>
                    {t.status.failed}{" "}
                    <button
                      type="button"
                      className="min-h-11 font-medium underline"
                      onClick={sync.retry}
                    >
                      {t.status.retry}
                    </button>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t.settings.open}
              className="grid min-h-11 min-w-11 place-items-center rounded-md border-[1.5px] border-line bg-surface"
            >
              <SlidersIcon />
            </button>
          </header>

          <main className="flex-1 px-5 pb-28 lg:ml-60 lg:pt-8 lg:w-[calc(100%-15rem)] lg:max-w-5xl lg:px-8 lg:pb-12">
            {tab === "today" && (
              <TodayTab
                tasks={tasks}
                completions={completions}
                settings={settings}
                today={today}
                now={now}
                viewDay={shown}
                setViewDay={setViewDay}
                onEdit={(task) => setSheet({ kind: "edit", task })}
                yesterdayTally={yesterdayTally}
                pictures={pictures}
                userId={sync.userId}
                notes={notes}
                claudeLog={claudeLog}
              />
            )}
            {tab === "areas" && <AreasTab tasks={tasks} settings={settings} />}
            {tab === "progress" && (
              <ProgressTab
                tasks={tasks}
                completions={completions}
                settings={settings}
                today={today}
              />
            )}
          </main>

          <nav
            aria-label={t.nav}
            className="fixed inset-x-0 bottom-0 z-30 border-t-[1.5px] border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:right-auto lg:w-60 lg:border-t-0 lg:border-r-[1.5px] lg:pt-28 lg:pb-6"
          >
            <div className="mx-auto flex max-w-xl items-stretch lg:max-w-none lg:flex-col lg:gap-1 lg:px-3">
              {(["today", "areas"] as const).map((id) => (
                <TabButton key={id} id={id} current={tab} onPick={setTab} label={t.tabs[id]}>
                  {id === "today" ? <CalendarIcon date={Number(today.slice(8))} /> : <TagIcon />}
                </TabButton>
              ))}
              <button
                type="button"
                onClick={() => setSheet({ kind: "add" })}
                aria-label={t.add.open}
                className="flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-fg lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:px-2"
              >
                <span className="grid size-9 place-items-center rounded-md border-[1.5px] border-strong bg-bg lg:ml-1 shadow-[2px_2px_0_var(--shadow)]">
                  <PlusIcon />
                </span>
                <span className="font-mono text-[11px] font-medium">{t.add.short}</span>
              </button>
              <TabButton id="progress" current={tab} onPick={setTab} label={t.tabs.progress}>
                <GridIcon />
              </TabButton>
            </div>
          </nav>

          <TaskSheet
            state={sheet}
            onClose={() => setSheet(null)}
            day={shown}
            dayText={dayLabel(shown, localeOf(settings.language))}
            settings={settings}
            tasks={tasks}
            pictures={pictures}
          />
          <SettingsSheet
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            settings={settings}
            sync={sync}
            lastClaudeUse={claudeLog.find((r) => r.op === "use")?.at ?? null}
          />
        </div>
      </ToastProvider>
    </StringsContext.Provider>
  );
}

/** The current tab's icon sits on the yellow block: yellow means "do this", and this is where you are. */
function TabButton({
  id,
  current,
  onPick,
  label,
  children,
}: {
  id: Tab;
  current: Tab;
  onPick: (id: Tab) => void;
  label: string;
  children: ReactNode;
}) {
  const on = current === id;
  return (
    <button
      type="button"
      aria-current={on ? "page" : undefined}
      onClick={() => onPick(id)}
      className={`flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:px-2 ${on ? "text-fg" : "text-muted"}`}
    >
      <span
        className={`grid h-9 w-11 place-items-center rounded-md ${on ? "bg-accent text-on-accent" : ""}`}
      >
        {children}
      </span>
      <span className="font-mono text-[11px] font-medium">{label}</span>
    </button>
  );
}
