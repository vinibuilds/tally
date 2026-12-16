import type { FocusDb } from "./db";
import type { Picture } from "./types";

export const BUCKET = "pictures";
export const MAX_SIDE = 1600;
/** How long a removal stays undoable before the copy in the bucket is deleted. */
export const UNDO_GRACE_MS = 60_000;

export const pathOf = (userId: string, pictureId: string) => `${userId}/${pictureId}.webp`;

/** The private bucket, as far as this app uses it. */
export interface PictureStore {
  upload(path: string, blob: Blob): Promise<void>;
  /** Null when the object does not exist. */
  download(path: string): Promise<Blob | null>;
  remove(path: string): Promise<void>;
}

/** Shrinks a photo to 1600 px on the long side as WebP (the browser falls back to PNG where it cannot encode WebP). */
export async function resizePicture(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("no picture"))), "image/webp", 0.82),
  );
}

/** Asks the browser to keep this device's data, since a picture cannot be rebuilt from anywhere else until it syncs. */
export async function keepStorage(db: FocusDb): Promise<void> {
  if ((await db.pictures.count()) > 1) return;
  await navigator.storage?.persist?.();
}

/**
 * Sends each picture this device holds that the bucket does not have yet. Only pictures whose record has
 * already synced go out (the outbox holds no row for them), so a picture never exists in the bucket
 * without its record. A failure leaves the picture for the next round.
 */
export async function uploadPending(db: FocusDb, userId: string, store: PictureStore) {
  const waiting = new Set(
    (await db.outbox.toArray()).filter((o) => o.kind === "picture").map((o) => o.id),
  );
  for (const p of await db.pictures.toArray()) {
    if (!p.blob || p.uploaded || p.removedAt !== null || waiting.has(p.id)) continue;
    await store.upload(pathOf(userId, p.id), p.blob);
    await db.pictures.update(p.id, { uploaded: true });
  }
}

/** Deletes the object of each picture removed long enough ago, then frees the copy kept here. */
export async function purgeRemoved(
  db: FocusDb,
  userId: string,
  store: PictureStore,
  now = Date.now(),
) {
  const waiting = new Set(
    (await db.outbox.toArray()).filter((o) => o.kind === "picture").map((o) => o.id),
  );
  for (const p of await db.pictures.toArray()) {
    if (p.removedAt === null || p.purged || waiting.has(p.id)) continue;
    if (now - p.removedAt < UNDO_GRACE_MS) continue;
    await store.remove(pathOf(userId, p.id));
    await db.pictures.update(p.id, { blob: null, purged: true });
  }
}

/** Gets this picture from the bucket and keeps a copy here. Returns false when it is not there (yet). */
export async function fetchPicture(
  db: FocusDb,
  userId: string,
  picture: Picture,
  store: PictureStore,
): Promise<boolean> {
  if (picture.blob) return true;
  const blob = await store.download(pathOf(userId, picture.id));
  if (!blob) return false;
  await db.pictures.update(picture.id, { blob, uploaded: true });
  return true;
}
