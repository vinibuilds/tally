import { useState } from "react";
import { useStrings } from "../strings-context";
import { Chip } from "./ui";

/**
 * The first screen when this build has sync and the device holds no session. "Not now" keeps the app
 * working with no account, so nothing here can lock a person out of their own list.
 */
export function SignInScreen({
  signIn,
  onSkip,
}: {
  signIn: (provider: "google" | "github") => Promise<boolean>;
  onSkip: () => void;
}) {
  const t = useStrings().signIn;
  const [failed, setFailed] = useState(false);
  const go = async (provider: "google" | "github") => {
    setFailed(false);
    if (!(await signIn(provider))) setFailed(true);
  };
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 p-6">
      <h1 className="font-display text-4xl font-bold">{useStrings().appName}</h1>
      <h2 className="text-xl font-semibold">{t.title}</h2>
      <p className="text-muted">{t.body}</p>
      <div className="flex flex-col gap-2">
        <Chip onClick={() => go("google")}>{t.google}</Chip>
        <Chip onClick={() => go("github")}>{t.github}</Chip>
      </div>
      {failed && (
        <p role="alert" className="text-sm">
          {t.failed}
        </p>
      )}
      <button type="button" className="min-h-11 text-left font-medium underline" onClick={onSkip}>
        {t.skip}
      </button>
      <a className="min-h-11 text-sm text-muted underline" href="/privacy">
        {t.privacy}
      </a>
    </main>
  );
}
