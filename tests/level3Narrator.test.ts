/**
 * What the narrator says after each scan and what it holds back, from the
 * real Paducah scans during the Mayfield tornado and a second radar's copy
 * of the Mayfield storm.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { StormTracker, type StormUpdate, type TrackedStorm } from "../src/radar/level3/storms";
import { RadarNarrator, summarize, type NarrationContext } from "../src/radar/level3/narrator";
import type { NarrationPlace } from "../src/radar/level3/narrate";
import { destinationPoint } from "../src/core/radar/TileMath";

function scan(stamp: string): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: products.NST!.scanTime, products };
}

const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const FIRST = new StormTracker("KPAH").update(scan("03_23_49"));
const scanTime = FIRST.active[0].history[0].scanTime;

const ctx = (update: StormUpdate, minutesOn = 2, more: TrackedStorm[] = [], radarName = "Paducah"): NarrationContext => ({
  radarName,
  places: [MAYFIELD],
  wording: "radar",
  now: new Date(scanTime.getTime() + minutesOn * 60_000),
  allStorms: [...FIRST.active, ...more]
});
const ids = (n: { announcements: Array<{ storm: TrackedStorm }> }) => n.announcements.map((a) => a.storm.id);
const kinds = (n: { announcements: Array<{ events: Array<{ kind: string }> }> }) =>
  n.announcements.flatMap((a) => a.events.map((e) => e.kind));

/** W0 as another radar would see it: farther off, and `offsetMi` away to the east. */
function onAnotherRadar(rangeNm: number, offsetMi: number): TrackedStorm {
  const w0 = FIRST.active.find((s) => s.id === "W0")!;
  return {
    ...w0,
    site: "KHPX",
    id: "K3",
    key: "KHPX K3 copy",
    history: w0.history.map((h) => ({
      ...h,
      cell: { ...h.cell, position: { ...h.cell.position, rangeNm, coord: destinationPoint(h.cell.position.coord, 90, offsetMi) } }
    }))
  };
}

test("a radar's first scan is summed up, and only its urgent storms are said one by one", () => {
  const n = new RadarNarrator().scan("KPAH", FIRST, ctx(FIRST));
  assert.equal(n.summary, "Paducah radar, 9:23 PM scan: 34 cells, 4 mesocyclones, 2 TVSs, 4 with max expected hail 1 inch or more.");
  assert.equal(n.announcements[0].storm.id, "W0", "the tornado signature first");
  assert.equal(n.announcements[0].tier, 1);
  for (const a of n.announcements) assert.ok(a.tier <= 2, `${a.storm.id} is tier ${a.tier}`);
  assert.ok(!kinds(n).includes("new-storm"), "every storm is new on a first scan; none is called new");
});

test("routine news isn't repeated within the cooldown; urgent news always is", () => {
  const narrator = new RadarNarrator();
  narrator.scan("KPAH", FIRST, ctx(FIRST));
  const second = narrator.scan("KPAH", FIRST, ctx(FIRST, 4));
  assert.equal(second.summary, null);
  assert.ok(second.announcements.some((a) => a.tier === 3), "tier 3 said once the first scan is past");
  assert.ok(ids(second).includes("W0"));

  const third = narrator.scan("KPAH", FIRST, ctx(FIRST, 6));
  assert.ok(third.announcements.every((a) => a.tier <= 2), "tier 3 not said again");
  assert.ok(ids(third).includes("W0"), "the tornado signature still is");

  const later = narrator.scan("KPAH", FIRST, ctx(FIRST, 4 + 16));
  assert.ok(later.announcements.some((a) => a.tier === 3), "said again once the cooldown is past");
});

test("the least urgent news is said only when asked for", () => {
  const narrator = new RadarNarrator({ maxTier: 4 });
  narrator.scan("KPAH", FIRST, ctx(FIRST));
  assert.ok(kinds(narrator.scan("KPAH", FIRST, ctx(FIRST, 4))).includes("new-storm"));
  const quiet = new RadarNarrator({ maxTier: 1 });
  quiet.scan("KPAH", FIRST, ctx(FIRST));
  assert.deepEqual(ids(quiet.scan("KPAH", FIRST, ctx(FIRST, 4))), ["W0"]);
  // A setting changed since the narrator was made wins.
  const changed = new RadarNarrator({ maxTier: 4 });
  changed.scan("KPAH", FIRST, ctx(FIRST));
  assert.deepEqual(ids(changed.scan("KPAH", FIRST, { ...ctx(FIRST, 4), maxTier: 1 })), ["W0"]);
});

test("a storm on two radars is said from the nearer; the farther says only a tornado signature, once", () => {
  const copy = onAnotherRadar(60, 1);
  const hpx: StormUpdate = { active: [copy], ended: [] };
  const narrator = new RadarNarrator();

  // The farther radar's scan lands first: it says the tornado signature (rotation
  // near the ground alongside a TVS is part of it) and nothing else.
  const fromHpx = narrator.scan("KHPX", hpx, ctx(hpx, 2, [copy], "Fort Campbell"));
  assert.deepEqual(ids(fromHpx), ["K3"]);
  assert.deepEqual(kinds(fromHpx), ["tvs-appeared", "rotation-near-ground"]);

  // The nearer radar says the rest, and not the TVS again.
  const fromPah = narrator.scan("KPAH", FIRST, ctx(FIRST, 3, [copy]));
  const w0 = fromPah.announcements.find((a) => a.storm.id === "W0");
  assert.ok(w0);
  assert.ok(!w0.events.some((e) => e.kind === "tvs-appeared" || e.kind === "rotation-near-ground"));
  assert.ok(w0.events.some((e) => e.kind === "rotation-appeared"));

  // Far enough apart to be two storms, each radar speaks for its own.
  const apart = onAnotherRadar(60, 10);
  const alone = new RadarNarrator().scan("KHPX", { active: [apart], ended: [] }, ctx(FIRST, 2, [apart], "Fort Campbell"));
  assert.ok(kinds(alone).includes("rotation-appeared"));
});

test("a radar forgotten and watched again is summed up again", () => {
  const narrator = new RadarNarrator();
  narrator.scan("KPAH", FIRST, ctx(FIRST));
  narrator.forget("kpah");
  assert.notEqual(narrator.scan("KPAH", FIRST, ctx(FIRST, 4)).summary, null);
});

test("the summary in plain words and in both, and with no storms", () => {
  const c = { radarName: "Paducah", places: [MAYFIELD] };
  assert.equal(
    summarize(FIRST.active, { ...c, wording: "plain" }),
    "Paducah radar, 9:23 PM scan: 34 storms; 3 rotating; 1 with very tight rotation that could be a tornado; 4 with hail an inch or larger."
  );
  assert.match(summarize(FIRST.active, { ...c, wording: "both" }), /an inch or larger \(34 cells, 4 mesocyclones, 2 TVSs, /);
  assert.equal(summarize([], { ...c, wording: "plain" }), "Paducah radar: no storms.");
});
