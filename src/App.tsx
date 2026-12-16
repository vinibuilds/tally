import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { AreasTab } from "./components/AreasTab";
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
  const stored = useLiveQuery(() => db.settings.get("main"), []);
  const settings = stored ?? DEFAULT_SETTINGS;
  const t = dictionaries[settings.language];

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const today = dayKey(now, settings.dayStart);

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
            className="min-h-12 rounded-xl bg-accent px-6 font-semibold text-on-accent"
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

  const tabs: Tab[] = ["today", "areas", "progress"];
  return (
    <StringsContext.Provider value={t}>
      <ToastProvider>
        <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col">
          <header className="flex items-center justify-between px-5 pt-5 pb-3">
            <div>
              <h1 className="text-2xl font-bold">{t.appName}</h1>
              <p className="text-xs text-muted" role="status" data-sync={sync.status}>
                {sync.status === "synced" && t.status.synced}
                {sync.status === "saved" && t.status.saved}
                {sync.status === "pending" && t.status.pending}
                {sync.status === "failed" && (
                  <>
                    {t.status.failed}{" "}
                    <button
                      type="button"
                      className="min-h-11 font-medium text-accent underline"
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
              className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line bg-surface"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
              </svg>
            </button>
          </header>

          <main className="flex-1 px-5 pb-40">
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
            className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
          >
            <div className="relative mx-auto flex max-w-xl">
              {tabs.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => setTab(id)}
                  className={`min-h-14 flex-1 text-sm font-medium ${tab === id ? "text-accent" : "text-muted"}`}
                >
                  {t.tabs[id]}
                </button>
              ))}
              {tab === "today" && (
                <button
                  type="button"
                  onClick={() => setSheet({ kind: "add" })}
                  aria-label={t.add.open}
                  className="absolute right-4 bottom-[4.25rem] grid size-14 place-items-center rounded-full bg-accent text-3xl leading-none text-on-accent shadow-lg"
                >
                  +
                </button>
              )}
            </div>
          </nav>

          <TaskSheet
            state={sheet}
            onClose={() => setSheet(null)}
            day={shown}
            dayText={dayLabel(shown, localeOf(settings.language))}
            settings={settings}
            tasks={tasks}
          />
          <SettingsSheet
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            settings={settings}
            sync={sync}
          />
        </div>
      </ToastProvider>
    </StringsContext.Provider>
  );
}
