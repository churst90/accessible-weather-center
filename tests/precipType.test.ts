import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePixel } from "../src/core/radar/Palette";
import { clusterStorms } from "../src/core/radar/StormClusterer";
import { describeStorm } from "../src/core/radar/StormScanner";
import {
  classifyDbz,
  classifySnowDbz,
  classifyMmPerHour,
  dbzToMmPerHour,
  dbzToSnowMmPerHour,
  hasMeaningfulRate,
  intensityWord,
  precipLabel,
} from "../src/core/radar/IntensityLegend";
import type { PrecipType, RadarCell, RadarFrame } from "../src/core/types";
import type { TrackedStorm } from "../src/core/radar/StormTracker";

/**
 * Reported 2026-11-26 during a snowstorm: the radar said "light rain" and
 * "heavy rain". Decoding read only snow-off tiles and every label said rain.
 * Pairs below are [snow-off pixel, snow-on pixel] from live tiles that day.
 */
type Px = [number, number, number, number];
const SNOW: Array<[dbz: number, off: Px, on: Px]> = [
  [5, [146, 136, 113, 100], [195, 255, 255, 191]],
  [12, [214, 200, 143, 170], [178, 242, 255, 255]],
  [18, [54, 186, 229, 255], [255, 152, 183, 255]],
  [25, [0, 119, 170, 255], [95, 159, 255, 255]],
  [32, [0, 78, 120, 255], [255, 101, 147, 255]],
  [38, [255, 197, 0, 255], [255, 79, 131, 255]],
];
const RAIN: Array<[dbz: number, px: Px]> = [
  [8, [182, 169, 126, 130]],
  [20, [0, 163, 224, 255]],
  [30, [0, 85, 136, 255]],
  [40, [255, 170, 0, 255]],
  [48, [217, 27, 0, 255]],
];

test("a pixel that changes when snow is switched on decodes as snow", () => {
  for (const [dbz, off, on] of SNOW) {
    const px = decodePixel(off, on, 0);
    assert.equal(px?.precipType, "snow", `dBZ ${dbz}`);
    assert.equal(px?.dbz, dbz);
    assert.equal(px?.band, classifySnowDbz(dbz));
    assert.equal(px?.mmPerHour, dbzToSnowMmPerHour(dbz));
  }
});

test("a pixel identical in both tiles decodes as rain", () => {
  for (const [dbz, p] of RAIN) {
    const px = decodePixel(p, p, 0);
    assert.equal(px?.precipType, "rain", `dBZ ${dbz}`);
    assert.equal(px?.dbz, dbz);
    assert.equal(px?.mmPerHour, dbzToMmPerHour(dbz));
  }
});

test("without the snow-on tile the type is unknown, not rain", () => {
  const px = decodePixel(RAIN[1][1], null, 0);
  assert.equal(px?.precipType, "unknown");
  assert.equal(px?.band, "light");
});

test("each channel of the pixel takes part in the comparison", () => {
  const base: Px = [0, 163, 224, 255];
  for (let ch = 0; ch < 4; ch++) {
    const on = [...base] as Px;
    on[ch] = ch === 3 ? 254 : on[ch] + 1;
    assert.equal(decodePixel(base, on, 0)?.precipType, "snow", `channel ${ch}`);
  }
});

test("decoding reads the pixel at the given offset", () => {
  const off = [0, 0, 0, 0, ...RAIN[2][1]];
  const on = [0, 0, 0, 0, ...SNOW[0][2]];
  const px = decodePixel(off, on, 4);
  assert.equal(px?.dbz, 30);
  assert.equal(px?.precipType, "snow");
});

test("non-radar and transparent snow-off pixels are rejected regardless of the snow tile", () => {
  assert.equal(decodePixel([0, 0, 0, 0], [195, 255, 255, 191], 0), null);
  assert.equal(decodePixel([136, 221, 238, 19], null, 0), null);
  assert.equal(decodePixel([253, 248, 2, 255], null, 0), null);
});

test("snow bands follow the dBZ rule of thumb and never reach extreme", () => {
  const cases: Array<[number, string]> = [
    [5, "none"], [5.1, "trace"], [9.9, "trace"], [10, "light"], [19.9, "light"],
    [20, "moderate"], [29.9, "moderate"], [30, "heavy"], [39.9, "heavy"],
    [40, "very-heavy"], [65, "very-heavy"],
  ];
  for (const [dbz, band] of cases) assert.equal(classifySnowDbz(dbz), band, `${dbz} dBZ`);
});

test("rain bands switch exactly at their rate thresholds", () => {
  const cases: Array<[number, string]> = [
    [0, "none"], [0.049, "none"], [0.05, "trace"], [0.49, "trace"], [0.5, "light"],
    [1.99, "light"], [2, "moderate"], [9.99, "moderate"], [10, "heavy"],
    [24.9, "heavy"], [25, "very-heavy"], [49.9, "very-heavy"], [50, "extreme"],
  ];
  for (const [rate, band] of cases) assert.equal(classifyMmPerHour(rate), band, `${rate} mm/h`);
});

test("rate formulas match Marshall-Palmer for rain and Z = 2000·S² for snow", () => {
  assert.equal(dbzToMmPerHour(5), 0);
  assert.equal(dbzToSnowMmPerHour(5), 0);
  assert.ok(Math.abs(dbzToMmPerHour(40) - 11.53) < 0.01, `${dbzToMmPerHour(40)}`);
  assert.ok(Math.abs(dbzToSnowMmPerHour(40) - 2.236) < 0.001, `${dbzToSnowMmPerHour(40)}`);
  assert.ok(dbzToMmPerHour(5.1) > 0);
  assert.ok(dbzToSnowMmPerHour(5.1) > 0);
});

test("the same reflectivity reads lighter as snow than as rain", () => {
  // 35 dBZ wet snow was being spoken as heavy-ish rain.
  assert.deepEqual(classifyDbz(35, "snow"), { band: "heavy", mmPerHour: dbzToSnowMmPerHour(35) });
  assert.deepEqual(classifyDbz(35, "rain"), { band: "moderate", mmPerHour: dbzToMmPerHour(35) });
  assert.deepEqual(classifyDbz(35, "unknown"), classifyDbz(35, "rain"));
});

test("labels name the precipitation type", () => {
  assert.equal(precipLabel("heavy", "snow"), "Heavy snow");
  assert.equal(precipLabel("light", "rain"), "Light rain");
  assert.equal(precipLabel("moderate", "rain-and-snow"), "Moderate rain and snow");
  assert.equal(precipLabel("very-heavy", "unknown"), "Very heavy precipitation");
  assert.equal(precipLabel("trace", "rain"), "Drizzle");
  assert.equal(precipLabel("trace", "snow"), "Flurries");
  assert.equal(precipLabel("trace", "unknown"), "Very light precipitation");
  assert.equal(precipLabel("none", "snow"), "No precipitation");
  assert.equal(intensityWord("extreme"), "Extreme");
});

test("a rate is only quoted where it means what the listener expects", () => {
  assert.equal(hasMeaningfulRate("rain"), true);
  assert.equal(hasMeaningfulRate("unknown"), true);
  assert.equal(hasMeaningfulRate("snow"), false);
  assert.equal(hasMeaningfulRate("rain-and-snow"), false);
});

function radarCell(lat: number, lon: number, precipType: PrecipType, dbz = 25): RadarCell {
  return { lat, lon, dbz, precipType, ...classifyDbz(dbz, precipType) };
}

function frameOf(cells: RadarCell[]): RadarFrame {
  return { capturedAt: new Date(0), source: "rainviewer", bounds: { west: -1, south: -1, east: 1, north: 1 }, cells };
}

/** Ten contiguous cells, `snow` of them snow and the rest rain. */
function blob(snow: number, total = 10): RadarCell[] {
  return Array.from({ length: total }, (_, i) => radarCell(0, i * 0.05, i < snow ? "snow" : "rain"));
}

test("a storm takes the type of its cells, and a mix when both are substantial", () => {
  const type = (cells: RadarCell[]) => clusterStorms(frameOf(cells), { lat: 0, lon: 0 }).storms[0].precipType;
  assert.equal(type(blob(10)), "snow");
  assert.equal(type(blob(0)), "rain");
  assert.equal(type(blob(5)), "rain-and-snow");
  // A sliver at the edge of a storm does not make it a mix. 0.15 is the line.
  const edge = (snow: number, total: number) => type(blob(snow, total));
  assert.equal(edge(3, 20), "rain-and-snow");
  assert.equal(edge(2, 20), "rain");
  assert.equal(edge(17, 20), "rain-and-snow");
  assert.equal(edge(18, 20), "snow");
  const unknown = Array.from({ length: 5 }, (_, i) => radarCell(0, i * 0.05, "unknown"));
  assert.equal(type(unknown), "unknown");
  // Unknown cells in the same storm do not dilute the typed share.
  const diluted = [...blob(2, 3), ...unknown];
  assert.equal(clusterStorms(frameOf(diluted), { lat: 0, lon: 0 }).storms.length, 1);
  assert.equal(type(diluted), "rain-and-snow");
});

test("a storm's peak is its strongest band, not its highest liquid rate", () => {
  // 38 dBZ snow is heavy; 30 dBZ rain is moderate but has the higher rate.
  const cells = [
    radarCell(0, 0, "rain", 30),
    radarCell(0, 0.05, "snow", 38),
    radarCell(0, 0.1, "rain", 30),
  ];
  const storm = clusterStorms(frameOf(cells), { lat: 0, lon: 0 }).storms[0];
  assert.equal(storm.band, "heavy");
  assert.equal(storm.peakDbz, 38);
  assert.equal(storm.peakMmPerHour, dbzToSnowMmPerHour(38));
});

test("within one band the higher dBZ is the peak", () => {
  const cells = [radarCell(0, 0, "rain", 29), radarCell(0, 0.05, "rain", 33), radarCell(0, 0.1, "rain", 31)];
  assert.equal(clusterStorms(frameOf(cells), { lat: 0, lon: 0 }).storms[0].peakDbz, 33);
});

test("spoken storm descriptions say snow", () => {
  const storm: TrackedStorm = {
    id: "t1", centroid: { lat: 0, lon: 0 }, peakDbz: 32, peakMmPerHour: 0.9,
    band: "heavy", precipType: "snow", movementDeg: null, movementMph: null, radiusMi: 5,
    isNew: false, intensifiedBands: 0, distanceFromHomeMi: 12, bearingFromHomeDeg: 270, etaMinutes: null,
  };
  assert.match(describeStorm(storm, { lat: 0, lon: 0 }), /^Heavy snow, 12 miles west of you\.$/);
});
