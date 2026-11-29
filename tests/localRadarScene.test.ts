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
