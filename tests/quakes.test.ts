/**
 * Earthquakes: what is read from the USGS's GeoJSON, how it is said, and
 * which are told where. The features are real, from the USGS's past-week
 * feed and its event query around St. Louis, trimmed (fixtures/quakes).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  depthText,
  kindAndMag,
  nearText,
  parseQuake,
  parseQuakes,
  quakeAt,
  quakeBrief,
  quakeDetail,
  whenText,
  type Quake
} from "../src/core/quakes/quake";
import {
  FETCH_EVERY_MS,
  QuakeWatcher,
  listedPlaces,
  quakeAnnouncement,
  quakePrefs,
  quakeSummary,
  quakeSummaryToast,
  quakeToast,
  watchedPlaces,
  type QuakePrefs,
  type QuakeSource
} from "../src/core/quakes/QuakeWatcher";
import { DEFAULT_SETTINGS, validatePatch } from "../src/core/settings/SettingsStore";
import type { LatLon, Place } from "../src/core/types";

const json = (name: string) => JSON.parse(readFileSync(`tests/fixtures/quakes/${name}.json`, "utf8")) as { features: unknown[] };
const WEEK = json("usgs-week-sample");
const NEAR_STL = json("usgs-near-st-louis");

const feature = (id: string) => WEEK.features.find((f) => (f as { id: string }).id === id)!;
const quake = (id: string) => parseQuake(feature(id))!;

const LA: Place = {
  id: "home", name: "Los Angeles", state: "CA", coord: { lat: 34.05, lon: -118.24 }, isHome: true, timeZone: "America/Los_Angeles"
};
const LONG_BEACH: Place = { id: "lb", name: "Long Beach", state: "CA", coord: { lat: 33.77, lon: -118.19 }, watchQuakes: true, timeZone: "America/Los_Angeles" };
const RIVERSIDE: Place = { id: "rv", name: "Riverside", state: "CA", coord: { lat: 33.95, lon: -117.4 }, timeZone: "America/Los_Angeles" };
const STL: Place = {
  id: "home", name: "St. Louis", state: "MO", coord: { lat: 38.63, lon: -90.2 }, isHome: true, timeZone: "America/Chicago"
};

const PREFS: QuakePrefs = { home: true, minMagnitude: 3.5, radiusMi: 100 };

// The M4.5 off Manhattan Beach, and the M2.0 that followed it 32 minutes later.
const M45 = quake("ci41581512");
const M20 = quake("ci41581632");
const SIX_MIN_AFTER_M20 = M20.time.getTime() + 6 * 60_000;

// ---------- reading the feed ----------

test("a quake without a magnitude is left out, and one reported twice is listed once", () => {
  const all = parseQuakes(WEEK);
  assert.equal(parseQuake(feature("aka2026xhqfom")), null, "the Nikiski quake has no magnitude");
  assert.ok(!all.some((q) => q.id === "aka2026xhqfom"));
  // ci41581136 lists us6000ue4x among its ids; the fixture also carries
  // us6000ue4x's own copy, as a feed can before the USGS associates them.
  assert.equal(all.filter((q) => q.ids.includes("us6000ue4x")).length, 1);
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].time >= all[i].time, "newest first");
});

test("the fields a reader needs come through", () => {
  const q = quake("ci41581136");
  assert.equal(q.mag, 5.01);
  assert.equal(q.type, "earthquake");
  assert.deepEqual(q.coord, { lat: 33.85717, lon: -118.45983 });
  assert.equal(q.depthKm, 12.82);
  assert.equal(q.felt, 26916);
  assert.equal(q.cdi, 5.6);
  assert.equal(q.pager, "green");
  assert.equal(q.tsunami, true);
  assert.equal(q.reviewed, true);
  assert.deepEqual(q.ids.sort(), ["attp83au", "ci41581136", "ew1795887030", "us6000ue4x"]);
  assert.equal(quake("ci41581632").reviewed, false, "automatic");
  assert.deepEqual(parseQuakes(null), []);
  assert.deepEqual(parseQuakes({ features: "nope" }), []);
});

test("the USGS's place is kept as 'near' the town, with its short names spelled out", () => {
  const cases: Array<[string, string]> = [
    ["8 km SW of Tiptonville, Tennessee", "near Tiptonville, Tennessee"],
    ["5 km SW of Manhattan Beach, CA", "near Manhattan Beach, California"],
    ["19 km WSW of Delta, B.C., MX", "near Delta, Baja California, Mexico"],
    ["204 km S of Taliwang, Indonesia", "near Taliwang, Indonesia"],
    ["1 km NNW of Ridgely, Tennessee", "near Ridgely, Tennessee"],
    ["Revilla Gigedo Islands region", "Revilla Gigedo Islands region"],
    ["Off the coast of Aisen, Chile", "off the coast of Aisen, Chile"],
    ["south of the Fiji Islands", "south of the Fiji Islands"],
    ["Rat Islands, Aleutian Islands, Alaska", "Rat Islands, Aleutian Islands, Alaska"],
    ["Mauritius - Reunion region", "Mauritius - Reunion region"]
  ];
  for (const [place, near] of cases) assert.equal(nearText(place), near, place);
});

test("a blast or an ice quake is named for what it was", () => {
  assert.equal(kindAndMag(quake("ci41579952")), "Quarry blast, magnitude 1.7");
  assert.equal(kindAndMag(quake("aka2026xjuvym")), "Ice quake, magnitude 1.8");
  assert.equal(kindAndMag(M45), "Magnitude 4.5");
});

test("depth is in miles, and a shallow or above-sea-level one is under a mile", () => {
  assert.equal(depthText(quake("ci41581136")), "8 miles deep");
  assert.equal(depthText(quake("us6000ue3p")), "119 miles deep");
  assert.equal(depthText(quake("ci41579792")), "under a mile deep", "depth 0");
  assert.equal(depthText(quake("ci41579952")), "under a mile deep", "depth -0.52");
  assert.equal(depthText({ ...M45, depthKm: null }), "");
});

// ---------- how it's said ----------

test("when: minutes within the hour, then the day at the place", () => {
  const tz = "America/Chicago";
  const now = Date.parse("2026-11-28T18:00:00Z"); // noon in St. Louis, a Saturday
  assert.equal(whenText(new Date(now - 20_000), now, tz), "just now");
  assert.equal(whenText(new Date(now - 60_000), now, tz), "1 minute ago");
  assert.equal(whenText(new Date(now - 6 * 60_000), now, tz), "6 minutes ago");
  assert.equal(whenText(new Date("2026-11-28T09:12:00Z"), now, tz), "today at 3:12 AM");
  assert.equal(whenText(new Date("2026-11-27T09:12:00Z"), now, tz), "yesterday at 3:12 AM");
  // 3:12 AM UTC on the 28th is still the 27th in St. Louis.
  assert.equal(whenText(new Date("2026-11-28T03:12:00Z"), now, tz), "yesterday at 9:12 PM");
  assert.equal(whenText(new Date("2026-11-24T21:00:00Z"), now, tz), "Tuesday at 3:00 PM");
  assert.equal(whenText(new Date("2026-11-14T09:12:00Z"), now, tz), "November 14 at 3:12 AM");
});

test("one in the list: size, how far and which way from the place, depth, when, near where, and who felt it", () => {
  const all = parseQuakes(NEAR_STL);
  const dyersburg = all.find((q) => q.id === "nm60629086")!;
  const now = dyersburg.time.getTime() + 26 * 60 * 60_000;
  assert.equal(
    quakeBrief(quakeAt(dyersburg, STL), now),
    "Magnitude 3.1, 185 miles south of home, 4 miles deep, yesterday at 9:04 AM, near Dyersburg, Tennessee. 75 people reported feeling it."
  );
  const marston = all.find((q) => q.id === "nm60629096")!;
  assert.match(quakeBrief(quakeAt(marston, STL), now), /^Magnitude 1\.6, \d+ miles south of home, 4 miles deep, .*, near Marston, Missouri\.$/,
    "no one felt it, so nothing is said of it");
  const fav: Place = { ...STL, id: "c", name: "Cape Girardeau", isHome: false };
  assert.match(quakeBrief(quakeAt(dyersburg, fav), now), / miles south of Cape Girardeau, MO,/);
});

test("Enter adds the shaking reported, the USGS's estimate, the tsunami note and whether it's been reviewed", () => {
  const m50 = quake("ci41581136");
  const now = m50.time.getTime() + 10 * 60_000;
  const detail = quakeDetail(quakeAt(m50, LA), now);
  assert.ok(detail.startsWith(quakeBrief(quakeAt(m50, LA), now)));
  assert.match(detail, /26,916 people reported feeling it\./);
  assert.match(detail, /Strongest shaking reported: intensity VI, strong\./);
  assert.match(detail, /USGS impact estimate: green, little or no damage expected\./);
  assert.match(detail, /That is not a tsunami warning/);
  assert.match(detail, /Reviewed by a seismologist\.$/);
  const auto = quakeDetail(quakeAt(M20, LA), now);
  assert.match(auto, /Located automatically and not yet reviewed/);
  assert.doesNotMatch(auto, /tsunami|impact estimate/);
});

// ---------- which are told ----------

class FakeSource implements QuakeSource {
  hourCalls = 0;
  nearCalls: LatLon[] = [];
  hour: unknown = WEEK;
  fail = false;
  async pastHour(): Promise<unknown> {
    this.hourCalls++;
    if (this.fail) throw new Error("offline");
    return this.hour;
  }
  async near(at: LatLon): Promise<unknown> {
    this.nearCalls.push(at);
    if (this.fail) throw new Error("offline");
    return NEAR_STL;
  }
}

function watcher(at = SIX_MIN_AFTER_M20) {
  const clock = { t: at };
  const source = new FakeSource();
  return { source, clock, w: new QuakeWatcher(source, () => clock.t) };
}

test("a quake at or above the magnitude, within the distance, in the past hour, is told once", async () => {
  const { w, clock } = watcher();
  const notices = await w.poll([LA], PREFS);
  assert.equal(notices.length, 1, "the M4.5; the M2.0 is too small and the M5.0 too long ago");
  assert.equal(notices[0].quake.id, "ci41581512");
  assert.equal(
    quakeAnnouncement(notices[0], clock.t),
    "An earthquake, magnitude 4.5, 19 miles southwest of home, 37 minutes ago, near Manhattan Beach, California."
  );
  clock.t += FETCH_EVERY_MS;
  assert.deepEqual(await w.poll([LA], PREFS), [], "not told again");
});

test("one notice names every watched place in range, home first; a favorite needs E", async () => {
  const { w, clock } = watcher();
  const [n] = await w.poll([LA, LONG_BEACH, { ...RIVERSIDE }], PREFS);
  assert.deepEqual(n.at.map((a) => a.place.id), ["home", "lb"]);
  assert.match(quakeAnnouncement(n, clock.t), /miles southwest of home and \d+ miles west of Long Beach, CA, 37 minutes ago/);
  const toast = quakeToast(n);
  assert.equal(toast.title, "Earthquake, magnitude 4.5");
  assert.match(toast.body, /^19 miles southwest of home\.\n\d+ miles west of Long Beach, CA\.\nNear Manhattan Beach, California\.\nAt \d+:\d\d [AP]M PST\.$/);
  assert.equal(toast.urgency, "normal");
});

test("a swarm is one summary, led by the largest", () => {
  const t = M45.time.getTime() + 37 * 60_000;
  const n = (q: typeof M45) => ({ quake: q, at: [quakeAt(q, LA)] });
  const round = [n(M20), n(M45), n(M20)];
  assert.equal(
    quakeSummary(round, t),
    "3 earthquakes near your places. The largest: magnitude 4.5, 19 miles southwest of home, 37 minutes ago, near Manhattan Beach, California. " +
      "Map Navigation's Earthquakes mode lists them all."
  );
  const toast = quakeSummaryToast(round);
  assert.equal(toast.title, "3 earthquakes, the largest magnitude 4.5");
  assert.match(toast.body, /^19 miles southwest of home\.\n.*\nMap Navigation's Earthquakes mode lists them all\.$/s);
});

test("home's are a setting; a favorite switched on later is told what home was", async () => {
  const { w, clock } = watcher();
  assert.deepEqual(await w.poll([LA], { ...PREFS, home: false }), []);
  const [n] = await w.poll([LA], PREFS);
  assert.equal(n.at[0].place.id, "home", "turned on, home hears it");
  clock.t += FETCH_EVERY_MS;
  const [later] = await w.poll([LA, LONG_BEACH], PREFS);
  assert.deepEqual(later.at.map((a) => a.place.id), ["lb"], "only the place that hadn't heard it");
});

test("the distance and magnitude are the user's", async () => {
  const { w } = watcher();
  const rv = { ...RIVERSIDE, watchQuakes: true };
  assert.deepEqual(await w.poll([rv], { ...PREFS, radiusMi: 25 }), [], "Riverside is over 25 miles away");
  assert.equal((await w.poll([rv], { ...PREFS, radiusMi: 100 })).length, 1);
  const { w: w2 } = watcher();
  assert.deepEqual(await w2.poll([LA], { ...PREFS, minMagnitude: 5 }), []);
  assert.equal((await w2.poll([LA], { ...PREFS, minMagnitude: 1.5 })).length, 2, "the M2.0 as well");
});

test("a quake revised up past the threshold is told then, and a new id is not a new quake", async () => {
  const { w, source, clock } = watcher();
  const small = structuredClone(feature("ci41581512")) as { properties: { mag: number; ids: string } };
  small.properties.mag = 3.2;
  source.hour = { features: [small] };
  assert.deepEqual(await w.poll([LA], PREFS), []);
  clock.t += FETCH_EVERY_MS;
  source.hour = { features: [feature("ci41581512")] };
  assert.equal((await w.poll([LA], PREFS)).length, 1, "revised to 4.5");
  // The USGS's preferred id moves to its own network's.
  clock.t += FETCH_EVERY_MS;
  const moved = structuredClone(feature("ci41581512")) as { id: string };
  moved.id = "us6000ue6a";
  source.hour = { features: [moved] };
  assert.deepEqual(await w.poll([LA], PREFS), []);
});

test("blasts are never told, however big", async () => {
  const { w, source, clock } = watcher();
  const blast = structuredClone(feature("ci41581512")) as { properties: { type: string } };
  blast.properties.type = "quarry blast";
  source.hour = { features: [blast] };
  assert.deepEqual(await w.poll([LA], PREFS), []);
  void clock;
});

test("the feed is fetched at most every two minutes, and a failure is quiet", async () => {
  const { w, source, clock } = watcher();
  await w.poll([LA], PREFS);
  await w.poll([LA], PREFS);
  assert.equal(source.hourCalls, 1);
  source.fail = true;
  clock.t += FETCH_EVERY_MS;
  assert.deepEqual(await w.poll([LA], PREFS), [], "the last feed is kept, and its quake was told");
  assert.equal(source.hourCalls, 2);
});

test("Map Navigation's list: home always, favorites switched on, newest first, cached", async () => {
  const { w, source, clock } = watcher(Date.parse("2026-11-28T18:00:00Z"));
  const favOff: Place = { ...RIVERSIDE, id: "x" };
  const { quakes: list, missed } = await w.recent([STL, favOff], { ...PREFS, home: false });
  assert.deepEqual(missed, []);
  assert.equal(source.nearCalls.length, 1, "only home is asked about");
  assert.equal(list.length, 8);
  assert.ok(list.every((a) => a.place.id === "home"));
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].quake.time >= list[i].quake.time);
  await w.recent([STL], PREFS);
  assert.equal(source.nearCalls.length, 1, "cached");
  clock.t += 2 * 60_000;
  source.fail = true;
  const kept = await w.recent([STL], PREFS);
  assert.equal(kept.quakes.length, 8, "a failure keeps the last list");
  assert.deepEqual(kept.missed, []);
});

test("a place that couldn't be checked, with no list before, is named, not counted as none", async () => {
  const { w, source } = watcher(Date.parse("2026-11-28T18:00:00Z"));
  source.fail = true;
  const { quakes, missed } = await w.recent([STL], PREFS);
  assert.deepEqual(quakes, []);
  assert.deepEqual(missed.map((p) => p.id), ["home"]);
});

test("watched and listed places", () => {
  const off = { ...RIVERSIDE };
  assert.deepEqual(watchedPlaces([LA, LONG_BEACH, off], PREFS).map((p) => p.id), ["home", "lb"]);
  assert.deepEqual(watchedPlaces([LA, LONG_BEACH, off], { ...PREFS, home: false }).map((p) => p.id), ["lb"]);
  assert.deepEqual(listedPlaces([LA, LONG_BEACH, off]).map((p) => p.id), ["home", "lb"]);
});

test("the settings: on at home, magnitude 3.5, 100 miles, and only the offered values", () => {
  assert.deepEqual(quakePrefs(DEFAULT_SETTINGS), { home: true, minMagnitude: 3.5, radiusMi: 100 });
  const { ok, rejected } = validatePatch({ quakesMinMagnitude: 3.7, quakesRadiusMi: 200, quakesHome: false });
  assert.deepEqual(ok, { quakesRadiusMi: 200, quakesHome: false });
  assert.deepEqual(rejected, ["quakesMinMagnitude"]);
});

void ({} as Quake);
