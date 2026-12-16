import * as Dialog from "@radix-ui/react-dialog";
import { db } from "../lib/db";
import type { Language, Settings } from "../lib/types";
import { useStrings } from "../strings-context";
import { Chip } from "./ui";

const field = "min-h-11 rounded-xl border border-line bg-surface px-3";

export function SettingsSheet({
  open,
  onOpenChange,
  settings,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  settings: Settings;
}) {
  const t = useStrings();
  const save = (patch: Partial<Settings>) => db.settings.put({ ...settings, ...patch });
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
        <Dialog.Content className="sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col gap-5 overflow-y-auto rounded-t-3xl bg-bg p-5 pb-8">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{t.settings.title}</Dialog.Title>
            <Dialog.Close
              className="min-h-11 min-w-11 rounded-full text-muted"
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
