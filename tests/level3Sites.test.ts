/**
 * Choosing the radars to watch, with real radar positions around Mayfield,
 * Kentucky and St. Louis.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { radarsForPlaces, DETECTION_RANGE_MI } from "../src/radar/level3/sites";
import type { RadarSite } from "../src/core/radar/beam";

const site = (id: string, lat: number, lon: number): RadarSite => ({ id, name: id, coord: { lat, lon } });
const SITES = [
  site("KPAH", 37.068, -88.772),
  site("KHPX", 36.737, -87.285),
  site("KNQA", 35.345, -89.873),
  site("KVWX", 38.260, -87.725),
  site("KLSX", 38.699, -90.683),
  site("KLVX", 37.975, -85.944),
  site("KILX", 40.150, -89.337),
  site("KSGF", 37.235, -93.400),
  site("PHKI", 21.894, -159.552)
];
const MAYFIELD = { lat: 36.741, lon: -88.637 };
const ST_LOUIS = { lat: 38.627, lon: -90.199 };
const ids = (choices: ReturnType<typeof radarsForPlaces>) => choices.map((c) => c.site.id);

test("a place is watched by its three nearest radars in range, nearest first", () => {
  const chosen = radarsForPlaces(SITES, [MAYFIELD]);
  assert.deepEqual(ids(chosen), ["KPAH", "KHPX", "KVWX"]);
  assert.ok(Math.abs(chosen[0].distanceMi - 23.6) < 1, `${chosen[0].distanceMi}`);
  for (const c of chosen) assert.ok(c.distanceMi <= DETECTION_RANGE_MI);
});

test("every place gets its nearest radar before any gets a second", () => {
  assert.deepEqual(ids(radarsForPlaces(SITES, [MAYFIELD, ST_LOUIS], { max: 2 })), ["KPAH", "KLSX"]);
  assert.deepEqual(ids(radarsForPlaces(SITES, [MAYFIELD, ST_LOUIS], { max: 3 })), ["KPAH", "KLSX", "KHPX"]);
});

test("a radar two places share is listed once, at the nearer distance", () => {
  const chosen = radarsForPlaces(SITES, [ST_LOUIS, MAYFIELD]);
  const pah = chosen.filter((c) => c.site.id === "KPAH");
  assert.equal(pah.length, 1);
  assert.ok(pah[0].distanceMi < 30, "Mayfield's distance, not St. Louis's");
  assert.equal(new Set(ids(chosen)).size, chosen.length);
});

test("a place beyond every radar's range still gets its nearest", () => {
  const midPacific = { lat: 30, lon: -140 };
  const chosen = radarsForPlaces(SITES, [midPacific]);
  assert.deepEqual(ids(chosen), ["PHKI"]);
  assert.ok(chosen[0].distanceMi > DETECTION_RANGE_MI);
});

test("no places or no radars, no choices", () => {
  assert.deepEqual(radarsForPlaces(SITES, []), []);
  assert.deepEqual(radarsForPlaces([], [MAYFIELD]), []);
});
