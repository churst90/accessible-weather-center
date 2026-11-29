/**
 * Hurricanes near the user's places, from the NHC's forecast points as
 * NOAA's tropical map service gives them. The track is Hurricane Melissa's
 * advisory 30, 5 PM EDT Tuesday, October 28, 2025, off the NHC's own GIS
 * archive: just past Jamaica, on its way across Cuba and out past Bermuda.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bandOf, compass16, nearestApproach, parseStorm, speedMph, whenAhead, windMph } from "../src/core/tropical/storm";
import { TropicalWatcher, tropicalAnnouncement, tropicalToast, type TropicalRead } from "../src/core/tropical/TropicalWatcher";
import type { Place } from "../src/core/types";

// tau, validtime, lat, lon, maxwind (kt), dvlbl, stormtype, ssnum
const MELISSA_30: Array<[number, string, number, number, number, string, string, number]> = [
  [0, "28/1800", 18.5, -77.7, 125, "M", "MH", 4],
  [12, "29/0600", 19.9, -76.7, 120, "M", "MH", 4],
  [24, "29/1800", 22.2, -75.3, 100, "M", "MH", 3],
  [36, "30/0600", 25.0, -73.2, 95, "H", "HU", 2],
  [48, "30/1800", 28.9, -70.0, 90, "H", "HU", 2],
  [60, "31/0600", 33.8, -64.8, 85, "H", "HU", 2],
  [72, "31/1800", 39.0, -58.3, 70, "H", "HU", 1],
  [96, "01/1800", 48.4, -42.2, 50, "S", "STS", 0],
  [120, "02/1800", 54.8, -25.1, 40, "S", "STS", 0]
];

type Points = typeof MELISSA_30;

function layer(points: Points, over: Record<string, unknown> = {}) {
  return {
    type: "FeatureCollection",
    features: points.map(([tau, validtime, lat, lon, maxwind, dvlbl, stormtype, ssnum], i) => ({
      type: "Feature",
      geometry: null,
      properties: {
        stormname: "Hurricane Melissa", stormtype, basin: "AL", stormnum: 13, advisnum: "30",
        advdate: "500 PM EDT Tue Oct 28 2025", tau, validtime, lat, lon, maxwind,
        gust: maxwind + 25, mslp: i === 0 ? 921 : 9999, ssnum, dvlbl,
        tcdir: i === 0 ? 25 : 9999, tcspd: i === 0 ? 7 : 9999,
        ...(i === 0 ? over : {})
      }
    }))
  };
}

const BERMUDA: Place = { id: "bda", name: "Hamilton", state: "Bermuda", coord: { lat: 32.29, lon: -64.78 }, timeZone: "Atlantic/Bermuda" };
const KINGSTON: Place = { id: "kin", name: "Kingston", state: "Jamaica", coord: { lat: 17.97, lon: -76.79 }, timeZone: "America/Jamaica" };
const DENVER: Place = { id: "den", name: "Denver", state: "CO", coord: { lat: 39.74, lon: -104.99 }, timeZone: "America/Denver", isHome: true };

const ADVISORY = new Date("2025-10-28T21:00:00Z");

test("a Forecast Points layer reads as one storm, its track in time order across the month's end", () => {
  const shuffled = layer(MELISSA_30);
  shuffled.features.reverse();
  const s = parseStorm(shuffled)!;
  assert.equal(s.id, "AL13");
  assert.equal(s.name, "Hurricane Melissa");
  assert.equal(s.category, 4);
  assert.equal(s.advisory, "30");
  assert.equal(s.track.length, 9);
  assert.equal(s.track[0].time.toISOString(), "2025-10-28T18:00:00.000Z");
  assert.equal(s.track[8].time.toISOString(), "2025-11-02T18:00:00.000Z", "the 2nd is November's");
  assert.equal(s.heading, 25);
  assert.equal(s.speed, 7);
  assert.equal(parseStorm({ type: "FeatureCollection", features: [] }), null, "an empty slot");
  // The NHC's own files spell the fields in capitals.
  const upper = layer(MELISSA_30);
  upper.features = upper.features.map((f) => ({ ...f, properties: Object.fromEntries(Object.entries(f.properties).map(([k, v]) => [k.toUpperCase(), v])) as typeof f.properties }));
  assert.equal(parseStorm(upper)?.id, "AL13");
});

test("winds and motion are said as the NHC says them", () => {
  assert.equal(windMph(125), 145, "advisory 30: 145 mph");
  assert.equal(speedMph(7), 8, "moving at 8 mph");
  assert.equal(compass16(25), "north-northeast");
  assert.equal(compass16(350), "north");
});

test("the nearest pass follows the track between forecast points", () => {
  const s = parseStorm(layer(MELISSA_30))!;
  const n = nearestApproach(s, BERMUDA.coord);
  // Its forecast point is 104 miles north; between points it passes nearer.
  assert.ok(n.miles < 100 && n.miles > 50, `${n.miles}`);
  assert.ok(n.time > new Date("2025-10-31T00:00:00Z") && n.time < new Date("2025-10-31T08:00:00Z"), n.time.toISOString());
  assert.equal(bandOf(n.miles), 2, "within 100");
  assert.equal(bandOf(300), 0);
  assert.equal(bandOf(600), -1);
  assert.equal(bandOf(80), 2);
});

test("a time ahead is said at the place", () => {
  const now = new Date("2025-10-28T21:00:00Z"); // 6 PM Tuesday in Bermuda
  assert.equal(whenAhead(new Date("2025-10-31T06:00:00Z"), now, "Atlantic/Bermuda"), "early Friday morning");
  assert.equal(whenAhead(new Date("2025-10-28T23:00:00Z"), now, "Atlantic/Bermuda"), "this evening");
  assert.equal(whenAhead(new Date("2025-10-29T02:00:00Z"), now, "Atlantic/Bermuda"), "tonight");
  assert.equal(whenAhead(new Date("2025-10-29T13:00:00Z"), now, "Atlantic/Bermuda"), "tomorrow morning");
  assert.equal(whenAhead(new Date("2025-10-29T06:00:00Z"), now, "Atlantic/Bermuda"), "after midnight tonight", "3 AM tomorrow is still tonight");
  assert.equal(whenAhead(new Date("2025-10-30T18:00:00Z"), now, "Atlantic/Bermuda"), "Thursday afternoon");
});

class FakeSource {
  read: TropicalRead = { storms: [], complete: true };
  fail = false;
  async storms(): Promise<TropicalRead> {
    if (this.fail) throw new Error("offline");
    return this.read;
  }
}

function watcher(places: Place[]) {
  let now = ADVISORY.getTime();
  const src = new FakeSource();
  const w = new TropicalWatcher(src, () => now);
  const poll = async (read?: TropicalRead) => {
    if (read) src.read = read;
    now += 16 * 60_000;
    return w.poll(places, { home: true });
  };
  return { src, poll };
}

const melissa = (points: Points = MELISSA_30, over: Record<string, unknown> = {}) => parseStorm(layer(points, over))!;
const watched = (p: Place): Place => ({ ...p, watchTropical: true });
const MIAMI: Place = { id: "mia", name: "Miami", state: "FL", coord: { lat: 25.76, lon: -80.19 }, timeZone: "America/New_York" };
const NOW = new Date(ADVISORY.getTime() + 16 * 60_000);
/** The track with one forecast point moved. */
const moved = (tau: number, lat: number, lon: number) =>
  MELISSA_30.map((p) => (p[0] === tau ? [p[0], p[1], lat, lon, p[4], p[5], p[6], p[7]] : p)) as Points;
const shifted = (dLon: number) => MELISSA_30.map((p) => [p[0], p[1], p[2], p[3] + dLon, p[4], p[5], p[6], p[7]]) as Points;

test("a storm is told at a place when first forecast within 500 miles, with where it is and its nearest pass", async () => {
  const { poll } = watcher([DENVER, watched(BERMUDA), watched(KINGSTON)]);
  const round = await poll({ storms: [melissa()], complete: true });
  assert.deepEqual(round.map((n) => n.at.place.id), ["bda", "kin"], "Denver is far from it");
  assert.equal(
    tropicalAnnouncement(round[0], NOW),
    "Hurricane Melissa, category 4, is forecast to come within 100 miles of Hamilton, Bermuda. " +
      "Its center is about 1,250 miles southwest of Hamilton, Bermuda, moving north-northeast at 8 miles an hour, with top winds of 145 miles an hour. " +
      "Forecast to pass nearest early Friday morning, about 70 miles northwest of Hamilton, Bermuda, as a hurricane."
  );
  // Kingston has it nearest now: no pass ahead to tell.
  assert.match(tropicalAnnouncement(round[1], NOW), /^Hurricane Melissa, category 4, is within 100 miles of Kingston, Jamaica\. Its center is about \d+ miles west-northwest of Kingston, Jamaica, [^.]*\.$/);
  const toast = tropicalToast(round[0], NOW);
  assert.equal(toast.title, "Hurricane Melissa, category 4, is forecast to come within 100 miles of Hamilton, Bermuda.");
  assert.match(toast.body, /\nFrom the National Hurricane Center, advisory 30\.$/);
  assert.deepEqual(await poll(), [], "the same advisory again is not news");
});

test("told again nearer, and when it changes class; not when it wobbles back out", async () => {
  const { poll } = watcher([watched(MIAMI)]);
  const first = await poll({ storms: [melissa()], complete: true });
  assert.match(tropicalAnnouncement(first[0], NOW), /is forecast to come within 500 miles of Miami, FL\./);
  // The next advisory brings Thursday's point over the city.
  const nearer = await poll({ storms: [melissa(moved(36, 25.76, -80.0))], complete: true });
  assert.equal(nearer.length, 1);
  assert.match(tropicalAnnouncement(nearer[0], NOW), /is now forecast to come within 100 miles of Miami, FL\./);
  assert.match(tropicalAnnouncement(nearer[0], NOW), /Its center is forecast to pass over or very near Miami, FL early Thursday morning, as a hurricane\.$/);
  assert.deepEqual(await poll({ storms: [melissa()], complete: true }), [], "back out past 100: not told");
  const weaker = await poll({ storms: [melissa(MELISSA_30, { ssnum: 3 })], complete: true });
  assert.equal(tropicalAnnouncement(weaker[0], NOW).split(". ")[0], "Hurricane Melissa is now category 3, down from 4");
  const renamed = await poll({ storms: [melissa(MELISSA_30, { stormname: "Tropical Storm Melissa", stormtype: "TS", ssnum: 0 })], complete: true });
  assert.match(tropicalAnnouncement(renamed[0], NOW), /^Hurricane Melissa, category 3, is now Tropical Storm Melissa\. Its center/);
});

test("told once when no longer forecast near, only well past the line; then forgotten", async () => {
  const { poll } = watcher([watched(MIAMI)]);
  await poll({ storms: [melissa()], complete: true });
  assert.deepEqual(await poll({ storms: [melissa(shifted(1.5))], complete: true }), [], "just past 500: on the line, not told");
  const away = await poll({ storms: [melissa(shifted(3))], complete: true });
  assert.equal(tropicalAnnouncement(away[0], NOW), "Hurricane Melissa is no longer forecast to come within 500 miles of Miami, FL.");
  assert.deepEqual(await poll(), []);
  const back = await poll({ storms: [melissa()], complete: true });
  assert.equal(back.length, 1, "coming back is news again");
});

test("a failed read keeps the storms it may have held; a complete one lets them go", async () => {
  const { src, poll } = watcher([watched(BERMUDA)]);
  await poll({ storms: [melissa()], complete: true });
  src.fail = true;
  assert.deepEqual(await poll(), []);
  src.fail = false;
  assert.deepEqual(await poll({ storms: [], complete: false }), [], "a slot failed: Melissa may be in it");
  assert.deepEqual(await poll({ storms: [melissa()], complete: true }), [], "still known, so not retold");
  const ended = await poll({ storms: [], complete: true });
  assert.equal(tropicalAnnouncement(ended[0], NOW), "The National Hurricane Center is no longer advising on Hurricane Melissa, which was near Hamilton, Bermuda.");
  assert.equal(tropicalToast(ended[0], NOW).body, "From the National Hurricane Center, advisory 30.");
  assert.deepEqual(await poll({ storms: [], complete: true }), [], "told once");
  assert.equal((await poll({ storms: [melissa()], complete: true })).length, 1, "gone, then back: told afresh");
});

test("home only while its setting is on; favorites only switched on", async () => {
  let now = ADVISORY.getTime();
  const src = new FakeSource();
  src.read = { storms: [melissa()], complete: true };
  const w = new TropicalWatcher(src, () => now);
  const home: Place = { ...BERMUDA, isHome: true };
  assert.deepEqual(await w.poll([home, KINGSTON], { home: false }), []);
  now += 60_000;
  assert.deepEqual((await w.poll([home, KINGSTON], { home: true })).map((n) => n.at.place.id), ["bda"]);
});

test("forecast nearer and upgraded in one advisory: both are said", async () => {
  const { poll } = watcher([watched(MIAMI)]);
  await poll({ storms: [melissa(MELISSA_30, { ssnum: 3 })], complete: true });
  const round = await poll({ storms: [melissa(moved(36, 25.76, -80.0))], complete: true });
  assert.equal(round.length, 1);
  assert.match(
    tropicalAnnouncement(round[0], NOW),
    /^Hurricane Melissa is now category 4, up from 3\. It is now forecast to come within 100 miles of Miami, FL\. Its center/
  );
});

test("a storm that ends is told only where it had been told, and not after it went away", async () => {
  const { poll } = watcher([watched(MIAMI), watched(KINGSTON)]);
  await poll({ storms: [melissa()], complete: true });
  await poll({ storms: [melissa(shifted(3))], complete: true }); // away from Miami
  const ended = await poll({ storms: [], complete: true });
  assert.deepEqual(ended.map((n) => [n.at.place.id, n.change.kind]), [["kin", "ended"]]);
});
