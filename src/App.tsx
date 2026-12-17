import { useLiveQuery } from "dexie-react-hooks";
import { type ReactNode, useEffect, useState } from "react";
import { AreasTab } from "./components/AreasTab";
import { CalendarIcon, GridIcon, PlusIcon, SlidersIcon, TagIcon } from "./components/Icons";
import { ProgressTab } from "./components/ProgressTab";
import { SettingsSheet } from "./components/SettingsSheet";
import { SignInScreen } from "./components/SignInScreen";
import { type SheetState, TaskSheet } from "./components/TaskSheet";
import { ToastProvider } from "./components/Toasts";
import { TodayTab } from "./components/TodayTab";
import { dayKey, dayLabel, deviceTimeZone } from "./lib/day";
import { db } from "./lib/db";
import { fillTimeZone } from "./lib/repo";
import { ensureSeed } from "./lib/seed";
import { dictionaries, localeOf } from "./lib/strings";
import { hasStoredSession } from "./lib/supabase";
import { DEFAULT_SETTINGS } from "./lib/types";
import { useSync } from "./lib/useSync";
import { useYesterdayTally } from "./lib/useYesterday";
import { StringsContext } from "./strings-context";

/** Set when the person chose to keep going without an account on this device. */
const SKIP_KEY = "tally.skipSignIn";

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

  // Claude has no clock of the person's own, so their zone is stored once, from this device, and stays editable.
  useEffect(() => {
    if (stored && !stored.timeZone) fillTimeZone(deviceTimeZone());
  }, [stored]);

  const [skipped, setSkipped] = useState(() => localStorage.getItem(SKIP_KEY) === "1");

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
            className="min-h-12 rounded-2xl bg-strong px-6 font-semibold text-bg"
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

  // A device that stores a session opens at once, offline too: its token may have expired, and checking it
  // with Supabase would hold the screen. Only the return from a sign-in waits, until its code is exchanged.
  if (sync.available && !sync.loaded && new URLSearchParams(location.search).has("code"))
    return null;
  if (sync.available && sync.email === null && !hasStoredSession() && !skipped)
    return (
      <StringsContext.Provider value={t}>
        <SignInScreen
          signIn={sync.signIn}
          onSkip={() => {
            localStorage.setItem(SKIP_KEY, "1");
            setSkipped(true);
          }}
        />
      </StringsContext.Provider>
    );

  return (
    <StringsContext.Provider value={t}>
      <ToastProvider>
        <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col lg:max-w-none">
          <header className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 lg:fixed lg:top-0 lg:left-0 lg:z-40 lg:w-[236px] lg:gap-2 lg:pr-3 lg:pl-5 lg:pt-6">
            <div>
              <h1 className="flex items-center gap-2 text-[21px] font-semibold tracking-tight text-strong">
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className="text-done"
                >
                  <path d="M5 4v16M10 4v16M15 4v16M20 4v16M2 17L23 7" />
                </svg>
                {t.appName}
              </h1>
              <p
                className="status-dot mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-muted"
                role="status"
                data-sync={sync.status}
              >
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
              className="card grid min-h-11 min-w-11 place-items-center rounded-full!"
            >
              <SlidersIcon />
            </button>
          </header>

          <main className="flex-1 px-4 pt-3 pb-32 lg:ml-[236px] lg:w-[calc(100%-236px)] lg:max-w-[1100px] lg:px-10 lg:pt-9 lg:pb-12">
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
            className="glass-bar fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-xl rounded-full lg:inset-x-auto lg:inset-y-0 lg:bottom-0 lg:left-0 lg:mx-0 lg:flex lg:w-[236px] lg:max-w-none lg:flex-col lg:rounded-none lg:pt-28 lg:pb-5"
          >
            <div className="flex h-[68px] items-stretch lg:h-auto lg:flex-col lg:gap-1 lg:px-3">
              {(["today", "areas"] as const).map((id) => (
                <TabButton key={id} id={id} current={tab} onPick={setTab} label={t.tabs[id]}>
                  {id === "today" ? <CalendarIcon date={Number(today.slice(8))} /> : <TagIcon />}
                </TabButton>
              ))}
              <button
                type="button"
                onClick={() => setSheet({ kind: "add" })}
                aria-label={t.add.open}
                className="flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-strong lg:order-3 lg:mt-2 lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-2xl lg:px-2"
              >
                <span className="grid h-[30px] w-[46px] place-items-center rounded-full bg-strong text-bg">
                  <PlusIcon />
                </span>
                <span className="text-[11px] font-medium lg:text-sm">{t.add.short}</span>
                <kbd className="kbd ml-auto hidden lg:inline-block">{t.keys.add}</kbd>
              </button>
              <TabButton id="progress" current={tab} onPick={setTab} label={t.tabs.progress}>
                <GridIcon />
              </TabButton>
            </div>
            <p className="mt-auto hidden px-5 font-mono text-[11px] leading-[1.7] text-muted lg:block">
              {t.keys.hintAdd}
              <br />
              {t.keys.hintFirst}
            </p>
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

/** The current tab's icon sits on the lime pill: lime means "do this", and this is where you are. */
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
      className={`flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-2xl lg:px-2 ${on ? "text-strong" : "text-muted"}`}
    >
      <span
        className={`grid h-[30px] w-[46px] place-items-center rounded-full ${on ? "bg-accent text-on-accent" : ""}`}
      >
        {children}
      </span>
      <span className="text-[11px] font-medium lg:text-sm">{label}</span>
    </button>
  );
}
