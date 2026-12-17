import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import { db } from "./db";
import { purgeRemoved, uploadPending } from "./pictures";
import { supabase, supabasePictures } from "./supabase";
import { httpTransport, syncOnce } from "./sync";

export type SyncStatus = "saved" | "pending" | "synced" | "failed";

export interface SyncState {
  /** False when this build has no Supabase address, so sign-in is not offered. */
  available: boolean;
  /** The stored session has been read (it comes from this device, so it works offline). */
  loaded: boolean;
  email: string | null;
  userId: string | null;
  status: SyncStatus;
  /** Resolves false when the sign-in could not start; on success the browser leaves for the provider. */
  signIn: (provider: "google" | "github") => Promise<boolean>;
  signOut: () => void;
  retry: () => void;
}

const RETRY_MS = 60_000;

export function useSync(): SyncState {
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [synced, setSynced] = useState(false);
  const [failed, setFailed] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const pending = useLiveQuery(() => db.outbox.count(), [], 0);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    const take = (s: { user: { id: string; email?: string } } | null) =>
      setUser(s ? { id: s.user.id, email: s.user.email ?? "" } : null);
    supabase.auth.getSession().then(({ data }) => {
      take(data.session);
      setLoaded(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => take(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const run = useCallback(async () => {
    if (!supabase || !user || !navigator.onLine) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    const client = supabase;
    const transport = httpTransport(
      async () => (await client.auth.getSession()).data.session?.access_token ?? null,
    );
    try {
      do {
        again.current = false;
        await syncOnce(db, user.id, transport);
        if (supabasePictures) {
          await uploadPending(db, user.id, supabasePictures);
          await purgeRemoved(db, user.id, supabasePictures);
        }
      } while (again.current);
      setFailed(false);
      setSynced((await db.outbox.count()) === 0);
    } catch {
      setFailed(true);
      setSynced(false);
    } finally {
      running.current = false;
    }
  }, [user]);

  // `pending` changes after every local write, so each edit triggers a push once the debounce settles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pending is the trigger, not an input
  useEffect(() => {
    const id = setTimeout(run, 400);
    return () => clearTimeout(id);
  }, [run, pending, online]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const visible = () => document.visibilityState === "visible" && run();
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    document.addEventListener("visibilitychange", visible);
    const id = setInterval(run, RETRY_MS);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      document.removeEventListener("visibilitychange", visible);
      clearInterval(id);
    };
  }, [run]);

  let status: SyncStatus = "saved";
  if (user) {
    if (failed && online) status = "failed";
    else status = synced && pending === 0 && online ? "synced" : "pending";
  }

  return {
    available: supabase !== null,
    loaded,
    email: user?.email ?? null,
    userId: user?.id ?? null,
    status,
    signIn: (provider) =>
      supabase
        ? supabase.auth
            .signInWithOAuth({ provider, options: { redirectTo: window.location.origin } })
            .then(({ error }) => !error)
            .catch(() => false)
        : Promise.resolve(false),
    signOut: () => {
      supabase?.auth.signOut();
      setSynced(false);
    },
    retry: () => {
      setFailed(false);
      run();
    },
  };
}
