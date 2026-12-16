import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStandIn, type StandIn } from "./support/standin";

let s: StandIn;
beforeAll(async () => {
  s = await createStandIn();
}, 60_000);
afterAll(() => s.pg.close());

/** Runs `fn` the way the Storage API does: as the signed-in role with that person's claims. */
const as = <T>(
  userId: string,
  fn: (
    q: (sql: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>,
  ) => Promise<T>,
) =>
  s.pg.transaction(async (tx) => {
    await tx.query("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    return fn((sql, p) => tx.query(sql, p));
  });

const put = (q: Parameters<Parameters<typeof as>[1]>[0], name: string, size = 1000) =>
  q("insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, $2)", [
    name,
    JSON.stringify({ size }),
  ]);

// Intent (task page spec): a private bucket where each person reads, adds and deletes only their own folder, 25 MB a person.
describe("pictures bucket rules", () => {
  it("is private with a 5 MB limit", async () => {
    const { rows } = await s.pg.query<{ public: boolean; file_size_limit: string }>(
      "select public, file_size_limit from storage.buckets where id = 'pictures'",
    );
    expect(rows[0]?.public).toBe(false);
    expect(Number(rows[0]?.file_size_limit)).toBe(5 * 1024 * 1024);
  });

  it("lets a second account neither list, read, add into nor delete the first one's pictures", async () => {
    const a = await s.signUp("a@example.com");
    const b = await s.signUp("b@example.com");
    await as(a.id, (q) => put(q, `${a.id}/one.webp`));

    expect((await as(a.id, (q) => q("select name from storage.objects"))).rows).toHaveLength(1);
    expect((await as(b.id, (q) => q("select name from storage.objects"))).rows).toHaveLength(0);
    expect(
      (
        await as(b.id, (q) =>
          q("select name from storage.objects where name = $1", [`${a.id}/one.webp`]),
        )
      ).rows,
    ).toHaveLength(0);
    await expect(as(b.id, (q) => put(q, `${a.id}/planted.webp`))).rejects.toThrow(
      /row-level security/,
    );
    await as(b.id, (q) => q("delete from storage.objects where name = $1", [`${a.id}/one.webp`]));
    expect((await as(a.id, (q) => q("select name from storage.objects"))).rows).toHaveLength(1);
  });

  it("lets a person add, read and delete in their own folder, and refuses an update", async () => {
    const a = await s.signUp("own@example.com");
    await as(a.id, (q) => put(q, `${a.id}/x.webp`));
    expect((await as(a.id, (q) => q("select name from storage.objects"))).rows).toHaveLength(1);
    const upd = await as(a.id, (q) =>
      q("update storage.objects set name = $2 where name = $1 returning name", [
        `${a.id}/x.webp`,
        `${a.id}/y.webp`,
      ]),
    );
    expect(upd.rows).toHaveLength(0);
    await as(a.id, (q) => q("delete from storage.objects where name = $1", [`${a.id}/x.webp`]));
    expect((await as(a.id, (q) => q("select name from storage.objects"))).rows).toHaveLength(0);
  });

  it("refuses an add that takes a person past 25 MB, and allows exactly 25 MB", async () => {
    const a = await s.signUp("full@example.com");
    const MB = 1024 * 1024;
    for (let i = 0; i < 5; i++) await as(a.id, (q) => put(q, `${a.id}/${i}.webp`, 5 * MB));
    await expect(as(a.id, (q) => put(q, `${a.id}/6.webp`, 1))).rejects.toThrow(
      /row-level security/,
    );
    await as(a.id, (q) => q("delete from storage.objects where name = $1", [`${a.id}/0.webp`]));
    await as(a.id, (q) => put(q, `${a.id}/6.webp`, 5 * MB));
  });

  it("lets the sync API store picture records", async () => {
    const a = await s.signUp("rec@example.com");
    await as(a.id, async (q) => {
      await q("insert into focus.records (kind, id) values ('picture', 'p1')");
    });
    await expect(
      as(a.id, (q) => q("insert into focus.records (kind, id) values ('bogus', 'p2')")),
    ).rejects.toThrow();
  });
});
