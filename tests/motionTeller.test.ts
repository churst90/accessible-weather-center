import { test } from "node:test";
import assert from "node:assert/strict";
import { MotionTeller, MOTION_TOAST_GAP_MS } from "../src/core/alerts/MotionTeller";
import { parseEventMotion } from "../src/core/alerts/warningMotion";
import type { WeatherAlert } from "../src/core/types";

/**
 * A warning's reissues: each position said once, and a storm-update toast
 * only for a storm coming for home, five minutes apart at most.
 */

// Mayfield, KY, and NWS Paducah's fixes from the night of 10 December 2021.
const HOME = { coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago" };

function warning(id: string, motionText: string, over: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id, event: "Tornado Warning", headline: "", description: "", instruction: null,
    severity: "Extreme", certainty: "Observed", urgency: "Immediate",
    sent: new Date(0), effective: new Date(0), expires: new Date(0),
    polygon: null, affectedZones: [], affectedAreaDescription: "Graves, KY",
    motion: parseEventMotion(motionText), ...over
  };
}

const AT_0326 = "2021-12-11T03:26:00-00:00...tornado...236DEG...50KT...36.62,-88.95";
const AT_0331 = "2021-12-11T03:31:00-00:00...tornado...236DEG...50KT...36.66,-88.86";

test("a position is said once, whichever message carries it; a new one is said again", () => {
  const t = new MotionTeller();
  const now = new Date("2021-12-11T03:27:00Z");
  assert.match(t.tell(warning("a", AT_0326), HOME, now)!, /^The storm was \d+ miles southwest of you at 9:26 PM, moving northeast at 58 miles an hour\. At that pace it reaches you about 9:45 PM\.$/);
  assert.equal(t.tell(warning("b", AT_0326), HOME, now), null, "a reissue, same position");
  assert.match(t.tell(warning("c", AT_0331), HOME, new Date("2021-12-11T03:32:00Z"))!, /at 9:31 PM/);
});

test("no motion, a cancellation, or nowhere to tell it at: nothing, and nothing marked told", () => {
  const t = new MotionTeller();
  const now = new Date("2021-12-11T03:27:00Z");
  assert.equal(t.tell(warning("a", "no motion here"), HOME, now), null);
  assert.equal(t.tell(warning("a", AT_0326, { messageType: "Cancel" }), HOME, now), null);
  assert.equal(t.tell(warning("a", AT_0326), null, now), null);
  assert.ok(t.tell(warning("a", AT_0326), HOME, now), "still said once it can be");
});

test("an update toasts when the storm is coming, once per five minutes for its kind of warning", () => {
  const t = new MotionTeller();
  const t0 = new Date("2021-12-11T03:27:00Z");
  const w = warning("a", AT_0326);
  assert.equal(t.toastUpdate(w, HOME.coord, t0), true);
  assert.equal(t.toastUpdate(warning("b", AT_0331), HOME.coord, new Date(t0.getTime() + 4 * 60_000)), false, "four minutes on");
  assert.equal(t.toastUpdate(warning("b", AT_0331), HOME.coord, new Date(t0.getTime() + MOTION_TOAST_GAP_MS)), true, "five");
  const svr = warning("s", AT_0331, { event: "Severe Thunderstorm Warning" });
  assert.equal(t.toastUpdate(svr, HOME.coord, new Date(t0.getTime() + MOTION_TOAST_GAP_MS)), true, "another kind is its own");
});

test("no toast for a storm moving away, a stationary one, or a position too old to carry forward", () => {
  const t = new MotionTeller();
  const away = warning("a", "2021-12-11T03:26:00-00:00...tornado...56DEG...50KT...36.62,-88.95");
  assert.equal(t.toastUpdate(away, HOME.coord, new Date("2021-12-11T03:27:00Z")), false, "away");
  const still = warning("b", "2021-12-11T03:26:00-00:00...storm...236DEG...0KT...36.62,-88.95");
  assert.equal(t.toastUpdate(still, HOME.coord, new Date("2021-12-11T03:27:00Z")), false, "stationary");
  assert.equal(t.toastUpdate(warning("c", AT_0326), HOME.coord, new Date("2021-12-11T04:00:00Z")), false, "34 minutes old");
});
