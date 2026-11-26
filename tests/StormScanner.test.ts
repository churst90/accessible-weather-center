/**
 * The scanner's per-storm announcements fire once per storm, not once per scan.
 *
 * The scanner polls every 2 minutes. A storm that stays inside the approach
 * radius for half an hour would otherwise be announced fifteen times.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { StormScanner, type StormEvent } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { TrackedStorm } from "../src/core/radar/StormTracker";

function storm(id: string, over: Partial<TrackedStorm> = {}): TrackedStorm {
  return {
    id, centroid: { lat: 0, lon: 0 }, peakDbz: 45, peakMmPerHour: 10,
    band: "heavy", precipType: "rain", movementDeg: 90, movementMph: 30, radiusMi: 5,
    isNew: false, intensifiedBands: 0, distanceFromHomeMi: 20, bearingFromHomeDeg: 270, etaMinutes: 40,
    ...over
  };
}

/** Feed scans straight to the event fan-out, skipping the radar fetch. */
function scanner() {
  const s = new StormScanner({} as RainViewerClient);
  const heard: string[] = [];
  s.subscribe((e: StormEvent) => { if (e.storm) heard.push(`${e.kind} ${e.storm.id}`); });
  const scan = (storms: TrackedStorm[]) =>
    (s as unknown as { emitPerStormEvents(x: TrackedStorm[]): void }).emitPerStormEvents(storms);
  return { scan, heard };
}

test("an approaching storm is announced once across consecutive scans", () => {
  const { scan, heard } = scanner();
  scan([storm("track_1")]);
  scan([storm("track_1", { distanceFromHomeMi: 15, etaMinutes: 30 })]);
  scan([storm("track_1", { distanceFromHomeMi: 10, etaMinutes: 20 })]);
  assert.deepEqual(heard, ["storm-approaching track_1"]);
});

test("a second approaching storm gets its own announcement", () => {
  const { scan, heard } = scanner();
  scan([storm("track_1")]);
  scan([storm("track_1"), storm("track_2")]);
  assert.deepEqual(heard, ["storm-approaching track_1", "storm-approaching track_2"]);
});

test("a storm that leaves and is tracked again is announced again", () => {
  const { scan, heard } = scanner();
  scan([storm("track_1")]);
  scan([]);
  scan([storm("track_1")]);
  assert.deepEqual(heard, ["storm-approaching track_1", "storm-approaching track_1"]);
});

test("a new storm is announced once, not on every scan it stays new", () => {
  const { scan, heard } = scanner();
  const fresh = storm("track_1", { isNew: true, etaMinutes: null });
  scan([fresh]);
  scan([fresh]);
  assert.deepEqual(heard, ["storm-new track_1"]);
});
