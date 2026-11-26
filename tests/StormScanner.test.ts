/**
 * The scanner's per-storm announcements fire once per storm, not once per scan.
 *
 * The scanner polls every 2 minutes. A storm that stays inside the approach
 * radius for half an hour would otherwise be announced fifteen times.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { StormScanner, type StormEvent } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { TrackedStorm } from "../src/core/radar/StormTracker";
import { haversineMiles } from "../src/core/radar/TileMath";
import type { Place } from "../src/core/types";
import type { RainViewerManifest } from "../src/core/weather/RainViewerClient";
import { fakeClient, HEAVY_RAIN, installFakeTiles, manifest, solidTile } from "./fakeTiles";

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

// The thresholds below were unpinned: mutation testing could move each one
// without a test noticing.

test("a new light storm far away stays quiet; near home or moderate it is announced", () => {
  const { scan, heard } = scanner();
  scan([
    storm("far_light", { isNew: true, band: "light", distanceFromHomeMi: 81, etaMinutes: null }),
    storm("edge_light", { isNew: true, band: "light", distanceFromHomeMi: 80, etaMinutes: null }),
    storm("far_moderate", { isNew: true, band: "moderate", distanceFromHomeMi: 120, etaMinutes: null })
  ]);
  assert.deepEqual(heard, ["storm-new edge_light", "storm-new far_moderate"]);
});

test("approaching means an ETA of an hour or less inside the approach radius", () => {
  const { scan, heard } = scanner();
  scan([
    storm("eta_60", { etaMinutes: 60 }),
    storm("eta_61", { etaMinutes: 61 }),
    storm("at_radius", { distanceFromHomeMi: 80 }),
    storm("past_radius", { distanceFromHomeMi: 81 })
  ]);
  assert.deepEqual(heard, ["storm-approaching eta_60", "storm-approaching at_radius"]);
});

test("an intensifying storm is announced once per band it reaches", () => {
  const { scan, heard } = scanner();
  const quiet = { etaMinutes: null };
  scan([storm("track_1", { ...quiet, band: "moderate", intensifiedBands: 1 })]);
  scan([storm("track_1", { ...quiet, band: "moderate", intensifiedBands: 1 })]);
  scan([storm("track_1", { ...quiet, band: "heavy", intensifiedBands: 1 })]);
  scan([storm("track_1", { ...quiet, band: "heavy", intensifiedBands: 0 })]);
  assert.deepEqual(heard, ["storm-intensified track_1", "storm-intensified track_1"]);
});

// The scan loop, end to end over fake tiles: every tile is solid heavy rain,
// so each scan finds one storm sitting on home.

const STL: Place = { id: "stl", name: "St. Louis", state: "MO", coord: { lat: 38.63, lon: -90.2 } };
const KC: Place = { id: "kc", name: "Kansas City", state: "MO", coord: { lat: 39.1, lon: -94.58 } };

function live(opts: { radiusMi?: number; pollMs?: number } = { radiusMi: 20 }) {
  let next: () => Promise<RainViewerManifest> = async () => manifest(1000);
  const client = fakeClient(() => next());
  const tiles = installFakeTiles(() => solidTile(HEAVY_RAIN));
  const s = new StormScanner(client, opts);
  const events: StormEvent[] = [];
  s.subscribe((e) => events.push(e));
  return {
    s, client, tiles, events,
    serve: (f: () => Promise<RainViewerManifest>) => { next = f; },
    kinds: () => events.map((e) => e.kind + (e.error ? " (error)" : ""))
  };
}

test("a scan publishes the storms it found and announces the new one", async () => {
  const t = live();
  try {
    t.s.start(STL);
    await t.s.refresh();
    t.s.stop();
    assert.deepEqual(t.kinds(), ["updated", "storm-new"]);
    const snap = t.s.getSnapshot();
    assert.equal(snap.storms.length, 1);
    assert.equal(t.events[0].all, snap.storms);
    assert.ok(snap.lastFrame && snap.lastFrame.cells.length > 0);
    assert.ok(snap.capturedAt instanceof Date);
    assert.equal(snap.lastError, null);
  } finally {
    t.tiles.restore();
  }
});

test("an unchanged radar frame is neither refetched nor re-tracked", async () => {
  // Re-tracking a frame against itself zeroes every storm's movement, which
  // the views then read out as "stationary".
  const t = live();
  try {
    t.s.start(STL);
    await t.s.refresh();
    const first = t.s.getSnapshot().storms;
    const fetched = t.tiles.loads.length;
    await t.s.refresh();
    assert.equal(t.tiles.loads.length, fetched, "the same frame's tiles were fetched again");
    assert.equal(t.events.at(-1)!.all, first);
    assert.equal(t.s.getSnapshot().storms, first);
    // A newer frame is scanned.
    t.serve(async () => manifest(1600));
    await t.s.refresh();
    assert.ok(t.tiles.loads.length > fetched);
    t.s.stop();
  } finally {
    t.tiles.restore();
  }
});

test("a manifest with no past frames reports no storms and fetches nothing", async () => {
  const t = live();
  try {
    t.serve(async () => ({ ...manifest(1000), radar: { past: [], nowcast: [] } }));
    t.s.start(STL);
    await t.s.refresh();
    t.s.stop();
    assert.deepEqual(t.kinds(), ["updated"]);
    assert.deepEqual(t.events[0].all, []);
    assert.equal(t.tiles.loads.length, 0);
  } finally {
    t.tiles.restore();
  }
});

test("a failed fetch keeps the last storms and records the error", async () => {
  const t = live();
  try {
    t.s.start(STL);
    await t.s.refresh();
    const storms = t.s.getSnapshot().storms;
    t.serve(async () => { throw new Error("RainViewer manifest 503"); });
    await t.s.refresh();
    t.s.stop();
    const last = t.events.at(-1)!;
    assert.equal(last.error, "RainViewer manifest 503");
    assert.equal(last.all, storms);
    const snap = t.s.getSnapshot();
    assert.equal(snap.storms, storms);
    assert.equal(snap.lastError?.message, "RainViewer manifest 503");
    // A thrown non-Error is reported as text.
    t.serve(async () => { throw "offline"; });
    await t.s.refresh();
    assert.equal(t.events.at(-1)!.error, "offline");
  } finally {
    t.tiles.restore();
  }
});

test("overlapping refreshes share one scan", async () => {
  const t = live();
  try {
    t.s.start(STL);
    const a = t.s.refresh(), b = t.s.refresh();
    await Promise.all([a, b]);
    t.s.stop();
    assert.equal(t.client.manifestCalls, 1);
  } finally {
    t.tiles.restore();
  }
});

test("with no place set, refresh does nothing", async () => {
  const t = live();
  try {
    await t.s.refresh();
    assert.equal(t.client.manifestCalls, 0);
    assert.deepEqual(t.events, []);
  } finally {
    t.tiles.restore();
  }
});

test("moving home clears the old storms and rescans; the same home does not", async () => {
  const t = live();
  try {
    t.s.setPlace(STL);
    await t.s.refresh();
    assert.equal(t.s.getSnapshot().storms.length, 1);
    // setPlace starts its scan synchronously, so the count shows it at once.
    t.s.setPlace({ ...STL });
    assert.equal(t.client.manifestCalls, 1, "re-selecting the same place rescanned");

    t.s.setPlace(KC);
    const snap = t.s.getSnapshot();
    assert.deepEqual([snap.storms, snap.lastFrame, snap.capturedAt, snap.lastError], [[], null, null, null]);
    assert.equal(t.client.manifestCalls, 2);
    await t.s.refresh();
    // Same frame time, but a new place must not be skipped as "unchanged",
    // and the storm there is new to this place.
    assert.ok(haversineMiles(t.s.getSnapshot().storms[0].centroid, KC.coord) < 20);
    assert.deepEqual(t.kinds(), ["updated", "storm-new", "updated", "storm-new"]);
  } finally {
    t.tiles.restore();
  }
});

test("probing a point finds the nearest rain within 10 miles and storm within 30", async () => {
  const t = live();
  try {
    t.s.start(STL);
    t.s.stop();
    assert.deepEqual(t.s.probeAt(STL.coord), { cell: null, distanceMi: null, nearestStorm: null, stormDistanceMi: null });
    await t.s.refresh();
    const { lastFrame, storms } = t.s.getSnapshot();
    const north = (mi: number) => ({ lat: STL.coord.lat + mi / 69, lon: STL.coord.lon });

    for (const mi of [0, 15, 27]) {
      const at = north(mi);
      const r = t.s.probeAt(at);
      const nearest = Math.min(...lastFrame!.cells.map((c) => haversineMiles(at, c)));
      assert.ok(r.cell, `no rain found ${mi} mi north`);
      assert.equal(haversineMiles(at, r.cell), nearest, "not the nearest cell");
      assert.equal(r.distanceMi, Math.round(nearest * 10) / 10);
      const sd = haversineMiles(at, storms[0].centroid);
      assert.equal(r.nearestStorm, storms[0]);
      assert.equal(r.stormDistanceMi, Math.round(sd * 10) / 10);
    }
    // Rain ends 20 mi out, so 31 mi north is past both limits.
    const far = t.s.probeAt(north(31));
    assert.equal(far.cell, null);
    assert.equal(far.nearestStorm, null);
  } finally {
    t.tiles.restore();
  }
});

test("the scanner polls on its interval, once however often it is started, until stopped", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const t = live({ radiusMi: 20, pollMs: 1000 });
  try {
    t.s.start(STL);
    t.s.start(STL);
    await t.s.refresh();
    assert.equal(t.client.manifestCalls, 1);
    mock.timers.tick(999);
    assert.equal(t.client.manifestCalls, 1);
    mock.timers.tick(1);
    await t.s.refresh();
    assert.equal(t.client.manifestCalls, 2, "two loops, or none");
    t.s.stop();
    mock.timers.tick(5000);
    assert.equal(t.client.manifestCalls, 2, "kept polling after stop");
    t.s.start(STL);
    await t.s.refresh();
    assert.equal(t.client.manifestCalls, 3, "could not restart after stop");
    t.s.stop();
  } finally {
    mock.timers.reset();
    t.tiles.restore();
  }
});

test("by default it polls every two minutes and looks 150 miles out", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const t = live({});
  try {
    t.s.start(STL);
    await t.s.refresh();
    const reach = Math.max(...t.s.getSnapshot().lastFrame!.cells.map((c) => haversineMiles(STL.coord, c)));
    assert.ok(reach > 145 && reach <= 150, `rain reaches ${reach} mi`);
    mock.timers.tick(2 * 60_000 - 1);
    assert.equal(t.client.manifestCalls, 1);
    mock.timers.tick(1);
    assert.equal(t.client.manifestCalls, 2);
    t.s.stop();
  } finally {
    mock.timers.reset();
    t.tiles.restore();
  }
});
