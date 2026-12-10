/**
 * Our own measure of rotation and debris, from the lowest tilts' velocity,
 * correlation coefficient and reflectivity: the Paducah radar as the
 * Mayfield tornado crossed (03:23:49 and 03:29:39 UTC, 11 December 2021,
 * with the next three tilts up at 03:29), and the Jackson radar at Rolling
 * Fork before the tornado (01:00:39) and as it struck (01:06:51 UTC,
 * 25 March 2023).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { readRadial, type RadialField } from "../src/radar/level3/radial";
import { stormCells, type StormCell } from "../src/radar/level3/detections";
import {
  coupletPlainWords, coupletRadarWords, debrisOn, debrisWords, findCouplets, gateToGate, sizeWords, vrotWords,
  type Couplet, type Debris, type Tilt
} from "../src/radar/level3/couplets";
import { measureScan, type Measured } from "../src/radar/level3/measure";
import { StormTracker, type StormSnapshot, type TrackedStorm } from "../src/radar/level3/storms";
import { stormEvents, type StormEvent } from "../src/radar/level3/stormEvents";
import { announce, eventText, rotationWhere } from "../src/radar/level3/narrate";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { haversineMiles } from "../src/core/radar/TileMath";

const DIR = "tests/fixtures/level3";
const bytes = (name: string) => new Uint8Array(readFileSync(`${DIR}/${name}`));
const field = (name: string): RadialField => {
  const f = readRadial(bytes(name));
  assert.ok(f, name);
  return f;
};
const cellsOf = (name: string): StormCell[] => stormCells(readLevel3(bytes(name))!);

const PAH_1 = "2021_12_11_03_23_49";
const PAH_2 = "2021_12_11_03_29_39";
const DGX_1 = "2023_03_25_01_00_39";
const DGX_2 = "2023_03_25_01_06_51";
const MAYFIELD = { lat: 36.7418, lon: -88.6367 };
const ROLLING_FORK = { lat: 32.9068, lon: -90.8782 };

const pahTilt = (n: number, stamp = PAH_2): Tilt => ({
  velocity: field(`PAH_N${n}U_${stamp}`),
  cc: field(`PAH_N${n}C_${stamp}`),
  reflectivity: field(`PAH_N${n}Q_${stamp}`)
});
const dgxLowest = (stamp: string): Tilt => ({
  velocity: field(`DGX_N0G_${stamp}`),
  cc: field(`DGX_N0C_${stamp}`),
  reflectivity: field(`DGX_N0B_${stamp}`)
});

/** Measures a scan, counting the asks for the higher tilts. */
async function measured(cells: StormCell[], lowest: Tilt, higher: Tilt[] = []) {
  let asked = 0;
  const out = await measureScan(cells, { lowest, higher: async () => { asked++; return higher; } });
  return { out, asked };
}

test("Mayfield at 03:29: the tornado's couplet, measured on the radar's own velocity", () => {
  const vel = field(`PAH_N0U_${PAH_2}`);
  const [c] = findCouplets(vel, { near: [MAYFIELD], withinMi: 10 });
  assert.ok(c);
  assert.equal(Math.round(c.vrotKt), 107);
  assert.equal(Math.round(c.inbound.kt), -117);
  assert.equal(Math.round(c.outbound.kt), 97);
  assert.ok(Math.abs(c.acrossMi - 1.2) < 0.05, `${c.acrossMi}`);
  assert.ok(haversineMiles(c.centre, MAYFIELD) < 3, "over the town");
  assert.ok(c.beamFt > 1000 && c.beamFt < 2000, `${c.beamFt}`);
  assert.equal(c.scanTime.toISOString(), "2021-12-11T03:29:39.000Z");
  assert.equal(coupletRadarWords(c), "inbound 117, outbound 97, Vrot 107 knots, 1.2 miles across, at 1,500 feet");
  assert.equal(coupletPlainWords(c), "very strong rotation, about 1,500 feet up");
});

test("Mayfield's debris: seen on the lowest tilt, and up through all four", () => {
  const vel = field(`PAH_N0U_${PAH_2}`);
  const [c] = findCouplets(vel, { near: [MAYFIELD], withinMi: 10 });
  const lowest = pahTilt(0);
  const low = debrisOn(c, [lowest]);
  assert.ok(low);
  assert.equal(low.confidence, "seen");
  assert.equal(low.minCc.toFixed(2), "0.56");
  assert.equal(low.tiltsRead, 1);
  assert.deepEqual(debrisWords(low), [
    "the radar is seeing debris lofted by a likely tornado, about 1,500 feet up",
    "TDS, CC 0.56, debris at 1,500 feet"
  ]);

  const all = debrisOn(c, [lowest, pahTilt(1), pahTilt(2), pahTilt(3)]);
  assert.ok(all);
  assert.equal(all.tiltsRead, 4);
  assert.equal(all.tiltsShowing, 4);
  assert.equal(all.minCc.toFixed(2), "0.52", "the lowest correlation on any tilt");
  assert.ok(all.topFt > 6000 && all.topFt < 7500, `${all.topFt}`);
  assert.deepEqual(debrisWords(all), [
    "the radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet",
    "TDS, CC 0.52, debris to at least 6,500 feet"
  ]);
});

test("debris needs the radar to see lofted low-correlation targets in the rain, not just noise", () => {
  const vel = field(`PAH_N0U_${PAH_2}`);
  const [c] = findCouplets(vel, { near: [MAYFIELD], withinMi: 10 });
  const lowest = pahTilt(0);
  // All correlation high: nothing.
  const clean: RadialField = { ...lowest.cc!, values: lowest.cc!.values.map((v) => (Number.isFinite(v) ? 0.99 : v)) };
  assert.equal(debrisOn(c, [{ ...lowest, cc: clean }]), null);
  // No reflectivity at all behind the low correlation: it's not in the rain, so it isn't counted.
  const dry: RadialField = { ...lowest.reflectivity!, values: lowest.reflectivity!.values.map((v) => (Number.isFinite(v) ? 0 : v)) };
  assert.equal(debrisOn(c, [{ ...lowest, reflectivity: dry }]), null);
  // A weak couplet with the same debris is only possible.
  const weak: Couplet = { ...c, vrotKt: 30 };
  assert.equal(debrisOn(weak, [lowest])?.confidence, "possible");
});

test("measuring a scan: each storm's strongest couplet, debris on the tornado's, the higher tilts asked for once", async () => {
  const cells = cellsOf(`PAH_NST_${PAH_2}`);
  const { out, asked } = await measured(cells, pahTilt(0), [pahTilt(1), pahTilt(2), pahTilt(3)]);
  assert.equal(asked, 1, "only debris asks for the higher tilts, and only once");
  const w0 = out.get("W0");
  assert.ok(w0?.couplet && w0.debris);
  assert.equal(Math.round(w0.couplet.vrotKt), 107);
  assert.equal(w0.debris.tiltsRead, 4);
  for (const [id, m] of out) if (id !== "W0") assert.equal(m.debris, null, `${id} has no debris`);
  assert.equal(out.size, cells.length, "every storm measured, with or without a couplet");
});

test("Mayfield at 03:23: the tornado trailing 8 miles behind its storm's centre is still its storm's", async () => {
  const cells = cellsOf(`PAH_NST_${PAH_1}`);
  const { out } = await measured(cells, pahTilt(0, PAH_1));
  const w0 = out.get("W0");
  assert.ok(w0?.couplet && w0.debris);
  assert.equal(Math.round(w0.couplet.vrotKt), 73);
  assert.ok(w0.couplet.acrossMi < 1, "the tight couplet, not a broad one of the same strength");
  assert.equal(w0.debris.confidence, "seen");
  assert.equal(w0.debris.tiltsRead, 1, "the higher tilts couldn't be had: the lowest alone");
});

test("a storm merging in beside the tornado doesn't take its couplet from the storm that had it", async () => {
  const cells = cellsOf(`PAH_NST_${PAH_2}`);
  const first = await measureScan(cells, { lowest: pahTilt(0) });
  const centre = first.get("W0")!.couplet!.centre;
  // A storm feeding in, its centre right on the couplet: nearer than W0's.
  const feeder: StormCell = { ...cells[0], id: "Z9", position: { ...cells[0].position, coord: centre } };
  const fresh = await measureScan([...cells, feeder], { lowest: pahTilt(0) });
  assert.equal(Math.round(fresh.get("Z9")!.couplet!.vrotKt), 107, "with nothing before, the nearest storm has it");
  const kept = await measureScan([...cells, feeder], { lowest: pahTilt(0), before: first });
  assert.equal(Math.round(kept.get("W0")!.couplet!.vrotKt), 107);
  assert.notEqual(Math.round(kept.get("Z9")!.couplet?.vrotKt ?? 0), 107);
});

test("Rolling Fork: strong broad rotation without debris, then the tornado gate to gate with it", async () => {
  const before = await measured(cellsOf(`DGX_NST_${DGX_1}`), dgxLowest(DGX_1));
  const h4 = before.out.get("H4");
  assert.ok(h4?.couplet);
  assert.equal(Math.round(h4.couplet.vrotKt), 66);
  assert.equal(sizeWords(h4.couplet), "broad");
  assert.equal(h4.debris, null);
  assert.equal(before.asked, 0, "no debris, no higher tilts");
  assert.equal(coupletPlainWords(h4.couplet), "very strong, broad rotation, about 5,500 feet up");

  const during = await measured(cellsOf(`DGX_NST_${DGX_2}`), dgxLowest(DGX_2));
  const now = during.out.get("H4");
  assert.ok(now?.couplet && now.debris);
  assert.equal(Math.round(now.couplet.vrotKt), 85);
  assert.ok(gateToGate(now.couplet));
  assert.ok(haversineMiles(now.couplet.centre, ROLLING_FORK) < 5);
  assert.equal(coupletRadarWords(now.couplet), "inbound 95, outbound 74, Vrot 85 knots, gate to gate, at 5,500 feet");
  assert.equal(coupletPlainWords(now.couplet), "very strong, tight rotation, about 5,500 feet up");
  assert.equal(now.debris.minCc.toFixed(2), "0.70");
});

test("a couplet with no storm echo near it is no storm's: shear in clear air isn't a tornado", async () => {
  const cells = cellsOf(`PAH_NST_${PAH_2}`);
  const lowest = pahTilt(0);
  // The same scan, its reflectivity under 30 dBZ everywhere: the velocity alone.
  const refl = lowest.reflectivity!;
  const weak = refl.values.findIndex((v) => v >= 20 && v < 30);
  const clear: RadialField = { ...refl, levels: refl.levels.map((l) => (refl.values[l] >= 30 ? weak : l)) };
  const { out } = await measured(cells, { ...lowest, reflectivity: clear });
  assert.ok([...out.values()].every((m) => m.couplet === null));
  const { out: real } = await measured(cells, lowest);
  assert.equal(Math.round(real.get("W0")!.couplet!.vrotKt), 107, "in its storm's echo, kept");
});

test("no velocity, or no storms, measures nothing; a couplet far from every storm is no storm's", async () => {
  const lowest = pahTilt(0);
  assert.equal((await measureScan(cellsOf(`PAH_NST_${PAH_2}`), { lowest: { ...lowest, velocity: null } })).size, 0);
  assert.equal((await measureScan([], { lowest })).size, 0);
  const far = cellsOf(`PAH_NST_${PAH_2}`).map((c) => ({ ...c, position: { ...c.position, coord: { lat: c.position.coord.lat + 3, lon: c.position.coord.lon } } }));
  const out = await measureScan(far, { lowest });
  assert.ok([...out.values()].every((m) => m.couplet === null));
});

test("a failed ask for the higher tilts leaves the lowest tilt's debris", async () => {
  const out = await measureScan(cellsOf(`PAH_NST_${PAH_2}`), { lowest: pahTilt(0), higher: async () => { throw new Error("offline"); } });
  assert.equal(out.get("W0")?.debris?.tiltsRead, 1);
});

test("the words: strength bands, size, and how high debris goes", () => {
  assert.deepEqual([20, 29, 30, 44, 45, 59, 60, 107].map(vrotWords),
    ["weak", "weak", "moderate", "moderate", "strong", "strong", "very strong", "very strong"]);
  assert.deepEqual([0.5, 1, 1.5, 2, 2.1].map((acrossMi) => sizeWords({ acrossMi })), ["tight", "tight", "", "", "broad"]);
  const d: Debris = { confidence: "possible", minCc: 0.784, boxes: 4, topFt: 10_405, tiltsRead: 3, tiltsShowing: 2 };
  assert.deepEqual(debrisWords(d), [
    "the radar may be seeing debris lofted by a tornado, up to about 10,000 feet",
    "possible TDS, CC 0.78, debris to 10,000 feet"
  ]);
});

// The events, on the Mayfield storm's real history with its measures edited.

async function mayfieldW0(): Promise<{ storm: TrackedStorm; m1: Measured; m2: Measured }> {
  const scanOf = (stamp: string, m: Map<string, Measured>): Level3Scan => {
    const products: Level3Scan["products"] = {};
    for (const name of LEVEL3_PRODUCTS) products[name] = readLevel3(bytes(`PAH_${name}_${stamp}`))!;
    return { site: "KPAH", scanTime: products.NST!.scanTime, products, measured: m };
  };
  const one = (await measured(cellsOf(`PAH_NST_${PAH_1}`), pahTilt(0, PAH_1))).out;
  const two = (await measured(cellsOf(`PAH_NST_${PAH_2}`), pahTilt(0), [pahTilt(1), pahTilt(2), pahTilt(3)])).out;
  const tracker = new StormTracker("KPAH");
  tracker.update(scanOf(PAH_1, one));
  tracker.update(scanOf(PAH_2, two));
  const storm = tracker.storms.find((s) => s.id === "W0")!;
  assert.ok(storm.history.every((s) => s.measured));
  return { storm, m1: one.get("W0")!, m2: two.get("W0")! };
}

const later = (s: StormSnapshot, minutes: number, measured?: Measured): StormSnapshot =>
  ({ ...s, scanTime: new Date(s.scanTime.getTime() + minutes * 60_000), ...(measured === undefined ? {} : { measured }) });
const withHistory = (storm: TrackedStorm, history: StormSnapshot[]) => ({ ...storm, history });
const kinds = (events: StormEvent[]) => events.map((e) => e.kind).filter((k) => k === "debris" || k === "debris-ended" || k === "rotation-measured");
const noDebris = (m: Measured): Measured => ({ ...m, debris: null });

test("debris is told once when it shows, again only when possible becomes seen", async () => {
  const { storm, m1, m2 } = await mayfieldW0();
  const [s1, s2] = storm.history;
  const first = stormEvents(withHistory(storm, [s1]));
  const debris = first.find((e) => e.kind === "debris");
  assert.ok(debris?.kind === "debris");
  assert.equal(debris.tier, 1);
  assert.equal(eventText(debris, "plain"), "the radar is seeing debris lofted by a likely tornado, about 1,500 feet up");
  assert.equal(eventText(debris, "radar"), "TDS, CC 0.41, debris at 1,500 feet");
  assert.deepEqual(kinds(stormEvents(storm)), [], "still there the next scan: not told again");

  const possible: Measured = { ...m1, debris: { ...m1.debris!, confidence: "possible" } };
  const upgraded = stormEvents(withHistory(storm, [{ ...s1, measured: possible }, s2]));
  assert.equal(upgraded.find((e) => e.kind === "debris")?.tier, 1, "possible, then seen: told");
  const possibleNow = stormEvents(withHistory(storm, [{ ...s1, measured: noDebris(m1) }, { ...s2, measured: { ...m2, debris: { ...m2.debris!, confidence: "possible" } } }]));
  assert.equal(possibleNow.find((e) => e.kind === "debris")?.tier, 2, "possible alone is tier 2");
});

test("debris gone is told after two measured scans without it; one dropped scan, it isn't", async () => {
  const { storm, m2 } = await mayfieldW0();
  const [s1, s2] = storm.history;
  const s3 = later(s2, 6, noDebris(m2));
  assert.deepEqual(kinds(stormEvents(withHistory(storm, [s1, s2, s3]))), [], "one scan without: held");
  const s4 = later(s2, 12, noDebris(m2));
  const ended = stormEvents(withHistory(storm, [s1, s2, s3, s4])).find((e) => e.kind === "debris-ended");
  assert.ok(ended);
  assert.equal(eventText(ended, "plain"), "the radar no longer sees debris, though a tornado can go on without it");
  // Back after a dropped scan: held, so not told as new.
  const back = later(s2, 12, m2);
  assert.deepEqual(kinds(stormEvents(withHistory(storm, [s1, s2, s3, back]))), []);
  // A scan that wasn't measured says nothing either way.
  const unmeasured: StormSnapshot = { ...later(s2, 6), measured: undefined };
  assert.deepEqual(kinds(stormEvents(withHistory(storm, [s1, s2, unmeasured]))), []);
});

test("measured rotation is told when tight rotation first reaches strong, and very strong", async () => {
  const { storm, m2 } = await mayfieldW0();
  const [, s2] = storm.history;
  const c = m2.couplet!;
  const at = (kt: number, acrossMi = c.acrossMi): Measured => ({ couplet: { ...c, vrotKt: kt, acrossMi }, debris: null });
  const base = { ...s2, mesocyclones: [], vortices: [] };
  const run = (...m: Measured[]) => stormEvents(withHistory(storm, m.map((x, i) => later(base, i * 5, x))));

  const strong = run(at(30), at(50)).find((e) => e.kind === "rotation-measured");
  assert.ok(strong?.kind === "rotation-measured");
  assert.equal(eventText(strong, "plain"), "rotation measured strong, about 1,500 feet up");
  assert.equal(eventText(strong, "radar"), "inbound 117, outbound 97, Vrot 50 knots, 1.2 miles across, at 1,500 feet");
  assert.deepEqual(kinds(run(at(30), at(50), at(55))), [], "still strong: not again");
  assert.deepEqual(kinds(run(at(30), at(50), at(65))), ["rotation-measured"], "very strong: told");
  assert.deepEqual(kinds(run(at(50), at(44), at(50))), [], "dipping under and back within the window: once");
  assert.deepEqual(kinds(run(at(30), at(70, 1.8))), [], "too broad to tell");

  // The app's own storms have no radar mesocyclones to tell broad rotation: it's told, then again as it tightens.
  const own = (...m: Measured[]) => stormEvents(withHistory(storm, m.map((x, i) => ({ ...later(base, i * 5, x), own: true }))));
  const broad = own(at(30), at(70, 2.2)).find((e) => e.kind === "rotation-measured");
  assert.ok(broad?.kind === "rotation-measured");
  assert.equal(eventText(broad, "plain"), "rotation measured very strong, broad, about 1,500 feet up");
  assert.deepEqual(kinds(own(at(30), at(70, 2.2), at(65, 2.1))), [], "still broad and very strong: not again");
  assert.deepEqual(kinds(own(at(30), at(70, 2.2), at(65, 0.6))), ["rotation-measured"], "tightened: told");
  assert.deepEqual(kinds(own(at(30), at(65, 0.6), at(70, 2.2))), [], "broadening isn't news");
});

test("rotation miles from its storm's centre is placed on its own", async () => {
  const { storm, m2 } = await mayfieldW0();
  const s = storm.history[1];
  const home = [{ name: "Mayfield", coord: MAYFIELD, timeZone: "America/Chicago" }];
  const near = { ...s, measured: { ...m2, couplet: { ...m2.couplet!, centre: s.cell.position.coord } } };
  assert.equal(rotationWhere(near, home), "", "at the centre: the storm's place says it");
  const west = { lat: MAYFIELD.lat, lon: MAYFIELD.lon - 0.09 };
  const apart = { ...s, measured: { ...m2, couplet: { ...m2.couplet!, centre: west } } };
  assert.equal(rotationWhere(apart, home), "The strongest rotation is 5 miles west of Mayfield, away from the storm's centre.");
  assert.equal(rotationWhere({ ...apart, measured: { ...m2, couplet: { ...m2.couplet!, centre: MAYFIELD } } }, home), "The strongest rotation is over Mayfield, away from the storm's centre.");
  assert.equal(rotationWhere({ ...s, measured: undefined }, home), "");
});

test("plain words join the measured rotation to the radar's own, and leave the height to the debris", async () => {
  const { storm, m2 } = await mayfieldW0();
  const tight: Measured = { ...m2, couplet: { ...m2.couplet!, acrossMi: 0.6 } };
  const s = withHistory(storm, [{ ...storm.history[1], measured: tight }]);
  const base = { storm: "W0", site: "KPAH", scanTime: s.history[0].scanTime };
  const measured = { ...base, kind: "rotation-measured", tier: 2, couplet: tight.couplet! } as StormEvent;
  const stronger = { ...base, kind: "rotation-strengthened", tier: 2, fromRank: 12, toRank: 15 } as StormEvent;
  const debris = { ...base, kind: "debris", tier: 1, debris: tight.debris!, couplet: tight.couplet! } as StormEvent;
  const say = (events: StormEvent[], wording: "plain" | "radar" | "both") =>
    announce(s, events, { radarName: "Paducah", places: [{ name: "home", coord: MAYFIELD, timeZone: "America/Chicago" }], wording, now: s.history[0].scanTime })!.text.split(". Storm")[0].split(". Cell")[0];

  assert.equal(say([measured], "plain"), "Rotation measured very strong, tight, about 1,500 feet up");
  assert.equal(say([stronger, measured], "plain"), "Rotation getting stronger, now very strong, and measured tight, about 1,500 feet up");
  assert.equal(say([debris, stronger, measured], "plain"),
    "The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet; rotation getting stronger, now very strong, and measured tight");
  assert.equal(say([debris, measured], "plain"),
    "The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet; rotation measured very strong, tight");
  assert.equal(say([debris, stronger, measured], "radar"),
    "TDS, CC 0.52, debris to at least 6,500 feet; meso strength rank up from 12 to 15; inbound 117, outbound 97, Vrot 107 knots, 0.6 miles across, at 1,500 feet");
  assert.match(say([stronger, measured], "both"), /^Rotation getting stronger, now very strong, and measured tight, about 1,500 feet up \(meso strength rank up from 12 to 15; inbound 117, outbound 97, Vrot 107 knots, /);
});
