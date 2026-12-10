/**
 * Storm cells found and followed from Level II reflectivity (cells.ts):
 * made-up sweeps with storms placed where wanted, made-up scans moved a
 * known way, and the real Joplin and Moore sectors.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CellTracker, findCells, type FoundCell } from "../src/radar/level2/cells";
import { readLevel2File } from "../src/radar/level2/archive2";
import { radialLookup, REFLECTIVITY, type RadialField } from "../src/radar/level3/radial";
import { destinationPoint, haversineMiles } from "../src/core/radar/TileMath";

const RADAR = { lat: 35, lon: -97 };
const KM_PER_MI = 1.609344;

/** A storm: its centre, km east and north of the radar, its peak dBZ and its radius in km. */
interface Blob {
  east: number;
  north: number;
  dbz: number;
  km: number;
}

/** A whole sweep, one-degree radials and one-kilometre boxes, the storms' reflectivity falling off from their centres. */
function sweep(blobs: Blob[]): RadialField {
  const R = 360;
  const B = 230;
  const values = new Float32Array(256).fill(NaN);
  for (let l = 2; l < 256; l++) values[l] = -32 + (l - 2) * 0.5;
  const levels = new Uint8Array(R * B);
  for (let r = 0; r < R; r++) {
    const az = ((r + 0.5) * Math.PI) / 180;
    for (let b = 0; b < B; b++) {
      const east = (b + 0.5) * Math.sin(az);
      const north = (b + 0.5) * Math.cos(az);
      let dbz = -Infinity;
      for (const s of blobs) {
        const d = Math.hypot(east - s.east, north - s.north);
        if (d <= s.km) dbz = Math.max(dbz, s.dbz - (25 * d) / s.km);
      }
      levels[r * B + b] = dbz < 5 ? 0 : 2 + Math.round((dbz + 32) / 0.5);
    }
  }
  const starts = Float32Array.from({ length: R }, (_, r) => r);
  const widths = new Float32Array(R).fill(1);
  return {
    kind: "reflectivity",
    code: REFLECTIVITY,
    radar: { ...RADAR, heightFt: 1200 },
    scanTime: new Date(0),
    elevationDeg: 0.5,
    bins: B,
    binKm: 1,
    starts,
    widths,
    levels,
    values,
    lookup: radialLookup(starts, widths)
  };
}

/** Where a point km east and north of the radar is. */
const at = (east: number, north: number) => destinationPoint(RADAR, ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, Math.hypot(east, north) / KM_PER_MI);
const kmApart = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => haversineMiles(a, b) * KM_PER_MI;

test("storms are found where they are, the small and the weak left out", () => {
  const cells = findCells(
    sweep([
      { east: 60, north: 40, dbz: 60, km: 10 },
      { east: -80, north: -20, dbz: 52, km: 7 },
      { east: 20, north: -100, dbz: 44, km: 2 }, // under 10 km² at 40 dBZ
      { east: -30, north: 90, dbz: 38, km: 15 } // never 40
    ])
  );
  assert.equal(cells.length, 2);
  assert.ok(kmApart(cells[0].coord, at(60, 40)) < 1.5, "the biggest first, at its centre");
  assert.ok(kmApart(cells[1].coord, at(-80, -20)) < 1.5);
  assert.ok(cells[0].areaKm2 > cells[1].areaKm2);
  assert.ok(Math.abs(cells[0].maxDbz - 60) <= 1);
});

test("two storms joined by rain are told apart; a core and its hook stay one storm", () => {
  const pair = findCells(
    sweep([
      // 25 km apart: their 40 dBZ rain touches, their 45 dBZ cores don't.
      { east: 50, north: 50, dbz: 60, km: 16 },
      { east: 75, north: 50, dbz: 60, km: 16 }
    ])
  );
  assert.equal(pair.length, 2, pair.map((c) => c.areaKm2).join(", "));
  assert.ok(pair.some((c) => kmApart(c.coord, at(50, 50)) < 3));
  assert.ok(pair.some((c) => kmApart(c.coord, at(75, 50)) < 3));

  const supercell = findCells(
    sweep([
      { east: 50, north: 50, dbz: 62, km: 12 },
      { east: 58, north: 45, dbz: 56, km: 6 } // its hook, 9 km off
    ])
  );
  assert.equal(supercell.length, 1);
});

const MIN = 60_000;
const cellAt = (east: number, north: number, areaKm2 = 200): FoundCell => ({ coord: at(east, north), areaKm2, maxDbz: 55 });

test("a storm keeps its name scan to scan and gets its motion: NEW first, then the way it goes", () => {
  const tracker = new CellTracker(RADAR);
  // 4 km east every 5 minutes: 0.8 km a minute, 26 knots.
  const first = tracker.update(0, [cellAt(40, 40)]);
  assert.equal(first[0].id, "A0");
  assert.equal(first[0].motion, null, "NEW");
  assert.deepEqual(first[0].forecast, []);
  let last = first;
  for (let scan = 1; scan <= 4; scan++) last = tracker.update(scan * 5 * MIN, [cellAt(40 + 4 * scan, 40)]);
  const [a] = last;
  assert.equal(a.id, "A0");
  assert.ok(a.motion);
  assert.ok(Math.abs(a.motion.speedKt - 26) <= 1, String(a.motion.speedKt));
  assert.ok(Math.abs(a.motion.towardDeg - 90) <= 3, String(a.motion.towardDeg));
  assert.equal(Math.round(Math.abs(a.motion.fromDeg - a.motion.towardDeg)), 180);
  assert.deepEqual(a.forecast.map((f) => f.minutes), [15, 30, 45, 60]);
  assert.ok(kmApart(a.forecast[3].position.coord, at(56 + 48, 40)) < 2, "an hour on, 48 km east");
  assert.ok(Math.abs(a.position.rangeNm - Math.hypot(56, 40) / 1.852) < 0.5);
});

test("a wobble in one scan barely moves the motion", () => {
  const tracker = new CellTracker(RADAR);
  const east = [0, 4, 8, 15, 16, 20];
  let last: ReturnType<CellTracker["update"]> = [];
  east.forEach((e, scan) => (last = tracker.update(scan * 5 * MIN, [cellAt(40 + e, 40)])));
  assert.ok(Math.abs(last[0].motion!.speedKt - 26) <= 6, String(last[0].motion!.speedKt));
});

const ids = (cells: ReturnType<CellTracker["update"]>) => cells.map((c) => c.id);

test("new storms get the next names once seen twice; one gone a scan keeps its name, gone two it's forgotten", () => {
  const tracker = new CellTracker(RADAR);
  assert.deepEqual(ids(tracker.update(0, [cellAt(40, 40), cellAt(-60, 0)])), ["A0", "B0"], "the first scan's are all named");
  assert.deepEqual(ids(tracker.update(5 * MIN, [cellAt(42, 40), cellAt(-58, 0), cellAt(0, -90)])), ["A0", "B0"], "a new one waits for a second look");
  // B0 dips under 40 dBZ for a scan, then comes back where its motion took it.
  const seen = tracker.update(10 * MIN, [cellAt(44, 40), cellAt(2, -90)]);
  assert.deepEqual(ids(seen), ["A0", "C0"]);
  assert.ok(seen[1].motion, "told with its motion");
  assert.deepEqual(ids(tracker.update(15 * MIN, [cellAt(46, 40), cellAt(-54, 0), cellAt(4, -90)])), ["A0", "B0", "C0"]);
  // C0 gone two scans: a storm turning up there is new.
  tracker.update(20 * MIN, [cellAt(48, 40), cellAt(-52, 0)]);
  tracker.update(25 * MIN, [cellAt(50, 40), cellAt(-50, 0)]);
  assert.deepEqual(ids(tracker.update(30 * MIN, [cellAt(52, 40), cellAt(-48, 0), cellAt(12, -90)])), ["A0", "B0"]);
  assert.deepEqual(ids(tracker.update(35 * MIN, [cellAt(54, 40), cellAt(-46, 0), cellAt(14, -90)])), ["A0", "B0", "D0"]);
});

test("a blip seen for one scan is never named", () => {
  const tracker = new CellTracker(RADAR);
  tracker.update(0, [cellAt(40, 40)]);
  assert.deepEqual(ids(tracker.update(5 * MIN, [cellAt(42, 40), cellAt(-60, 0)])), ["A0"]);
  assert.deepEqual(ids(tracker.update(10 * MIN, [cellAt(44, 40)])), ["A0"]);
  assert.deepEqual(ids(tracker.update(15 * MIN, [cellAt(46, 40), cellAt(0, -90)])), ["A0"]);
  assert.deepEqual(ids(tracker.update(20 * MIN, [cellAt(48, 40), cellAt(2, -90)])), ["A0", "B0"], "B0 is free: the blip never had it");
});

test("a storm new beside others is first told moving their way", () => {
  const tracker = new CellTracker(RADAR);
  // Three storms 4 km east every 5 minutes, followed long enough to be sure.
  for (let scan = 0; scan <= 3; scan++) tracker.update(scan * 5 * MIN, [cellAt(40 + 4 * scan, 40), cellAt(4 * scan, -40), cellAt(-60 + 4 * scan, 0)]);
  // A new one, its centre jumping north as it grows: on its own, 26 knots north.
  tracker.update(20 * MIN, [cellAt(56, 40), cellAt(16, -40), cellAt(-44, 0), cellAt(0, 60)]);
  const told = tracker.update(25 * MIN, [cellAt(60, 40), cellAt(20, -40), cellAt(-40, 0), cellAt(0, 64)]);
  const d = told.find((c) => c.id === "D0")!;
  assert.ok(d.motion);
  assert.ok(d.motion.towardDeg > 20 && d.motion.towardDeg < 70, `half its own, half theirs: ${d.motion.towardDeg}`);
});

test("a storm too far to have got there is new, not the old one jumped", () => {
  const tracker = new CellTracker(RADAR);
  tracker.update(0, [cellAt(40, 40)]);
  tracker.update(5 * MIN, [cellAt(44, 40)]);
  // 40 km in 5 minutes is 260 knots.
  assert.deepEqual(ids(tracker.update(10 * MIN, [cellAt(84, 40)])), []);
  assert.deepEqual(ids(tracker.update(15 * MIN, [cellAt(88, 40)])), ["B0"]);
});

test("when two storms merge, the bigger keeps its name", () => {
  const tracker = new CellTracker(RADAR);
  tracker.update(0, [cellAt(40, 40, 400), cellAt(48, 40, 60)]);
  tracker.update(5 * MIN, [cellAt(42, 40, 400), cellAt(48, 40, 60)]);
  // The merged storm is nearer where the small one was.
  const [merged] = tracker.update(10 * MIN, [cellAt(47, 40, 460)]);
  assert.equal(merged.id, "A0");
});

test("the real storms: one over Joplin and one over Moore, from their sectors' reflectivity", async () => {
  const joplin = (await readLevel2File(new Uint8Array(readFileSync("tests/fixtures/level2/KSGF20110522_224348_V03.gz"))))!;
  const j = findCells(joplin.tilts[0].reflectivity!);
  assert.ok(j.some((c) => haversineMiles(c.coord, { lat: 37.06, lon: -94.5 }) < 5), j.map((c) => `${c.coord.lat},${c.coord.lon}`).join(" "));

  const moore = (await readLevel2File(new Uint8Array(readFileSync("tests/fixtures/level2/KTLX20130520_201229_V06.gz"))))!;
  const m = findCells(moore.tilts[0].reflectivity!);
  assert.ok(m.some((c) => haversineMiles(c.coord, { lat: 35.31, lon: -97.56 }) < 5), m.map((c) => `${c.coord.lat},${c.coord.lon}`).join(" "));

  const named = new CellTracker(joplin.radar).update(joplin.scanTime.getTime(), j);
  assert.equal(new Set(named.map((c) => c.id)).size, named.length, "every name once");
});
