/**
 * Replaying a past storm from the radar archive: the Paducah radar's two
 * scans as the Mayfield tornado crossed (03:23:49 and 03:29:39 UTC on 11
 * December 2021), and the Jackson radar's at Rolling Fork (01:00:39 UTC on
 * 25 March 2023), served as the archive's bucket serves them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ARCHIVE_BASE, archiveSite, keyTime, listArchive, parseKeys, type ArchiveIO } from "../src/radar/level3/archive";
import { REPLAY_EVENTS, ReplaySession, type ReplayEvent } from "../src/radar/level3/replay";
import type { MosaicCheck } from "../src/radar/mrms/mosaicWatch";
import type { LightningCheck } from "../src/radar/glm/lightningWatch";

const DIR = "tests/fixtures/level3";
const FILES = readdirSync(DIR).filter((f) => /^[A-Z]{3}_[A-Z0-9]{3}_\d{4}(_\d{2}){5}$/.test(f));

/**
 * The bucket, from the fixtures: lists a prefix, serves a key. `copies` adds
 * keys served as other fixtures' files, for more scans than there are.
 */
function bucket(pageSize = 1000, copies: Record<string, string> = {}): ArchiveIO & { asked: string[] } {
  const asked: string[] = [];
  const all = [...FILES, ...Object.keys(copies)];
  return {
    asked,
    async text(url) {
      asked.push(url);
      const q = new URL(url).searchParams;
      const keys = all.filter((f) => f.startsWith(q.get("prefix")!)).sort();
      const from = Number(q.get("continuation-token") ?? 0);
      const page = keys.slice(from, from + pageSize);
      const more = from + pageSize < keys.length;
      return `<ListBucketResult><IsTruncated>${more}</IsTruncated>${page.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}` +
        `${more ? `<NextContinuationToken>${from + pageSize}</NextContinuationToken>` : ""}</ListBucketResult>`;
    },
    async bytes(url) {
      asked.push(url);
      const key = decodeURIComponent(url.slice(ARCHIVE_BASE.length + 1));
      return new Uint8Array(readFileSync(`${DIR}/${copies[key] ?? key}`));
    }
  };
}

const MAYFIELD: ReplayEvent = {
  ...REPLAY_EVENTS.find((e) => e.id === "mayfield-2021")!,
  from: Date.parse("2021-12-11T03:20:00Z"),
  to: Date.parse("2021-12-11T03:35:00Z")
};
const settings = () => ({ wording: "plain" as const, maxTier: 4 as const });

test("the archive's names, lists and continuation", async () => {
  assert.equal(archiveSite("KPAH"), "PAH");
  assert.equal(keyTime("PAH_N0U_2021_12_11_03_29_39"), Date.parse("2021-12-11T03:29:39Z"));
  assert.ok(Number.isNaN(keyTime("PAH_N0U_latest")));
  assert.deepEqual(parseKeys("<IsTruncated>true</IsTruncated><Key>a</Key><Key>b</Key><NextContinuationToken>t+1</NextContinuationToken>"), { keys: ["a", "b"], next: "t+1" });
  assert.equal(parseKeys("<IsTruncated>false</IsTruncated><NextContinuationToken>x</NextContinuationToken>").next, null);

  const io = bucket(1);
  const files = await listArchive("KPAH", "NMD", MAYFIELD.from, MAYFIELD.to, io);
  assert.deepEqual(files.map((f) => f.key), ["PAH_NMD_2021_12_11_03_23_49", "PAH_NMD_2021_12_11_03_29_39"]);
  assert.equal(io.asked.length, 2, "one hour's prefix, a page a file");
  assert.match(io.asked[0], /prefix=PAH_NMD_2021_12_11_03$/);
  const one = await listArchive("KPAH", "NMD", MAYFIELD.from, Date.parse("2021-12-11T03:25:00Z"), bucket());
  assert.equal(one.length, 1, "only those in the span");
});

test("a replay narrates each scan once, steps back quietly, and is heard again from the start", async () => {
  const io = bucket();
  const r = new ReplaySession(MAYFIELD, { io, settings });
  assert.deepEqual(await r.load(), { ok: true, scans: 2 });
  assert.equal(io.asked.filter((u) => !u.includes("?")).length, 0, "loading only lists");
  assert.equal(r.index, 0);

  const first = await r.step(1);
  assert.equal(first.index, 1);
  assert.equal(first.count, 2);
  assert.equal(first.time.toISOString(), "2021-12-11T03:23:49.000Z");
  assert.ok(first.spoken.length > 0, "the first scan is summed up");
  assert.match(first.spoken.join(" "), /Paducah/);
  assert.equal(r.storms().newest?.toISOString(), "2021-12-11T03:23:49.000Z");
  const firstStorms = r.storms().storms.length;
  assert.ok(firstStorms > 0);

  const second = await r.step(2);
  assert.equal(second.time.toISOString(), "2021-12-11T03:29:39.000Z");
  assert.ok(r.atEnd);
  assert.match(second.spoken.join(" "), /Mayfield/, "said from the event's town");

  const back = await r.step(1);
  assert.deepEqual(back.spoken, [], "going back says nothing new");
  assert.equal(r.storms().newest?.toISOString(), "2021-12-11T03:23:49.000Z", "the storms as they were");
  assert.equal(r.storms().storms.length, firstStorms);
  assert.deepEqual((await r.step(2)).spoken, [], "nor going over it again");
  assert.deepEqual((await r.step(5)).index, 2, "no further than the last");

  r.restart();
  assert.equal(r.index, 0);
  assert.deepEqual((await r.step(1)).spoken, first.spoken, "heard again from the start");
  const fetched = io.asked.filter((u) => !u.includes("?"));
  assert.equal(new Set(fetched).size, fetched.length, "each file fetched once");
  r.stop();
});

test("the pictures and past scans follow the replay's time, back as well as forward", async () => {
  const r = new ReplaySession(MAYFIELD, { io: bucket(), settings });
  await r.load();
  await r.step(1);
  const at1 = await r.pictures.load("KPAH", "velocity");
  assert.equal(at1.state === "ready" && at1.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z");
  await r.step(2);
  const at2 = await r.pictures.load("KPAH", "velocity");
  assert.equal(at2.state === "ready" && at2.field.scanTime.toISOString(), "2021-12-11T03:29:39.000Z");
  const past = await r.history.load("KPAH", "N0U");
  assert.equal(past.state === "ready" && past.frames.length, 2);
  await r.step(1);
  const again = await r.pictures.load("KPAH", "velocity");
  assert.equal(again.state === "ready" && again.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z", "back in time is due too");
  const pastAgain = await r.history.load("KPAH", "N0U");
  assert.equal(pastAgain.state === "ready" && pastAgain.frames.length, 1, "nothing after the replay's time");
  const srv = await r.pictures.load("KPAH", "srv");
  assert.equal(srv.state === "ready" && typeof srv.motion, "object", "storm motion from the replay's tracking");
  assert.equal((await r.pictures.load("KLSX", "velocity")).state, "failed", "only the replay's radar");
  r.stop();
});

test("from 2022 the archive's super-resolution pictures stand in, and only mesocyclones and tracking are narrated", async () => {
  const ev: ReplayEvent = {
    ...REPLAY_EVENTS.find((e) => e.id === "rolling-fork-2023")!,
    from: Date.parse("2023-03-25T00:55:00Z"),
    to: Date.parse("2023-03-25T01:05:00Z")
  };
  assert.ok(ev.lacks);
  const r = new ReplaySession(ev, { io: bucket(), settings });
  assert.deepEqual(await r.load(), { ok: true, scans: 1 });
  const step = await r.step(1);
  assert.match(step.spoken.join(" "), /Rolling Fork/);
  const dbz = await r.pictures.load("KDGX", "reflectivity");
  assert.equal(dbz.state === "ready" && dbz.field.code, 153);
  const vel = await r.pictures.load("KDGX", "velocity");
  assert.equal(vel.state === "ready" && vel.field.code, 154);
  r.stop();
});

test("a span with nothing archived, or an archive that can't be reached, doesn't load", async () => {
  const empty = new ReplaySession({ ...MAYFIELD, from: Date.parse("2021-12-11T05:00:00Z"), to: Date.parse("2021-12-11T05:30:00Z") }, { io: bucket(), settings });
  assert.deepEqual(await empty.load(), { ok: false, error: "the archive has no scans from this radar then" });
  const down: ArchiveIO = { text: async () => { throw new Error("offline"); }, bytes: async () => { throw new Error("offline"); } };
  assert.deepEqual(await new ReplaySession(MAYFIELD, { io: down, settings }).load(), { ok: false, error: "offline" });
});

test("what NOAA's mosaic showed near the town is told with each new scan, read at its time, and not again going back", async () => {
  const asked: Array<{ now: number; at: number | undefined }> = [];
  let forgot = 0;
  const mosaic: MosaicCheck = {
    async check(places, _wording, now, at) {
      asked.push({ now, at });
      // Hail is new at the second scan only, as PlaceNews would tell it.
      if (now !== Date.parse("2021-12-11T03:29:39Z") || asked.length > 2) return [];
      return [{ kind: "hail-started", place: places[0], tier: 2, text: "Hail up to 1 inch near Mayfield.", title: "Hail", quiet: false }];
    },
    forget: () => void forgot++
  };
  // A third scan, the second's files again at 03:33:00.
  const third = Object.fromEntries(FILES.filter((f) => f.startsWith("PAH_") && f.endsWith("03_29_39")).map((f) => [f.replace("03_29_39", "03_33_00"), f]));
  const r = new ReplaySession(MAYFIELD, { io: bucket(1000, third), settings, mosaic });
  await r.load();
  assert.ok(!(await r.step(1)).spoken.includes("Hail up to 1 inch near Mayfield."));
  const second = (await r.step(2)).spoken;
  assert.ok(second.includes("Hail up to 1 inch near Mayfield."), "told with its scan");
  assert.deepEqual(asked.map((a) => new Date(a.at!).toISOString()), ["2021-12-11T03:23:49.000Z", "2021-12-11T03:29:39.000Z"]);
  assert.ok(asked.every((a) => a.now === a.at), "the replay's time is its now");
  // Back to the first and forward again: rebuilt quietly, read only where it lands.
  forgot = 0;
  await r.step(1);
  assert.equal(forgot, 1, "the mosaic's news is forgotten with the rest");
  assert.equal(asked.length, 3);
  assert.deepEqual((await r.step(2)).spoken, []);
  // Back again and past the furthest heard in one step: the mosaic is read at the furthest
  // heard first, so what was told there is known and not told again as new.
  await r.step(1);
  asked.length = 0;
  await r.step(3);
  assert.deepEqual(asked.map((a) => new Date(a.at!).toISOString().slice(11, 19)), ["03:29:39", "03:33:00"]);
  r.stop();
});

test("a mosaic that can't be read leaves the scan's news as it is", async () => {
  const plain = new ReplaySession(MAYFIELD, { io: bucket(), settings });
  await plain.load();
  const broken = new ReplaySession(MAYFIELD, { io: bucket(), settings, mosaic: { check: () => Promise.reject(new Error("down")), forget() {} } });
  await broken.load();
  assert.deepEqual((await broken.step(1)).spoken, (await plain.step(1)).spoken);
});

test("the satellite's lightning near the town is read up to each new scan and told with it", async () => {
  const asked: number[] = [];
  let forgot = 0;
  const lightning: LightningCheck = {
    busy: false,
    async check(places, _wording, now, at) {
      assert.equal(now, at, "the replay's time is its now");
      asked.push(now);
      return asked.length === 2 ? [{ kind: "lightning-close", place: places[0], tier: 2, text: "Lightning within 3 miles of Mayfield.", title: "Lightning", quiet: false }] : [];
    },
    forget: () => void forgot++
  };
  const r = new ReplaySession(MAYFIELD, { io: bucket(), settings, lightning });
  await r.load();
  await r.step(1);
  assert.ok((await r.step(2)).spoken.includes("Lightning within 3 miles of Mayfield."));
  assert.deepEqual(asked.map((t) => new Date(t).toISOString().slice(11, 19)), ["03:23:49", "03:29:39"]);
  forgot = 0;
  await r.step(1);
  assert.equal(forgot, 1, "forgotten going back, with the rest");
  r.stop();
});

test("each scan with a storm near the town is measured from its own pictures, the higher tilts listed only once debris shows", async () => {
  const io = bucket();
  const r = new ReplaySession(MAYFIELD, { io, settings: () => ({ wording: "radar" as const, maxTier: 4 as const }) });
  await r.load();
  const listedHigher = () => io.asked.filter((u) => /prefix=PAH_N[123]/.test(u)).length;
  assert.equal(listedHigher(), 0, "not at load");
  const first = await r.step(1);
  assert.match(first.spoken[0], /TDS, CC 0\.41, debris at 1,500 feet/, "the higher tilts aren't archived for this scan: the lowest alone");
  assert.ok(listedHigher() > 0, "listed when debris showed");
  const listed = listedHigher();
  await r.step(2);
  const w0 = r.storms().storms.find((s) => s.id === "W0")!;
  assert.equal(w0.history.at(-1)!.measured?.debris?.tiltsRead, 4, "the next scan's higher tilts are archived");
  assert.equal(listedHigher(), listed, "listed once");

  const fetched = io.asked.filter((u) => !u.includes("?")).length;
  await r.step(1);
  await r.step(2);
  assert.equal(io.asked.filter((u) => !u.includes("?")).length, fetched, "going back and forth reads no picture again");
  r.stop();
});

test("Rolling Fork: strong rotation and no debris before the tornado, debris as it struck", async () => {
  const ev: ReplayEvent = {
    ...REPLAY_EVENTS.find((e) => e.id === "rolling-fork-2023")!,
    from: Date.parse("2023-03-25T00:55:00Z"),
    to: Date.parse("2023-03-25T01:10:00Z")
  };
  const r = new ReplaySession(ev, { io: bucket(), settings });
  assert.deepEqual(await r.load(), { ok: true, scans: 2 });
  assert.doesNotMatch((await r.step(1)).spoken.join(" "), /debris/);
  const strike = (await r.step(2)).spoken[0];
  assert.match(strike, /^The radar is seeing debris lofted by a likely tornado, about 5,500 feet up; rotation getting stronger, now very strong, and measured tight\./);
  assert.match(strike, /Storm H4/);
  r.stop();
});
