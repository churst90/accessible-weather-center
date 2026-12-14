/**
 * The GOES satellite's lightning: one real file from the night of the
 * Mayfield tornado (GOES-16, 03:20:00 to 03:20:20 UTC on 11 December 2021),
 * the buckets' names and listing, and what's said near a place from
 * flashes made up for each case.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boxAround, destinationPoint } from "../src/core/radar/TileMath";
import { readGlm, type Flash } from "../src/radar/glm/glmFile";
import { CLEAR_MS, FORGET_MS, LightningNews } from "../src/radar/glm/lightningNews";
import { LightningWatch, type LightningCheck, type StormsNow } from "../src/radar/glm/lightningWatch";
import { GlmSource, bucketUrl, glmBucket, glmKeyTime, type GlmRead } from "../src/radar/glm/source";
import { StormLightning, jumpNews, rateText, stormAt } from "../src/radar/glm/stormLightning";
import type { TrackedStorm } from "../src/radar/level3/storms";
import type { NarrationPlace } from "../src/radar/level3/narrate";
import { RadarNarrationService, heardNews, type RadarNews } from "../src/radar/level3/service";
import type { PlaceAnnouncement } from "../src/radar/mrms/placeNews";

const NAME = "OR_GLM-L2-LCFA_G16_s20213450320000_e20213450320200_c20213450320227.nc";
const FILE = new Uint8Array(readFileSync(`tests/fixtures/glm/${NAME}`));
const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.7417, lon: -88.6367 }, timeZone: "America/Chicago", isHome: true };
const PADUCAH: NarrationPlace = { name: "Paducah", coord: { lat: 37.0834, lon: -88.6001 }, timeZone: "America/Chicago", isHome: false };
const T0 = Date.parse("2021-12-11T03:20:00Z");
const MIN = 60_000;

test("a lightning file's good flashes, their times, and only those in the box asked for", () => {
  const all = readGlm(FILE)!;
  assert.equal(all.start, T0);
  assert.equal(all.end, T0 + 20_000);
  assert.ok(all.flashes.length > 100, "the whole view");
  assert.ok(all.flashes.every((f) => f.time >= all.start - 1000 && f.time <= all.end + 1000));
  assert.ok(all.flashes.some((f) => f.time > all.start), "each flash's own time, not only the file's");
  const box = boxAround(MAYFIELD.coord, 11);
  const near = readGlm(FILE, box)!;
  assert.ok(near.flashes.length > 0 && near.flashes.length < all.flashes.length);
  assert.ok(near.flashes.every((f) => f.lat <= box.north && f.lat >= box.south && f.lon >= box.west && f.lon <= box.east));
  assert.equal(readGlm(new Uint8Array([1, 2, 3])), null);
});

test("the satellite for a place and time, and a file's time from its name", () => {
  assert.equal(glmKeyTime(NAME), T0);
  assert.equal(glmKeyTime("OR_GLM-L2-LCFA_G19_s20263421000123_e…"), Date.parse("2026-12-08T10:00:12.300Z"));
  assert.ok(Number.isNaN(glmKeyTime("nothing")));
  const at = (iso: string) => Date.parse(iso);
  assert.equal(glmBucket(-88.6, at("2021-12-11T03:20:00Z")), "noaa-goes16");
  assert.equal(glmBucket(-88.6, at("2026-12-08T10:00:00Z")), "noaa-goes19");
  assert.equal(glmBucket(-118, at("2022-06-01T00:00:00Z")), "noaa-goes17");
  assert.equal(glmBucket(-118, at("2024-06-01T00:00:00Z")), "noaa-goes18");
  assert.equal(glmBucket(-118, at("2018-06-01T00:00:00Z")), "noaa-goes16", "the eastern one before there was a western");
  assert.equal(glmBucket(-88.6, at("2017-06-01T00:00:00Z")), null);
});

/** The bucket: an hour's keys, the fixture's file for any of them. */
function bucket(keys: string[]) {
  const asked: string[] = [];
  return {
    asked,
    io: {
      async text(url: string) {
        asked.push(url);
        const q = new URL(url).searchParams;
        const after = q.get("start-after") ?? "";
        const k = keys.filter((x) => x.startsWith(q.get("prefix")!) && x > after);
        return `<ListBucketResult><IsTruncated>false</IsTruncated>${k.map((x) => `<Key>${x}</Key>`).join("")}</ListBucketResult>`;
      },
      async bytes(url: string) {
        asked.push(url);
        return FILE;
      }
    }
  };
}

test("each check lists only what's new and reads each file once", async () => {
  const key = `GLM-L2-LCFA/2021/345/03/${NAME}`;
  const b = bucket([key]);
  const w = new LightningWatch(new GlmSource(b.io));
  await w.check([MAYFIELD], "plain", T0 + 30_000);
  assert.match(b.asked[0], new RegExp(`^${bucketUrl("noaa-goes16")}/\\?list-type=2&prefix=GLM-L2-LCFA%2F2021%2F345%2F03%2F$`));
  assert.equal(b.asked.filter((u) => !u.includes("?")).length, 1);
  b.asked.length = 0;
  await w.check([MAYFIELD], "plain", T0 + 90_000);
  assert.match(b.asked[0], /start-after=/, "listed after the last had");
  assert.equal(b.asked.filter((u) => !u.includes("?")).length, 0, "not read again");
});

/** A read of the files from `from` to `through`, with these flashes. */
const read = (from: number, through: number, flashes: Flash[] = [], gap = false): GlmRead => ({ flashes, from, through, gap });
/** A flash `mi` miles from `place` toward `deg`, at `t`. */
const flash = (place: NarrationPlace, mi: number, deg: number, t: number): Flash => ({ ...destinationPoint(place.coord, deg, mi), time: t });

test("lightning within 10 miles is told quietly, the nearest's direction first; within 3 miles once more, with the sound", () => {
  const n = new LightningNews();
  const t = T0;
  assert.deepEqual(n.check(MAYFIELD, read(t - 5 * MIN, t, [flash(MAYFIELD, 14, 0, t - MIN)]), t, "plain"), [], "past 10 miles is nothing");
  const [start] = n.check(MAYFIELD, read(t, t + MIN, [flash(MAYFIELD, 8, 270, t + 10_000), flash(MAYFIELD, 6, 315, t + 30_000)]), t + MIN, "plain");
  assert.equal(start.kind, "lightning-started");
  assert.equal(start.quiet, true);
  assert.equal(start.tier, 3);
  assert.equal(start.title, "Lightning within 10 miles of you");
  assert.equal(
    start.text,
    "Lightning within 10 miles of you, the nearest about 6 miles northwest: 2 flashes in the last 5 minutes. Seen by a weather satellite. Flashes include in-cloud lightning."
  );
  assert.ok(n.busy);
  assert.deepEqual(n.check(MAYFIELD, read(t + MIN, t + 2 * MIN, [flash(MAYFIELD, 5, 0, t + 70_000)]), t + 2 * MIN, "plain"), [], "said once");
  const [close] = n.check(MAYFIELD, read(t + 2 * MIN, t + 3 * MIN, [flash(MAYFIELD, 2.2, 0, t + 130_000)]), t + 3 * MIN, "plain");
  assert.equal(close.kind, "lightning-close");
  assert.equal(close.quiet, false);
  assert.equal(close.tier, 2);
  assert.equal(close.text, "Lightning within 3 miles of you, the nearest about 2 miles north: 1 flash in the last 5 minutes. Seen by a weather satellite.");
  assert.deepEqual(n.check(MAYFIELD, read(t + 3 * MIN, t + 4 * MIN, [flash(MAYFIELD, 0.4, 90, t + 190_000)]), t + 4 * MIN, "plain"), [], "close is said once an episode");
});

test("a favorite by name, the radar's words and both, and the time when the newest flash is a while back", () => {
  const radar = new LightningNews();
  const t = T0;
  const [r] = radar.check(PADUCAH, read(t - 5 * MIN, t, [flash(PADUCAH, 0.5, 0, t - 3 * MIN)]), t, "radar");
  assert.equal(r.text, "GLM: 1 flash within 3 miles of Paducah in the last 5 minutes, nearest within about a mile, latest 9:17 PM.");
  assert.equal(r.title, "Lightning within 3 miles of Paducah");
  const both = new LightningNews();
  const [b] = both.check(MAYFIELD, read(t - MIN, t, [flash(MAYFIELD, 7, 180, t - 30_000)]), t, "both");
  assert.equal(b.text, "Lightning within 10 miles of you, the nearest about 7 miles south: 1 flash in the last 5 minutes. Seen by a weather satellite (GOES GLM). Flashes include in-cloud lightning.");
});

test("ended after 30 minutes seen without a flash, with the most a minute; not while files were missing", () => {
  const n = new LightningNews();
  const t = T0;
  const burst = [0, 5, 10, 15, 20].map((s) => flash(MAYFIELD, 6, 0, t + s * 1000)).concat([flash(MAYFIELD, 6, 0, t + 70_000)]);
  n.check(MAYFIELD, read(t - MIN, t + 2 * MIN, burst), t + 2 * MIN, "plain");
  let at = t + 2 * MIN;
  const step = (gap = false) => {
    const out = n.check(MAYFIELD, read(at, at + MIN, [], gap), at + MIN, "plain");
    at += MIN;
    return out;
  };
  for (let i = 0; i < 20; i++) assert.deepEqual(step(), []);
  // A file missing 22 minutes in: clear is counted afresh from after it.
  const after = at;
  assert.deepEqual(step(true), []);
  while (at + MIN < after + CLEAR_MS) assert.deepEqual(step(), [], new Date(at).toISOString());
  const [ended] = step();
  assert.equal(ended.kind, "lightning-ended");
  assert.equal(ended.quiet, true);
  assert.equal(ended.title, "No lightning near you for 30 minutes");
  assert.equal(ended.text, "No lightning within 10 miles of you seen by the weather satellite for 30 minutes. The most was 5 flashes a minute, at 9:20 PM.");
  assert.ok(!n.busy);
  assert.deepEqual(step(), []);
  // A new episode starts afresh.
  const again = n.check(MAYFIELD, read(at, at + MIN, [flash(MAYFIELD, 4, 0, at + 1000)]), at + MIN, "radar");
  assert.equal(again[0].kind, "lightning-started");
});

test("an episode whose end can't be seen is forgotten quietly", () => {
  const n = new LightningNews();
  const t = T0;
  n.check(MAYFIELD, read(t - MIN, t, [flash(MAYFIELD, 6, 0, t - 1000)]), t, "plain");
  // Every read has a gap: no 30 minutes are ever seen whole.
  let at = t;
  while (at < t + FORGET_MS) {
    assert.deepEqual(n.check(MAYFIELD, read(at + 20 * MIN, at + 21 * MIN, [], true), at + 21 * MIN, "plain"), []);
    at += 21 * MIN;
  }
  assert.ok(!n.busy);
});

test("a read of no files changes nothing", () => {
  const n = new LightningNews();
  assert.deepEqual(n.check(MAYFIELD, { flashes: [], from: null, through: null, gap: false }, T0, "plain"), []);
  assert.ok(!n.busy);
});

/** A service with no radar feeds, its timers run by hand. */
function service(lightning: LightningCheck, on: { lightning: boolean }) {
  const timers: Array<() => void> = [];
  const news: RadarNews[] = [];
  const s = new RadarNarrationService({
    settings: () => ({ wording: "plain", maxTier: 1, lightning: on.lightning }),
    makeFeed: () => ({ start() {}, stop() {} }),
    lightning,
    onNews: (n) => news.push(n),
    clock: () => T0,
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {}
  });
  s.watch([{ id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } }], [MAYFIELD]);
  const run = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      timers.splice(0).forEach((fn) => fn());
    }
  };
  return { s, news, run };
}

test("the service reads lightning only while switched on and worth it, and tells it whatever the tier", async () => {
  let checks = 0;
  const said: PlaceAnnouncement = { kind: "lightning-started", place: MAYFIELD, tier: 3, text: "Lightning near.", title: "Lightning", quiet: true };
  const check: LightningCheck = { busy: false, async check() { checks++; return [said]; }, forget() {} };
  const on = { lightning: false };
  const off = service(check, on);
  await off.run();
  assert.equal(checks, 0, "switched off");
  on.lightning = true;
  await off.run();
  assert.equal(checks, 0, "no storm tracked near a place");
  const jump: PlaceAnnouncement = { ...said, kind: "lightning-jump", text: "Lightning in storm W0 jumped." };
  let storms: StormsNow | undefined;
  const busy = service({ ...check, busy: true, check: async (_p, _w, _n, _at, s) => (checks++, (storms = s), [said, jump]) }, { lightning: true });
  await busy.run();
  assert.ok(checks > 0, "lightning told and not ended keeps it read");
  assert.ok(busy.news.some((n) => n.places.includes(said)), "tier 3 told though the tier is 1");
  assert.ok(!busy.news.some((n) => n.places.includes(jump)), "a storm's jump is storm news, held to the tier");
  assert.deepEqual([storms?.list, storms?.radarName("KPAH")], [[], "Paducah"], "the radars' storms, for the jumps");
  off.s.stop();
  busy.s.stop();
});

test("each switch hears only its own news", () => {
  const place = (kind: PlaceAnnouncement["kind"], quiet: boolean): PlaceAnnouncement => ({ kind, place: MAYFIELD, tier: 3, text: kind, title: kind, quiet });
  const bolt = place("lightning-close", false);
  const hail = place("hail-started", false);
  const news: RadarNews = {
    summary: "The Paducah radar sees 3 storms.",
    spoken: [],
    more: null,
    status: [],
    places: [hail, bolt],
    notices: [hail, bolt].map((a) => ({ title: a.title, body: a.text, urgency: "normal" as const })),
    cue: { level: "radar", voice: [] }
  };
  const both = heardNews(news, { detections: true, lightning: true })!;
  assert.deepEqual(both.places, [hail, bolt]);
  const lightning = heardNews(news, { detections: false, lightning: true })!;
  assert.deepEqual([lightning.places, lightning.summary, lightning.notices.map((n) => n.title), lightning.cue], [[bolt], null, ["lightning-close"], { level: "radar", voice: [] }]);
  const radar = heardNews({ ...news, places: [place("hail-started", true), bolt], notices: [{ title: "hail-started", body: "hail-started", urgency: "normal" }, { title: "lightning-close", body: "lightning-close", urgency: "normal" }] }, { detections: true, lightning: false })!;
  assert.deepEqual([radar.places.map((a) => a.kind), radar.notices.length, radar.cue], [["hail-started"], 1, null], "no sound for lightning not heard");
  assert.equal(heardNews({ ...news, summary: null, places: [hail], notices: [] }, { detections: false, lightning: true }), null);
});

/** A storm on the Paducah radar at `coord`, moving `towardDeg` at `kt`, scanned at `t`. */
function trackedStorm(id: string, coord: { lat: number; lon: number }, t: number, motion: { towardDeg: number; speedKt: number } | null = null): TrackedStorm {
  return {
    key: `KPAH ${id} ${t}`,
    site: "KPAH",
    id,
    firstSeen: new Date(t),
    history: [{
      scanTime: new Date(t),
      cell: { id, position: { azDeg: 0, rangeNm: 20, coord }, motion: motion && { fromDeg: (motion.towardDeg + 180) % 360, ...motion }, forecast: [], forecastErrorNm: null, meanErrorNm: null },
      mesocyclones: [],
      vortices: [],
      hail: null,
      structure: null
    }]
  };
}

/** `perMinute[i]` flashes in minute i from `t0`, each `mi` miles east of where `storm` is then. */
function stormFlashes(storm: TrackedStorm, t0: number, perMinute: number[], mi = 2): Flash[] {
  return perMinute.flatMap((n, i) => Array.from({ length: n }, (_, k) => {
    const t = t0 + i * MIN + Math.floor(((k + 0.5) * MIN) / n);
    return { ...destinationPoint(stormAt(storm, t), 90, mi), time: t };
  }));
}

test("a storm's lightning jump: the rate's rise against the ten minutes before, at 10 flashes a minute or more", () => {
  const t0 = T0;
  const storm = trackedStorm("W0", destinationPoint(MAYFIELD.coord, 270, 20), t0 + 10 * MIN, { towardDeg: 60, speedKt: 40 });
  const steady = [3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4];
  const counts = [...steady, 9, 16, 24, 25];
  const s = new StormLightning();
  const flashes = stormFlashes(storm, t0, counts);
  // Another storm's flashes, 10 miles from its path, aren't this one's.
  flashes.push(...stormFlashes(trackedStorm("X1", destinationPoint(MAYFIELD.coord, 330, 18), t0), t0, counts.map(() => 30)));
  // Read a minute at a time, as live.
  let jumped: ReturnType<StormLightning["jumps"]> = [];
  for (let m = 1; m <= counts.length; m++) {
    const at = t0 + m * MIN;
    s.add(read(at - MIN, at, flashes.filter((f) => f.time >= at - MIN && f.time < at)));
    const j = s.jumps([storm], at + 5000);
    if (j.length) {
      assert.equal(jumped.length, 0, "said once");
      jumped = j;
      assert.equal(m, 14, "the minute it jumped, at the rate threshold");
    }
  }
  assert.equal(jumped.length, 1);
  assert.deepEqual([jumped[0].storm.id, jumped[0].rate, jumped[0].from, jumped[0].minutesAgo], ["W0", 12.5, 3.5, 3]);
  const r = s.rate(storm, t0 + counts.length * MIN + 5000)!;
  assert.deepEqual([r.now, r.before, r.minutesAgo, r.covered], [24.5, 3.5, 10, 16]);
  assert.equal(rateText(r, t0 + counts.length * MIN), "Lightning: 25 flashes a minute, up from 4 ten minutes ago.");
});

test("no jump without fourteen minutes read, under 10 a minute, or from a rate always busy", () => {
  const storm = trackedStorm("W0", MAYFIELD.coord, T0);
  const check = (counts: number[], gapAt?: number) => {
    const s = new StormLightning();
    const flashes = stormFlashes(storm, T0, counts);
    for (let m = 1; m <= counts.length; m++) {
      const at = T0 + m * MIN;
      if (m === gapAt) continue;
      s.add(read(at - MIN, at, flashes.filter((f) => f.time >= at - MIN && f.time < at), m === (gapAt ?? 0) + 1));
    }
    return s.jumps([storm], T0 + counts.length * MIN + 5000);
  };
  assert.equal(check([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30]).length, 1, "from nothing");
  assert.equal(check([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30]).length, 0, "twelve minutes");
  assert.equal(check([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 9]).length, 0, "under 10 a minute");
  assert.equal(check([0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30]).length, 0, "no more than it swings");
  assert.equal(check([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30], 10).length, 0, "a file missing: fourteen minutes from after it");
});

test("a jump said from the place nearest the storm, in each wording; L's other answers", () => {
  const t = T0;
  const storm = trackedStorm("W0", destinationPoint(MAYFIELD.coord, 270, 12), t, { towardDeg: 90, speedKt: 30 });
  const jump = { storm, rate: 24.4, from: 6, minutesAgo: 4 };
  const names = () => "Paducah";
  const plain = jumpNews(jump, [MAYFIELD, PADUCAH], "plain", t, names)!;
  assert.deepEqual([plain.kind, plain.place.name, plain.tier, plain.quiet, plain.title], ["lightning-jump", "Mayfield", 3, true, "Lightning jumped in a storm near you"]);
  assert.deepEqual(plain.at, { coord: storm.history.at(-1)!.cell.position.coord, lead: "The storm is" }, "where the storm is, for the town its notification names");
  assert.match(plain.text, /^Lightning jumped in storm W0 on the Paducah radar: 24 flashes a minute, up from 6 four minutes ago\. It is 12 miles west of you, moving east at 35 miles an hour, reaching you about 9:40 PM\. Seen by a weather satellite\.$/);
  assert.match(jumpNews(jump, [MAYFIELD], "radar", t, names)!.text, /^GLM lightning jump, cell W0, Paducah radar: 24 flashes a minute, up from 6 in 4 minutes\. It is 12 miles west of you, .*\.$/);
  assert.match(jumpNews(jump, [MAYFIELD], "both", t, names)!.text, /^Lightning jumped in storm W0 on the Paducah radar: 24 flashes .* Seen by a weather satellite \(GOES GLM\)\.$/);
  const rate = (now: number, before: number | null, covered = 14, lastFlashAt: number | null = t - 30_000) => rateText({ now, before, minutesAgo: covered >= 12 ? 10 : covered - 2, covered, lastFlashAt }, t);
  assert.equal(rate(8, 7), "Lightning: 8 flashes a minute, about the same as ten minutes ago.");
  assert.equal(rate(3, 12), "Lightning: 3 flashes a minute, down from 12 ten minutes ago.");
  assert.equal(rate(1, null, 3), "Lightning: 1 flash a minute.");
  assert.equal(rate(0, 0, 3, null), "No lightning seen in the three minutes read so far.");
  assert.equal(rate(0, 2, 14, t - 6 * MIN), "No lightning seen in the last 5 minutes.");
  assert.equal(rateText("off", t), "Lightning isn't read. Turn on Announce lightning near your places, in Settings, What to tell me.");
});
