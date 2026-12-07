/**
 * What the radar narration says, read back from the real Paducah scan during
 * the Mayfield tornado and from one event of each kind. The assertions are
 * on the words: what must be said, and what must never be.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { StormTracker, type TrackedStorm } from "../src/radar/level3/storms";
import { stormEvents, type StormEvent } from "../src/radar/level3/stormEvents";
import { announce, eventText, fitSentences, hailName, rankWords, type NarrationPlace } from "../src/radar/level3/narrate";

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
const PRINCETON: NarrationPlace = { name: "Princeton", coord: { lat: 37.109, lon: -87.882 }, timeZone: "America/Chicago" };

const storms = new StormTracker("KPAH").update(scan("03_23_49")).active;
const storm = (id: string): TrackedStorm => {
  const s = storms.find((x) => x.id === id);
  assert.ok(s, id);
  return s;
};
const twoMinutesOn = (s: TrackedStorm) => new Date(s.history[0].scanTime.getTime() + 120_000);
const say = (s: TrackedStorm, wording: "plain" | "radar" | "both", places = [MAYFIELD, PRINCETON]) =>
  announce(s, stormEvents(s), { radarName: "Paducah", places, wording, now: twoMinutesOn(s) });

test("the Mayfield storm in plain words: the tornado signature first, rotation said once", () => {
  const a = say(storm("W0"), "plain");
  assert.ok(a);
  assert.equal(a.tier, 1);
  assert.equal(a.title, "Possible tornado, 5 miles north-northeast of you");
  assert.equal(
    a.text,
    "Possible tornado, very tight rotation; " +
      "very strong rotation has formed, reaching down below 2,000 feet; hail up to 2 inches, hen egg size; " +
      "a new storm. Storm W0, Paducah radar, 9:23 PM scan. " +
      "It is 5 miles north-northeast of you, moving east-northeast at 58 miles an hour, away from you."
  );
  assert.ok(a.near, "5 miles from home");
  assert.ok(a.body.length <= 200);
  assert.match(a.body, /^Possible tornado, very tight rotation; .*Paducah radar, 9:23 PM scan\.$/, "cut at a sentence");
  assert.doesNotMatch(a.text, /near the ground/, "the base is already said");
  assert.doesNotMatch(a.text, /TVS|meso|knots|VIL/, "no radar terms in plain words");
  assert.doesNotMatch(a.text, /lowest beam/, "18 nautical miles out, the beam is low");
});

test("the Mayfield storm in radar terms, and in both", () => {
  const radar = say(storm("W0"), "radar");
  assert.equal(
    radar?.text,
    "TVS, delta-V 166 knots; " +
      "mesocyclone, strength rank 12, base below 2,000 feet; max expected hail 2 inches; new cell. " +
      "Cell W0, Paducah radar, 9:23 PM scan. It is 5 miles north-northeast of you, moving east-northeast at 58 miles an hour, away from you."
  );
  const both = say(storm("W0"), "both");
  assert.match(both!.text, /^Possible tornado, very tight rotation \(TVS, delta-V 166 knots\); /);
  assert.equal(both!.title, "Possible tornado, 5 miles north-northeast of you", "titles stay plain and short");
  assert.equal(radar!.title, both!.title);
});

test("a far storm is placed from the nearest place, says when it passes, and how high the radar sees", () => {
  const a = say(storm("H5"), "plain");
  assert.equal(a?.tier, 2);
  assert.match(a!.text, /^Strong rotation has formed, reaching down below 14,000 feet; hail up to 1 inch, quarter size; a new storm\. Storm H5, Paducah radar, 9:23 PM scan\. /);
  assert.equal(a!.title, "Strong rotation has formed, 114 miles southwest of you");
  assert.equal(a!.near, false, "passing 16 miles from home, but two hours off");
  assert.match(a!.text, / It is 114 miles southwest of you, moving east-northeast at 55 miles an hour, passing about 16 miles south-southeast of you around 11:27 PM\. /);
  assert.match(a!.text, /The radar's lowest beam is about 13,000 feet up here, so it can't see lower than that\.$/);
});

test("a favorite nearer the storm is named, not 'you'", () => {
  const a = say(storm("W0"), "plain", [{ ...MAYFIELD, coord: { lat: 38.6, lon: -90.2 } }, { ...PRINCETON, coord: { lat: 36.85, lon: -88.6 } }]);
  assert.match(a!.text, / of Princeton/);
  assert.doesNotMatch(a!.text, / of you/);
});

test("a new storm with no motion yet says so", () => {
  const a = say(storm("O9"), "radar");
  assert.equal(a?.tier, 4);
  assert.match(a!.text, /^New cell\. Cell O9, Paducah radar, 9:23 PM scan\. It is 163 miles west-northwest of you; its motion isn't known yet\.$/);
  assert.equal(a!.near, false, "far off, and not known to be heading anywhere");
});

test("no events, no announcement", () => {
  const s = storm("W0");
  assert.equal(announce(s, [], { radarName: "Paducah", places: [MAYFIELD], wording: "plain", now: twoMinutesOn(s) }), null);
});

const base = { stormKey: "k", stormId: "W0", site: "KPAH", scanTime: new Date(0) };
const EVERY: Array<[StormEvent, string, string]> = [
  [{ ...base, kind: "tvs-appeared", tier: 1, maxDeltaKt: null }, "possible tornado, very tight rotation", "TVS"],
  [{ ...base, kind: "etvs-appeared", tier: 2, maxDeltaKt: 64 }, "very tight rotation up in the storm, not yet near the ground", "elevated TVS, delta-V 64 knots"],
  [{ ...base, kind: "rotation-appeared", tier: 3, rank: 3, lowTopped: true, baseKft: 8, baseBelow: false },
    "weak, shallow rotation has formed, its base at 8,000 feet", "mesocyclone, strength rank 3 low-topped, base at 8,000 feet"],
  [{ ...base, kind: "rotation-strengthened", tier: 2, fromRank: 6, toRank: 9 }, "rotation getting stronger, now strong", "meso strength rank up from 6 to 9"],
  [{ ...base, kind: "rotation-near-ground", tier: 2, baseKft: 2.5, baseBelow: false }, "the rotation is near the ground, at 2,500 feet", "meso base at 2,500 feet"],
  [{ ...base, kind: "hail-size", tier: 2, step: 2.75, maxSizeIn: 3.25 }, "hail up to 3.25 inches, teacup size", "max expected hail 3.25 inches"],
  [{ ...base, kind: "rapid-growth", tier: 3, vilFrom: 35, vilTo: 55, topFrom: 30, topTo: 41.5, minutes: 10 },
    "growing fast, taller and heavier than 10 minutes ago", "VIL 35 to 55, tops 30,000 feet to 41,500 feet, in 10 minutes"],
  [{ ...base, kind: "turned", tier: 3, fromTowardDeg: 350, toTowardDeg: 20, side: "right" },
    "turned to the right, now heading north-northeast", "motion toward 20 degrees, 30 degrees right"],
  [{ ...base, kind: "tvs-ended", tier: 3 }, "the very tight rotation is no longer seen", "TVS no longer detected"],
  [{ ...base, kind: "rotation-weakened", tier: 4, fromRank: 12, toRank: 7 }, "rotation weakening, now moderate", "meso strength rank down from 12 to 7"],
  [{ ...base, kind: "rotation-ended", tier: 4 }, "the rotation is no longer seen", "mesocyclone no longer detected"],
  [{ ...base, kind: "collapsing", tier: 4, vilFrom: 60, vilTo: 40, topFrom: 45, topTo: 38, minutes: 9 },
    "weakening fast, shorter and lighter than 9 minutes ago", "VIL 60 to 40, tops 45,000 feet to 38,000 feet, in 9 minutes"],
  [{ ...base, kind: "new-storm", tier: 4 }, "a new storm", "new cell"]
];

test("every kind of event has plain words and radar terms", () => {
  for (const [e, plain, radar] of EVERY) {
    assert.equal(eventText(e, "plain"), plain, e.kind);
    assert.equal(eventText(e, "radar"), radar, e.kind);
    assert.equal(eventText(e, "both"), `${plain} (${radar})`, e.kind);
  }
});

test("hail sizes and rotation strength in words", () => {
  assert.equal(hailName(0.5), null);
  assert.equal(hailName(0.75), "penny");
  assert.equal(hailName(1.74), "ping pong ball");
  assert.equal(hailName(1.75), "golf ball");
  assert.equal(hailName(6), "grapefruit");
  assert.deepEqual([1, 4, 5, 7, 8, 11, 12, 25].map(rankWords),
    ["weak", "weak", "moderate", "moderate", "strong", "strong", "very strong", "very strong"]);
});

test("a notification body is cut at a sentence, or the first sentence is cut short", () => {
  assert.equal(fitSentences("One. Two two. Three three three.", 14), "One. Two two.");
  assert.equal(fitSentences("Short.", 14), "Short.");
  assert.equal(fitSentences("A first sentence far too long to fit. Two.", 12), "A first sen…");
});
