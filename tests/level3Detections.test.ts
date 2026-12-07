/**
 * The detection-table parsers against the real Level III files: the Paducah
 * radar during the Mayfield tornado, the Tulsa radar on 7 May 2024, and a
 * quiet St. Louis evening. The tables carry the radar's own storm cells,
 * rotation, tornado vortex signatures, hail and structure; these tests pin
 * the values a narrator would say.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import {
  hailEstimates,
  mesocyclones,
  stormCells,
  stormStructures,
  vortexSignatures
} from "../src/radar/level3/detections";
import { bearingDeg, haversineMiles } from "../src/core/radar/TileMath";

const fixture = (name: string) => readFileSync(`tests/fixtures/level3/${name}`);
const product = (name: string) => {
  const p = readLevel3(fixture(name));
  assert.ok(p, `${name} should read`);
  return p;
};
const mayfield = (kind: string, scan = "03_23_49") =>
  product(`PAH_${kind}_2021_12_11_${scan}`);

function near(actual: number, expected: number, tolerance: number, what: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${what}: expected ${expected} ± ${tolerance}, got ${actual}`
  );
}

test("Mayfield storm tracking parses the 34 rows the table actually carries", () => {
  // The header advertises 51 cells, but the tabular block is four data pages
  // full: 7 + 9 + 9 + 9 = 34 rows. The remaining cells are not in the product
  // at all (two appear only in the graphic block), so 34 is the whole table.
  const p = mayfield("NST");
  assert.ok(p.tabular[0].some((line) => line.includes("NUMBER OF STORM CELLS  51")));
  assert.equal(stormCells(p).length, 34);
});

test("W0 has its position, FROM motion, four forecasts and error pair", () => {
  const cells = stormCells(mayfield("NST"));
  const w0 = cells.find((cell) => cell.id === "W0");
  assert.ok(w0);
  assert.deepEqual([w0.position.azDeg, w0.position.rangeNm], [156, 18]);
  assert.deepEqual(w0.motion, { fromDeg: 240, towardDeg: 60, speedKt: 50 });
  assert.deepEqual(
    w0.forecast.map((f) => [f.minutes, f.position.azDeg, f.position.rangeNm]),
    [[15, 120, 21], [30, 99, 29], [45, 87, 40], [60, 81, 51]]
  );
  assert.equal(w0.forecastErrorNm, 0.7);
  assert.equal(w0.meanErrorNm, 0.9);
});

test("a NEW cell has no motion and no forecast; NO DATA stops the forecasts there", () => {
  const cells = stormCells(mayfield("NST"));
  const o9 = cells.find((cell) => cell.id === "O9");
  assert.ok(o9);
  assert.equal(o9.motion, null);
  assert.deepEqual(o9.forecast, []);

  const i8 = cells.find((cell) => cell.id === "I8");
  assert.ok(i8);
  assert.equal(i8.forecast.length, 1);
  assert.equal(i8.forecast[0].minutes, 15);
  assert.deepEqual([i8.forecast[0].position.azDeg, i8.forecast[0].position.rangeNm], [7, 42]);
});

test("W0's coordinate is 18 nautical miles south-southeast of the radar", () => {
  const p = mayfield("NST");
  const w0 = stormCells(p).find((cell) => cell.id === "W0");
  assert.ok(w0);
  near(haversineMiles(p.radar, w0.position.coord), 18 * 1.150779, 0.1, "distance");
  near(bearingDeg(p.radar, w0.position.coord), 156, 0.5, "bearing");
});

test("Mayfield mesocyclones: four, and 597 is the tornadic one", () => {
  const mesos = mesocyclones(mayfield("NMD"));
  assert.equal(mesos.length, 4);
  const m597 = mesos.find((meso) => meso.circulationId === "597");
  assert.ok(m597);
  assert.equal(m597.strengthRank, 12);
  assert.equal(m597.lowTopped, false);
  assert.equal(m597.stormId, "W0");
  assert.deepEqual([m597.position.azDeg, m597.position.rangeNm], [170, 22]);
  assert.equal(m597.lowLevelRotationKt, 18);
  assert.equal(m597.lowLevelDeltaKt, 14);
  assert.equal(m597.baseKft, 2);
  assert.equal(m597.baseBelow, true);
  assert.equal(m597.depthKft, 38);
  assert.equal(m597.depthAtLeast, true);
  assert.equal(m597.stormRelativeDepthPct, 100);
  assert.equal(m597.maxRotationHeightKft, 9);
  assert.equal(m597.maxRotationKt, 82);
  assert.equal(m597.tvs, true);
  assert.deepEqual(m597.motion, { fromDeg: 254, towardDeg: 74, speedKt: 37 });
  assert.equal(m597.msi, 8043);

  const m267 = mesos.find((meso) => meso.circulationId === "267");
  assert.ok(m267);
  assert.equal(m267.motion, null);
});

test("Tulsa mesocyclones: a low-topped 6L row and a plain base of 8", () => {
  const mesos = mesocyclones(product("INX_NMD_2024_05_07_03_05_25"));
  assert.equal(mesos.length, 12);
  const low = mesos.find((meso) => meso.circulationId === "75");
  assert.ok(low);
  assert.equal(low.strengthRank, 6);
  assert.equal(low.lowTopped, true);

  const plainBase = mesos.find((meso) => meso.circulationId === "95");
  assert.ok(plainBase);
  assert.equal(plainBase.baseKft, 8);
  assert.equal(plainBase.baseBelow, false);
  assert.equal(plainBase.depthKft, 9);
  assert.equal(plainBase.depthAtLeast, false);
});

test("quiet St. Louis mesocyclones and tornado vortex signatures are empty", () => {
  assert.deepEqual(mesocyclones(product("LSX_NMD_2026_12_07_00_41_45")), []);
  assert.deepEqual(vortexSignatures(product("LSX_NTV_2026_12_07_00_41_45")), []);
});

test("Mayfield TVS: both are W0, and the first has its full signature", () => {
  const sigs = vortexSignatures(mayfield("NTV"));
  assert.equal(sigs.length, 2);
  for (const sig of sigs) {
    assert.equal(sig.type, "TVS");
    assert.equal(sig.stormId, "W0");
  }
  const first = sigs[0];
  assert.deepEqual([first.position.azDeg, first.position.rangeNm], [172, 22]);
  assert.equal(first.avgDeltaKt, 89);
  assert.equal(first.lowLevelDeltaKt, 118);
  assert.equal(first.maxDeltaKt, 166);
  assert.equal(first.maxDeltaHeightKft, 5.7);
  assert.equal(first.depthKft, 20);
  assert.equal(first.depthAtLeast, true);
  assert.equal(first.baseKft, 1.6);
  assert.equal(first.baseBelow, true);
  assert.equal(first.topKft, 21.6);
  assert.equal(first.topAbove, false);
  assert.equal(first.maxShear, 127);
  assert.equal(first.maxShearHeightKft, 5.7);
});

test("Mayfield hail has W0's giant hail and P0's sub-half-inch stone", () => {
  const hail = hailEstimates(mayfield("NHI"));
  assert.equal(hail.length, 40);
  assert.deepEqual(hail.find((h) => h.stormId === "W0"), {
    stormId: "W0",
    severeHailPct: 100,
    hailPct: 100,
    maxSizeIn: 2,
    sizeBelow: false
  });
  assert.deepEqual(hail.find((h) => h.stormId === "P0"), {
    stormId: "P0",
    severeHailPct: 0,
    hailPct: 80,
    maxSizeIn: 0.5,
    sizeBelow: true
  });
});

test("St. Louis hail keeps UNKNOWN as null, never NaN or zero", () => {
  const hail = hailEstimates(product("LSX_NHI_2026_12_07_00_41_45"));
  assert.equal(hail.length, 3);
  const b7 = hail.find((h) => h.stormId === "B7");
  assert.ok(b7);
  assert.deepEqual(b7, {
    stormId: "B7",
    severeHailPct: null,
    hailPct: null,
    maxSizeIn: null,
    sizeBelow: false
  });
});

test("Mayfield structure has W0's base, top, VIL and strongest echo height", () => {
  const structures = stormStructures(mayfield("NSS"));
  assert.equal(structures.length, 40);
  const w0 = structures.find((s) => s.stormId === "W0");
  assert.ok(w0);
  assert.deepEqual([w0.position.azDeg, w0.position.rangeNm], [156, 18]);
  assert.equal(w0.baseKft, 1.1);
  assert.equal(w0.baseBelow, true);
  assert.equal(w0.topKft, 39.3);
  assert.equal(w0.topAbove, true);
  assert.equal(w0.vil, 60);
  assert.equal(w0.maxDbz, 63);
  assert.equal(w0.maxDbzHeightKft, 27.2);
});

test("St. Louis structure row A7 has a base with no '<'", () => {
  const a7 = stormStructures(product("LSX_NSS_2026_12_07_00_41_45")).find(
    (s) => s.stormId === "A7"
  );
  assert.ok(a7);
  assert.equal(a7.baseKft, 3.2);
  assert.equal(a7.baseBelow, false);
});

test("the later Mayfield scan parses and still has W0", () => {
  const later = stormCells(mayfield("NST", "03_29_39"));
  assert.equal(later.length, 34);
  const w0 = later.find((cell) => cell.id === "W0");
  assert.ok(w0);
  assert.deepEqual([w0.position.azDeg, w0.position.rangeNm], [143, 18]);
});

test("every parser returns [] on a product of another code", () => {
  const nmd = mayfield("NMD");
  assert.deepEqual(stormCells(nmd), []);
  assert.deepEqual(hailEstimates(nmd), []);
  assert.deepEqual(stormStructures(nmd), []);
  assert.deepEqual(vortexSignatures(nmd), []);

  const nst = mayfield("NST");
  assert.deepEqual(mesocyclones(nst), []);
  assert.deepEqual(vortexSignatures(nst), []);
  assert.deepEqual(hailEstimates(nst), []);
  assert.deepEqual(stormStructures(nst), []);

  const ntv = mayfield("NTV");
  assert.deepEqual(stormCells(ntv), []);
  assert.deepEqual(mesocyclones(ntv), []);
  assert.deepEqual(hailEstimates(ntv), []);
  assert.deepEqual(stormStructures(ntv), []);

  const nhi = mayfield("NHI");
  assert.deepEqual(stormCells(nhi), []);
  assert.deepEqual(mesocyclones(nhi), []);
  assert.deepEqual(vortexSignatures(nhi), []);
  assert.deepEqual(stormStructures(nhi), []);

  const nss = mayfield("NSS");
  assert.deepEqual(stormCells(nss), []);
  assert.deepEqual(mesocyclones(nss), []);
  assert.deepEqual(vortexSignatures(nss), []);
  assert.deepEqual(hailEstimates(nss), []);
});

test("a mangled line in the middle is skipped and the rest still parses", () => {
  const whole = mayfield("NST");
  const pages = whole.tabular.map((page) => [...page]);
  const row = pages[1].findIndex((line) => line.trim().startsWith("Y5"));
  assert.ok(row >= 0, "Y5's row should be on the second page");
  pages[1][row] = "garbage that is not a storm row";
  const mangled = { ...whole, tabular: pages };

  const before = stormCells(whole);
  const after = stormCells(mangled);
  assert.equal(after.length, before.length - 1);
  assert.ok(!after.some((cell) => cell.id === "Y5"));
  for (const id of ["W0", "H5", "O9"]) assert.ok(after.some((cell) => cell.id === id), id);
});
