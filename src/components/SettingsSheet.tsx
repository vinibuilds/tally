import * as Dialog from "@radix-ui/react-dialog";
import { db } from "../lib/db";
import { saveSettings } from "../lib/repo";
import { exportData } from "../lib/sync";
import type { Language, Settings } from "../lib/types";
import type { SyncState } from "../lib/useSync";
import { useStrings } from "../strings-context";
import { Chip } from "./ui";

const field = "min-h-11 rounded-md border-[1.5px] border-line bg-surface px-3";

export function SettingsSheet({
  open,
  onOpenChange,
  settings,
  sync,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  settings: Settings;
  sync: SyncState;
}) {
  const t = useStrings();
  const save = (patch: Partial<Settings>) => saveSettings(settings, patch);
  const download = async () => {
    const data = await exportData(db);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `tally-export-${data.exportedAt.slice(0, 10)}.json`;
    a.click();
    // iPhone Safari fetches the file only after its download prompt is confirmed.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  const time = (value: string, on: (v: string) => void, id: string, text: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-muted">
        {text}
      </label>
      <input
        id={id}
        type="time"
        className={field}
        value={value}
        onChange={(e) => e.target.value && on(e.target.value)}
      />
    </div>
  );
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col gap-5 overflow-y-auto rounded-t-md bg-bg p-5 pb-8">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{t.settings.title}</Dialog.Title>
            <Dialog.Close
              className="min-h-11 min-w-11 rounded-md text-muted"
              aria-label={t.add.close}
            >
              ✕
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{t.settings.title}</Dialog.Description>
          <div>
            {time(
              settings.dayStart,
              (v) => save({ dayStart: v }),
              "set-daystart",
              t.settings.dayStart,
            )}
            <p className="mt-1 text-xs text-muted">{t.settings.dayStartHelp}</p>
          </div>
          <fieldset className="flex gap-3">
            <legend className="mb-2 text-sm font-medium">{t.settings.peak}</legend>
            {time(
              settings.peakStart,
              (v) => save({ peakStart: v }),
              "set-peak-from",
              t.settings.peakFrom,
            )}
            {time(settings.peakEnd, (v) => save({ peakEnd: v }), "set-peak-to", t.settings.peakTo)}
          </fieldset>
          <fieldset className="flex gap-2">
            <legend className="mb-2 text-sm font-medium">{t.settings.language}</legend>
            {(
              [
                ["en", "English"],
                ["pt-BR", "Português (Brasil)"],
              ] as [Language, string][]
            ).map(([v, name]) => (
              <Chip key={v} active={settings.language === v} onClick={() => save({ language: v })}>
                {name}
              </Chip>
            ))}
          </fieldset>
          <section className="flex flex-col gap-2" aria-labelledby="account-h">
            <h3 id="account-h" className="text-sm font-medium">
              {t.settings.account}
            </h3>
            {!sync.available && <p className="text-sm text-muted">{t.settings.notConfigured}</p>}
            {sync.available && sync.email === null && (
              <>
                <p className="text-sm text-muted">{t.settings.accountHelp}</p>
                <div className="flex flex-wrap gap-2">
                  <Chip onClick={() => sync.signIn("google")}>{t.settings.signInGoogle}</Chip>
                  <Chip onClick={() => sync.signIn("github")}>{t.settings.signInGithub}</Chip>
                </div>
              </>
            )}
            {sync.email !== null && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm">{t.settings.signedInAs(sync.email)}</p>
                <Chip onClick={sync.signOut}>{t.settings.signOut}</Chip>
              </div>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <Chip onClick={download}>{t.settings.export}</Chip>
            <p className="text-xs text-muted">{t.settings.exportHelp}</p>
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
