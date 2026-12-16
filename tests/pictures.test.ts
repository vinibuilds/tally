import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/lib/db";
import {
  fetchPicture,
  type PictureStore,
  pathOf,
  purgeRemoved,
  UNDO_GRACE_MS,
  uploadPending,
} from "../src/lib/pictures";
import { addPicture, addTask, removePicture, restorePicture } from "../src/lib/repo";
import { exportData, type SyncTransport, syncOnce } from "../src/lib/sync";
import { MAX_PICTURE_BYTES, MAX_PICTURES_BYTES } from "../src/lib/types";
import { handleSyncRequest } from "../src/server/handler";
import { createStandIn, type StandIn } from "./support/standin";

let server: StandIn;
let n = 0;
beforeAll(async () => {
  server = await createStandIn();
}, 60_000);
afterAll(() => server.pg.close());

const bytes = (size: number, type = "image/webp") => new Blob([new Uint8Array(size)], { type });

function device(user: { id: string; token: string }) {
  const db = createDb(`pictures-${++n}`);
  const transport: SyncTransport = async (request) => {
    const res = await handleSyncRequest(
      new Request("http://focus.test/api/sync", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}` },
        body: JSON.stringify(request),
      }),
      { store: server.store, auth: server.auth },
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
  };
  return { db, sync: () => syncOnce(db, user.id, transport) };
}

/** A bucket held in memory, keyed by path, that records what it was asked. */
function bucket(): PictureStore & { objects: Map<string, Blob>; removed: string[] } {
  const objects = new Map<string, Blob>();
  const removed: string[] = [];
  return {
    objects,
    removed,
    upload: async (path, blob) => void objects.set(path, blob),
    download: async (path) => objects.get(path) ?? null,
    remove: async (path) => {
      removed.push(path);
      objects.delete(path);
    },
  };
}

// Intent (task page spec): at most 5 MB a picture and 25 MB a person, refused in plain terms at the cap.
describe("picture limits", () => {
  it("refuses a picture over 5 MB and one that would pass 25 MB, and stores nothing then", async () => {
    const db = createDb(`pictures-${++n}`);
    expect(await addPicture("t", bytes(MAX_PICTURE_BYTES + 1), db)).toEqual({ refused: "too-big" });
    for (let i = 0; i < 5; i++) await addPicture("t", bytes(MAX_PICTURE_BYTES), db);
    expect(MAX_PICTURES_BYTES).toBe(5 * MAX_PICTURE_BYTES);
    expect(await addPicture("t", bytes(1), db)).toEqual({ refused: "cap" });
    expect(await db.pictures.count()).toBe(5);
    expect(await db.outbox.count()).toBe(5);
  });

  it("counts a removed picture as free space again", async () => {
    const db = createDb(`pictures-${++n}`);
    const added = await addPicture("t", bytes(MAX_PICTURE_BYTES), db);
    for (let i = 0; i < 4; i++) await addPicture("t", bytes(MAX_PICTURE_BYTES), db);
    if (!("picture" in added)) throw new Error("expected a picture");
    await removePicture(added.picture.id, db);
    expect("picture" in (await addPicture("t", bytes(1000), db))).toBe(true);
  });
});

// Intent (task page spec): pictures are a set like completions, removal is a tombstone, uploads queue
// after the record syncs, other devices fetch on open and keep a copy, and a synced tombstone removes the object.
describe("picture sync", () => {
  it("uploads only after the record synced, and another device fetches and keeps a copy", async () => {
    const user = await server.signUp("pics@example.com");
    const phone = device(user);
    const laptop = device(user);
    const store = bucket();
    const task = await addTask(
      {
        title: "Passport photo",
        category: "other",
        area: "routine",
        weekdays: null,
        day: "2026-12-16",
        time: null,
        deadline: null,
        importance: 2,
        minutes: 30,
        cue: "",
        notes: "",
      },
      phone.db,
    );
    const added = await addPicture(task.id, bytes(2000), phone.db);
    if (!("picture" in added)) throw new Error("expected a picture");
    const id = added.picture.id;

    await uploadPending(phone.db, user.id, store);
    expect(store.objects.size).toBe(0);

    await phone.sync();
    await uploadPending(phone.db, user.id, store);
    expect([...store.objects.keys()]).toEqual([pathOf(user.id, id)]);
    expect((await phone.db.pictures.get(id))?.uploaded).toBe(true);

    await laptop.sync();
    const seen = await laptop.db.pictures.get(id);
    expect(seen).toMatchObject({ taskId: task.id, bytes: 2000, removedAt: null, blob: null });
    expect(await fetchPicture(laptop.db, user.id, seen as never, store)).toBe(true);
    expect((await laptop.db.pictures.get(id))?.blob?.size).toBe(2000);
    // A later sync must not drop the copy just kept.
    await laptop.sync();
    expect((await laptop.db.pictures.get(id))?.blob?.size).toBe(2000);
  });

  it("says a picture is not there when the bucket has none", async () => {
    const user = await server.signUp("nopic@example.com");
    const phone = device(user);
    const laptop = device(user);
    const task = await addTask(
      {
        title: "T",
        category: "other",
        area: "routine",
        weekdays: null,
        day: "2026-12-16",
        time: null,
        deadline: null,
        importance: 2,
        minutes: 30,
        cue: "",
        notes: "",
      },
      phone.db,
    );
    await addPicture(task.id, bytes(10), phone.db);
    await phone.sync();
    await laptop.sync();
    const [p] = await laptop.db.pictures.toArray();
    expect(await fetchPicture(laptop.db, user.id, p as never, bucket())).toBe(false);
  });

  it("syncs a removal, undoes it within the grace period, and deletes the object after it", async () => {
    const user = await server.signUp("gone@example.com");
    const phone = device(user);
    const laptop = device(user);
    const store = bucket();
    const task = await addTask(
      {
        title: "T",
        category: "other",
        area: "routine",
        weekdays: null,
        day: "2026-12-16",
        time: null,
        deadline: null,
        importance: 2,
        minutes: 30,
        cue: "",
        notes: "",
      },
      phone.db,
    );
    const added = await addPicture(task.id, bytes(500), phone.db);
    if (!("picture" in added)) throw new Error("expected a picture");
    const id = added.picture.id;
    await phone.sync();
    await uploadPending(phone.db, user.id, store);

    await removePicture(id, phone.db);
    await restorePicture(id, phone.db);
    await phone.sync();
    await laptop.sync();
    expect((await laptop.db.pictures.get(id))?.removedAt).toBeNull();
    await purgeRemoved(phone.db, user.id, store, Date.now() + 10 * UNDO_GRACE_MS);
    expect(store.removed).toEqual([]);

    await removePicture(id, phone.db);
    await phone.sync();
    await laptop.sync();
    expect((await laptop.db.pictures.get(id))?.removedAt).not.toBeNull();
    await purgeRemoved(phone.db, user.id, store, Date.now() + 1000);
    expect(store.removed).toEqual([]);
    await purgeRemoved(phone.db, user.id, store, Date.now() + 2 * UNDO_GRACE_MS);
    expect(store.removed).toEqual([pathOf(user.id, id)]);
    expect(store.objects.size).toBe(0);
    expect(await phone.db.pictures.get(id)).toMatchObject({ blob: null, purged: true });
    // The record stays, as a tombstone, on every device.
    expect(await phone.db.pictures.count()).toBe(1);
  });

  it("exports notes and pictures", async () => {
    const db = createDb(`pictures-${++n}`);
    const task = await addTask(
      {
        title: "T",
        category: "other",
        area: "routine",
        weekdays: null,
        day: "2026-12-16",
        time: null,
        deadline: null,
        importance: 2,
        minutes: 30,
        cue: "",
        notes: "- [ ] step",
      },
      db,
    );
    await addPicture(task.id, bytes(3, "image/webp"), db);
    const out = await exportData(db);
    expect(out.tasks[0]?.notes).toBe("- [ ] step");
    expect(out.pictures).toHaveLength(1);
    expect(out.pictures[0]?.dataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(out.pictures[0]).not.toHaveProperty("blob");
  });
});
