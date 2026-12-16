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
  | { kind: "ask"; client: string; scope: string }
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

  useEffect(() => {
    if (!id) return setView({ kind: "missing" });
    if (!supabase) return setView({ kind: "failed" });
    const client = supabase;
    (async () => {
      const { data: session } = await client.auth.getSession();
      if (!session.session) return setView({ kind: "signIn" });
      const { data, error } = await client.auth.oauth.getAuthorizationDetails(id);
      if (error || !data) return setView({ kind: "failed" });
      if ("redirect_url" in data) return window.location.assign(clean(data.redirect_url));
      setView({
        kind: "ask",
        client: data.client.name || data.client.uri || "An app",
        scope: data.scope,
      });
    })().catch(() => setView({ kind: "failed" }));
  }, [id]);

  async function decide(allow: boolean) {
    if (!id || !supabase) return;
    const result = allow
      ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
    if (result.error || !result.data) return setView({ kind: "failed" });
    setView({ kind: "done" });
    window.location.assign(clean(result.data.redirect_url));
  }

  const signIn = (provider: "google" | "github") =>
    supabase?.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.href } });

  const button = "min-h-12 rounded-xl px-6 font-semibold";
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-5 p-6">
      <h1 className="text-2xl font-bold">{t.consent.title}</h1>
      {view.kind === "loading" && <p role="status">{t.consent.loading}</p>}
      {view.kind === "missing" && <p>{t.consent.missing}</p>}
      {view.kind === "failed" && <p role="alert">{t.consent.failed}</p>}
      {view.kind === "done" && <p role="status">{t.consent.done}</p>}
      {view.kind === "signIn" && (
        <>
          <p>{t.consent.signIn}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={`${button} border border-line bg-surface`}
              onClick={() => signIn("google")}
            >
              {t.settings.signInGoogle}
            </button>
            <button
              type="button"
              className={`${button} border border-line bg-surface`}
              onClick={() => signIn("github")}
            >
              {t.settings.signInGithub}
            </button>
          </div>
        </>
      )}
      {view.kind === "ask" && (
        <>
          <p>{t.consent.intro(view.client)}</p>
          <p className="text-sm text-muted">{t.consent.can}</p>
          {view.scope && (
            <p className="text-sm text-muted">
              {t.consent.scopes}: <span className="font-mono">{view.scope}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={`${button} bg-accent text-on-accent`}
              onClick={() => decide(true)}
            >
              {t.consent.allow}
            </button>
            <button
              type="button"
              className={`${button} border border-line bg-surface`}
              onClick={() => decide(false)}
            >
              {t.consent.deny}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
