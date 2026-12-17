import { useLiveQuery } from "dexie-react-hooks";
import { useEffect } from "react";
import { db } from "../lib/db";
import { SITE_URL } from "../lib/site";
import { dictionaries } from "../lib/strings";
import { DEFAULT_SETTINGS } from "../lib/types";
import { useSync } from "../lib/useSync";
import { Chip } from "./ui";

/**
 * Served on the old address. A device that holds tasks and no account is offered sign-in first so
 * its list uploads before the person leaves; a signed-in device goes once nothing waits to upload.
 */
export function MovedPage() {
  const sync = useSync();
  const hasData = useLiveQuery(
    async () => (await db.tasks.count()) + (await db.completions.count()) > 0,
    [],
  );
  const stored = useLiveQuery(() => db.settings.get("main"), []);
  const t = dictionaries[(stored ?? DEFAULT_SETTINGS).language].moved;

  const leave = hasData === false || (sync.email !== null && sync.status === "synced");
  useEffect(() => {
    if (leave) window.location.replace(SITE_URL);
  }, [leave]);

  if (hasData === undefined || leave) return null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-4">
      <div className="card flex flex-col gap-4 p-6">
        <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-strong">
          {t.title}
        </h1>
        <p>{t.body}</p>
        {sync.email === null && sync.available && (
          <section className="flex flex-col gap-2" aria-labelledby="moved-signin-h">
            <h2 id="moved-signin-h" className="text-sm font-medium text-strong">
              {t.signInFirst}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Chip onClick={() => sync.signIn("google")}>{t.google}</Chip>
              <Chip onClick={() => sync.signIn("github")}>{t.github}</Chip>
            </div>
          </section>
        )}
        {sync.email !== null && (
          <p role="status" data-sync>
            {sync.status === "failed" ? t.failed : t.uploading}
            {sync.status === "failed" && <Chip onClick={sync.retry}>{t.retry}</Chip>}
          </p>
        )}
        <a className="underline" href={SITE_URL}>
          {sync.email === null && sync.available ? t.skip : t.go}
        </a>
      </div>
    </main>
  );
}
