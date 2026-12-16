import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Both values are public by design (the anon key only works through row-level security). Null means this build has no sync. */
export const supabase = url && key ? createClient(url, key, { auth: { flowType: "pkce" } }) : null;
