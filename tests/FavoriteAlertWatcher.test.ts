import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FavoriteAlertWatcher,
  favoriteAlerts,
  favoriteAnnouncement,
  favoriteAlertText,
  favoriteCue,
  isWatchedFavorite,
  placesText,
  type FavoriteAlert
} from "../src/core/alerts/FavoriteAlertWatcher";
import { AlertWatcher, type AlertUpdate, type FreshChange } from "../src/core/alerts/AlertWatcher";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place, WeatherAlert } from "../src/core/types";

const HOME: Place = { id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 }, watchAlerts: true };
const EDMOND: Place = { id: "edmond", name: "Edmond", state: "OK", coord: { lat: 35.65, lon: -97.48 }, watchAlerts: true };
const TULSA: Place = { id: "tulsa", name: "Tulsa", state: "OK", coord: { lat: 36.15, lon: -95.99 } };

function alert(id: string, event: string, extra: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id,
    event,
    headline: `${event} issued May 20 at 2:40PM CDT until May 20 at 3:15PM CDT by NWS Norman OK`,
    severity: "Severe",
    urgency: "Immediate",
    certainty: "Observed",
    onset: null,
    ends: null,
    expires: null,
    description: "",
    instruction: null,
    affectedAreaDescription: "Cleveland, OK; Oklahoma, OK",
    polygon: null,
    affectedZones: [],
    ...extra
  } as unknown as WeatherAlert;
}

const TOR = alert("tor1", "Tornado Warning");
const SVR = alert("svr1", "Severe Thunderstorm Warning");
const WSW = alert("wsw1", "Winter Storm Warning", { severity: "Moderate", urgency: "Expected", certainty: "Likely" });
const WATCH = alert("tow1", "Tornado Watch", { severity: "Severe", urgency: "Future", certainty: "Possible" });
const WIND = alert("wind1", "Wind Advisory", { severity: "Minor", urgency: "Expected", certainty: "Likely" });

function update(fresh: WeatherAlert[], changes: Record<string, FreshChange> = {}, ended: WeatherAlert[] = []): AlertUpdate {
  return {
    alerts: fresh,
    fresh,
    changes: new Map(Object.entries(changes)),
    continued: [],
    ended,
    severeActive: false
  };
}

// --- who is watched --------------------------------------------------------

test("a favorite is not watched until switched on, and home never is here", () => {
  assert.equal(isWatchedFavorite(TULSA), false, "off by default");
  assert.equal(isWatchedFavorite({ ...TULSA, watchAlerts: false }), false);
  assert.equal(isWatchedFavorite(MOORE), true);
  assert.equal(isWatchedFavorite({ ...HOME, watchAlerts: true }), false, "home has the main watcher");
});

// --- what is told -----------------------------------------------------------

test("warnings are told; watches and advisories are not", () => {
  const round = favoriteAlerts([{ place: MOORE, update: update([TOR, WSW, WATCH, WIND]) }], new Set());
  assert.deepEqual(round.map((f) => f.alert.id).sort(), ["tor1", "wsw1"]);
});

test("a PDS watch is a warning-level alert and is told", () => {
  const pds = alert("tow2", "Tornado Watch", {
    description: "THE NWS STORM PREDICTION CENTER HAS ISSUED A\n* TORNADO WATCH FOR PORTIONS OF\n\nTHIS IS A PARTICULARLY DANGEROUS\nSITUATION"
  });
  const round = favoriteAlerts([{ place: MOORE, update: update([pds]) }], new Set());
  assert.deepEqual(round.map((f) => f.alert.id), ["tow2"]);
});

test("an extension is not told; an upgrade, a replacement and a cancellation are", () => {
  const ext = alert("svr2", "Severe Thunderstorm Warning");
  const up = alert("svr3", "Severe Thunderstorm Warning");
  const rep = alert("tor2", "Tornado Warning");
  const can = alert("svr4", "Severe Thunderstorm Warning", { messageType: "Cancel" } as Partial<WeatherAlert>);
  const round = favoriteAlerts(
    [{
      place: MOORE,
      update: update([ext, up, rep, can], {
        svr2: { kind: "extended" },
        svr3: { kind: "upgraded" },
        tor2: { kind: "replaced", fromEvent: "Severe Thunderstorm Warning" },
        svr4: { kind: "cancelled" }
      })
    }],
    new Set()
  );
  assert.deepEqual(round.map((f) => f.alert.id).sort(), ["svr3", "svr4", "tor2"]);
});

test("a fresh alert with no recorded change counts as new", () => {
  const round = favoriteAlerts([{ place: MOORE, update: update([SVR]) }], new Set());
  assert.deepEqual(round[0].change, { kind: "new" });
});

test("an ended warning is told; an ended advisory is not", () => {
  const round = favoriteAlerts([{ place: MOORE, update: update([], {}, [SVR, WIND]) }], new Set());
  assert.equal(round.length, 1);
  assert.equal(round[0].alert.id, "svr1");
  assert.deepEqual(round[0].change, { kind: "ended" });
});

test("a message home already reported is left to home", () => {
  const round = favoriteAlerts(
    [{ place: MOORE, update: update([TOR, SVR], {}, [WSW]) }],
    new Set(["tor1", "wsw1"])
  );
  assert.deepEqual(round.map((f) => f.alert.id), ["svr1"]);
});

test("a warning covering two favorites is told once, naming both in list order", () => {
  const round = favoriteAlerts(
    [
      { place: MOORE, update: update([TOR]) },
      { place: EDMOND, update: update([TOR, SVR]) }
    ],
    new Set()
  );
  assert.equal(round.length, 2);
  const tor = round.find((f) => f.alert.id === "tor1")!;
  assert.deepEqual(tor.places.map((p) => p.id), ["moore", "edmond"]);
  const svr = round.find((f) => f.alert.id === "svr1")!;
  assert.deepEqual(svr.places.map((p) => p.id), ["edmond"]);
});

test("the same favorite is not named twice for one warning", () => {
  const round = favoriteAlerts(
    [
      { place: EDMOND, update: update([TOR]) },
      { place: MOORE, update: update([TOR], {}, [TOR]) }
    ],
    new Set()
  );
  assert.deepEqual(round[0].places.map((p) => p.id), ["edmond", "moore"]);
});

test("the most urgent comes first: emergency, then act now, then prepare", () => {
  const emergency = alert("tor9", "Tornado Warning", {
    description: "...TORNADO EMERGENCY FOR MOORE...",
    threatTags: { tornadoDamageThreat: "CATASTROPHIC" }
  } as Partial<WeatherAlert>);
  const orders = [
    [WSW, SVR, emergency], [WSW, emergency, SVR], [SVR, WSW, emergency],
    [SVR, emergency, WSW], [emergency, WSW, SVR], [emergency, SVR, WSW]
  ];
  for (const order of orders) {
    const round = favoriteAlerts([{ place: MOORE, update: update(order) }], new Set());
    assert.deepEqual(round.map((f) => f.alert.id), ["tor9", "svr1", "wsw1"], order.map((a) => a.id).join(","));
  }
});

// --- words -----------------------------------------------------------------

test("places are named with their state, joined the way they are spoken", () => {
  assert.equal(placesText([MOORE]), "Moore, OK");
  assert.equal(placesText([MOORE, EDMOND]), "Moore, OK and Edmond, OK");
  assert.equal(placesText([MOORE, EDMOND, TULSA]), "Moore, OK, Edmond, OK and Tulsa, OK");
  assert.equal(placesText([]), "");
  assert.equal(placesText([{ ...MOORE, state: "" }]), "Moore", "no dangling comma without a state");
});

test("each alert says what, where and how it changed", () => {
  const f = (change: FavoriteAlert["change"]): FavoriteAlert => ({ alert: TOR, change, places: [MOORE] });
  assert.equal(favoriteAlertText(f({ kind: "new" })), "Tornado Warning for Moore, OK");
  assert.equal(favoriteAlertText(f({ kind: "upgraded" })), "Tornado Warning for Moore, OK");
  assert.equal(favoriteAlertText(f({ kind: "cancelled" })), "Tornado Warning for Moore, OK has been cancelled");
  assert.equal(favoriteAlertText(f({ kind: "ended" })), "Tornado Warning for Moore, OK has ended");
});

test("one short utterance for the round, and none for an ended warning alone", () => {
  const tor: FavoriteAlert = { alert: TOR, change: { kind: "new" }, places: [MOORE, EDMOND] };
  const svr: FavoriteAlert = { alert: SVR, change: { kind: "new" }, places: [EDMOND] };
  const ended: FavoriteAlert = { alert: WSW, change: { kind: "ended" }, places: [MOORE] };
  assert.equal(favoriteAnnouncement([tor]), "Tornado Warning for Moore, OK and Edmond, OK.");
  assert.equal(
    favoriteAnnouncement([tor, svr, ended]),
    "2 warnings at your favorites. Tornado Warning for Moore, OK and Edmond, OK. Severe Thunderstorm Warning for Edmond, OK."
  );
  assert.equal(favoriteAnnouncement([ended]), null);
  assert.equal(favoriteAnnouncement([]), null);
});

test("the round's sound is the most urgent, and an end is the all-clear", () => {
  assert.equal(favoriteCue([{ alert: WSW, change: { kind: "ended" }, places: [MOORE] }]), "allClear");
  assert.equal(
    favoriteCue([
      { alert: WSW, change: { kind: "new" }, places: [MOORE] },
      { alert: TOR, change: { kind: "new" }, places: [MOORE] }
    ]),
    "actNow"
  );
  assert.equal(favoriteCue([{ alert: SVR, change: { kind: "cancelled" }, places: [MOORE] }]), "allClear");
  assert.equal(favoriteCue([]), null);
});

// --- the watcher -------------------------------------------------------------

function fakeWeather(byPlace: Record<string, WeatherAlert[] | Error>, calls: string[] = []) {
  return {
    getActiveAlerts: async (p: Place) => {
      calls.push(p.id);
      const r = byPlace[p.id] ?? [];
      if (r instanceof Error) throw r;
      return r;
    }
  } as unknown as WeatherService;
}

test("setPlace without a refresh fetches nothing", async () => {
  const calls: string[] = [];
  const w = new AlertWatcher(fakeWeather({}, calls), 60 * 60_000);
  w.setPlace(MOORE, false);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, []);
  assert.ok(await w.check(), "check() still polls");
  assert.deepEqual(calls, ["moore"]);
});

test("only switched-on favorites are polled, and nothing at all when none are", async () => {
  const calls: string[] = [];
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: [TOR] }, calls));
  fw.sync([HOME, TULSA]);
  assert.deepEqual(await fw.poll(new Set()), []);
  assert.deepEqual(calls, []);
  fw.sync([HOME, MOORE, TULSA]);
  assert.deepEqual(fw.watching().map((p) => p.id), ["moore"]);
  const round = await fw.poll(new Set());
  assert.deepEqual(calls, ["moore"]);
  assert.deepEqual(round.map((f) => f.alert.id), ["tor1"]);
});

test("a warning is told on the first round and not again", async () => {
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: [TOR] }));
  fw.sync([HOME, MOORE]);
  assert.equal((await fw.poll(new Set())).length, 1);
  assert.equal((await fw.poll(new Set())).length, 0);
});

test("a re-sync with the place still on keeps its watcher, so nothing is told again", async () => {
  // Every store change re-syncs: adding another favorite must not re-announce
  // the warnings already told at this one.
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: [TOR] }));
  fw.sync([HOME, MOORE]);
  assert.equal((await fw.poll(new Set())).length, 1);
  fw.sync([HOME, { ...MOORE, name: "Moore City" }, TULSA]);
  assert.deepEqual(fw.watching().map((p) => p.name), ["Moore City"], "the new details are kept");
  assert.equal((await fw.poll(new Set())).length, 0);
});

test("switched off and on again, a place starts afresh and its warnings are told", async () => {
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: [TOR] }));
  fw.sync([HOME, MOORE]);
  await fw.poll(new Set());
  fw.sync([HOME, { ...MOORE, watchAlerts: false }]);
  assert.deepEqual(fw.watching(), []);
  fw.sync([HOME, MOORE]);
  assert.equal((await fw.poll(new Set())).length, 1);
});

test("a favorite that becomes home stops being watched here", async () => {
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: [TOR] }));
  fw.sync([HOME, MOORE]);
  fw.sync([{ ...HOME, isHome: false }, { ...MOORE, isHome: true }]);
  assert.deepEqual(fw.watching(), []);
});

test("a place that fails to load is skipped; the others are still told", async () => {
  const fw = new FavoriteAlertWatcher(fakeWeather({ moore: new Error("503"), edmond: [SVR] }));
  fw.sync([HOME, MOORE, EDMOND]);
  const round = await fw.poll(new Set());
  assert.deepEqual(round.map((f) => [f.alert.id, f.places.map((p) => p.id)]), [["svr1", ["edmond"]]]);
});

test("a favorite switched off while a round is out is left out of it", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const weather = {
    getActiveAlerts: async () => { await gate; return [TOR]; }
  } as unknown as WeatherService;
  const fw = new FavoriteAlertWatcher(weather);
  fw.sync([HOME, MOORE]);
  const pending = fw.poll(new Set());
  fw.sync([HOME, { ...MOORE, watchAlerts: false }]);
  release();
  assert.deepEqual(await pending, []);
});

test("a round asked for while one is out answers nothing, so nothing is told twice", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const calls: string[] = [];
  const weather = {
    getActiveAlerts: async (p: Place) => { calls.push(p.id); await gate; return [TOR]; }
  } as unknown as WeatherService;
  const fw = new FavoriteAlertWatcher(weather);
  fw.sync([HOME, MOORE]);
  const first = fw.poll(new Set());
  assert.deepEqual(await fw.poll(new Set()), []);
  release();
  assert.equal((await first).length, 1);
  assert.deepEqual(calls, ["moore"]);
  // And the guard lets go afterwards.
  assert.deepEqual(await fw.poll(new Set()), []);
  assert.deepEqual(calls, ["moore", "moore"]);
});
