import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { db } from "../lib/db";
import { dictionaries } from "../lib/strings";
import { supabase } from "../lib/supabase";
import { DEFAULT_SETTINGS } from "../lib/types";

type View =
  | { kind: "loading" }
  | { kind: "signIn" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ask"; client: string; scope: string; host: string; email: string }
  | { kind: "done" };

const clean = (url: string) => {
  const u = new URL(url);
  // Only the OAuth client's own address is followed, never a script or data address.
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad redirect");
  return u.toString();
};

/**
 * Where Supabase's OAuth server sends the person to approve an app such as Claude (the "authorization
 * path" setting). The sign-in session is the same one the app already uses.
 */
export function ConsentPage() {
  const stored = useLiveQuery(() => db.settings.get("main"), []);
  const t = dictionaries[(stored ?? DEFAULT_SETTINGS).language];
  const id = new URLSearchParams(window.location.search).get("authorization_id");
  const [view, setView] = useState<View>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the request after a retry
  useEffect(() => {
    if (!id) return setView({ kind: "missing" });
    if (!supabase) return setView({ kind: "failed" });
    const client = supabase;
    setView({ kind: "loading" });
    (async () => {
      const { data: session } = await client.auth.getSession();
      if (!session.session) return setView({ kind: "signIn" });
      const { data, error } = await client.auth.oauth.getAuthorizationDetails(id);
      if (error || !data) return setView({ kind: "failed" });
      if ("redirect_url" in data) return window.location.assign(clean(data.redirect_url));
      setView({
        kind: "ask",
        client: data.client.name || data.client.uri || t.consent.unnamedApp,
        scope: data.scope,
        // The client names itself, so the address it sends the person to is shown beside the name.
        host: new URL(data.redirect_uri).host,
        email: session.session.user.email ?? "",
      });
    })().catch(() => setView({ kind: "failed" }));
  }, [id, attempt, t.consent.unnamedApp]);

  async function decide(allow: boolean) {
    if (!id || !supabase || sending) return;
    setSending(true);
    try {
      const result = allow
        ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
      if (result.error || !result.data) throw new Error("not answered");
      const next = clean(result.data.redirect_url);
      setView({ kind: "done" });
      window.location.assign(next);
    } catch {
      setView({ kind: "failed" });
    } finally {
      setSending(false);
    }
  }

  const signIn = (provider: "google" | "github") =>
    supabase?.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.href } });

  const button = "min-h-12 rounded-2xl px-6 font-semibold disabled:opacity-50";
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-4">
      <div className="card flex flex-col gap-5 p-6">
        <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-strong">
          {t.consent.title(t.appName)}
        </h1>
        {view.kind === "loading" && <p role="status">{t.consent.loading}</p>}
        {view.kind === "missing" && <p>{t.consent.missing}</p>}
        {view.kind === "failed" && (
          <>
            <p role="alert">{t.consent.failed}</p>
            <div>
              <button
                type="button"
                className={`${button} border border-line bg-g0 text-strong`}
                onClick={() => setAttempt((n) => n + 1)}
              >
                {t.error.retry}
              </button>
            </div>
          </>
        )}
        {view.kind === "done" && <p role="status">{t.consent.done}</p>}
        {view.kind === "signIn" && (
          <>
            <p>{t.consent.signIn}</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={`${button} border border-line bg-g0 text-strong`}
                onClick={() => signIn("google")}
              >
                {t.settings.signInGoogle}
              </button>
              <button
                type="button"
                className={`${button} border border-line bg-g0 text-strong`}
                onClick={() => signIn("github")}
              >
                {t.settings.signInGithub}
              </button>
            </div>
          </>
        )}
        {view.kind === "ask" && (
          <>
            <p>{t.consent.intro(view.client, t.appName)}</p>
            {view.email && (
              <p className="font-mono text-xs text-muted">{t.consent.signedInAs(view.email)}</p>
            )}
            <p className="text-sm font-medium">{t.consent.can}</p>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {t.consent.abilities.map((a) => (
                <li key={a} className="flex gap-2">
                  <span aria-hidden="true" className="text-done">
                    ✓
                  </span>
                  {a}
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">{t.consent.never}</p>
            <p className="text-sm font-medium">{t.consent.sendsTo(view.host)}</p>
            {sending && <p role="status">{t.consent.sending}</p>}
            {view.scope && (
              <p className="text-sm text-muted">
                {t.consent.scopes}: <span className="font-mono">{view.scope}</span>
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={`${button} bg-strong text-bg`}
                disabled={sending}
                onClick={() => decide(true)}
              >
                {t.consent.allow}
              </button>
              <button
                type="button"
                className={`${button} border border-line bg-g0 text-strong`}
                disabled={sending}
                onClick={() => decide(false)}
              >
                {t.consent.deny}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
