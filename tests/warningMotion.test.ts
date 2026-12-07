import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APPROACH_MI,
  HITS_MI,
  motionSentence,
  parseEventMotion,
  stormApproaches,
  withMotion,
  stormFix
} from "../src/core/alerts/warningMotion";
import type { LatLon } from "../src/core/types";

const MILES_PER_DEG = (3958.7613 * Math.PI) / 180;

function parse(raw: string) {
  const m = parseEventMotion(raw);
  assert.ok(m, `expected ${raw} to parse`);
  return m;
}

function near(actual: number, expected: number, tolerance: number, what: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${what}: expected ${expected} ± ${tolerance}, got ${actual}`
  );
}

const norm = (s: string) => s.replace(/\s+/g, " ");

test("every real-format example parses with FROM turned into TOWARD", () => {
  const cases: Array<{
    raw: string;
    at: string;
    kind: string;
    headingDeg: number;
    speedKt: number;
    points: LatLon[];
  }> = [
    {
      raw: "2024-05-07T00:12:00-00:00...storm...257DEG...31KT...36.6,-96.98",
      at: "2024-05-07T00:12:00Z", kind: "storm", headingDeg: 77, speedKt: 31,
      points: [{ lat: 36.6, lon: -96.98 }]
    },
    {
      raw: "2024-04-27T22:47:00-00:00...storm...232DEG...38KT...41.07,-96.27",
      at: "2024-04-27T22:47:00Z", kind: "storm", headingDeg: 52, speedKt: 38,
      points: [{ lat: 41.07, lon: -96.27 }]
    },
    {
      raw: "2023-03-25T01:02:00-00:00...storm...240DEG...47KT...32.9,-90.88",
      at: "2023-03-25T01:02:00Z", kind: "storm", headingDeg: 60, speedKt: 47,
      points: [{ lat: 32.9, lon: -90.88 }]
    },
    {
      raw: "2024-05-26T05:41:00-00:00...storm...270DEG...49KT...36.42,-87.52 36.08,-87.6 35.77,-87.71",
      at: "2024-05-26T05:41:00Z", kind: "storm", headingDeg: 90, speedKt: 49,
      points: [
        { lat: 36.42, lon: -87.52 },
        { lat: 36.08, lon: -87.6 },
        { lat: 35.77, lon: -87.71 }
      ]
    },
    {
      raw: "2024-06-01T21:15:00-00:00...storm...300DEG...25KT...39.12,-95.31 38.84,-95.44",
      at: "2024-06-01T21:15:00Z", kind: "storm", headingDeg: 120, speedKt: 25,
      points: [{ lat: 39.12, lon: -95.31 }, { lat: 38.84, lon: -95.44 }]
    },
    {
      raw: "2024-07-15T18:30:00-00:00...storm...0DEG...0KT...33.45,-112.07",
      at: "2024-07-15T18:30:00Z", kind: "storm", headingDeg: 180, speedKt: 0,
      points: [{ lat: 33.45, lon: -112.07 }]
    }
  ];

  for (const c of cases) {
    const m = parse(c.raw);
    assert.equal(m.at.toISOString(), new Date(c.at).toISOString(), c.raw);
    assert.equal(m.kind, c.kind, c.raw);
    assert.equal(m.headingDeg, c.headingDeg, c.raw);
    assert.equal(m.speedKt, c.speedKt, c.raw);
    assert.deepEqual(m.points, c.points, c.raw);
    assert.equal(m.speedMph, Math.round(c.speedKt * 1.150779), c.raw);
  }
});

test("FROM becomes TOWARD for north, east, west-southwest and a wrapped 360", () => {
  for (const [from, toward] of [[0, 180], [90, 270], [257, 77], [360, 180]] as const) {
    const m = parse(`2024-05-07T00:12:00-00:00...storm...${from}DEG...10KT...36,-97`);
    assert.equal(m.headingDeg, toward, `${from} FROM`);
  }
});

test("an unknown kind is kept in lower case, not rejected", () => {
  assert.equal(parse("2024-05-07T00:12:00-00:00...LINE...270DEG...10KT...36,-97").kind, "line");
  assert.equal(parse("2024-05-07T00:12:00-00:00...Storms...270DEG...10KT...36,-97").kind, "storms");
});

test("malformed motion strings are null, never a throw", () => {
  const bad = [
    "",
    "   ",
    "2024-05-07T00:12:00-00:00...storm...257DEG...31KT",
    "2024-05-07T00:12:00-00:00...storm...abcDEG...31KT...36.6,-96.98",
    "2024-05-07T00:12:00-00:00...storm...257DEG...abcKT...36.6,-96.98",
    "2024-05-07T00:12:00-00:00...storm...257DEG......36.6,-96.98",
    "not-a-date...storm...257DEG...31KT...36.6,-96.98",
    "2024-05-07T00:12:00-00:00......257DEG...31KT...36.6,-96.98",
    "2024-05-07T00:12:00-00:00...storm...257DEG...31KT...36.6",
    "2024-05-07T00:12:00-00:00...storm...257DEG...31KT...36.6,-96.98,",
    "2024-05-07T00:12:00-00:00...storm...257DEG...-1KT...36.6,-96.98",
    "2024-05-07T00:12:00-00:00...storm...257DEG...31KT...91,-96.98"
  ];
  for (const raw of bad) assert.equal(parseEventMotion(raw), null, raw);
  assert.equal(parseEventMotion(null), null);
  assert.equal(parseEventMotion(undefined), null);
});

test("extra spaces and lower-case units are accepted", () => {
  const m = parse(
    " 2024-05-07T00:12:00-00:00 ...  Storm ... 257deg ... 31kt ...  36.6,-96.98   36.5,-97.0 "
  );
  assert.equal(m.kind, "storm");
  assert.equal(m.headingDeg, 77);
  assert.equal(m.speedKt, 31);
  assert.deepEqual(m.points, [{ lat: 36.6, lon: -96.98 }, { lat: 36.5, lon: -97.0 }]);
});

test("a storm heading straight at the place reaches it when distance over speed says", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const startLon = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const m = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...36,${startLon}`);
  const now = new Date("2024-05-07T00:10:00Z");
  const fix = stormFix(m, place, now);

  near(fix.distanceMi, 20 - m.speedMph * (10 / 60), 0.2, "distance after ten minutes");
  assert.ok(fix.minutesToClosest !== null);
  near(fix.distanceMi / m.speedMph * 60, fix.minutesToClosest, 1, "ETA against distance over speed");
  near(fix.closestApproachMi, 0, 0.05, "closest approach of a direct hit");
  assert.equal(fix.headingForPlace, true);
  assert.ok(fix.closestApproachMi <= HITS_MI);

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Chicago" }, now));
  assert.equal(
    sentence,
    "The storm was 20 miles west of you at 7:00 PM, moving east at 35 miles an hour. " +
    "At that pace it reaches you about 7:34 PM."
  );
});

test("a storm passing 9 miles to the south says so, at the passing time", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const southLat = place.lat - 9 / MILES_PER_DEG;
  const startLon = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const m = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...${southLat},${startLon}`);
  const now = new Date("2024-05-07T00:00:00Z");
  const fix = stormFix(m, place, now);

  near(fix.closestApproachMi, 9, 0.1, "closest approach");
  assert.equal(fix.headingForPlace, false);
  assert.ok(fix.minutesToClosest !== null);
  near(fix.minutesToClosest, (20 / (30 * 1.150779)) * 60, 0.1, "minutes to closest");

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Chicago" }, now));
  assert.equal(
    sentence,
    "The storm was 22 miles southwest of you at 7:00 PM, moving east at 35 miles an hour. " +
    "At that pace it passes about 9 miles to your south around 7:34 PM."
  );
});

test("for a favorite, the place is named, never \"you\"", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const westLon = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const hit = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...36,${westLon}`);
  const now = new Date("2024-05-07T00:00:00Z");
  const at = { coord: place, timeZone: "America/Chicago", name: "Perry, OK" };
  assert.equal(norm(motionSentence(hit, at, now)),
    "The storm was 20 miles west of Perry, OK at 7:00 PM, moving east at 35 miles an hour. At that pace it reaches Perry, OK about 7:34 PM.");
  const southLat = place.lat - 9 / MILES_PER_DEG;
  const miss = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...${southLat},${westLon}`);
  assert.match(norm(motionSentence(miss, at, now)), /passes about 9 miles to the south of Perry, OK around 7:34 PM\.$/);
  const eastLon = place.lon + 10 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const gone = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...36,${eastLon}`);
  assert.match(norm(motionSentence(gone, at, now)), /away from Perry, OK\.$/);
  assert.doesNotMatch(motionSentence(miss, at, now), /\byou(r)?\b/);
});

test("a storm whose closest approach is behind is moving away", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const startLon = place.lon + 10 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const m = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...35KT...36,${startLon}`);
  const now = new Date("2024-05-07T00:15:00Z");
  const fix = stormFix(m, place, now);

  assert.equal(fix.minutesToClosest, null);
  assert.equal(fix.headingForPlace, false);

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Chicago" }, now));
  assert.equal(
    sentence,
    "The storm was 10 miles east of you at 7:00 PM, moving east at 40 miles an hour, away from you."
  );
});

test("a stationary storm is nearly stationary, and prints in the place's zone", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const northLat = place.lat + 4 / MILES_PER_DEG;
  const m = parse(`2024-05-07T00:31:00-00:00...storm...0DEG...0KT...${northLat},${place.lon}`);
  const now = new Date("2024-05-07T00:31:00Z");

  const fix = stormFix(m, place, now);
  assert.equal(fix.minutesToClosest, null);
  assert.equal(fix.headingForPlace, false);
  near(fix.distanceMi, 4, 0.05, "distance");

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Denver" }, now));
  assert.equal(sentence, "The storm was 4 miles north of you at 6:31 PM, nearly stationary.");
});

test("a line of storms is spoken as a line, by its nearest point", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const south = (miles: number) => place.lat - miles / MILES_PER_DEG;
  const m = parse(
    "2024-05-07T00:00:00-00:00...storm...270DEG...30KT..." +
    `${south(10)},-97.25 ${south(9)},-97.2 ${south(11)},-97.18`
  );
  const now = new Date("2024-05-07T00:00:00Z");
  const fix = stormFix(m, place, now);

  near(fix.distanceMi, 14.36, 0.1, "nearest point");
  near(fix.closestApproachMi, 9, 0.1, "closest track");
  assert.equal(fix.headingForPlace, false);

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Chicago" }, now));
  assert.equal(
    sentence,
    "The line of storms was 14 miles southwest of you at 7:00 PM, moving east at 35 miles an hour. " +
    "At that pace it passes about 9 miles to your south around 7:19 PM."
  );
});

test("under a mile is over you", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const m = parse("2024-05-07T00:00:00-00:00...storm...0DEG...0KT...36,-97");
  const sentence = norm(
    motionSentence(m, { coord: place, timeZone: "America/Chicago" }, new Date("2024-05-07T00:00:00Z"))
  );
  assert.equal(sentence, "The storm was over you at 7:00 PM, nearly stationary.");
});

test("a position 31 minutes old says so; 29 does not", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const startLon = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const m = parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...36,${startLon}`);

  const old = norm(
    motionSentence(m, { coord: place, timeZone: "America/Chicago" }, new Date("2024-05-07T00:31:00Z"))
  );
  assert.ok(old.endsWith("That position is 31 minutes old."), old);
  assert.equal(old, "The storm was 20 miles west of you at 7:00 PM, moving east at 35 miles an hour. That position is 31 minutes old.",
    "too old to carry forward: no time of arrival");

  const fresh = norm(
    motionSentence(m, { coord: place, timeZone: "America/Chicago" }, new Date("2024-05-07T00:29:00Z"))
  );
  assert.ok(!fresh.includes("That position is"), fresh);
});

test("a negative age is treated as zero, not a backwards storm", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const m = parse("2024-05-07T00:05:00-00:00...storm...270DEG...30KT...36,-97.36");
  const fix = stormFix(m, place, new Date("2024-05-07T00:00:00Z"));
  assert.equal(fix.ageMinutes, 0);
  near(fix.points[0].lat, m.points[0].lat, 1e-9, "unmoved latitude");
  near(fix.points[0].lon, m.points[0].lon, 1e-9, "unmoved longitude");
});

test("a line whose points straddle the place sweeps over it, though no point's track does", () => {
  // A north-south squall line moving east, 20 miles west, with points 12 miles
  // north and 12 miles south of the place's latitude: neither point's track
  // comes within 12 miles, but the line between them runs straight over.
  const place: LatLon = { lat: 36, lon: -97 };
  const west = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const north = place.lat + 12 / MILES_PER_DEG;
  const south = place.lat - 12 / MILES_PER_DEG;
  const m = parse(`2024-05-07T00:00:00-00:00...line...270DEG...30KT...${north},${west} ${south},${west}`);
  const now = new Date("2024-05-07T00:00:00Z");
  const fix = stormFix(m, place, now);

  assert.equal(fix.closestApproachMi, 0);
  assert.equal(fix.headingForPlace, true);
  assert.ok(fix.minutesToClosest !== null);
  near(fix.minutesToClosest, (20 / (30 * 1.150779)) * 60, 0.2, "minutes to the line");

  const sentence = norm(motionSentence(m, { coord: place, timeZone: "America/Chicago" }, now));
  assert.ok(sentence.endsWith("At that pace it reaches you about 7:34 PM."), sentence);
});

test("a line that has already swept past is moving away", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const east = place.lon + 15 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const m = parse(
    `2024-05-07T00:00:00-00:00...line...270DEG...30KT...${place.lat + 0.2},${east} ${place.lat - 0.2},${east}`
  );
  const fix = stormFix(m, place, new Date("2024-05-07T00:00:00Z"));
  assert.equal(fix.minutesToClosest, null);
  assert.equal(fix.headingForPlace, false);
});

test("one mile is a mile, not miles", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const m = parse(`2024-05-07T00:00:00-00:00...storm...0DEG...0KT...${place.lat + 1.2 / MILES_PER_DEG},-97`);
  const sentence = norm(
    motionSentence(m, { coord: place, timeZone: "America/Chicago" }, new Date("2024-05-07T00:00:00Z"))
  );
  assert.equal(sentence, "The storm was 1 mile north of you at 7:00 PM, nearly stationary.");
});

test("approaching: reaching the place or passing within ten miles, still ahead, on a current position", () => {
  const place: LatLon = { lat: 36, lon: -97 };
  const westLon = place.lon - 20 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  const at = (lat: number, kt = 30) => parse(`2024-05-07T00:00:00-00:00...storm...270DEG...${kt}KT...${lat},${westLon}`);
  const t0 = new Date("2024-05-07T00:00:00Z");
  assert.equal(stormApproaches(at(36), place, t0), true, "a direct hit");
  assert.equal(stormApproaches(at(place.lat - 9 / MILES_PER_DEG), place, t0), true, "9 miles off");
  assert.equal(stormApproaches(at(place.lat - (APPROACH_MI + 3) / MILES_PER_DEG), place, t0), false, "13 miles off");
  assert.equal(stormApproaches(at(36, 0), place, t0), false, "stationary");
  assert.equal(stormApproaches(at(36), place, new Date("2024-05-07T00:31:00Z")), false, "too old to carry forward");
  assert.equal(stormApproaches(at(36), place, new Date("2024-05-07T00:29:00Z")), true, "still current");
  const east = place.lon + 10 / (MILES_PER_DEG * Math.cos((place.lat * Math.PI) / 180));
  assert.equal(stormApproaches(parse(`2024-05-07T00:00:00-00:00...storm...270DEG...30KT...36,${east}`), place, t0), false, "moving away");
});

test("the text before the motion is closed with a period, never doubled", () => {
  const m = "The storm was over you at 7:00 PM, nearly stationary.";
  assert.equal(withMotion("Tornado Warning issued May 20 by NWS Norman OK", m), `Tornado Warning issued May 20 by NWS Norman OK. ${m}`);
  assert.equal(withMotion("Tornado Warning continues until 3:15 PM.", m), `Tornado Warning continues until 3:15 PM. ${m}`);
  assert.equal(withMotion("TAKE COVER NOW!", null), "TAKE COVER NOW!");
  assert.equal(withMotion("  ", m), m);
});
