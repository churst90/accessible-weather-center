/**
 * The largest of a mosaic field near a place: from the Mayfield hail file,
 * and from small fields made here for the edges and MRMS's markers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readGrib2, type Grib2Field } from "../src/radar/mrms/grib2";
import { largestNear } from "../src/radar/mrms/near";

const MAYFIELD = { lat: 36.74, lon: -88.64 };

test("the largest hail within 3 miles of Mayfield, and how far and which way it is", async () => {
  const f = await readGrib2(new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz")), { north: 37.5, south: 36, west: -89.5, east: -87.5 }, true);
  assert.ok(f);
  const r = largestNear("hail", f, MAYFIELD, 3);
  assert.equal(r.kind, "value");
  assert.ok(r.kind === "value");
  assert.ok(r.miles <= 3);
  assert.ok(r.value >= 14.5, "at least the town's own");
  // Nothing within 3 miles is larger.
  for (let i = 0; i < f.values.length; i++) {
    const at = { lat: f.grid.lat1 - (f.row0 + Math.floor(i / f.cols)) * f.grid.dj, lon: f.grid.lon1 + (f.col0 + (i % f.cols)) * f.grid.di };
    const d = Math.hypot((at.lat - MAYFIELD.lat) * 69, (at.lon - MAYFIELD.lon) * 69 * Math.cos((MAYFIELD.lat * Math.PI) / 180));
    if (d < 2.95) assert.ok(f.values[i] <= r.value);
  }
  assert.equal(largestNear("hail", f, { lat: 40, lon: -88.64 }, 3).kind, "outside", "not read that far");
});

/** A field 0.01° a point, 41 by 41, centred on 37°N 90°W, every point `fill`. */
function made(fill: number, set: Array<[number, number, number]> = []): Grib2Field {
  const values = new Float32Array(41 * 41).fill(fill);
  for (const [r, c, v] of set) values[r * 41 + c] = v;
  return {
    time: 0, discipline: 209, category: 3, parameter: 28,
    grid: { ni: 41, nj: 41, lat1: 37.2, lon1: -90.2, di: 0.01, dj: 0.01, northFirst: true },
    row0: 0, col0: 0, rows: 41, cols: 41, values
  };
}
const CENTRE = { lat: 37, lon: -90 };

test("nothing there is none; nothing covered is no coverage; part covered is none", () => {
  assert.deepEqual(largestNear("hail", made(-1), CENTRE, 3), { kind: "none" });
  assert.deepEqual(largestNear("hail", made(-3), CENTRE, 3), { kind: "no-coverage" });
  assert.deepEqual(largestNear("rotationLow", made(-99), CENTRE, 3), { kind: "no-coverage" });
  assert.deepEqual(largestNear("hail", made(-3, [[20, 20, -1]]), CENTRE, 3), { kind: "none" });
  // A rotation track's -3 is spin the other way, not a gap in coverage.
  assert.deepEqual(largestNear("rotationLow", made(-3), CENTRE, 3), { kind: "none" });
});

test("the largest wins, the nearer of equals, and a value past the radius doesn't count", () => {
  // Row 20, column 20 is the centre; a row is 0.69 miles.
  const r = largestNear("rotationLow", made(0, [[17, 20, 12], [22, 20, 12], [20, 30, 40]]), CENTRE, 3);
  assert.ok(r.kind === "value");
  assert.equal(r.value, 12);
  assert.ok(Math.abs(r.miles - 1.38) < 0.02, "two rows south, not three north");
  assert.ok(Math.abs(r.bearingDeg - 180) < 1);
  // Column 30 is about 5.5 miles east, outside 3 miles.
  const wide = largestNear("rotationLow", made(0, [[20, 30, 40]]), CENTRE, 6);
  assert.ok(wide.kind === "value" && wide.value === 40 && Math.abs(wide.bearingDeg - 90) < 1);
});
