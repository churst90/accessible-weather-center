import { test } from "node:test";
import assert from "node:assert/strict";
import { StormTracker } from "../src/core/radar/StormTracker";
import { bearingDeg, haversineMiles } from "../src/core/radar/TileMath";
import type { LatLon, StormCell } from "../src/core/types";

const HOME = { lat: 36.16, lon: -82.83 };

function cell(partial: Partial<StormCell> & { centroid: StormCell["centroid"] }): StormCell {
  return {
    id: partial.id ?? "storm_1",
    centroid: partial.centroid,
    band: partial.band ?? "moderate",
    precipType: partial.precipType ?? "rain",
    peakDbz: partial.peakDbz ?? 40,
    peakMmPerHour: partial.peakMmPerHour ?? 5,
    radiusMi: partial.radiusMi ?? 8,
    movementDeg: null,
    movementMph: null
  };
}

test("first frame: every storm is new with a minted stable id", () => {
  const tracker = new StormTracker();
  const result = tracker.track(
    { storms: [cell({ id: "storm_1", centroid: { lat: 36.5, lon: -82.5 } })], capturedAt: new Date(0) },
    HOME
  );
  assert.equal(result.storms.length, 1);
  assert.equal(result.storms[0].isNew, true);
  assert.match(result.storms[0].id, /^track_/);
});

test("matched storm keeps its id across frames even when positional rank shifts", () => {
  const tracker = new StormTracker();
  const first = tracker.track(
    { storms: [cell({ id: "storm_1", centroid: { lat: 36.5, lon: -82.5 } })], capturedAt: new Date(0) },
    HOME
  );
  const stableId = first.storms[0].id;

  // Ten minutes later the same storm has drifted slightly, and a NEW storm
  // appears closer to home — the clusterer would hand ours "storm_2" now.
  const second = tracker.track(
    {
      storms: [
        cell({ id: "storm_1", centroid: { lat: 36.2, lon: -82.8 } }), // the new, closer storm
        cell({ id: "storm_2", centroid: { lat: 36.55, lon: -82.45 } }) // ours, drifted NE
      ],
      capturedAt: new Date(10 * 60_000)
    },
    HOME
  );

  const ours = second.storms.find((s) => s.id === stableId);
  assert.ok(ours, "the original storm should keep its stable id");
  assert.equal(ours!.isNew, false);
  const fresh = second.storms.find((s) => s.id !== stableId);
  assert.ok(fresh, "the new storm exists");
  assert.equal(fresh!.isNew, true, "the genuinely new storm must report isNew");
  assert.notEqual(fresh!.id, stableId);
});

test("movement vector is derived from centroid drift", () => {
  const tracker = new StormTracker();
  tracker.track(
    { storms: [cell({ centroid: { lat: 36.5, lon: -83.0 } })], capturedAt: new Date(0) },
    HOME
  );
  // Move due east by ~0.2 degrees longitude over 10 minutes.
  const second = tracker.track(
    { storms: [cell({ centroid: { lat: 36.5, lon: -82.8 } })], capturedAt: new Date(10 * 60_000) },
    HOME
  );
  const s = second.storms[0];
  assert.ok(s.movementMph != null && s.movementMph > 0, "storm should be moving");
  // Due-east bearing is 90°; allow slack for the spherical math.
  assert.ok(Math.abs(s.movementDeg! - 90) < 10, `bearing ~90, got ${s.movementDeg}`);
});

test("stationary storm reports movementMph 0, not null", () => {
  const tracker = new StormTracker();
  const at = { lat: 36.5, lon: -82.5 };
  tracker.track({ storms: [cell({ centroid: at })], capturedAt: new Date(0) }, HOME);
  const second = tracker.track(
    { storms: [cell({ centroid: { ...at } })], capturedAt: new Date(10 * 60_000) },
    HOME
  );
  assert.equal(second.storms[0].movementMph, 0);
  assert.equal(second.storms[0].movementDeg, null);
});

test("two current storms cannot claim the same previous storm's id", () => {
  const tracker = new StormTracker();
  tracker.track(
    { storms: [cell({ centroid: { lat: 36.5, lon: -82.5 } })], capturedAt: new Date(0) },
    HOME
  );
  // One old cell splits into two nearby cells.
  const second = tracker.track(
    {
      storms: [
        cell({ id: "storm_1", centroid: { lat: 36.52, lon: -82.52 } }),
        cell({ id: "storm_2", centroid: { lat: 36.48, lon: -82.48 } })
      ],
      capturedAt: new Date(10 * 60_000)
    },
    HOME
  );
  const ids = second.storms.map((s) => s.id);
  assert.equal(new Set(ids).size, 2, `ids must be unique, got ${ids.join(", ")}`);
  assert.equal(second.storms.filter((s) => s.isNew).length, 1, "exactly one is the split-off new cell");
});

test("reset() forgets previous storms so nothing matches across a home change", () => {
  const tracker = new StormTracker();
  const first = tracker.track(
    { storms: [cell({ centroid: { lat: 36.5, lon: -82.5 } })], capturedAt: new Date(0) },
    HOME
  );
  tracker.reset();
  const second = tracker.track(
    { storms: [cell({ centroid: { lat: 36.5, lon: -82.5 } })], capturedAt: new Date(10 * 60_000) },
    HOME
  );
  assert.equal(second.storms[0].isNew, true);
  assert.notEqual(second.storms[0].id, first.storms[0].id);
});

// ─── Movement, matching and ETA ───
//
// ETA decides every "Storm approaching" announcement, and none of it was
// pinned: mutation testing could change the approach angle, the speed maths
// or the one-minute floor without a test failing.

/** A point `mi` miles from `p` on compass bearing `deg` (flat approximation). */
function offset(p: LatLon, deg: number, mi: number): LatLon {
  const r = (deg * Math.PI) / 180;
  return {
    lat: p.lat + (mi * Math.cos(r)) / 69,
    lon: p.lon + (mi * Math.sin(r)) / (69 * Math.cos((p.lat * Math.PI) / 180))
  };
}

const MIN = 60_000;

/** Track one storm over two frames `minutes` apart: from `from` to `to`. */
function twoFrames(from: Partial<StormCell> & { centroid: LatLon }, to: Partial<StormCell> & { centroid: LatLon }, minutes = 10) {
  const tracker = new StormTracker();
  tracker.track({ storms: [cell(from)], capturedAt: new Date(0) }, HOME);
  return tracker.track({ storms: [cell(to)], capturedAt: new Date(minutes * MIN) }, HOME).storms[0];
}

/** A storm `distMi` from home on `fromHomeDeg`, which moved `stepMi` toward `headingDeg` in the last 10 minutes. */
function approaching(fromHomeDeg: number, distMi: number, headingDeg: number, stepMi = 10) {
  const now = offset(HOME, fromHomeDeg, distMi);
  return twoFrames({ centroid: offset(now, headingDeg + 180, stepMi) }, { centroid: now });
}

test("speed is distance over elapsed time, in miles per hour", () => {
  const a = { lat: 36.5, lon: -83.3 };
  const b = offset(a, 0, 10);
  const mi = haversineMiles(a, b);
  assert.equal(twoFrames({ centroid: a }, { centroid: b }, 10).movementMph, Math.round(mi * 6));
  assert.equal(twoFrames({ centroid: a }, { centroid: b }, 20).movementMph, Math.round(mi * 3));
});

test("two frames with the same timestamp give a finite speed", () => {
  const a = { lat: 36.5, lon: -83.3 };
  const b = offset(a, 0, 1);
  const s = twoFrames({ centroid: a }, { centroid: b }, 0);
  // Elapsed time floors at 0.1 minute.
  assert.equal(s.movementMph, Math.round(haversineMiles(a, b) * 600));
});

test("drift under a third of a mile is stationary", () => {
  const a = { lat: 36.5, lon: -83.3 };
  const still = twoFrames({ centroid: a }, { centroid: offset(a, 90, 0.25) });
  assert.deepEqual([still.movementMph, still.movementDeg, still.etaMinutes], [0, null, null]);
  const moving = twoFrames({ centroid: a }, { centroid: offset(a, 90, 0.4) });
  assert.ok(moving.movementMph! > 0 && moving.movementDeg != null);
});

test("a storm more than 40 miles from every previous storm is a new storm", () => {
  const a = { lat: 36.5, lon: -84 };
  assert.equal(twoFrames({ centroid: a }, { centroid: offset(a, 0, 39) }).isNew, false);
  assert.equal(twoFrames({ centroid: a }, { centroid: offset(a, 0, 41) }).isNew, true);
});

test("a jump of more than one intensity band is a different cell", () => {
  const a = { lat: 36.5, lon: -84 };
  assert.equal(twoFrames({ centroid: a, band: "moderate" }, { centroid: a, band: "heavy" }).isNew, false);
  assert.equal(twoFrames({ centroid: a, band: "light" }, { centroid: a, band: "heavy" }).isNew, true);
  assert.equal(twoFrames({ centroid: a, band: "extreme" }, { centroid: a, band: "heavy" }).isNew, true);
});

test("intensifying counts the bands gained; weakening counts as zero", () => {
  const a = { lat: 36.5, lon: -84 };
  assert.equal(twoFrames({ centroid: a, band: "moderate" }, { centroid: a, band: "heavy" }).intensifiedBands, 1);
  assert.equal(twoFrames({ centroid: a, band: "heavy" }, { centroid: a, band: "moderate" }).intensifiedBands, 0);
  assert.equal(twoFrames({ centroid: a, band: "heavy" }, { centroid: a, band: "heavy" }).intensifiedBands, 0);
});

test("a storm is matched to the nearest previous storm, not just any in range", () => {
  const now = { lat: 36.5, lon: -84 };
  const tracker = new StormTracker();
  const prev = tracker.track({
    storms: [cell({ centroid: offset(now, 0, 5) }), cell({ centroid: offset(now, 0, 15) })],
    capturedAt: new Date(0)
  }, HOME).storms;
  const [s] = tracker.track({ storms: [cell({ centroid: now })], capturedAt: new Date(10 * MIN) }, HOME).storms;
  assert.equal(s.id, prev[0].id);
});

test("track ids count up from 1", () => {
  const tracker = new StormTracker();
  const ids = tracker.track({
    storms: [cell({ centroid: { lat: 36, lon: -84 } }), cell({ centroid: { lat: 37, lon: -81 } })],
    capturedAt: new Date(0)
  }, HOME).storms.map((s) => s.id);
  assert.deepEqual(ids, ["track_1", "track_2"]);
});

test("distance from home is to a tenth of a mile, bearing to a whole degree", () => {
  const c = offset(HOME, 123, 47.37);
  const [s] = new StormTracker().track({ storms: [cell({ centroid: c })], capturedAt: new Date(0) }, HOME).storms;
  assert.equal(s.distanceFromHomeMi, Math.round(haversineMiles(HOME, c) * 10) / 10);
  assert.equal(s.bearingFromHomeDeg, Math.round(bearingDeg(HOME, c)));
});

test("a storm heading straight at home arrives in distance over speed", () => {
  // 30 mi west, moving east at 60 mph: half an hour.
  const s = approaching(270, 30, 90);
  const expected = (haversineMiles(HOME, offset(HOME, 270, 30)) / s.movementMph!) * 60;
  assert.ok(Math.abs(s.etaMinutes! - expected) <= 1, `ETA ${s.etaMinutes}, expected about ${expected}`);
});

test("only the part of the motion aimed at home counts toward the ETA", () => {
  // 45° off: closing speed is speed × cos 45°.
  const s = approaching(270, 30, 135);
  const expected = (haversineMiles(HOME, offset(HOME, 270, 30)) / (s.movementMph! * Math.SQRT1_2)) * 60;
  assert.ok(Math.abs(s.etaMinutes! - expected) <= 1.5, `ETA ${s.etaMinutes}, expected about ${expected}`);
});

test("approaching means heading within 60 degrees of home", () => {
  assert.notEqual(approaching(270, 30, 90 + 50).etaMinutes, null, "50° off should approach");
  assert.equal(approaching(270, 30, 90 + 70).etaMinutes, null, "70° off is passing by");
  assert.equal(approaching(270, 30, 270).etaMinutes, null, "moving away");
});

test("the angle to home wraps through north", () => {
  // Due south of home heading a little west of north: about 4° off, not 356°.
  const s = approaching(180, 30, 356);
  assert.ok(s.movementDeg! > 350, `heading ${s.movementDeg}`);
  assert.notEqual(s.etaMinutes, null);
});

test("a storm about to arrive says one minute, not zero", () => {
  const s = approaching(270, 0.2, 90, 10);
  assert.equal(s.etaMinutes, 1);
});

test("the change since the frame before is counted by storm: new, stronger, weaker and gone", () => {
  const tracker = new StormTracker();
  const a = { lat: 36.5, lon: -82.5 }, b = { lat: 36.0, lon: -83.3 }, c = { lat: 35.7, lon: -82.0 }, d = { lat: 36.9, lon: -83.6 };
  const first = tracker.track({ storms: [cell({ centroid: a }), cell({ centroid: b }), cell({ centroid: c })], capturedAt: new Date(0) }, HOME);
  assert.equal(first.change, null, "nothing to compare the first frame with");

  const second = tracker.track({
    storms: [cell({ centroid: a, band: "heavy" }), cell({ centroid: b, band: "light" }), cell({ centroid: d })],
    capturedAt: new Date(10 * 60_000)
  }, HOME);
  assert.deepEqual(second.change, { minutes: 10, added: 1, stronger: 1, weaker: 1, gone: 1 });
});
