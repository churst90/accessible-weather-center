import { test } from "node:test";
import assert from "node:assert/strict";
import { AlertWatcher, classifyUpdate, isSevereAlert, type AlertUpdate } from "../src/core/alerts/AlertWatcher";
import { alertToast, continuedText, motionUpdateToast, traySummary, untilText } from "../src/core/alerts/alertToast";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place, WeatherAlert } from "../src/core/types";

const HOME: Place = { id: "home", name: "Moore", state: "OK", coord: { lat: 35.3, lon: -97.5 }, isHome: true };
const CHICAGO = "America/Chicago";
// 3:00 PM CDT, May 20.
const NOW = new Date("2025-05-20T20:00:00Z");

function alert(over: Partial<WeatherAlert> & { id: string }): WeatherAlert {
  return {
    event: "Tornado Warning",
    headline: "Tornado Warning issued May 20 at 3:00PM CDT until May 20 at 3:45PM CDT by NWS Norman OK",
    severity: "Extreme",
    urgency: "Immediate",
    certainty: "Possible",
    onset: null,
    expires: new Date("2025-05-20T20:45:00Z"),
    ends: new Date("2025-05-20T20:45:00Z"),
    description: "",
    instruction: "TAKE COVER NOW! Move to a basement or an interior room on the lowest\nfloor of a sturdy building. Avoid windows.",
    affectedAreaDescription: "Cleveland, OK; McClain, OK",
    polygon: null,
    affectedZones: [],
    references: [],
    messageType: "Alert",
    threatTags: { tornadoDetection: "RADAR INDICATED" },
    ...over
  } as WeatherAlert;
}

function watcher(script: { current: WeatherAlert[] }) {
  const weather = { getActiveAlerts: async () => script.current } as unknown as WeatherService;
  const w = new AlertWatcher(weather, 60 * 60_000);
  const updates: AlertUpdate[] = [];
  w.subscribe((u) => updates.push(u));
  return { w, updates };
}

async function poll(w: AlertWatcher, first = false) {
  if (first) {
    w.start(HOME);
    await new Promise((r) => setTimeout(r, 10));
  } else {
    await w.refresh();
  }
}

// ─── Classification ───

test("a real tornado chain: radar-indicated, then observed and catastrophic, is an upgrade", async () => {
  // The Moore warning's shape: same event, same severity, same end. Only the
  // certainty and the impact tags rose, which is exactly when it matters most.
  const first = alert({ id: "w1" });
  const emergency = alert({
    id: "w2",
    messageType: "Update",
    references: ["w1"],
    certainty: "Observed",
    threatTags: { tornadoDetection: "OBSERVED", tornadoDamageThreat: "CATASTROPHIC" }
  });
  const script = { current: [first] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [emergency];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[1].fresh.map((a) => a.id), ["w2"]);
  assert.deepEqual(updates[1].changes.get("w2"), { kind: "upgraded" });
  assert.deepEqual(updates[1].continued, []);
});

test("each kind of rise is an upgrade on its own", () => {
  const prior = alert({ id: "p", severity: "Severe", certainty: "Likely", urgency: "Expected", threatTags: {} });
  const up = (o: Partial<WeatherAlert>) => classifyUpdate(prior, { ...prior, id: "n", messageType: "Update", ...o });
  assert.equal(up({}), "continued");
  assert.equal(up({ severity: "Extreme" }), "upgraded");
  assert.equal(up({ certainty: "Observed" }), "upgraded");
  assert.equal(up({ urgency: "Immediate" }), "upgraded");
  assert.equal(up({ threatTags: { thunderstormDamageThreat: "CONSIDERABLE" } }), "upgraded");
  assert.equal(up({ threatTags: { flashFloodDamageThreat: "SOMETHING NWS ADDS LATER" } }), "upgraded");
  // Falling is not a rise.
  assert.equal(up({ severity: "Moderate", certainty: "Possible" }), "continued");
});

test("a later end, or no end, is an extension; an earlier one is not", () => {
  const prior = alert({ id: "p" });
  const next = (ends: Date | null) => ({ ...prior, id: "n", messageType: "Update", ends });
  assert.equal(classifyUpdate(prior, next(new Date("2025-05-20T21:15:00Z"))), "extended");
  assert.equal(classifyUpdate(prior, next(null)), "extended");
  assert.equal(classifyUpdate(prior, next(new Date("2025-05-20T20:30:00Z"))), "continued");
});

test("a different event is a replacement, naming what it replaced", async () => {
  const watch = alert({ id: "a", event: "Tornado Watch", severity: "Severe", certainty: "Possible", threatTags: {} });
  const warn = alert({ id: "b", references: ["a"], messageType: "Update" });
  const script = { current: [watch] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [warn];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[1].changes.get("b"), { kind: "replaced", fromEvent: "Tornado Watch" });
});

test("a quiet reissue is continued, not fresh", async () => {
  const script = { current: [alert({ id: "a" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [alert({ id: "b", references: ["a"], messageType: "Update" })];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[1].fresh, []);
  assert.deepEqual(updates[1].continued.map((a) => a.id), ["b"]);
});

test("an update whose earlier message was never seen here is new", async () => {
  const script = { current: [alert({ id: "b", references: ["never-seen"], messageType: "Update" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  w.stop();
  assert.deepEqual(updates[0].changes.get("b"), { kind: "new" });
});

test("a reissue as a fresh Alert message is never quiet", () => {
  const prior = alert({ id: "p" });
  assert.equal(classifyUpdate(prior, { ...prior, id: "n", messageType: "Alert", references: ["p"] }), "new");
});

test("an update merging two messages is quiet only if quiet against both", async () => {
  const a = alert({ id: "a" });
  const b = alert({ id: "b", certainty: "Observed" });
  const script = { current: [a, b] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  // Matches b, but is a rise over a.
  script.current = [alert({ id: "c", references: ["a", "b"], messageType: "Update", certainty: "Observed" })];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[1].changes.get("c"), { kind: "upgraded" });
});

test("a Cancel is reported as one, and is not severe", async () => {
  const script = { current: [alert({ id: "a" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  const cancel = alert({ id: "x", references: ["a"], messageType: "Cancel" });
  script.current = [cancel];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[1].changes.get("x"), { kind: "cancelled" });
  assert.equal(isSevereAlert(cancel), false);
  assert.equal(updates[1].severeActive, false);
});

test("an expired message is forgotten, so its update is new", async () => {
  const gone = alert({ id: "a", ends: new Date(Date.now() - 60_000), expires: new Date(Date.now() - 60_000) });
  const script = { current: [gone] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [];
  await poll(w);
  script.current = [alert({ id: "b", references: ["a"], messageType: "Update", ends: gone.ends, expires: gone.expires })];
  await poll(w);
  w.stop();
  assert.deepEqual(updates[2].changes.get("b"), { kind: "new" });
});

// ─── Wording ───

test("the toast: what, until when, what to do, where; every line punctuated", () => {
  const t = alertToast(alert({ id: "a" }), { kind: "new" }, CHICAGO, "Moore, OK", NOW);
  assert.equal(t.title, "Tornado Warning");
  assert.equal(t.urgency, "critical");
  assert.deepEqual(t.body.split("\n"), ["Until 3:45 PM CDT.", "TAKE COVER NOW!", "For Moore, OK."]);
  assert.doesNotMatch(t.body, /…|\.\.\./);
});

test("the storm's position goes after what to do, which a cut toast keeps; never on a cancellation", () => {
  const where = "The storm was 7 miles west of you at 2:38 PM, moving east-northeast at 20 miles an hour.";
  const t = alertToast(alert({ id: "a" }), { kind: "new" }, CHICAGO, "Moore, OK", NOW, where);
  assert.deepEqual(t.body.split("\n"), ["Until 3:45 PM CDT.", "TAKE COVER NOW!", where, "For Moore, OK."]);
  assert.equal(alertToast(alert({ id: "a" }), { kind: "cancelled" }, CHICAGO, "Moore, OK", NOW, where).body, "For Moore, OK.");
  const u = motionUpdateToast(alert({ id: "a" }), where, "Moore, OK");
  assert.deepEqual(u, { title: "Tornado Warning, storm update", body: `${where}\nFor Moore, OK.`, urgency: "normal" });
});

test("titles say what changed", () => {
  const a = alert({ id: "a" });
  const title = (c: Parameters<typeof alertToast>[1]) => alertToast(a, c, CHICAGO, null, NOW).title;
  assert.equal(title({ kind: "upgraded" }), "Tornado Warning, upgraded");
  assert.equal(title({ kind: "extended" }), "Tornado Warning, extended");
  assert.equal(title({ kind: "replaced", fromEvent: "Tornado Watch" }), "Tornado Warning, replaces Tornado Watch");
  assert.equal(title({ kind: "cancelled" }), "Tornado Warning, cancelled");
});

test("a cancellation has no end time or instruction, and is not critical", () => {
  const t = alertToast(alert({ id: "a" }), { kind: "cancelled" }, CHICAGO, "Moore, OK", NOW);
  assert.equal(t.body, "For Moore, OK.");
  assert.equal(t.urgency, "normal");
});

test("an instruction too long to say in one sentence is left out, not cut", () => {
  const long = `${"Move to an interior room ".repeat(20)}now.`;
  const t = alertToast(alert({ id: "a", instruction: long }), { kind: "new" }, CHICAGO, "Moore, OK", NOW);
  assert.deepEqual(t.body.split("\n"), ["Until 3:45 PM CDT.", "For Moore, OK."]);
});

test("without a place name, the county list is cut between counties and counted", () => {
  const counties = Array.from({ length: 14 }, (_, i) => `County${i + 1}, OK`).join("; ");
  const t = alertToast(alert({ id: "a", affectedAreaDescription: counties }), { kind: "new" }, CHICAGO, null, NOW);
  const area = t.body.split("\n").at(-1)!;
  assert.match(area, /^County1, OK; .*; and \d+ more areas\.$/);
  assert.ok(area.length <= 160, area);
  assert.doesNotMatch(area, /County\d+, O$|…/);
});

test("until-text: the hazard's end, else the expiry, else further notice; later days are named", () => {
  assert.equal(untilText(alert({ id: "a", ends: null }), CHICAGO, NOW), "Until 3:45 PM CDT");
  assert.equal(untilText(alert({ id: "a", ends: null, expires: null as unknown as Date }), CHICAGO, NOW), "Until further notice");
  assert.equal(untilText(alert({ id: "a", ends: null, untilFurtherNotice: true }), CHICAGO, NOW), "Until further notice");
  assert.match(untilText(alert({ id: "a", ends: new Date("2025-05-21T15:00:00Z") }), CHICAGO, NOW), /^Until Wednesday,? (at )?10:00 AM CDT$/);
  assert.match(untilText(alert({ id: "a", ends: new Date("2025-06-02T15:00:00Z") }), CHICAGO, NOW), /^Until Monday, June 2,? (at )?10:00 AM CDT$/);
});

test("a continued alert is said briefly", () => {
  assert.equal(continuedText(alert({ id: "a" }), CHICAGO, NOW), "Tornado Warning continues until 3:45 PM CDT.");
});

test("the tray names the worst alert first and leaves out cancellations", () => {
  const flood = alert({ id: "f", event: "Flood Advisory", severity: "Minor" });
  const tor = alert({ id: "t" });
  const cancel = alert({ id: "c", event: "Severe Thunderstorm Warning", messageType: "Cancel" });
  assert.deepEqual(traySummary([]), { tooltip: "No alerts", status: "No alerts in effect" });
  assert.deepEqual(traySummary([tor, cancel]), { tooltip: "Tornado Warning in effect", status: "Tornado Warning in effect" });
  assert.equal(traySummary([flood, tor]).tooltip, "2 alerts in effect");
  assert.equal(traySummary([flood, tor]).status, "Alerts in effect: Tornado Warning, Flood Advisory");
});

// ─── Ended ───

test("an alert whose time ran out is reported ended, once", async () => {
  // NOW's alerts end in May 2025, long past by the clock the watcher reads.
  const script = { current: [alert({ id: "w1" }), alert({ id: "adv", event: "Wind Advisory", severity: "Moderate" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  assert.deepEqual(updates[0].ended, []);
  script.current = [];
  await poll(w);
  assert.deepEqual(updates[1].ended.map((a) => a.id), ["w1", "adv"]);
  await poll(w);
  assert.deepEqual(updates[2].ended, [], "not ended again");
  w.stop();
});

test("an alert that leaves the feed before its end has not ended", async () => {
  // A feed hiccup, or NWS removing it early: silence beats a false all-clear.
  const later = new Date(Date.now() + 3_600_000);
  const script = { current: [alert({ id: "w1", ends: later, expires: later })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [];
  await poll(w);
  assert.deepEqual(updates[1].ended, []);
  w.stop();
});

test("an alert replaced or cancelled by a newer message has not ended", async () => {
  const script = { current: [alert({ id: "w1" }), alert({ id: "w2" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [
    alert({ id: "w1b", references: ["w1"], messageType: "Update" }),
    // NWS often lists a cancellation beside what it cancels for a poll.
    alert({ id: "w2" }),
    alert({ id: "w2x", references: ["w2"], messageType: "Cancel" })
  ];
  await poll(w);
  assert.deepEqual(updates[1].ended, []);
  // Then both leave the feed. w2 was told as cancelled, so
  // it does not end a second time, and a Cancel never ends at all.
  script.current = [alert({ id: "w1b", references: ["w1"], messageType: "Update" })];
  await poll(w);
  assert.deepEqual(updates[2].ended, []);
  w.stop();
});

test("a new home does not end the old home's alerts", async () => {
  const script = { current: [alert({ id: "w1" })] };
  const { w, updates } = watcher(script);
  await poll(w, true);
  script.current = [];
  w.setPlace({ ...HOME, id: "elsewhere" });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(updates.at(-1)!.ended, []);
  w.stop();
});

test("an ended warning's toast says so, briefly", () => {
  const t = alertToast(alert({ id: "w1" }), { kind: "ended" }, CHICAGO, "Moore, OK", NOW);
  assert.deepEqual(t, { title: "Tornado Warning, ended", body: "For Moore, OK.", urgency: "normal" });
});
