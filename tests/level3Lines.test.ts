/**
 * Lines of storms and their bows (lines.ts), on the Iowa derecho of 10
 * August 2020 from the Davenport radar at 17:30 and 17:37 UTC, as it bowed
 * through Cedar Rapids; and the measure, events and words over them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { readRadial, type RadialField } from "../src/radar/level3/radial";
import { stormCells, type StormCell } from "../src/radar/level3/detections";
import { findLines, lineAdvance, REAR_STRONG_KT } from "../src/radar/level3/lines";
import { measureScan, type Measured } from "../src/radar/level3/measure";
import { StormTracker, type StormSnapshot, type TrackedStorm } from "../src/radar/level3/storms";
import { stormEvents, type StormEvent } from "../src/radar/level3/stormEvents";
import { announce, eventText, lineWords } from "../src/radar/level3/narrate";
import { summarize } from "../src/radar/level3/narrator";
import { meanMotion } from "../src/radar/level3/pictures";
import { destinationPoint, haversineMiles } from "../src/core/radar/TileMath";

const DIR = "tests/fixtures/level3";
const bytes = (name: string) => new Uint8Array(readFileSync(`${DIR}/${name}`));
const field = (name: string): RadialField => {
  const f = readRadial(bytes(name));
  assert.ok(f, name);
  return f;
};
const cellsOf = (name: string): StormCell[] => stormCells(readLevel3(bytes(name))!);

const DVN_1 = "2020_08_10_17_30_32";
const DVN_2 = "2020_08_10_17_37_14";
const CEDAR_RAPIDS = { lat: 41.977, lon: -91.666 };
const IOWA_CITY = { lat: 41.661, lon: -91.53 };
const motionOf = (cells: StormCell[]) => meanMotion(cells.flatMap((c) => (c.motion ? [{ towardDeg: c.motion.towardDeg, kt: c.motion.speedKt }] : [])));
const lowest = (stamp: string) => ({ reflectivity: field(`DVN_N0Q_${stamp}`), velocity: field(`DVN_N0U_${stamp}`), cc: null });

test("the derecho: one line of storms, bowing out near Cedar Rapids with over 100 knots behind it", () => {
  const cells = cellsOf(`DVN_NST_${DVN_1}`);
  const lines = findLines(field(`DVN_N0Q_${DVN_1}`), motionOf(cells), field(`DVN_N0U_${DVN_1}`));
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.ok(line.line && line.lengthMi > 150 && line.lengthMi < 200, `${line.lengthMi}`);
  assert.equal(line.bows.length, 2);
  const [first, second] = line.bows;
  assert.ok(first.rear.kt > 100, "the strongest first");
  assert.ok(haversineMiles(first.apex, CEDAR_RAPIDS) < 15, "just south-west of Cedar Rapids");
  assert.ok(first.aheadMi > 5 && first.aheadMi < 12);
  assert.ok(haversineMiles(second.apex, IOWA_CITY) < 35 && second.rear.kt >= REAR_STRONG_KT);
  assert.ok(line.near(line.middle));
});

test("a bulge without strong wind behind it isn't a bow, and without motion or velocity there are none", () => {
  const cells = cellsOf(`DVN_NST_${DVN_1}`);
  const q = field(`DVN_N0Q_${DVN_1}`);
  assert.deepEqual(findLines(q, motionOf(cells), null).map((l) => [l.line, l.bows.length]), [[true, 0]], "the line still");
  assert.deepEqual(findLines(q, null, field(`DVN_N0U_${DVN_1}`)).map((l) => l.bows.length), [0], "no leading edge without motion");
});

test("Mayfield's storm isn't on the line of storms behind it", async () => {
  const stamp = "2021_12_11_03_29_39";
  const cells = cellsOf(`PAH_NST_${stamp}`);
  const out = await measureScan(cells, { lowest: { reflectivity: field(`PAH_N0Q_${stamp}`), velocity: field(`PAH_N0U_${stamp}`), cc: field(`PAH_N0C_${stamp}`) } });
  assert.equal(out.get("W0")?.line, undefined);
  assert.ok([...out.values()].some((m) => m.line?.lengthMi), "the line behind it is found");
  assert.ok([...out.values()].every((m) => !m.line?.bow));
});

async function derecho() {
  const c1 = cellsOf(`DVN_NST_${DVN_1}`);
  const c2 = cellsOf(`DVN_NST_${DVN_2}`);
  const m1 = await measureScan(c1, { lowest: lowest(DVN_1) });
  const m2 = await measureScan(c2, { lowest: lowest(DVN_2), before: m1 });
  return { m1, m2 };
}

test("measuring the line: its storms, one middle, its scans counted, and the bow kept by the storm leading it", async () => {
  const { m1, m2 } = await derecho();
  const on = (m: Map<string, Measured>) => [...m].filter(([, x]) => x.line?.lengthMi != null);
  assert.ok(on(m1).length > 10);
  assert.deepEqual(on(m1).filter(([, x]) => x.line!.middle).map(([id]) => id), ["A9"]);
  assert.ok(on(m1).every(([, x]) => x.line!.scans === 1 && !x.line!.advance), "nothing before it");
  assert.deepEqual(on(m2).filter(([, x]) => x.line!.middle).map(([id]) => id), ["Z9"], "the middle passes along");
  assert.ok(on(m2).every(([, x]) => x.line!.scans === 2), "the same line");

  // Its edge moved about 50 miles an hour east-southeast, as the derecho did; its storms' own motion said 20.
  const line = m2.get("Z9")!.line!;
  assert.ok(line.axisDeg! > 20 && line.axisDeg! < 40, `${line.axisDeg}`);
  assert.ok(line.advance && line.advance.kt > 38 && line.advance.kt < 50, JSON.stringify(line.advance));
  assert.ok(line.advance.towardDeg > 110 && line.advance.towardDeg < 130);

  const bows = (m: Map<string, Measured>) => [...m].filter(([, x]) => x.line?.bow).map(([id, x]) => [id, Math.round(x.line!.bow!.rear.kt)]);
  assert.deepEqual(bows(m1), [["L9", 112], ["F9", 53]]);
  // The apex is further from L9's centre now, but within reach of the storm that had it.
  assert.deepEqual(bows(m2), [["L9", 108]]);
});

/** The tracker over both scans, with only the products the fixture has. */
async function tracked(): Promise<{ tracker: StormTracker; m1: Map<string, Measured>; m2: Map<string, Measured> }> {
  const { m1, m2 } = await derecho();
  const tracker = new StormTracker("KDVN");
  for (const [stamp, measured] of [[DVN_1, m1], [DVN_2, m2]] as const) {
    const NST = readLevel3(bytes(`DVN_NST_${stamp}`))!;
    tracker.update({ site: "KDVN", scanTime: NST.scanTime, products: { NST }, measured });
  }
  return { tracker, m1, m2 };
}

const shapeEvents = (events: StormEvent[]) => events.filter((e) => e.kind === "line" || e.kind === "bow");
const at = (storm: TrackedStorm, n: number) => ({ ...storm, history: storm.history.slice(0, n) });

test("the line is told once, on its second scan, by its middle storm; the bow once, by the storm leading it", async () => {
  const { tracker } = await tracked();
  const byId = (id: string) => tracker.storms.find((s) => s.id === id)!;

  assert.deepEqual(shapeEvents(stormEvents(at(byId("A9"), 1))).filter((e) => e.kind === "line"), [], "its first scan: not yet");
  const [line] = shapeEvents(stormEvents(byId("Z9")));
  assert.ok(line?.kind === "line");
  assert.equal(line.tier, 3);
  assert.equal(eventText(line, "plain"), "part of a line of storms about 170 miles long, running northeast to southwest, moving east-southeast at 50 miles an hour");
  assert.equal(eventText(line, "radar"), "line of 40 dBZ echo, 170 miles long, oriented northeast to southwest, motion toward 120 degrees at 44 knots");

  const [bow] = shapeEvents(stormEvents(at(byId("L9"), 1)));
  assert.ok(bow?.kind === "bow");
  assert.equal(bow.tier, 2);
  assert.equal(
    eventText(bow, "plain"),
    "the leading edge of a bow in the line of storms, 8 miles ahead of the line on either side, with winds of at least 130 miles an hour behind it, about 5,500 feet up"
  );
  assert.equal(eventText(bow, "radar"), "bow echo, apex 8 miles ahead, rear inflow 112 knots at 5,500 feet");
  assert.deepEqual(shapeEvents(stormEvents(byId("L9"))), [], "still bowing: not again");
});

test("a bow is held through one measured scan without it, as the echo's edge wavers", async () => {
  const { tracker, m1 } = await tracked();
  const storm = tracker.storms.find((s) => s.id === "L9")!;
  const s1 = storm.history[0];
  const later = (minutes: number, measured: Measured): StormSnapshot => ({ ...s1, scanTime: new Date(s1.scanTime.getTime() + minutes * 60_000), measured });
  const bowed = m1.get("L9")!;
  const flat: Measured = { ...bowed, line: { ...bowed.line!, bow: null } };
  const run = (...m: Measured[]) => shapeEvents(stormEvents({ ...storm, history: m.map((x, i) => later(i * 5, x)) })).map((e) => e.kind);
  assert.deepEqual(run(bowed, flat, bowed), [], "one scan without: held");
  assert.deepEqual(run(bowed, flat, flat, bowed), ["bow"], "two without, then back: told");
  const lone: Measured = { ...bowed, line: { ...bowed.line!, lengthMi: null } };
  const [e] = shapeEvents(stormEvents({ ...storm, history: [later(0, lone)] }));
  assert.ok(e?.kind === "bow");
  assert.match(eventText(e, "plain"), /^bowing out 8 miles ahead of its sides, with winds /, "a lone bow echo");
});

test("the first scan's summary counts the line and its bows", async () => {
  const { tracker } = await tracked();
  const first = tracker.storms.filter((s) => s.history[0].scanTime.getTime() === tracker.storms.find((x) => x.id === "A9")!.history[0].scanTime.getTime()).map((s) => at(s, 1));
  const ctx = { radarName: "Davenport", places: [{ name: "Cedar Rapids", coord: CEDAR_RAPIDS, timeZone: "America/Chicago" }] };
  assert.match(summarize(first, { ...ctx, wording: "plain" }), /; a line of storms about 180 miles long; 2 bow echoes with strong winds behind them\.$/);
  assert.match(summarize(first, { ...ctx, wording: "radar" }), /, 1 line of 40 dBZ echo, longest 180 miles, 2 bow echoes\.$/);
});

test("a line's motion is its edge's move across it, and its words leave out what isn't known", () => {
  const from = { lat: 42, lon: -92 };
  // 5 miles east in 6 minutes, across a line running north to south: 50 miles an hour.
  const east = lineAdvance(from, destinationPoint(from, 90, 5), 6, 0)!;
  assert.equal(Math.round(east.towardDeg), 90);
  assert.equal(Math.round(east.kt * 1.150779), 50);
  // The same move along a line running east to west is the line growing, not moving.
  assert.ok(lineAdvance(from, destinationPoint(from, 90, 5), 6, 90)!.kt < 0.1);
  assert.equal(Math.round(lineAdvance(from, destinationPoint(from, 225, 3), 6, 135)!.towardDeg), 225, "backward across the axis too");
  assert.equal(lineAdvance(from, destinationPoint(from, 90, 5), 30, 0), null, "scans too far apart");
  assert.equal(lineAdvance(from, destinationPoint(from, 90, 20), 6, 0), null, "too far to be the same edge");

  assert.deepEqual(lineWords(120), ["part of a line of storms about 120 miles long", "line of 40 dBZ echo, 120 miles long"]);
  assert.deepEqual(lineWords(120, 170, null), [
    "part of a line of storms about 120 miles long, running north to south",
    "line of 40 dBZ echo, 120 miles long, oriented north to south"
  ]);
  assert.deepEqual(lineWords(120, 100, { towardDeg: 10, kt: 2 }), [
    "part of a line of storms about 120 miles long, running east to west",
    "line of 40 dBZ echo, 120 miles long, oriented east to west"
  ], "under 5 miles an hour isn't said");
  assert.equal(lineWords(120, 130, { towardDeg: 45, kt: 30 })[0], "part of a line of storms about 120 miles long, running northwest to southeast, moving northeast at 35 miles an hour");
});

test("rotation on a storm in a line says so with its name, and not when the line is the news", async () => {
  const { tracker } = await tracked();
  const storm = tracker.storms.find((s) => s.id === "L9")!;
  const last = storm.history[storm.history.length - 1];
  assert.ok(last.measured?.line?.lengthMi != null, "L9 is on the line");
  const base = { stormKey: storm.key, stormId: storm.id, site: "KDVN", scanTime: last.scanTime };
  const rotation: StormEvent = { ...base, kind: "rotation-appeared", tier: 2, rank: 3, lowTopped: false, baseKft: 4, baseBelow: false };
  const strengthened: StormEvent = { ...base, kind: "rotation-strengthened", tier: 2, fromRank: 3, toRank: 5 };
  const hail: StormEvent = { ...base, kind: "hail-size", tier: 2, step: 2, maxSizeIn: 2 };
  const opts = { radarName: "Davenport", places: [{ name: "Cedar Rapids", coord: CEDAR_RAPIDS, timeZone: "America/Chicago" }], now: last.scanTime };
  const said = (events: StormEvent[], wording: "plain" | "radar" | "both") => announce(storm, events, { ...opts, wording })!.text;
  assert.match(said([rotation], "plain"), /\. Storm L9, on a line of storms, Davenport radar, /);
  assert.match(said([rotation], "radar"), /\. Cell L9, line-embedded, Davenport radar, /);
  assert.match(said([rotation], "both"), /\. Cell L9, on a line of storms \(line-embedded\), Davenport radar, /);
  assert.equal(said([rotation, strengthened], "plain").split("line of storms").length, 2, "once");
  assert.doesNotMatch(said([hail], "plain"), /line of storms/, "hail isn't rotation");
  const bow = shapeEvents(stormEvents(at(storm, 1)))[0];
  assert.doesNotMatch(said([rotation, bow], "plain"), /on a line of storms/, "the bow says the line");
  const lone = { ...storm, history: [...storm.history.slice(0, -1), { ...last, measured: { ...last.measured!, line: undefined } }] };
  assert.doesNotMatch(announce(lone, [rotation], { ...opts, wording: "plain" })!.text, /line/, "off the line");
});
