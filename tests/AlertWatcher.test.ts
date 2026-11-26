import { test } from "node:test";
import assert from "node:assert/strict";
import { AlertWatcher, isSevereAlert } from "../src/core/alerts/AlertWatcher";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place, WeatherAlert } from "../src/core/types";

const HOME: Place = { id: "home", name: "Testville, TN", coord: { lat: 36, lon: -82 }, isHome: true };
const AWAY: Place = { id: "away", name: "Elsewhere, OH", coord: { lat: 40, lon: -83 }, isHome: false };

function alert(id: string, severity: WeatherAlert["severity"] = "Moderate"): WeatherAlert {
  return {
    id,
    event: "Test Alert",
    headline: `headline ${id}`,
    severity,
    urgency: "Expected",
    certainty: "Likely",
    onset: null,
    ends: null,
    description: "",
    instruction: null,
    affectedAreaDescription: "Test County",
    polygon: null,
    affectedZones: []
  } as unknown as WeatherAlert;
}

function makeWatcher(script: { current: WeatherAlert[] | Error }) {
  const weather = {
    getActiveAlerts: async () => {
      if (script.current instanceof Error) throw script.current;
      return script.current;
    }
  } as unknown as WeatherService;
  // Long poll interval — tests drive refresh() manually.
  return new AlertWatcher(weather, 60 * 60_000);
}

test("first poll reports all alerts as fresh; second poll reports none", async () => {
  const script = { current: [alert("a1"), alert("a2")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  const updates: { fresh: number; total: number }[] = [];
  w.subscribe((u) => updates.push({ fresh: u.fresh.length, total: u.alerts.length }));
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  await w.refresh();
  w.stop();
  assert.deepEqual(updates[0], { fresh: 2, total: 2 });
  assert.deepEqual(updates[1], { fresh: 0, total: 2 }, "already-seen alerts are not fresh");
});

test("a newly-appearing alert is fresh; severeActive tracks severity", async () => {
  const script = { current: [alert("a1")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  const seen: { freshIds: string[]; severe: boolean }[] = [];
  w.subscribe((u) => seen.push({ freshIds: u.fresh.map((a) => a.id), severe: u.severeActive }));
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  script.current = [alert("a1"), alert("tor", "Extreme")];
  await w.refresh();
  w.stop();
  assert.deepEqual(seen[1].freshIds, ["tor"]);
  assert.equal(seen[0].severe, false);
  assert.equal(seen[1].severe, true);
});

test("setPlace resets the seen-set so active alerts re-announce at the new home", async () => {
  const script = { current: [alert("a1", "Severe")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  const freshCounts: number[] = [];
  w.subscribe((u) => freshCounts.push(u.fresh.length));
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  w.setPlace(AWAY);
  await new Promise((r) => setTimeout(r, 10));
  w.stop();
  assert.deepEqual(freshCounts, [1, 1], "same alert id is fresh again after moving");
});

test("setPlace with the same place id is a no-op (no duplicate announcements)", async () => {
  const script = { current: [alert("a1")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  let updates = 0;
  w.subscribe(() => updates++);
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  w.setPlace({ ...HOME });
  await new Promise((r) => setTimeout(r, 10));
  w.stop();
  assert.equal(updates, 1);
});

test("a failed poll keeps previous state and emits nothing", async () => {
  const script = { current: [alert("a1")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  let updates = 0;
  w.subscribe(() => updates++);
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  script.current = new Error("NWS outage");
  await w.refresh();
  // Recovery: the alert is still known (not re-announced as fresh).
  script.current = [alert("a1")];
  const freshOnRecovery: number[] = [];
  w.subscribe((u) => freshOnRecovery.push(u.fresh.length));
  await w.refresh();
  w.stop();
  assert.equal(updates, 2, "error poll emitted nothing");
  assert.deepEqual(freshOnRecovery, [0], "seen-set survived the outage");
});

test("isSevereAlert covers Severe and Extreme only", () => {
  assert.equal(isSevereAlert(alert("x", "Severe")), true);
  assert.equal(isSevereAlert(alert("x", "Extreme")), true);
  assert.equal(isSevereAlert(alert("x", "Moderate")), false);
});

// ─── Polling, and polls that finish too late ───

/** A service whose polls the test answers by hand, recording each place asked about. */
function manualWatcher(pollMs = 60 * 60_000) {
  const asked: string[] = [];
  const pending: ((alerts: WeatherAlert[]) => void)[] = [];
  const weather = {
    // `?.` so a call with no place is recorded rather than thrown, which
    // refresh() would swallow and hide.
    getActiveAlerts: (place: Place | null) => {
      asked.push(place?.id ?? "(no place)");
      return new Promise<WeatherAlert[]>((resolve) => pending.push(resolve));
    }
  } as unknown as WeatherService;
  const w = new AlertWatcher(weather, pollMs);
  const fresh: string[][] = [];
  w.subscribe((u) => fresh.push(u.fresh.map((a) => a.id)));
  /** Answer the oldest outstanding poll, then let the watcher handle it. */
  const answer = async (alerts: WeatherAlert[]) => {
    pending.shift()!(alerts);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { w, asked, fresh, answer };
}

test("the watcher keeps polling, once per interval", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { w, asked } = manualWatcher(60_000);
  w.start(HOME);
  assert.equal(asked.length, 1, "polls at once on start");
  t.mock.timers.tick(59_999);
  assert.equal(asked.length, 1);
  t.mock.timers.tick(1);
  assert.equal(asked.length, 2, "a warning issued after launch must still be found");
  t.mock.timers.tick(60_000);
  assert.equal(asked.length, 3);
  w.stop();
  t.mock.timers.tick(180_000);
  assert.equal(asked.length, 3, "stop halts polling");
});

test("starting twice does not double the polling", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { w, asked } = manualWatcher(60_000);
  w.start(HOME);
  w.start(AWAY);
  t.mock.timers.tick(60_000);
  assert.deepEqual(asked, ["home", "home"], "the second start is ignored, place and all");
  w.stop();
});

test("a poll for the old home that finishes after a move is thrown away", async () => {
  const { w, asked, fresh, answer } = manualWatcher();
  w.start(HOME);
  w.setPlace(AWAY);
  assert.deepEqual(asked, ["home", "away"]);
  // The old home's poll lands second-to-last but must not be announced:
  // these are not warnings for where the user now is.
  await answer([alert("home-warning", "Extreme")]);
  await answer([alert("away-advisory")]);
  assert.deepEqual(fresh, [["away-advisory"]]);
  w.stop();
});

test("a poll that finishes after stop is thrown away", async () => {
  const { w, fresh, answer } = manualWatcher();
  w.start(HOME);
  w.stop();
  await answer([alert("a1")]);
  assert.deepEqual(fresh, []);
});

test("refresh before any place is set asks for nothing", async () => {
  const { w, asked, fresh } = manualWatcher();
  await w.refresh();
  assert.deepEqual([asked, fresh], [[], []]);
});

test("an unsubscribed listener hears no more updates", async () => {
  const script = { current: [alert("a1")] as WeatherAlert[] | Error };
  const w = makeWatcher(script);
  let calls = 0;
  const off = w.subscribe(() => calls++);
  w.start(HOME);
  await new Promise((r) => setTimeout(r, 10));
  off();
  script.current = [alert("a1"), alert("a2")];
  await w.refresh();
  w.stop();
  assert.equal(calls, 1);
});
