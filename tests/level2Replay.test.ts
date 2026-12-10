/**
 * Replays from the Level II archive (source.ts, volumes.ts and the replay
 * session over them): the bucket's names and listing, and a Moore replay
 * served from the sector fixture, the one volume standing for each scan.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ArchiveIO } from "../src/radar/level3/archive";
import { LEVEL2_BASE, level2Time, listLevel2 } from "../src/radar/level2/source";
import { REPLAY_EVENTS, ReplaySession, type ReplayEvent } from "../src/radar/level3/replay";
import type { MosaicCheck } from "../src/radar/mrms/mosaicWatch";

const DIR = "tests/fixtures/level2";

/** The bucket: lists a prefix a page at a time, serves each key as the fixture it names. */
function bucket(files: Record<string, string>, pageSize = 1000): ArchiveIO & { asked: string[] } {
  const asked: string[] = [];
  const keys = Object.keys(files).sort();
  return {
    asked,
    async text(url) {
      asked.push(url);
      const q = new URL(url).searchParams;
      const listed = keys.filter((k) => k.startsWith(q.get("prefix")!));
      const from = Number(q.get("continuation-token") ?? 0);
      const page = listed.slice(from, from + pageSize);
      const more = from + pageSize < listed.length;
      return `<ListBucketResult><IsTruncated>${more}</IsTruncated>${page.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}` +
        `${more ? `<NextContinuationToken>${from + pageSize}</NextContinuationToken>` : ""}</ListBucketResult>`;
    },
    async bytes(url) {
      asked.push(url);
      const key = decodeURIComponent(url.slice(LEVEL2_BASE.length + 1));
      const file = files[key];
      if (!file) throw new Error("archive answered 404");
      return new Uint8Array(readFileSync(`${DIR}/${file}`));
    }
  };
}

test("the archive's volume names, and a span listed across days and pages, status files left out", async () => {
  assert.equal(level2Time("2011/05/22/KSGF/KSGF20110522_224348_V03.gz"), Date.parse("2011-05-22T22:43:48Z"));
  assert.equal(level2Time("2024/05/07/KTLX/KTLX20240507_010203_V06"), Date.parse("2024-05-07T01:02:03Z"), "the newest have no .gz");
  assert.ok(Number.isNaN(level2Time("2024/05/07/KTLX/KTLX20240507_010203_V06_MDM")));

  const io = bucket({
    "2013/05/20/KTLX/KTLX20130520_235500_V06.gz": "x",
    "2013/05/20/KTLX/KTLX20130520_235501_V06_MDM": "x",
    "2013/05/21/KTLX/KTLX20130521_000400_V06.gz": "x",
    "2013/05/21/KTLX/KTLX20130521_000800_V06.gz": "x",
    "2013/05/21/KTLX/KTLX20130521_003000_V06.gz": "x",
    "2013/05/20/KTLX/KTLX20130520_120000_V06.gz": "x"
  }, 1);
  const files = await listLevel2("ktlx", Date.parse("2013-05-20T23:50:00Z"), Date.parse("2013-05-21T00:10:00Z"), io);
  assert.deepEqual(files.map((f) => f.key.slice(-26)), ["KTLX20130520_235500_V06.gz", "KTLX20130521_000400_V06.gz", "KTLX20130521_000800_V06.gz"]);
  assert.ok(io.asked.some((u) => u.includes("prefix=2013%2F05%2F21%2FKTLX%2F") && u.includes("continuation-token=")), "the next day, page by page");
});

const MOORE_KEYS = ["201229", "201643", "202058"].map((t) => `2013/05/20/KTLX/KTLX20130520_${t}_V06.gz`);
const MOORE: ReplayEvent = {
  ...REPLAY_EVENTS.find((e) => e.id === "moore-2013")!,
  from: Date.parse("2013-05-20T20:10:00Z"),
  to: Date.parse("2013-05-20T20:25:00Z")
};
const settings = () => ({ wording: "plain" as const, maxTier: 4 as const });

function mooreBucket() {
  return bucket({
    ...Object.fromEntries(MOORE_KEYS.map((k) => [k, "KTLX20130520_201229_V06.gz"])),
    "2013/05/20/KTLX/KTLX20130520_201230_V06_MDM": "KTLX20130520_201229_V06.gz"
  });
}

test("Joplin and Moore are listed, from the full-detail data, with what they lack", () => {
  for (const id of ["joplin-2011", "moore-2013"]) {
    const ev = REPLAY_EVENTS.find((e) => e.id === id);
    assert.ok(ev?.level2, id);
    assert.match(ev.lacks!, /^This replay uses the radar's raw data, .* about \d+ megabytes as it plays\.$/);
    assert.match(ev.brief!, /^Radar data only; the app finds the storms itself\. About \d+ megabytes\.$/, "the list's is short");
  }
});

test("a Level II replay: its own storms and measure, each volume fetched once, no mosaic or lightning", async () => {
  const io = mooreBucket();
  let mosaicAsked = 0;
  const mosaic: MosaicCheck = { async check() { mosaicAsked++; return []; }, forget() {} };
  const r = new ReplaySession(MOORE, { io, settings, mosaic });
  assert.deepEqual(await r.load(), { ok: true, scans: 3 }, "the status file isn't a scan");

  const first = await r.step(1);
  assert.equal(first.time.toISOString(), "2013-05-20T20:12:29.000Z", "the scan's time is the volume's name");
  // The storm with the tornado is told first, then the scan summed up, its own measure counted.
  assert.match(first.spoken.at(-1)!, /^Oklahoma City radar, 3:12 PM scan: 1 storm; 1 with strong rotation; 1 with debris\.$/);
  assert.match(first.spoken[0], /^The radar is seeing debris lofted by a likely tornado, .*; rotation measured very strong, tight\. Storm A0, Oklahoma City radar, 3:12 PM scan\. It is \d+ miles? [\w-]+ of Moore/);
  // The same volume again: the storm over Moore holds still, nothing new to tell.
  assert.deepEqual((await r.step(2)).spoken, []);
  await r.step(3);
  assert.equal(mosaicAsked, 0, "NOAA's mosaic isn't archived this far back");

  const volumes = io.asked.filter((u) => !u.includes("?"));
  assert.deepEqual([...new Set(volumes)].sort(), MOORE_KEYS.map((k) => `${LEVEL2_BASE}/${k}`), "only the volumes");
  assert.equal(new Set(volumes).size, volumes.length, "each fetched once, the next while this one's heard");
  r.stop();
});

test("a Level II replay's pictures and past scans come from its volumes, at the replay's time", async () => {
  const io = mooreBucket();
  const r = new ReplaySession(MOORE, { io, settings });
  await r.load();
  await r.step(2);
  for (const kind of ["reflectivity", "velocity", "cc"] as const) {
    const p = await r.pictures.load("KTLX", kind);
    assert.equal(p.state, "ready", kind);
  }
  const srv = await r.pictures.load("KTLX", "srv");
  assert.equal(srv.state === "ready" && srv.motion, "none", "the app's own storms read: the same volume again, they hold still");
  const past = await r.history.load("KTLX", "N0Q");
  // Two volumes up to the replay's time, the same file, so one picture: past scans go by their own times.
  assert.equal(past.state === "ready" && past.frames.length, 1);
  assert.equal((await r.pictures.load("KSGF", "velocity")).state, "failed", "only the replay's radar");
  r.stop();
});

test("before dual-pol there's no correlation coefficient to show", async () => {
  const io = bucket({ "2011/05/22/KSGF/KSGF20110522_224348_V03.gz": "KSGF20110522_224348_V03.gz" });
  const joplin: ReplayEvent = { ...REPLAY_EVENTS.find((e) => e.id === "joplin-2011")!, from: Date.parse("2011-05-22T22:40:00Z"), to: Date.parse("2011-05-22T22:45:00Z") };
  const r = new ReplaySession(joplin, { io, settings });
  assert.deepEqual(await r.load(), { ok: true, scans: 1 });
  await r.step(1);
  assert.equal((await r.pictures.load("KSGF", "reflectivity")).state, "ready");
  const cc = await r.pictures.load("KSGF", "cc");
  assert.equal(cc.state === "failed" && cc.error, "the radar couldn't measure correlation coefficient yet");
  r.stop();
});

test("a span the archive has nothing for doesn't load", async () => {
  const r = new ReplaySession(MOORE, { io: bucket({}), settings });
  assert.deepEqual(await r.load(), { ok: false, error: "the archive has no scans from this radar then" });
});
