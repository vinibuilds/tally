import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { db } from "../lib/db";
import { fetchPicture } from "../lib/pictures";
import { supabasePictures } from "../lib/supabase";
import type { Picture, Task } from "../lib/types";
import { usePictureUrl } from "../lib/usePictureUrl";
import { useStrings } from "../strings-context";
import { Notes } from "./Notes";
import { CheckIcon } from "./ui";

/** A phone shows it as a sheet from the bottom, a wide screen as a panel on the right. */
export function TaskPage({
  task,
  done,
  meta,
  pictures,
  userId,
  onToggle,
  onToggleStep,
  onEdit,
  onClose,
}: {
  task: Task | null;
  done: boolean;
  meta: (string | null)[];
  pictures: Picture[];
  userId: string | null;
  onToggle: () => void;
  onToggleStep: (line: number) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [big, setBig] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !supabasePictures) return;
    for (const p of pictures)
      if (!p.blob) fetchPicture(db, userId, p, supabasePictures).catch(() => {});
  }, [pictures, userId]);

  const source = task?.source ?? "local";
  return (
    <Dialog.Root
      open={task !== null}
      onOpenChange={(o) => {
        if (!o) {
          setBig(null);
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="scrim scrim-flat fixed inset-0 z-40" />
        {task && (
          <Dialog.Content
            aria-describedby={undefined}
            className="sheet panel glass-sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[30px] p-5 pb-8 before:mx-auto before:-mt-1 before:mb-1 before:h-1 before:w-10 before:shrink-0 before:rounded-full before:bg-line before:content-[''] lg:inset-y-0 lg:right-0 lg:left-auto lg:mx-0 lg:h-dvh lg:max-h-none lg:w-[440px] lg:max-w-none lg:rounded-none lg:border-0 lg:border-l lg:p-7 lg:shadow-[-30px_0_60px_-30px_rgb(0_0_0/50%)] lg:before:hidden"
          >
            <div className="flex items-start gap-1">
              <button
                type="button"
                onClick={onToggle}
                aria-label={done ? t.today.untick(task.title) : t.today.tick(task.title)}
                aria-pressed={done}
                className="-ml-2 grid min-h-11 min-w-11 place-items-center"
              >
                <CheckIcon on={done} />
              </button>
              <div className="min-w-0 flex-1 pt-1.5">
                <Dialog.Title
                  className={`text-xl leading-snug font-semibold tracking-tight text-strong ${done ? "text-muted line-through decoration-[1.5px]" : ""}`}
                >
                  {task.title}
                </Dialog.Title>
                <p className="font-mono text-xs text-muted">{meta.filter(Boolean).join(" · ")}</p>
              </div>
              <Dialog.Close
                className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line bg-surface text-muted"
                aria-label={t.page.close}
              >
                ✕
              </Dialog.Close>
            </div>

            <section aria-label={t.add.notes} className="flex flex-col gap-2">
              <p className="font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
                {t.page.notesBy[source]}
              </p>
              {task.notes.trim() ? (
                <Notes notes={task.notes} onToggleStep={onToggleStep} />
              ) : (
                <p className="text-muted">{t.page.noNotes}</p>
              )}
            </section>

            {pictures.length > 0 && (
              <section aria-label={t.page.pictures} className="flex flex-col gap-2">
                <h3 className="font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
                  {t.page.pictures} · {pictures.length}
                </h3>
                {big !== null && pictures.find((p) => p.id === big) && (
                  <Enlarged
                    picture={pictures.find((p) => p.id === big) as Picture}
                    onClose={() => setBig(null)}
                  />
                )}
                <ul className="grid grid-cols-3 gap-2">
                  {pictures.map((p, i) => (
                    <li key={p.id}>
                      <Thumb
                        picture={p}
                        label={t.page.picture(i + 1, pictures.length)}
                        onOpen={() => setBig(p.id)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <button
              type="button"
              onClick={onEdit}
              className="mt-2 min-h-12 rounded-2xl bg-strong px-5 font-semibold text-bg"
            >
              {t.page.edit}
            </button>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Thumb({
  picture,
  label,
  onOpen,
}: {
  picture: Picture;
  label: string;
  onOpen: () => void;
}) {
  const t = useStrings();
  const url = usePictureUrl(picture.blob);
  if (!url)
    return (
      <p className="grid aspect-square place-items-center rounded-[14px] border border-dashed border-line p-2 text-center text-xs text-muted">
        {t.page.otherDevice}
      </p>
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="block aspect-square w-full overflow-hidden rounded-[14px] border border-line"
    >
      <img src={url} alt="" className="size-full object-cover" />
    </button>
  );
}

function Enlarged({ picture, onClose }: { picture: Picture; onClose: () => void }) {
  const t = useStrings();
  const url = usePictureUrl(picture.blob);
  if (!url) return null;
  return (
    <figure className="relative m-0">
      <img src={url} alt={t.page.enlarged} className="w-full rounded-[14px] border border-line" />
      <button
        type="button"
        onClick={onClose}
        className="absolute top-2 right-2 min-h-11 rounded-full bg-fg px-3 text-sm font-semibold text-bg"
      >
        {t.page.closePicture}
      </button>
    </figure>
  );
}
