import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../lib/db";
import { dictionaries } from "../lib/strings";
import { DEFAULT_SETTINGS } from "../lib/types";

/** Plain words on what is kept, where, who sees it, and how to export or delete. Needs no account. */
export function PrivacyPage() {
  const stored = useLiveQuery(() => db.settings.get("main"), []);
  const t = dictionaries[(stored ?? DEFAULT_SETTINGS).language].privacy;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-5 p-6">
      <h1 className="font-display text-3xl font-bold">{t.title}</h1>
      {t.sections.map((s) => (
        <section key={s.heading} className="flex flex-col gap-1">
          <h2 className="font-semibold">{s.heading}</h2>
          <p className="text-muted">{s.text}</p>
        </section>
      ))}
      <a className="min-h-11 font-medium underline" href="/">
        {t.back}
      </a>
    </main>
  );
}
