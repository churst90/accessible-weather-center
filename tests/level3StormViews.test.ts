/**
 * One storm seen by several radars: the Mayfield storm (W0) as Paducah
 * tracked it, paired with edited copies standing in for the other radars.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { StormTracker, type TrackedStorm } from "../src/radar/level3/storms";
import type { StormCell } from "../src/radar/level3/detections";
import { stormViews, SAME_STORM_MI, STALE_MS } from "../src/radar/level3/views";
import { beamHeightFt } from "../src/core/radar/beam";
import { destinationPoint } from "../src/core/radar/TileMath";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";

const SCAN_1 = "2021_12_11_03_23_49";
const SCAN_2 = "2021_12_11_03_29_39";
const NM_TO_MI = 1.150779;

function scan(stamp: string, only: readonly string[] = LEVEL3_PRODUCTS): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    if (!only.includes(name)) continue;
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: Object.values(products)[0]!.scanTime, products };
}

function stormsAfter(...stamps: readonly string[]): TrackedStorm[] {
  const tracker = new StormTracker("KPAH");
  let active: TrackedStorm[] = [];
  for (const stamp of stamps) active = tracker.update(scan(stamp)).active;
  return active;
}

function only(storms: readonly TrackedStorm[], id: string): TrackedStorm {
  const storm = storms.find((s) => s.id === id);
  assert.ok(storm, `storm ${id}`);
  return storm;
}

function latest(storm: TrackedStorm) {
  return storm.history[storm.history.length - 1];
}

interface CopyOptions {
  id: string;
  site?: string;
  /** The newest snapshot's range from its own radar, nautical miles. */
  rangeNm: number;
  /** Move each snapshot's coordinate this many miles along `bearingDeg`. */
  shiftMi?: number;
  bearingDeg?: number;
  /** The newest snapshot's scan time. */
  scanTime?: Date;
}

/** A deep copy standing in for the same storm seen on another radar. */
function copied(storm: TrackedStorm, opts: CopyOptions): TrackedStorm {
  const site = opts.site ?? "KHPX";
  const last = storm.history.length - 1;
  return {
    ...storm,
    key: `${site} ${opts.id} ${storm.firstSeen.toISOString()}`,
    site,
    id: opts.id,
    firstSeen: new Date(storm.firstSeen.getTime()),
    history: storm.history.map((snapshot, i) => {
      const cell: StormCell = {
        ...snapshot.cell,
        position: {
          ...snapshot.cell.position,
          rangeNm: i === last ? opts.rangeNm : snapshot.cell.position.rangeNm,
          coord: opts.shiftMi
            ? destinationPoint(snapshot.cell.position.coord, opts.bearingDeg ?? 90, opts.shiftMi)
            : { ...snapshot.cell.position.coord }
        },
        motion: snapshot.cell.motion ? { ...snapshot.cell.motion } : null,
        forecast: snapshot.cell.forecast.map((f) => ({
          ...f,
          position: { ...f.position, coord: { ...f.position.coord } }
        }))
      };
      return {
        ...snapshot,
        scanTime: i === last && opts.scanTime ? opts.scanTime : new Date(snapshot.scanTime.getTime()),
        cell,
        mesocyclones: snapshot.mesocyclones.map((m) => ({
          ...m,
          position: { ...m.position, coord: { ...m.position.coord } }
        })),
        vortices: snapshot.vortices.map((v) => ({
          ...v,
          position: { ...v.position, coord: { ...v.position.coord } }
        })),
        hail: snapshot.hail ? { ...snapshot.hail } : null,
        structure: snapshot.structure
          ? { ...snapshot.structure, position: { ...snapshot.structure.position, coord: { ...snapshot.structure.position.coord } } }
          : null
      };
    })
  };
}

test("one radar alone gives one view per storm, with its range and beam", () => {
  const storms = stormsAfter(SCAN_1);
  const views = stormViews(storms);
  assert.equal(views.length, storms.length);
  assert.ok(views.every((v) => v.alsoSeen.length === 0));
  const w0 = views.find((v) => v.storm.id === "W0");
  assert.ok(w0);
  assert.equal(w0.rangeMi, 18 * NM_TO_MI);
  assert.equal(w0.beamFt, beamHeightFt(18 * NM_TO_MI));
  assert.ok(w0.beamFt > 1000 && w0.beamFt < 1300, `about 1,169 feet, got ${w0.beamFt}`);
  assert.equal(w0.stale, false);
});

test("the same storm on two radars is one view, best from the closer radar", () => {
  const w0 = only(stormsAfter(SCAN_1, SCAN_2), "W0");
  const khp = copied(w0, { id: "K3", rangeNm: 60, shiftMi: 2 });
  const views = stormViews([w0, khp]);
  assert.equal(views.length, 1);
  assert.equal(views[0].storm, w0);
  assert.equal(views[0].rangeMi, 18 * NM_TO_MI);
  assert.equal(views[0].alsoSeen.length, 1);
  assert.equal(views[0].alsoSeen[0].storm, khp);
  assert.equal(views[0].alsoSeen[0].rangeMi, 60 * NM_TO_MI);

  const kpaFar = copied(w0, { site: "KPAH", id: "W0", rangeNm: 60 });
  const khpNear = copied(w0, { id: "K3", rangeNm: 18, shiftMi: 2 });
  const swapped = stormViews([kpaFar, khpNear]);
  assert.equal(swapped.length, 1);
  assert.equal(swapped[0].storm, khpNear);
  assert.equal(swapped[0].alsoSeen[0].storm, kpaFar);
});

test("a copy seven miles away is a different storm", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const khp = copied(w0, { id: "K3", rangeNm: 60, shiftMi: 7 });
  const views = stormViews([w0, khp]);
  assert.equal(views.length, 2);
  assert.deepEqual(views.map((v) => v.alsoSeen.length), [0, 0]);
});

test("two storms on one radar are never grouped, however close", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const twin = copied(w0, { site: "KPAH", id: "W1", rangeNm: 18, shiftMi: 1 });
  const views = stormViews([w0, twin]);
  assert.equal(views.length, 2);
  assert.ok(views.every((v) => v.alsoSeen.length === 0));
});

test("two copies on one radar: only the nearest joins the view", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const near = copied(w0, { id: "K3", rangeNm: 60, shiftMi: 2 });
  const far = copied(w0, { id: "K4", rangeNm: 60, shiftMi: 4 });
  const views = stormViews([w0, far, near]);
  assert.equal(views.length, 2);
  assert.equal(views[0].storm, w0);
  assert.deepEqual(views[0].alsoSeen.map((s) => s.storm), [near]);
  assert.equal(views[1].storm, far);
  assert.deepEqual(views[1].alsoSeen, []);
});

test("a quiet radar is stale and gives up best to a fresh one", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const snapshot = latest(w0);
  assert.ok(snapshot.cell.motion);
  const mph = snapshot.cell.motion.speedKt * NM_TO_MI;
  const base = snapshot.scanTime.getTime();

  const staleCopy = copied(w0, {
    id: "K3",
    rangeNm: 60,
    shiftMi: mph * (11 / 60),
    bearingDeg: snapshot.cell.motion.towardDeg,
    scanTime: new Date(base + 11 * 60_000)
  });
  const stale = stormViews([w0, staleCopy]);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].storm, staleCopy);
  assert.equal(stale[0].stale, false);
  assert.equal(stale[0].alsoSeen.length, 1);
  assert.equal(stale[0].alsoSeen[0].storm, w0);
  assert.equal(stale[0].alsoSeen[0].stale, true);

  const freshCopy = copied(w0, {
    id: "K3",
    rangeNm: 60,
    shiftMi: mph * (9 / 60),
    bearingDeg: snapshot.cell.motion.towardDeg,
    scanTime: new Date(base + 9 * 60_000)
  });
  const fresh = stormViews([w0, freshCopy]);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].storm, w0);
  assert.equal(fresh[0].stale, false);
  assert.equal(fresh[0].alsoSeen[0].storm, freshCopy);
});

test("sightings are compared at one time, moving the older along its motion", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const snapshot = latest(w0);
  assert.ok(snapshot.cell.motion);
  assert.equal(snapshot.cell.motion.towardDeg, 60);
  assert.equal(snapshot.cell.motion.speedKt, 50);
  const later = new Date(snapshot.scanTime.getTime() + 5 * 60_000);

  const downstream = copied(w0, {
    id: "K3",
    rangeNm: 60,
    shiftMi: 5,
    bearingDeg: snapshot.cell.motion.towardDeg,
    scanTime: later
  });
  const together = stormViews([w0, downstream]);
  assert.equal(together.length, 1);
  assert.equal(together[0].storm, w0);
  assert.equal(together[0].alsoSeen[0].storm, downstream);

  const upstream = copied(w0, {
    id: "K3",
    rangeNm: 60,
    shiftMi: 5,
    bearingDeg: (snapshot.cell.motion.towardDeg + 180) % 360,
    scanTime: later
  });
  const apart = stormViews([w0, upstream]);
  assert.equal(apart.length, 2);
});

test("other radars are listed best first", () => {
  const w0 = only(stormsAfter(SCAN_1), "W0");
  const khp = copied(w0, { id: "K3", rangeNm: 60, shiftMi: 2 });
  const lsx = copied(w0, { site: "KLSX", id: "L1", rangeNm: 40, shiftMi: 3 });
  const views = stormViews([khp, lsx, w0]);
  assert.equal(views.length, 1);
  assert.deepEqual(views[0].alsoSeen.map((s) => s.storm), [lsx, khp]);
});

test("no storms makes no views", () => {
  assert.deepEqual(stormViews([]), []);
  assert.equal(SAME_STORM_MI, 6);
  assert.equal(STALE_MS, 10 * 60_000);
});
