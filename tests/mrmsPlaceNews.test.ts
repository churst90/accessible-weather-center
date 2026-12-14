/**
 * What NOAA's mosaic says about the user's places: hail near a place, and
 * rotation that passed near one. The words for the real Mayfield hail file,
 * then when each is said, and how it reaches the narration's batches.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readGrib2 } from "../src/radar/mrms/grib2";
import { largestNear, type NearRead } from "../src/radar/mrms/near";
import { HAIL_END_MS, PlaceNews, ROTATION_FORGET_MS, rotationBand, type PlaceReads } from "../src/radar/mrms/placeNews";
import type { MosaicCheck } from "../src/radar/mrms/mosaicWatch";
import { MOSAIC_MS, RadarNarrationService, speechOrder, type RadarNews } from "../src/radar/level3/service";
import type { NarrationPlace } from "../src/radar/level3/narrate";
import type { FeedLike } from "../src/radar/level3/watch";
import type { RadarSite } from "../src/core/radar/beam";

const ZONE = "America/Chicago";
const HOME: NarrationPlace = { name: "Mayfield", coord: { lat: 36.74, lon: -88.64 }, timeZone: ZONE, isHome: true };
const CAYCE: NarrationPlace = { name: "Cayce", coord: { lat: 36.55, lon: -89.03 }, timeZone: ZONE };
const T = Date.UTC(2021, 11, 11, 3, 24, 36);

test("the Mayfield hail file near Mayfield, in each wording", async () => {
  const f = await readGrib2(new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz")), { north: 37.5, south: 36, west: -89.5, east: -87.5 }, true);
  assert.ok(f);
  const said = (w: "plain" | "radar" | "both") =>
    new PlaceNews().check(HOME, { hail: largestNear("hail", f, HOME.coord, 3), rotationLow: null, hailTime: f.time, rotationTime: f.time }, f.time, w);
  const plain = said("plain");
  assert.equal(plain.length, 1);
  assert.equal(plain[0].title, "Hail near you");
  assert.equal(plain[0].tier, 3);
  assert.equal(plain[0].text, "Hail up to 0.75 inches, penny size, estimated, 3 miles southwest of you. From all radars combined, NOAA's mosaic at 9:24 PM.");
  assert.equal(said("radar")[0].text, "MESH 0.75 inches, 3 miles southwest of you. NOAA mosaic, 9:24 PM.");
  assert.equal(said("both")[0].text, "Hail up to 0.75 inches, penny size, estimated (MESH 0.75 inches), 3 miles southwest of you. From all radars combined, NOAA's mosaic at 9:24 PM.");
  // In a replay the scan's time is said first: a file within two minutes of it has no time of its own.
  const replayed = (scan: number, w: "plain" | "radar" = "plain") =>
    new PlaceNews().check(CAYCE, { hail: largestNear("hail", f, HOME.coord, 3), rotationLow: null, hailTime: f.time, rotationTime: f.time }, scan, w, scan)[0].text;
  assert.equal(replayed(f.time + 90_000), "Hail up to 0.75 inches, penny size, estimated, 3 miles southwest of Mayfield. From all radars combined, NOAA's mosaic.".replace("Mayfield", "Cayce"));
  assert.equal(replayed(f.time + 90_000, "radar"), "MESH 0.75 inches, 3 miles southwest of Cayce. NOAA mosaic.");
  assert.match(replayed(f.time + 4 * 60_000), /NOAA's mosaic at 9:24 PM\.$/, "minutes apart, the file's time is said");
});

const at = (value: number, miles = 2, bearingDeg = 315): NearRead => ({ kind: "value", value, at: { lat: 0, lon: 0 }, miles, bearingDeg });
const NONE: NearRead = { kind: "none" };
const reads = (hail: NearRead | null, rotationLow: NearRead | null, t: number): PlaceReads => ({ hail, rotationLow, hailTime: t, rotationTime: t });
const MIN = 60_000;

test("hail is said when it starts, when it reaches a larger named size, and once when it ends", () => {
  const n = new PlaceNews();
  const check = (hail: NearRead | null, t: number) => n.check(CAYCE, reads(hail, null, t), t, "plain");
  assert.deepEqual(check(at(12), T), [], "under three-quarters isn't said");
  assert.deepEqual(check(NONE, T + MIN), [], "no end without a start");
  const start = check(at(26), T + 2 * MIN);
  assert.equal(start[0].kind, "hail-started");
  assert.match(start[0].text, /^Hail up to 1 inch, quarter size, estimated, 2 miles northwest of Cayce\./);
  assert.deepEqual(start[0].at, { coord: { lat: 0, lon: 0 }, lead: "The hail is" }, "where the hail is, for the town its notification names");
  assert.deepEqual(check(at(28), T + 4 * MIN), [], "1.0 to 1.0: the same size");
  assert.equal(check(at(31), T + 6 * MIN)[0].kind, "hail-grew", "1.25 inches, half dollar: a named size larger");
});

test("hail reaching a larger name is said, giant hail is urgent, and its end isn't quiet", () => {
  const n = new PlaceNews();
  const check = (hail: NearRead | null, t: number) => n.check(CAYCE, reads(hail, null, t), t, "plain");
  check(at(26), T);
  const grew = check(at(45), T + 2 * MIN);
  assert.equal(grew[0].kind, "hail-grew");
  assert.equal(grew[0].title, "Larger hail near Cayce");
  assert.match(grew[0].text, /^Hail near Cayce getting larger: hail up to 1.75 inches, golf ball size, estimated,/);
  assert.equal(grew[0].tier, 3);
  const giant = check(at(52), T + 4 * MIN);
  assert.equal(giant[0].tier, 2, "2 inches, hen egg");
  assert.deepEqual(check(at(40), T + 6 * MIN), [], "smaller isn't said");
  assert.deepEqual(check(NONE, T + 8 * MIN), [], "under for less than the hold");
  assert.deepEqual(check(NONE, T + 8 * MIN + HAIL_END_MS - 1), []);
  const ended = check(NONE, T + 8 * MIN + HAIL_END_MS);
  assert.equal(ended[0].kind, "hail-ended");
  assert.equal(ended[0].quiet, false, "giant hail's end has its sound");
  assert.match(ended[0].text, /^The hail near Cayce has ended\. From all radars combined/);
});

test("hail that comes back within the hold isn't ended, and a small hail's end is quiet", () => {
  const n = new PlaceNews();
  const check = (hail: NearRead | null, t: number) => n.check(HOME, reads(hail, null, t), t, "radar");
  check(at(20), T);
  check(NONE, T + 2 * MIN);
  assert.deepEqual(check(at(20), T + 8 * MIN), [], "back, the same size");
  check(NONE, T + 10 * MIN);
  assert.deepEqual(check(NONE, T + 10 * MIN + HAIL_END_MS - 1), [], "the hold starts again");
  const ended = check(NONE, T + 10 * MIN + HAIL_END_MS);
  assert.equal(ended[0].quiet, true);
  assert.match(ended[0].text, /^MESH under 0\.75 inches near you\. NOAA mosaic, /);
  assert.deepEqual(check(NONE, T + 30 * MIN), [], "said once");
});

test("a read not had changes nothing, nor does a window that didn't reach the place", () => {
  const n = new PlaceNews();
  n.check(HOME, reads(at(26), null, T), T, "plain");
  assert.deepEqual(n.check(HOME, reads(null, null, T + HAIL_END_MS * 2), T + HAIL_END_MS * 2, "plain"), []);
  assert.deepEqual(n.check(HOME, reads({ kind: "outside" }, { kind: "outside" }, T + HAIL_END_MS * 3), T + HAIL_END_MS * 3, "plain"), []);
});

test("rotation bands are AWC's, low and mid apart", () => {
  assert.deepEqual([9, 10, 15, 20, 30].map((v) => rotationBand("low", v)), [null, "weak", "moderate", "strong", "very strong"]);
  assert.deepEqual([11, 12, 18, 25, 35].map((v) => rotationBand("mid", v)), [null, "weak", "moderate", "strong", "very strong"]);
});

test("rotation passing near a place: moderate or stronger, once a band, forgotten after an hour without", () => {
  const n = new PlaceNews();
  const check = (rot: NearRead | null, t: number, w: "plain" | "radar" | "both" = "plain") => n.check(CAYCE, reads(null, rot, t), t, w);
  assert.deepEqual(check(at(12, 1, 180), T), [], "weak isn't said");
  const mod = check(at(16, 1, 180), T + 2 * MIN);
  assert.equal(mod[0].tier, 3);
  assert.equal(mod[0].title, "Rotation passed near Cayce");
  assert.equal(mod[0].text, "Moderate rotation passed 1 mile south of Cayce in the last hour, near the ground, strength 16. The radar sees spin, not a tornado. From all radars combined, NOAA's mosaic at 9:26 PM.");
  assert.deepEqual(check(at(18, 1, 180), T + 4 * MIN), [], "the same band");
  const strong = check(at(25, 0.4, 200), T + 6 * MIN, "both");
  assert.equal(strong[0].tier, 2);
  assert.equal(strong[0].text, "Strong rotation passed within a mile of Cayce in the last hour, near the ground, strength 25 (low-level rotation track 25). The radar sees spin, not a tornado. From all radars combined, NOAA's mosaic at 9:30 PM.");
  // The track slides out of the hour, and a new one comes within the hour: not said again.
  assert.deepEqual(check(NONE, T + 50 * MIN), []);
  assert.deepEqual(check(at(24), T + 60 * MIN), [], "seen 54 minutes ago, still remembered");
  assert.deepEqual(check(NONE, T + 60 * MIN + ROTATION_FORGET_MS - 1), []);
  check(NONE, T + 60 * MIN + ROTATION_FORGET_MS);
  const again = check(at(22), T + 3 * ROTATION_FORGET_MS, "radar");
  assert.equal(again[0].text, "Low-level rotation track 22, 2 miles northwest of Cayce, last 60 minutes. NOAA mosaic, 12:24 AM.");
});

// ---- In the narration's batches ----

const idleFeed = (): FeedLike => ({ start() {}, stop() {} });

function service(found: (call: number) => ReturnType<MosaicCheck["check"]>, maxTier: 1 | 2 | 3 | 4 = 4) {
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
  const news: RadarNews[] = [];
  let calls = 0;
  let forgets = 0;
  const mosaic: MosaicCheck = { check: () => found(calls++), forget: () => void forgets++ };
  const s = new RadarNarrationService({
    settings: () => ({ wording: "plain", maxTier }),
    mosaic,
    makeFeed: idleFeed,
    clock: () => T,
    setTimer: (fn, ms) => {
      const t = { fn, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => void ((t as { live: boolean }).live = false)
  });
  s.subscribe((n) => news.push(n));
  const fire = async (ms: number) => {
    for (const t of timers.filter((x) => x.live && x.ms === ms)) {
      t.live = false;
      t.fn();
    }
    await new Promise((r) => setImmediate(r));
  };
  return { s, news, timers, fire, calls: () => calls, forgets: () => forgets };
}

const SITE: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.07, lon: -88.77 } };
const said = (text: string, tier: 2 | 3, quiet = false) => [{ kind: "hail-started" as const, place: HOME, tier, text, title: "Hail near you", quiet }];

test("the mosaic's news goes out with a batch, notified with the radar's sound, and is read again every 2 minutes", async () => {
  const h = service((call) => Promise.resolve(call === 0 ? said("Hail up to 1 inch.", 3) : []));
  h.s.watch([SITE], [HOME]);
  await new Promise((r) => setImmediate(r));
  await h.fire(3_000);
  assert.equal(h.news.length, 1);
  assert.deepEqual(speechOrder(h.news[0]), ["Hail up to 1 inch."]);
  assert.deepEqual(h.news[0].notices, [{ title: "Hail near you", body: "Hail up to 1 inch.", urgency: "normal" }]);
  assert.deepEqual(h.news[0].cue, { level: "radar", voice: [] });
  assert.equal(h.calls(), 1);
  await h.fire(MOSAIC_MS);
  assert.equal(h.calls(), 2, "read again");
  h.s.watch([SITE], [HOME]);
  assert.equal(h.calls(), 2, "watching again doesn't start a second round");
  h.s.stop();
  assert.ok(h.timers.every((t) => !t.live), "stopped");
});

test("a quiet notice has no sound, and tiers past the setting aren't told", async () => {
  const h = service(() => Promise.resolve(said("Ended.", 3, true)));
  h.s.watch([SITE], [HOME]);
  await new Promise((r) => setImmediate(r));
  await h.fire(3_000);
  assert.equal(h.news[0].notices.length, 1);
  assert.equal(h.news[0].cue, null);

  const urgentOnly = service(() => Promise.resolve([...said("Small.", 3), ...said("Giant.", 2)]), 2);
  urgentOnly.s.watch([SITE], [HOME]);
  await new Promise((r) => setImmediate(r));
  await urgentOnly.fire(3_000);
  assert.deepEqual(speechOrder(urgentOnly.news[0]), ["Giant."]);
});

test("starting the narration afresh forgets what was said and reads the mosaic again", async () => {
  let release: (() => void) | null = null;
  const h = service((call) => call === 0
    ? new Promise((r) => (release = () => r(said("Before the restart.", 3))))
    : Promise.resolve(said("After.", 3)));
  h.s.watch([SITE], [HOME]);
  h.s.restartNarration();
  assert.equal(h.forgets(), 1);
  release!();
  await new Promise((r) => setImmediate(r));
  await h.fire(3_000);
  assert.deepEqual(h.news.flatMap(speechOrder), ["After."], "the read begun before isn't told");
});
