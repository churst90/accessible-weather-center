/**
 * Finding and fetching the MRMS mosaic's files: the bucket's listing by the
 * hour, the newest file now, the one at a replay's time, and what's kept so
 * a file isn't fetched or listed twice. The bucket here is made up; the
 * file it serves is the Mayfield hail file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ArchiveIO } from "../src/radar/level3/archive";
import { valueAt } from "../src/radar/mrms/grib2";
import { boxAround as tileBox } from "../src/core/radar/TileMath";
import { MRMS_BASE, MrmsFields, REFRESH_MS, RETRY_MS, listMrms, mrmsKeyTime } from "../src/radar/mrms/source";

const boxAround = (lat: number, lon: number, mi: number) => tileBox({ lat, lon }, mi);

const mayfield = new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz"));
const T = Date.UTC(2021, 11, 11, 3, 24, 36);
const keyAt = (t: number, product = "MESH_00.50") => {
  const s = new Date(t).toISOString().replace(/[-:]/g, "");
  return `CONUS/${product}/${s.slice(0, 8)}/MRMS_${product}_${s.slice(0, 8)}-${s.slice(9, 15)}.grib2.gz`;
};

/** A bucket holding `keys`, listing `page` keys at a time; it counts what's asked. */
function bucket(keys: string[], page = 1000) {
  const asked = { lists: [] as string[], bytes: [] as string[] };
  let failing = false;
  const io: ArchiveIO = {
    async text(url) {
      if (failing) throw new Error("the mosaic answered 503");
      asked.lists.push(url);
      const q = new URL(url).searchParams;
      const prefix = q.get("prefix")!;
      const matching = keys.filter((k) => k.startsWith(prefix)).sort();
      const start = Number(q.get("continuation-token") ?? 0);
      const shown = matching.slice(start, start + page);
      const more = start + page < matching.length;
      return `<ListBucketResult>${shown.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}` +
        `<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + page}</NextContinuationToken>` : ""}</ListBucketResult>`;
    },
    async bytes(url) {
      if (failing) throw new Error("the mosaic answered 503");
      asked.bytes.push(url);
      return mayfield;
    }
  };
  return { io, asked, fail: (v: boolean) => (failing = v) };
}

test("a file's time is read from its name", () => {
  assert.equal(mrmsKeyTime(keyAt(T)), T);
  assert.equal(mrmsKeyTime("CONUS/MESH_00.50/20211211/MRMS_MESH_00.50_20211211-0324.grib2.gz"), NaN);
});

test("listing goes hour by hour, follows the pages, and keeps the times asked for", async () => {
  const keys = Array.from({ length: 50 }, (_, i) => keyAt(Date.UTC(2021, 11, 11, 2, 0, 0) + i * 120_000));
  const { io, asked } = bucket(keys, 7);
  const from = Date.UTC(2021, 11, 11, 2, 50), to = Date.UTC(2021, 11, 11, 3, 10);
  const files = await listMrms("hail", from, to, io);
  assert.deepEqual(files.map((f) => f.time), keys.map(mrmsKeyTime).filter((t) => t >= from && t <= to));
  assert.ok(asked.lists.every((u) => u.startsWith(`${MRMS_BASE}/?list-type=2&prefix=CONUS%2FMESH_00.50%2F20211211%2FMRMS_MESH_00.50_20211211-0`)));
  assert.ok(asked.lists.some((u) => u.includes("-02")) && asked.lists.some((u) => u.includes("-03")), "both hours");
  assert.ok(asked.lists.some((u) => u.includes("continuation-token=")), "more than one page");
});

test("the newest file is fetched once, read for the box, and not looked for again until it's due", async () => {
  const keys = [keyAt(T - 120_000), keyAt(T)];
  const b = bucket(keys);
  let now = T + 60_000;
  const fields = new MrmsFields({ io: b.io, now: () => now });
  const box = boxAround(36.74, -88.64, 30);
  const s = await fields.load("hail", box);
  assert.equal(s.state, "ready");
  assert.ok(s.state === "ready" && Math.abs(valueAt(s.field, 36.74, -88.64)! - 14.5) < 1e-4);
  assert.deepEqual(b.asked.bytes, [`${MRMS_BASE}/${keyAt(T)}`], "the newest only");

  const lists = b.asked.lists.length;
  // A smaller box is the same read; another is read again from the file kept.
  const again = await fields.load("hail", boxAround(36.74, -88.64, 10));
  assert.ok(again.state === "ready" && s.state === "ready" && again.field === s.field);
  const wide = await fields.load("hail", boxAround(37.2, -87.9, 60));
  assert.ok(wide.state === "ready" && wide.field.rows > s.field.rows);
  assert.ok(wide.state === "ready" && valueAt(wide.field, 36.74, -88.64) !== null, "holds the first box too");
  const back = await fields.load("hail", box);
  assert.ok(back.state === "ready" && back.field === s.field, "the first window is still kept");
  assert.equal(b.asked.lists.length, lists, "not listed again within the refresh");
  assert.equal(b.asked.bytes.length, 1, "not fetched again");

  now += REFRESH_MS;
  await fields.load("hail", box);
  assert.ok(b.asked.lists.length > lists, "listed again once due");
  assert.equal(b.asked.bytes.length, 1, "the same newest file isn't fetched again");
});

test("loads at once share one listing and one fetch", async () => {
  const b = bucket([keyAt(T)]);
  const fields = new MrmsFields({ io: b.io, now: () => T + 60_000 });
  const box = boxAround(36.74, -88.64, 30);
  const all = await Promise.all([fields.load("hail", box), fields.load("hail", box), fields.load("hail", boxAround(37, -88, 50))]);
  assert.ok(all.every((s) => s.state === "ready"));
  assert.equal(b.asked.bytes.length, 1);
  assert.equal(new Set(b.asked.lists).size, b.asked.lists.length, "no listing twice");
});

test("a mosaic that's behind is none; a bucket that fails is failed, and not asked again for a minute", async () => {
  const b = bucket([keyAt(T)]);
  let now = T + 20 * 60_000;
  const fields = new MrmsFields({ io: b.io, now: () => now });
  const box = boxAround(36.74, -88.64, 30);
  assert.deepEqual(await fields.load("hail", box), { state: "none" });

  const c = bucket([keyAt(T)]);
  now = T + 60_000;
  const failing = new MrmsFields({ io: c.io, now: () => now });
  c.fail(true);
  assert.deepEqual(await failing.load("hail", box), { state: "failed", error: "the mosaic answered 503" });
  c.fail(false);
  now += RETRY_MS - 1;
  assert.equal((await failing.load("hail", box)).state, "failed", "not tried again yet");
  assert.equal(c.asked.lists.length, 0);
  now += 1;
  assert.equal((await failing.load("hail", box)).state, "ready");
});

test("a file that won't read is failed, not thrown", async () => {
  const b = bucket([keyAt(T)]);
  const io: ArchiveIO = { text: b.io.text, bytes: async () => new TextEncoder().encode("<html>Not found</html>") };
  const fields = new MrmsFields({ io, now: () => T + 60_000 });
  assert.deepEqual(await fields.load("hail", boxAround(36.74, -88.64, 30)), { state: "failed", error: "the mosaic's file couldn't be read" });
});

test("a replay's time reads the file at or before it, across the hour, and nothing before the archive", async () => {
  // Files at 02:58 and 03:24:36; the replay at 03:05 gets 02:58, the hour before.
  const early = Date.UTC(2021, 11, 11, 2, 58);
  const b = bucket([keyAt(early), keyAt(T)]);
  const fields = new MrmsFields({ io: b.io, now: () => Date.UTC(2026, 11, 8) });
  const box = boxAround(36.74, -88.64, 30);
  assert.equal((await fields.loadAt("hail", box, Date.UTC(2021, 11, 11, 3, 5))).state, "ready");
  assert.deepEqual(b.asked.bytes, [`${MRMS_BASE}/${keyAt(early)}`]);
  assert.equal((await fields.loadAt("hail", box, T + 5_000)).state, "ready");
  assert.equal(b.asked.bytes.at(-1), `${MRMS_BASE}/${keyAt(T)}`);
  const lists = b.asked.lists.length;
  await fields.loadAt("hail", box, T + 30_000);
  assert.equal(b.asked.lists.length, lists, "hours that are over are listed once");
  // 15 minutes after the last file, and before the archive, there's nothing.
  assert.deepEqual(await fields.loadAt("hail", box, T + 16 * 60_000), { state: "none" });
  assert.deepEqual(await fields.loadAt("hail", box, Date.UTC(2019, 0, 1)), { state: "none" });
});
