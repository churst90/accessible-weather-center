/**
 * How high the radar sees over a point, and what the Map Navigation
 * readout says about it: a far "nothing on radar" is not "dry".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAM_OVERSHOOT_FT, beamHeightFt, nearestRadar, radarCoverage, roundBeamFt, type RadarSite } from "../src/core/radar/beam";

const KLSX: RadarSite = { id: "KLSX", name: "St. Louis", coord: { lat: 38.699, lon: -90.683 } };
const KSGF: RadarSite = { id: "KSGF", name: "Springfield", coord: { lat: 37.235, lon: -93.400 } };
const SITES = [KLSX, KSGF];

test("the lowest beam climbs with range, as the standard 4/3-earth model has it", () => {
  // Textbook figures for the 0.5 degree tilt: about 3,500 ft at 50 miles,
  // about 9,600 ft at 100, and about 18,000 ft at 150.
  assert.ok(Math.abs(beamHeightFt(50) - 3550) < 150, `${beamHeightFt(50)}`);
  assert.ok(Math.abs(beamHeightFt(100) - 9600) < 300, `${beamHeightFt(100)}`);
  assert.ok(Math.abs(beamHeightFt(150) - 18000) < 600, `${beamHeightFt(150)}`);
  assert.ok(beamHeightFt(0) < 1);
});

test("heights are rounded no finer than the model", () => {
  assert.equal(roundBeamFt(3551), 3500);
  assert.equal(roundBeamFt(9600), 9500);
  assert.equal(roundBeamFt(12_400), 12_000);
  assert.equal(roundBeamFt(40), 500, "never zero feet");
});

test("the nearest site wins", () => {
  assert.equal(nearestRadar(SITES, { lat: 38.627, lon: -90.199 })?.site.id, "KLSX");
  assert.equal(nearestRadar(SITES, { lat: 37.2, lon: -93.3 })?.site.id, "KSGF");
  assert.equal(nearestRadar([], { lat: 0, lon: 0 }), null);
});

test("near a radar, nothing is added", () => {
  assert.equal(radarCoverage(SITES, { lat: 38.627, lon: -90.199 }, false), null);
});

test("far from one, with nothing showing, it says low rain or snow could pass beneath", () => {
  // Central Missouri, about 90 miles from either site.
  const far = { lat: 38.0, lon: -92.3 };
  assert.ok(beamHeightFt(nearestRadar(SITES, far)!.distanceMi) >= BEAM_OVERSHOOT_FT);
  assert.match(
    radarCoverage(SITES, far, false)!,
    /^The nearest radar is the (St\. Louis|Springfield) site, \d+ miles away\. Its lowest beam passes roughly [\d,]+ feet up here, so light rain or snow below it would not show\.$/
  );
  assert.equal(radarCoverage(SITES, far, true), null, "an echo there is seen, whatever the height");
  assert.equal(radarCoverage([], far, false), null, "no sites, no line");
});
