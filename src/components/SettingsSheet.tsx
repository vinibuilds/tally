import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { isTimeZone } from "../lib/day";
import { db } from "../lib/db";
import { requestAccountDeletion, saveSettings, undoAccountDeletion } from "../lib/repo";
import { localeOf } from "../lib/strings";
import { supabase } from "../lib/supabase";
import { exportData } from "../lib/sync";
import type { Language, Settings } from "../lib/types";
import type { SyncState } from "../lib/useSync";
import { useStrings } from "../strings-context";
import { Chip } from "./ui";

const label = "font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase";
const field = "min-h-11 rounded-xl border border-line bg-g0 px-3 text-strong";

export function SettingsSheet({
  open,
  onOpenChange,
  settings,
  sync,
  lastClaudeUse,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  settings: Settings;
  sync: SyncState;
  /** When Claude last called a tool, from the synced use record. */
  lastClaudeUse: number | null;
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
  const [zone, setZone] = useState(settings.timeZone ?? "");
  useEffect(() => setZone(settings.timeZone ?? ""), [settings.timeZone]);
  const zoneBad = zone !== "" && !isTimeZone(zone);
  const zones = Intl.supportedValuesOf?.("timeZone") ?? [];
  const daysLeft =
    settings.deletionRequestedAt == null
      ? null
      : Math.max(
          1,
          Math.ceil((settings.deletionRequestedAt + 7 * 86_400_000 - Date.now()) / 86_400_000),
        );
  const address = `${window.location.origin}/api/mcp`;
  const [copied, setCopied] = useState(false);
  const [disconnect, setDisconnect] = useState<"idle" | "busy" | "done" | "none" | "failed">(
    "idle",
  );
  const copy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  // Revoking deletes Supabase's sessions and refresh tokens, but the MCP server checks the access token
  // locally, so Claude's current one works until it expires (an hour by default).
  const revoke = async () => {
    if (!supabase) return;
    setDisconnect("busy");
    try {
      const { data, error } = await supabase.auth.oauth.listGrants();
      if (error) throw error;
      for (const grant of data ?? []) {
        const res = await supabase.auth.oauth.revokeGrant({ clientId: grant.client.id });
        if (res.error) throw res.error;
      }
      setDisconnect(data?.length ? "done" : "none");
    } catch {
      setDisconnect("failed");
    }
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
        <Dialog.Overlay className="scrim fixed inset-0 z-40" />
        <Dialog.Content className="sheet glass-sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[30px] p-5 pb-8 before:mx-auto before:-mt-1 before:h-1 before:w-10 before:shrink-0 before:rounded-full before:bg-line before:content-[''] lg:top-1/2 lg:bottom-auto lg:left-1/2 lg:mx-0 lg:max-w-none lg:w-[700px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:border-b lg:p-7 lg:shadow-[0_40px_90px_-30px_rgb(0_0_0/60%)] lg:before:hidden">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-[22px] font-semibold tracking-tight text-strong">
              {t.settings.title}
            </Dialog.Title>
            <Dialog.Close
              className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line bg-surface text-muted"
              aria-label={t.add.close}
            >
              ✕
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{t.settings.title}</Dialog.Description>
          <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
            <div className="grid content-start gap-3">
              <div className="card flex flex-col gap-3 p-4">
                <div>
                  {time(
                    settings.dayStart,
                    (v) => save({ dayStart: v }),
                    "set-daystart",
                    t.settings.dayStart,
                  )}
                  <p className="mt-1 text-xs text-muted">{t.settings.dayStartHelp}</p>
                </div>
                <fieldset className="m-0 flex gap-3 border-0 p-0">
                  <legend className={`mb-2 ${label}`}>{t.settings.peak}</legend>
                  {time(
                    settings.peakStart,
                    (v) => save({ peakStart: v }),
                    "set-peak-from",
                    t.settings.peakFrom,
                  )}
                  {time(
                    settings.peakEnd,
                    (v) => save({ peakEnd: v }),
                    "set-peak-to",
                    t.settings.peakTo,
                  )}
                </fieldset>
                <div className="flex flex-col gap-1">
                  <label htmlFor="set-timezone" className="text-sm text-muted">
                    {t.settings.timeZone}
                  </label>
                  <input
                    id="set-timezone"
                    list="time-zones"
                    className={field}
                    value={zone}
                    autoCapitalize="off"
                    spellCheck={false}
                    aria-invalid={zoneBad}
                    onChange={(e) => {
                      setZone(e.target.value);
                      if (isTimeZone(e.target.value)) save({ timeZone: e.target.value });
                    }}
                  />
                  <datalist id="time-zones">
                    {zones.map((z) => (
                      <option key={z} value={z} />
                    ))}
                  </datalist>
                  <p
                    className={`text-xs ${zoneBad ? "" : "text-muted"}`}
                    role={zoneBad ? "alert" : undefined}
                  >
                    {zoneBad ? t.settings.timeZoneBad : t.settings.timeZoneHelp}
                  </p>
                </div>
              </div>
              <fieldset className="card m-0 flex flex-wrap gap-2 p-4">
                <legend className="sr-only">{t.settings.language}</legend>
                <span className={`${label} w-full`}>{t.settings.language}</span>
                {(
                  [
                    ["en", "English"],
                    ["pt-BR", "Português (Brasil)"],
                  ] as [Language, string][]
                ).map(([v, name]) => (
                  <Chip
                    key={v}
                    active={settings.language === v}
                    onClick={() => save({ language: v })}
                  >
                    {name}
                  </Chip>
                ))}
              </fieldset>
            </div>
            <div className="grid content-start gap-3">
              <section className="card flex flex-col gap-2.5 p-4" aria-labelledby="account-h">
                <h3 id="account-h" className={label}>
                  {t.settings.account}
                </h3>
                {!sync.available && (
                  <p className="text-sm text-muted">{t.settings.notConfigured}</p>
                )}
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
              <section
                className="card flex flex-col gap-2.5 p-4"
                aria-labelledby="claude-h"
                data-claude-section
              >
                <h3 id="claude-h" className={label}>
                  {t.claude.title}
                </h3>
                {sync.email === null ? (
                  <p className="text-sm text-muted">{t.claude.signedOut}</p>
                ) : (
                  <>
                    <label htmlFor="claude-address" className="text-sm text-muted">
                      {t.claude.address}
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="claude-address"
                        readOnly
                        value={address}
                        className={`${field} min-w-0 flex-1 font-mono text-xs`}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <Chip onClick={copy}>{copied ? t.claude.copied : t.claude.copy}</Chip>
                    </div>
                    <p className="text-sm text-muted">{t.claude.howCode}</p>
                    <code className="block rounded-xl border border-line bg-g0 p-2 font-mono text-xs break-all whitespace-pre-wrap">
                      claude mcp add --transport http tally {address}
                    </code>
                    <p className="text-sm text-muted">{t.claude.howWeb}</p>
                    <p className="font-mono text-xs text-muted" data-claude-last-used>
                      {lastClaudeUse === null
                        ? t.claude.neverUsed
                        : t.claude.lastUsed(
                            new Date(lastClaudeUse).toLocaleString(localeOf(settings.language), {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }),
                          )}
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <Chip onClick={revoke} disabled={disconnect === "busy"}>
                        {disconnect === "busy" ? t.claude.disconnecting : t.claude.disconnect}
                      </Chip>
                      {disconnect === "done" && (
                        <p role="status" className="text-sm">
                          {t.claude.disconnected}
                        </p>
                      )}
                      {disconnect === "none" && (
                        <p role="status" className="text-sm">
                          {t.claude.nothingToDisconnect}
                        </p>
                      )}
                      {disconnect === "failed" && (
                        <p role="alert" className="text-sm">
                          {t.claude.disconnectFailed}{" "}
                          <button
                            type="button"
                            className="min-h-11 font-medium underline"
                            onClick={revoke}
                          >
                            {t.claude.retry}
                          </button>
                        </p>
                      )}
                    </div>
                  </>
                )}
              </section>
              <section className="card flex flex-col items-start gap-2.5 p-4">
                <Chip onClick={download}>{t.settings.export}</Chip>
                <p className="text-xs text-muted">{t.settings.exportHelp}</p>
              </section>
              {sync.email !== null && (
                <section className="card flex flex-col items-start gap-2.5 p-4" data-delete-account>
                  {daysLeft === null ? (
                    <Chip onClick={() => requestAccountDeletion(settings)}>
                      {t.settings.deleteAccount}
                    </Chip>
                  ) : (
                    <p className="flex items-center gap-1 text-sm font-medium" role="status">
                      {t.settings.deleting(daysLeft)} ·
                      <button
                        type="button"
                        className="min-h-11 px-1 underline"
                        onClick={() => undoAccountDeletion(settings)}
                      >
                        {t.settings.undoDelete}
                      </button>
                    </p>
                  )}
                  <p className="text-xs text-muted">{t.settings.deleteAccountHelp}</p>
                </section>
              )}
              <a className="min-h-11 text-sm text-muted underline" href="/privacy">
                {t.settings.privacy}
              </a>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
