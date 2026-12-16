import * as Dialog from "@radix-ui/react-dialog";
import { useStrings } from "../strings-context";

export function WhySheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useStrings();
  const w = t.why;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-t-md bg-bg p-5 pb-8">
          <Dialog.Title className="text-lg font-semibold">{t.today.whyTitle}</Dialog.Title>
          <Dialog.Description className="mt-2 text-muted">{w.intro}</Dialog.Description>
          <ol className="mt-4 flex flex-col gap-3">
            {w.steps.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-md bg-strong font-semibold text-bg"
                >
                  {i + 1}
                </span>
                <span>
                  <span className="block font-medium">{s.title}</span>
                  <span className="block text-sm text-muted">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm">{w.inside}</p>
          <p className="mt-2 text-sm">{w.streak}</p>
          <p className="mt-2 text-sm text-muted">{w.noDepletion}</p>
          <p className="mt-2 text-sm">{w.claudeSees}</p>
          <h4 className="mt-5 text-sm font-semibold text-muted">{w.sourcesTitle}</h4>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {w.sources.map((s) => (
              <li key={s.cite}>
                {"href" in s ? (
                  <a
                    href={s.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline"
                  >
                    {s.cite}
                  </a>
                ) : (
                  <span className="font-medium">{s.cite}</span>
                )}
                <span className="text-muted"> · {s.note}</span>
              </li>
            ))}
          </ul>
          <Dialog.Close className="mt-5 min-h-12 w-full rounded-md bg-strong font-semibold text-bg">
            {w.close}
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
