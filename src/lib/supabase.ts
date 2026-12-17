import { createClient } from "@supabase/supabase-js";
import { BUCKET, type PictureStore } from "./pictures";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Both values are public by design (the anon key only works through row-level security). Null means this build has no sync. */
export const supabase = url && key ? createClient(url, key, { auth: { flowType: "pkce" } }) : null;

/**
 * Whether this device stores a session. supabase-js keeps it under `sb-<project>-auth-token`; reading the
 * key needs no network, unlike getSession, which retries an expired token's refresh for many seconds offline.
 */
export const hasStoredSession = () =>
  Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k));

/** The signed-in person's private bucket; the bucket's rules keep every call inside their own folder. */
export const supabasePictures: PictureStore | null = supabase
  ? {
      async upload(path, blob) {
        const { error } = await supabase.storage
          .from(BUCKET)
          .upload(path, blob, { contentType: blob.type || "image/webp" });
        // A retry after a dropped answer finds its own object already there.
        if (error && !/already exists|Duplicate/i.test(error.message)) throw error;
      },
      async download(path) {
        const { data, error } = await supabase.storage.from(BUCKET).download(path);
        return error ? null : data;
      },
      async remove(path) {
        const { error } = await supabase.storage.from(BUCKET).remove([path]);
        if (error) throw error;
      },
    }
  : null;
