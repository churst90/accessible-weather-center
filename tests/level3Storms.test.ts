/**
 * Following storms from scan to scan: the Paducah radar's two scans six
 * minutes apart as the Mayfield storm (W0) crossed its south side, and
 * edited copies of them for the cases a real night didn't give us.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3, type Level3Product } from "../src/radar/level3/product";
import { StormTracker } from "../src/radar/level3/storms";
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

test("the Mayfield storm carries on from one scan to the next, with what the radar found in each", () => {
  const tracker = new StormTracker("kpah");
  const first = tracker.update(scan(SCAN_1));
  assert.equal(first.active.length, 34, "the table carries 34 of the 51 cells it counts");
  assert.deepEqual(first.ended, []);
  const w0 = first.active.find((s) => s.id === "W0");
  assert.ok(w0);
  assert.equal(w0.key, "KPAH W0 2021-12-11T03:23:49.000Z");

  const then = w0.history[0];
  assert.deepEqual(then.mesocyclones.map((m) => m.circulationId), ["597"]);
  assert.equal(then.mesocyclones[0].tvs, true);
  assert.equal(then.vortices.length, 2);
  assert.equal(then.hail?.maxSizeIn, 2);
  assert.equal(then.structure?.topKft, 39.3);

  const second = tracker.update(scan(SCAN_2));
  const w0Later = second.active.find((s) => s.id === "W0");
  assert.equal(w0Later, w0, "the same storm, not a new one");
  assert.equal(w0.history.length, 2);
  assert.equal(w0.history[1].cell.position.azDeg, 143);
  assert.equal(w0.history[1].mesocyclones[0].lowTopped, true);
  assert.equal(w0.history[1].vortices.length, 1);
  assert.equal(w0.firstSeen.toISOString(), "2021-12-11T03:23:49.000Z");

  // O9 was NEW in the first scan and moving in the second: still one storm.
  const o9 = second.active.find((s) => s.id === "O9");
  assert.equal(o9?.history.length, 2);
});

test("a NEW cell under a name in use is a new storm, and the old one is over", () => {
  const tracker = new StormTracker("KPAH");
  const old = tracker.update(scan(SCAN_1)).active.find((s) => s.id === "W0");
  const next = tracker.update(edited(scan(SCAN_1), 5, (l) => l.startsWith("  W0 ") ? l.replace("240/ 50", "  NEW  ") : l));
  const w0 = next.active.find((s) => s.id === "W0");
  assert.ok(w0 && old);
  assert.notEqual(w0.key, old.key);
  assert.equal(w0.history.length, 1);
  assert.deepEqual(next.ended.map((s) => s.key), [old.key]);
});

test("a name that jumps further than a storm can move is a new storm", () => {
  const tracker = new StormTracker("KPAH");
  tracker.update(scan(SCAN_1));
  // Swap the names of W0 (156/18) and H5 (225/108): each has 'moved' about 100 miles in five minutes.
  const swap = (l: string) => l.startsWith("  W0 ") ? "  H5 " + l.slice(5) : l.startsWith("  H5 ") ? "  W0 " + l.slice(5) : l;
  const next = tracker.update(edited(scan(SCAN_1), 5, swap));
  for (const id of ["W0", "H5"]) assert.equal(next.active.find((s) => s.id === id)?.history.length, 1, id);
  assert.equal(next.ended.length, 2);
  // Everyone else stood still and carries on.
  assert.equal(next.active.find((s) => s.id === "F4")?.history.length, 2);
});

test("a storm missing from a scan waits out the gap, then ends", () => {
  const tracker = new StormTracker("KPAH", { gapMs: 15 * 60_000 });
  tracker.update(scan(SCAN_1));
  const without = (l: string) => (l.startsWith("  W0 ") ? "" : l);
  const at10 = tracker.update(edited(scan(SCAN_1), 10, without));
  assert.equal(at10.active.some((s) => s.id === "W0"), false);
  assert.deepEqual(at10.ended, []);
  assert.ok(tracker.storms.some((s) => s.id === "W0"), "still followed");

  const at20 = tracker.update(edited(scan(SCAN_1), 20, without));
  assert.ok(at20.ended.some((s) => s.id === "W0"));
  assert.equal(tracker.storms.some((s) => s.id === "W0"), false);
});

test("a scan without storm tracking, or an old scan, changes nothing", () => {
  const tracker = new StormTracker("KPAH");
  assert.deepEqual(tracker.update(scan(SCAN_1, ["NMD", "NTV"])), { active: [], ended: [] });
  assert.equal(tracker.storms.length, 0);
  tracker.update(scan(SCAN_2));
  assert.deepEqual(tracker.update(scan(SCAN_1)), { active: [], ended: [] });
  assert.deepEqual(tracker.update(scan(SCAN_2)), { active: [], ended: [] });
  assert.equal(tracker.storms.find((s) => s.id === "W0")?.history.length, 1);
});

test("a scan missing some detections still tracks, with nothing joined from them", () => {
  const tracker = new StormTracker("KPAH");
  const w0 = tracker.update(scan(SCAN_1, ["NST"])).active.find((s) => s.id === "W0");
  assert.deepEqual(w0?.history[0].mesocyclones, []);
  assert.equal(w0?.history[0].hail, null);
});

test("history is capped", () => {
  const tracker = new StormTracker("KPAH", { maxHistory: 3 });
  const base = scan(SCAN_1);
  for (let i = 0; i < 6; i++) tracker.update(edited(base, i * 5));
  const w0 = tracker.storms.find((s) => s.id === "W0");
  assert.equal(w0?.history.length, 3);
  assert.equal(w0?.history[2].scanTime.getTime() - base.scanTime.getTime(), 25 * 60_000);
  assert.equal(w0?.firstSeen.getTime(), base.scanTime.getTime());
});
