/**
 * A scan's storm events, told as one round: one line per storm with its
 * kinds said together, the approaching storms first, and a summary past two.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { StormEvent } from "../src/core/radar/StormScanner";
import type { TrackedStorm } from "../src/core/radar/StormTracker";
import { STORM_NEAR_MI, STORM_NOTICES_SPOKEN, stormAnnouncement, stormRoundNotifies, stormNotices, stormSummary, stormSummaryToast, stormToast } from "../src/core/radar/stormNotices";

const home = { lat: 38.627, lon: -90.199 };

function storm(id: string, over: Partial<TrackedStorm> = {}): TrackedStorm {
  return {
    id, centroid: { lat: 0, lon: 0 }, peakDbz: 45, peakMmPerHour: 10,
    band: "heavy", precipType: "rain", movementDeg: 90, movementMph: 30, radiusMi: 5,
    isNew: false, intensifiedBands: 0, distanceFromHomeMi: 20, bearingFromHomeDeg: 270, etaMinutes: 40,
    ...over
  };
}
const ev = (kind: StormEvent["kind"], s: TrackedStorm): StormEvent => ({ kind, storm: s });

test("a storm new and approaching in one scan is one line, not two", () => {
  const s = storm("track_1", { isNew: true });
  const round = stormNotices([ev("storm-new", s), ev("storm-approaching", s)]);
  assert.equal(round.length, 1);
  assert.equal(
    stormAnnouncement(round[0], home),
    "New storm approaching. Heavy rain, 20 miles west of you, moving east at 30 miles per hour, about 40 minutes away."
  );
});

test("each combination of kinds has its own lead", () => {
  const say = (...kinds: StormEvent["kind"][]) => {
    const s = storm("track_1");
    return stormAnnouncement(stormNotices(kinds.map((k) => ev(k, s)))[0], home).split(".")[0];
  };
  assert.equal(say("storm-new"), "New storm detected");
  assert.equal(say("storm-approaching"), "Storm approaching");
  assert.equal(say("storm-intensified"), "Storm has intensified");
  assert.equal(say("storm-approaching", "storm-intensified"), "Storm approaching, and has intensified");
  assert.equal(say("storm-new", "storm-intensified"), "New storm, and strengthening");
});

test("approaching storms come first, then the nearest", () => {
  const far = storm("far", { distanceFromHomeMi: 60 });
  const near = storm("near", { distanceFromHomeMi: 12, etaMinutes: null });
  const mid = storm("mid", { distanceFromHomeMi: 30, etaMinutes: null });
  const round = stormNotices([ev("storm-new", near), ev("storm-new", mid), ev("storm-approaching", far)]);
  assert.deepEqual(round.map((n) => n.storm.id), ["far", "near", "mid"]);
});

test("the updated event and events without a storm are not notices", () => {
  assert.deepEqual(stormNotices([{ kind: "updated", all: [] }, { kind: "storm-new" }]), []);
});

test("past two, a round is one summary led by the nearest approaching storm", () => {
  const round = stormNotices([
    ev("storm-new", storm("a", { distanceFromHomeMi: 8, etaMinutes: null })),
    ev("storm-new", storm("b", { distanceFromHomeMi: 50, etaMinutes: null })),
    ev("storm-approaching", storm("c", { distanceFromHomeMi: 35 })),
    ev("storm-intensified", storm("d", { distanceFromHomeMi: 70, etaMinutes: null }))
  ]);
  assert.ok(round.length > STORM_NOTICES_SPOKEN);
  assert.equal(
    stormSummary(round, home),
    "4 storms on radar: 1 approaching, 3 others new or stronger. Nearest approaching: Heavy rain, 35 miles west of you, moving east at 30 miles per hour, about 40 minutes away. The radar scene and Map Navigation list them all."
  );
  const t = stormSummaryToast(round, home);
  assert.equal(t.title, "4 storms on radar: 1 approaching, 3 others new or stronger");
  assert.match(t.body, /^Nearest approaching: Heavy rain, 35 miles/);
});

test("with none approaching, the summary leads with the nearest", () => {
  const round = stormNotices(["x", "y", "z"].map((id, i) => ev("storm-new", storm(id, { distanceFromHomeMi: 40 - i * 10, etaMinutes: null }))));
  assert.match(stormSummary(round, home), /^3 storms on radar: 3 new or stronger\. Nearest of them: Heavy rain, 20 miles west/);
});

test("a toast is never worded as a warning", () => {
  const s = storm("track_1");
  const t = stormToast(stormNotices([ev("storm-approaching", s)])[0], home);
  assert.equal(t.title, "Storm approaching");
  assert.equal(t.urgency, "normal");
  assert.doesNotMatch(`${t.title} ${t.body}`, /warning/i);
});

test("only a storm heading for home, or a near one, is toasted and chimed", () => {
  const one = (kind: StormEvent["kind"], over: Partial<TrackedStorm>) => stormNotices([ev(kind, storm(kind, over))]);
  assert.equal(stormRoundNotifies(one("storm-new", { distanceFromHomeMi: 90 })), false, "a new cell far off is only said");
  assert.equal(stormRoundNotifies(one("storm-intensified", { distanceFromHomeMi: 60 })), false);
  assert.equal(stormRoundNotifies(one("storm-intensified", { distanceFromHomeMi: STORM_NEAR_MI })), true, "one close by is worth a ping");
  assert.equal(stormRoundNotifies(one("storm-approaching", { distanceFromHomeMi: 70 })), true);
  assert.equal(
    stormRoundNotifies([...one("storm-new", { distanceFromHomeMi: 90 }), ...one("storm-approaching", { distanceFromHomeMi: 70 })]),
    true, "one in the round is enough"
  );
});
