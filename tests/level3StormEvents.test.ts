/**
 * What changed in a storm since the last scan: the Paducah radar's two scans
 * six minutes apart as the Mayfield storm (W0) crossed its south side, and
 * edited copies of them for the changes a real night didn't give us.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3, type Level3Product } from "../src/radar/level3/product";
import { StormTracker, type StormSnapshot, type TrackedStorm } from "../src/radar/level3/storms";
import { stormEvents } from "../src/radar/level3/stormEvents";
import type { Mesocyclone, StormStructure } from "../src/radar/level3/detections";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";

const SCAN_1 = "2021_12_11_03_23_49";
const SCAN_2 = "2021_12_11_03_29_39";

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

/**
 * The same scan, moved later and with its storm tracking lines edited. Cells
 * that were NEW are given a motion, as a later scan would.
 */
function edited(base: Level3Scan, minutesLater: number, edit: (line: string) => string = (l) => l): Level3Scan {
  const moving = (l: string) => edit(/^ {2}[A-Z]\d /.test(l) ? l.replace("  NEW  ", "240/ 50") : l);
  const scanTime = new Date(base.scanTime.getTime() + minutesLater * 60_000);
  const products: Level3Scan["products"] = {};
  for (const [name, p] of Object.entries(base.products) as Array<[keyof Level3Scan["products"], Level3Product]>) {
    products[name] = { ...p, scanTime, tabular: name === "NST" ? p.tabular.map((page) => page.map(moving)) : p.tabular };
  }
  return { ...base, scanTime, products };
}

function firstScanW0(): TrackedStorm {
  const tracker = new StormTracker("KPAH");
  const w0 = tracker.update(scan(SCAN_1)).active.find((s) => s.id === "W0");
  assert.ok(w0);
  return w0;
}

function twoScanW0(): TrackedStorm {
  const tracker = new StormTracker("KPAH");
  tracker.update(scan(SCAN_1));
  tracker.update(scan(SCAN_2));
  const w0 = tracker.storms.find((s) => s.id === "W0");
  assert.ok(w0);
  return w0;
}

function copied(storm: TrackedStorm, history: StormSnapshot[]): TrackedStorm {
  return { ...storm, history };
}

function snapshot(base: StormSnapshot, changes: Partial<StormSnapshot> = {}): StormSnapshot {
  return { ...base, ...changes };
}

function meso(base: StormSnapshot, changes: Partial<Mesocyclone>): StormSnapshot {
  const [strongest, ...rest] = base.mesocyclones;
  assert.ok(strongest);
  return { ...base, mesocyclones: [{ ...strongest, ...changes }, ...rest] };
}

function noTvs(base: StormSnapshot): StormSnapshot {
  return {
    ...base,
    mesocyclones: base.mesocyclones.map((m) => ({ ...m, tvs: false })),
    vortices: base.vortices.filter((v) => v.type !== "TVS")
  };
}

function hailSize(base: StormSnapshot, maxSizeIn: number | null, sizeBelow = false): StormSnapshot {
  const current = base.hail ?? {
    stormId: base.cell.id,
    severeHailPct: null,
    hailPct: null,
    maxSizeIn: null,
    sizeBelow: false
  };
  return { ...base, hail: { ...current, maxSizeIn, sizeBelow } };
}

function structure(base: StormSnapshot, changes: Partial<StormStructure>): StormSnapshot {
  assert.ok(base.structure);
  return { ...base, structure: { ...base.structure, ...changes } };
}

function motion(base: StormSnapshot, towardDeg: number, speedKt: number): StormSnapshot {
  return {
    ...base,
    cell: { ...base.cell, motion: { fromDeg: (towardDeg + 180) % 360, towardDeg, speedKt } }
  };
}

test("Mayfield W0 in its first scan alone is already dangerous", () => {
  const w0 = firstScanW0();
  const scanTime = w0.history[0].scanTime;
  assert.deepEqual(stormEvents(w0), [
    { kind: "tvs-appeared", tier: 1, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime, maxDeltaKt: 166 },
    { kind: "rotation-near-ground", tier: 1, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime, baseKft: 2, baseBelow: true },
    { kind: "rotation-appeared", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime, rank: 12, lowTopped: false, baseKft: 2, baseBelow: true },
    { kind: "hail-size", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime, step: 1.75, maxSizeIn: 2 },
    { kind: "new-storm", tier: 4, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime }
  ]);
});

test("Mayfield W0 between the two real scans changes nothing the events call out", () => {
  const w0 = twoScanW0();
  assert.ok(w0.history[1].vortices.some((v) => v.type === "TVS"), "the TVS is still there");
  assert.deepEqual(stormEvents(w0), []);
  assert.equal(stormEvents(w0).some((e) => e.kind === "tvs-appeared"), false);
});

test("tvs-appeared fires when a TVS is new", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [noTvs(before), now])), [
    { kind: "tvs-appeared", tier: 1, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, maxDeltaKt: 158 }
  ]);
});

test("etvs-appeared fires when only an elevated signature is new", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const elevated = snapshot(noTvs(now), { vortices: [{ ...now.vortices[0], type: "ETVS" }] });
  assert.deepEqual(stormEvents(copied(w0, [noTvs(before), elevated])), [
    { kind: "etvs-appeared", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, maxDeltaKt: 158 }
  ]);
});

test("rotation-appeared fires when rotation is new, tiered by rank", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const noneBefore = snapshot(noTvs(before), { mesocyclones: [] });
  const strong = meso(noTvs(now), { baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [noneBefore, strong])), [
    { kind: "rotation-appeared", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, rank: 12, lowTopped: true, baseKft: 6, baseBelow: false }
  ]);
  const weak = meso(noTvs(now), { strengthRank: 4, baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [noneBefore, weak])), [
    { kind: "rotation-appeared", tier: 3, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, rank: 4, lowTopped: true, baseKft: 6, baseBelow: false }
  ]);
});

test("rotation-strengthened fires when the rank climbs at least two", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = meso(noTvs(before), { strengthRank: 6, baseKft: 6, baseBelow: false });
  const to = meso(noTvs(now), { strengthRank: 9, baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), [
    { kind: "rotation-strengthened", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, fromRank: 6, toRank: 9 }
  ]);
});

test("rotation-near-ground fires at a low base, tier 1 with a TVS and tier 2 without", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const highBefore = meso(before, { baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [highBefore, now])), [
    { kind: "rotation-near-ground", tier: 1, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, baseKft: 1, baseBelow: true }
  ]);
  const noTvsBefore = meso(noTvs(before), { baseKft: 6, baseBelow: false });
  const noTvsNow = meso(noTvs(now), { baseKft: 2, baseBelow: true });
  assert.deepEqual(stormEvents(copied(w0, [noTvsBefore, noTvsNow])), [
    { kind: "rotation-near-ground", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, baseKft: 2, baseBelow: true }
  ]);
});

test("hail-size reports only the highest step newly reached", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [hailSize(before, 1), now])), [
    { kind: "hail-size", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, step: 1.75, maxSizeIn: 2 }
  ]);
  assert.deepEqual(stormEvents(copied(w0, [hailSize(before, 1), hailSize(now, 3)])), [
    { kind: "hail-size", tier: 2, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, step: 2.75, maxSizeIn: 3 }
  ]);
});

test("rapid-growth fires when VIL or the top climbs fast over the window", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = structure(before, { vil: 60, topKft: 39.3 });
  const to = structure(now, { vil: 75, topKft: 49.3 });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), [
    { kind: "rapid-growth", tier: 3, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, vilFrom: 60, vilTo: 75, topFrom: 39.3, topTo: 49.3, minutes: 6 }
  ]);
});

test("turned fires when the track swings at least 25 degrees", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [motion(before, 60, 50), motion(now, 100, 50)])), [
    { kind: "turned", tier: 3, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, fromTowardDeg: 60, toTowardDeg: 100, side: "right" }
  ]);
});

test("turned says right clockwise, including across north, and left counter-clockwise", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const bare = (base: StormSnapshot, towardDeg: number): StormSnapshot => ({
    ...snapshot(base, { mesocyclones: [], vortices: [], hail: null, structure: null }),
    cell: { ...base.cell, motion: { fromDeg: (towardDeg + 180) % 360, towardDeg, speedKt: 40 } }
  });
  const side = (from: number, to: number) => {
    const events = stormEvents(copied(w0, [bare(before, from), bare(now, to)]));
    assert.equal(events.length, 1);
    const [event] = events;
    assert.ok(event.kind === "turned");
    return event.side;
  };
  assert.equal(side(60, 90), "right");
  assert.equal(side(350, 20), "right");
  assert.equal(side(60, 30), "left");
});

test("tvs-ended fires when the TVS is gone", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [before, noTvs(now)])), [
    { kind: "tvs-ended", tier: 3, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime }
  ]);
});

test("rotation-weakened fires when the rank drops at least two", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = meso(noTvs(before), { strengthRank: 10, baseKft: 6, baseBelow: false });
  const to = meso(noTvs(now), { strengthRank: 7, baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), [
    { kind: "rotation-weakened", tier: 4, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, fromRank: 10, toRank: 7 }
  ]);
});

test("rotation-ended fires when the mesocyclone is gone", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const ended = snapshot(noTvs(now), { mesocyclones: [] });
  assert.deepEqual(stormEvents(copied(w0, [noTvs(before), ended])), [
    { kind: "rotation-ended", tier: 4, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime }
  ]);
});

test("collapsing fires when VIL or the top drops fast over the window", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = structure(before, { vil: 60, topKft: 39.3 });
  const to = structure(now, { vil: 45, topKft: 29.3 });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), [
    { kind: "collapsing", tier: 4, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: now.scanTime, vilFrom: 60, vilTo: 45, topFrom: 39.3, topTo: 29.3, minutes: 6 }
  ]);
});

test("new-storm fires for a storm with one scan", () => {
  const w0 = firstScanW0();
  const events = stormEvents(w0);
  assert.deepEqual(events.filter((e) => e.kind === "new-storm"), [
    { kind: "new-storm", tier: 4, stormKey: w0.key, stormId: "W0", site: "KPAH", scanTime: w0.history[0].scanTime }
  ]);
});

test("a one-rank gain is not rotation-strengthened", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = meso(noTvs(before), { strengthRank: 6, baseKft: 6, baseBelow: false });
  const to = meso(noTvs(now), { strengthRank: 7, baseKft: 6, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), []);
});

test("rotation at 3.1 kft is not near the ground", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = meso(noTvs(before), { baseKft: 6, baseBelow: false });
  const to = meso(noTvs(now), { baseKft: 3.1, baseBelow: false });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), []);
});

test("hail at 1.74 inches does not reach the 1.75 step", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [hailSize(before, 1), hailSize(now, 1.74)])), []);
});

test("VIL up 14 is not rapid growth", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = structure(before, { vil: 60, topKft: 39.3 });
  const to = structure(now, { vil: 74, topKft: 33.2 });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), []);
});

test("the top up 9.9 kft is not rapid growth", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const from = structure(before, { vil: 60, topKft: 39.3 });
  const to = structure(now, { vil: 50, topKft: 49.2 });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), []);
});

test("a 24 degree turn does not count", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [motion(before, 60, 50), motion(now, 84, 50)])), []);
});

test("a 9 knot motion cannot turn", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  assert.deepEqual(stormEvents(copied(w0, [motion(before, 60, 50), motion(now, 90, 9)])), []);
});

test("a window snapshot 13 minutes old is outside the window", () => {
  const w0 = twoScanW0();
  const [before, now] = w0.history;
  const later = new Date(before.scanTime.getTime() + 13 * 60_000);
  const from = structure(snapshot(before, { mesocyclones: [], vortices: [], hail: null }), { vil: 40, topKft: 30 });
  const to = structure(snapshot(now, { scanTime: later, mesocyclones: [], vortices: [], hail: null }), { vil: 60, topKft: 50 });
  assert.deepEqual(stormEvents(copied(w0, [from, to])), []);
});

test("a storm with no detections in two scans has no events", () => {
  const tracker = new StormTracker("KPAH");
  tracker.update(scan(SCAN_1, ["NST"]));
  tracker.update(edited(scan(SCAN_1, ["NST"]), 6));
  const w0 = tracker.storms.find((s) => s.id === "W0");
  assert.ok(w0);
  assert.equal(w0.history.length, 2);
  assert.deepEqual(stormEvents(w0), []);
});
