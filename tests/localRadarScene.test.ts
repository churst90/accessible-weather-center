/**
 * The radar scene's spoken entry: the machine's own name for it, and one
 * sentence on what changed since the radar picture before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalRadarScene, changeSentence, speak, type LocalRadarData } from "../src/core/scenes/scenes/LocalRadarScene";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { SceneContext } from "../src/core/scenes/Scene";
import type { TrackedStorm } from "../src/core/radar/StormTracker";

const place = { id: "home", name: "Saint Louis", coord: { lat: 38.627, lon: -90.199 } } as LocalRadarData["place"];
const storm: TrackedStorm = {
  id: "track_1", centroid: { lat: 38.6, lon: -90.6 }, peakDbz: 45, peakMmPerHour: 10,
  band: "heavy", precipType: "rain", movementDeg: 90, movementMph: 30, radiusMi: 5,
  isNew: false, intensifiedBands: 0, distanceFromHomeMi: 20, bearingFromHomeDeg: 270, etaMinutes: 40
};
const change = (over = {}) => ({ minutes: 10, added: 0, stronger: 0, weaker: 0, gone: 0, ...over });

test("the change is one sentence, listing only what happened", () => {
  assert.equal(changeSentence(change({ added: 2, stronger: 1, gone: 1 })), "In the last 10 minutes of radar: 2 new, 1 stronger, and 1 gone.");
  assert.equal(changeSentence(change({ weaker: 1, gone: 3 })), "In the last 10 minutes of radar: 1 weaker and 3 gone.");
  assert.equal(changeSentence(change({ added: 1, minutes: 1 })), "In the last 1 minute of radar: 1 new.");
  assert.equal(changeSentence(change()), "No change in the last 10 minutes of radar.");
});

test("entry opens with the machine's name and says the change after the count", () => {
  const said = speak("Local Doppler Radar", { place, capturedAt: new Date(), storms: [storm], change: change({ added: 1 }), summary: "", error: null });
  assert.match(said, /^Local Doppler Radar for Saint Louis\. 1 storm detected\. In the last 10 minutes of radar: 1 new\. Storm 1: /);
});

test("no change is said before there are two pictures, and a dry day staying dry says nothing more", () => {
  const first = speak("Local Radar", { place, capturedAt: new Date(), storms: [storm], change: null, summary: "", error: null });
  assert.doesNotMatch(first, /minutes of radar/);
  const dry = speak("Local Radar", { place, capturedAt: new Date(), storms: [], change: change(), summary: "", error: null });
  assert.equal(dry, "Local Radar for Saint Louis. No precipitation within 150 miles. All clear.");
  const cleared = speak("Local Radar", { place, capturedAt: new Date(), storms: [], change: change({ gone: 2 }), summary: "", error: null });
  assert.match(cleared, /All clear\. In the last 10 minutes of radar: 2 gone\.$/);
});

test("the scene takes the machine's own name for it, or the generic one", async () => {
  const scanner = { getSnapshot: () => ({ capturedAt: null, storms: [], change: null, lastFrame: null, lastError: null }) } as unknown as StormScanner;
  const scene = new LocalRadarScene(scanner);
  const titled = async (themeId?: string) => {
    const r = await scene.prepare({ place, themeId } as SceneContext);
    assert.ok(r.speech.startsWith(`${r.title} for Saint Louis.`), "the entry opens with the heading's name");
    return r.title;
  };
  assert.equal(await titled("ws4000-v2"), "Local Doppler Radar");
  assert.equal(await titled("intellistar1"), "Local Doppler");
  assert.equal(await titled("ws3000"), "Local Radar", "a machine without one keeps the generic title");
  assert.equal(await titled(undefined), "Local Radar");
});

/** The tracker over one Level III scan, with the app's measure of it. */
async function radarStorms(site: string, stamp: string, withCc: boolean) {
  const { readFileSync } = await import("node:fs");
  const { readLevel3 } = await import("../src/radar/level3/product");
  const { readRadial } = await import("../src/radar/level3/radial");
  const { stormCells } = await import("../src/radar/level3/detections");
  const { measureScan } = await import("../src/radar/level3/measure");
  const { StormTracker } = await import("../src/radar/level3/storms");
  const bytes = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/level3/${site}_${name}_${stamp}`));
  const product = (name: string) => (withCc ? readLevel3(bytes(name))! : undefined);
  const NST = readLevel3(bytes("NST"))!;
  const lowest = { reflectivity: readRadial(bytes("N0Q"))!, velocity: readRadial(bytes("N0U"))!, cc: withCc ? readRadial(bytes("N0C")) : null };
  const measured = await measureScan(stormCells(NST), { lowest });
  const tracker = new StormTracker(`K${site}`);
  tracker.update({ site: `K${site}`, scanTime: NST.scanTime, products: { NST, NMD: product("NMD"), NTV: product("NTV"), NHI: product("NHI") }, measured });
  return tracker.storms;
}

test("the radars' own detections near the place, in the chosen wording", async () => {
  const { detectionsSentence } = await import("../src/core/scenes/scenes/LocalRadarScene");
  // The Iowa derecho from Davenport, 10 August 2020, as it bowed into Cedar Rapids.
  const derecho = await radarStorms("DVN", "2020_08_10_17_30_32", false);
  const cedarRapids = { ...place, name: "Cedar Rapids", coord: { lat: 41.977, lon: -91.666 } };
  assert.equal(detectionsSentence(cedarRapids, derecho), "The radars detect 16 storms within 50 miles. Among them: 2 bow echoes with strong winds behind them.");
  assert.equal(detectionsSentence(place, derecho), "The radars detect no storms within 50 miles.", "Saint Louis, far off");
  // Just one storm near: what it has, without counting to one.
  const one = derecho.filter((s) => Math.round(s.history[0].measured?.line?.bow?.rear.kt ?? 0) === 112);
  assert.equal(detectionsSentence(cedarRapids, one), "The radars detect 1 storm within 50 miles, a bow echo with strong winds behind it.");
  assert.equal(detectionsSentence(cedarRapids, one, "radar"), "The radars detect 1 storm within 50 miles: bow echo.");
  const plain = derecho.filter((s) => !s.history[0].measured?.line?.bow);
  assert.equal(detectionsSentence(cedarRapids, plain.slice(0, 2).map((s) => ({ ...s, history: [{ ...s.history[0], cell: { ...s.history[0].cell, position: { ...s.history[0].cell.position, coord: cedarRapids.coord } } }] }))), "The radars detect 2 storms within 50 miles, none with strong rotation.");
  // Mayfield's storm from Paducah, 11 December 2021.
  const mayfield = { ...place, name: "Mayfield", coord: { lat: 36.742, lon: -88.637 } };
  const pah = await radarStorms("PAH", "2021_12_11_03_29_39", true);
  assert.equal(
    detectionsSentence(mayfield, pah),
    "The radars detect 6 storms within 50 miles. Among them: 1 with very tight rotation that could be a tornado, 1 with debris from a likely tornado, 1 with strong rotation, 1 with hail an inch or larger."
  );
  assert.equal(detectionsSentence(mayfield, pah, "radar"), "The radars detect 6 storms within 50 miles. Among them: 1 TVS, 1 TDS, 1 strong mesocyclone or rotation, 1 max hail 1 inch or more.");
  assert.match(detectionsSentence(mayfield, pah, "both"), /Among them: 1 with very tight rotation that could be a tornado \(TVS\), 1 with debris/);
});

test("the radars' sentence follows the picture's count, and is said on a dry picture only if they detect something", () => {
  const detections = "The radars detect 1 storm within 50 miles. Among them: 1 with strong rotation.";
  const wet = speak("Local Radar", { place, capturedAt: new Date(), storms: [storm], change: change(), summary: "", error: null, detections });
  assert.match(wet, /^Local Radar for Saint Louis\. 1 storm detected\. No change in the last 10 minutes of radar\. The radars detect 1 storm within 50 miles\. Among them: 1 with strong rotation\. Storm 1: /);
  const dry = (d: string) => speak("Local Radar", { place, capturedAt: new Date(), storms: [], change: null, summary: "", error: null, detections: d });
  assert.equal(dry(detections), `Local Radar for Saint Louis. No precipitation on the picture within 150 miles. ${detections}`);
  assert.equal(dry("The radars detect no storms within 50 miles."), "Local Radar for Saint Louis. No precipitation within 150 miles. All clear.");
});
