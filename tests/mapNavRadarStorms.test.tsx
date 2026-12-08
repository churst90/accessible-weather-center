// Import the DOM shim before anything that touches React or `document`.
import type { LightningCheck } from "../src/radar/glm/lightningWatch";
import type { ProbSevereCheck } from "../src/radar/probsevere/chances";
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { RADAR_STORMS_HINT, type RadarStormSource } from "../src/ui/mapnav/RadarStormsMode";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { StormTracker, type TrackedStorm } from "../src/radar/level3/storms";
import type { RadarStormsNow } from "../src/radar/level3/service";
import type { NarrationPlace } from "../src/radar/level3/narrate";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";
import { reportAt, type ReportAt, type StormReport } from "../src/radar/reports/stormReports";

/**
 * Map Navigation's Storms mode: the radars' own storms, fed the Paducah scans
 * from the night of the Mayfield tornado, timed as if they had just landed.
 * The order holds while the list is open; the letters ask about the storm.
 */

const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const PLACE: Place = { id: "home", name: "Mayfield", state: "KY", coord: MAYFIELD.coord, timeZone: "America/Chicago", isHome: true };

/** A scan from the fixtures, its time moved to `minutesAgo` before now. */
function scan(stamp: string, minutesAgo: number): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: new Date(Date.now() - minutesAgo * 60_000), products };
}

function source() {
  let now: RadarStormsNow = { state: "waiting", storms: [], radars: ["Paducah"], newest: null };
  const fns = new Set<() => void>();
  const src: RadarStormSource = {
    storms: () => now,
    subscribeStorms: (fn) => { fns.add(fn); return () => fns.delete(fn); },
    radarName: () => "Paducah"
  };
  const tracker = new StormTracker("KPAH");
  const land = (s: Level3Scan): TrackedStorm[] => {
    const active = tracker.update(s).active;
    now = { state: "ready", storms: active, radars: ["Paducah"], newest: s.scanTime };
    act(() => { for (const fn of fns) fn(); });
    return active;
  };
  const set = (next: RadarStormsNow) => {
    now = next;
    act(() => { for (const fn of fns) fn(); });
  };
  return { src, land, set };
}

function mapNav(radar: RadarStormSource, extra: { recentReports?: () => StormReport[]; reports?: () => Promise<ReportAt[]>; stormLightning?: LightningCheck; stormModel?: ProbSevereCheck } = {}) {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const scanner = {
    getSnapshot: () => ({ storms: [] }),
    subscribe: () => () => {},
    probeAt: () => ({ cell: null, nearestStorm: null, stormDistanceMi: null })
  } as unknown as StormScanner;
  const weather = {
    getActiveAlerts: async () => [],
    getRadarSites: async () => [],
    reverseGeocode: () => new Promise(() => {})
  } as unknown as WeatherService;
  const rv = { getManifest: async () => ({ host: "", radar: { past: [], nowcast: [] } }) } as unknown as RainViewerClient;
  const settings = new SettingsStore();
  settings.update({ radarWording: "plain" });
  const m = mount(
    <MapNavView place={PLACE} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={settings} radar={radar} radarPlaces={() => [MAYFIELD]} {...extra} active />
  );
  return { m, said, settings };
}

function key(k: string, target: EventTarget = document.activeElement ?? document.body): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => { target.dispatchEvent(e); });
  return e;
}

const listbox = () => document.querySelector('[role="listbox"]') as HTMLElement;
const selected = () => document.getElementById(listbox().getAttribute("aria-activedescendant")!)!;

test("while the scans come in, the panel says so; the first ones move focus into the list and are counted", async () => {
  const s = source();
  const { m, said } = mapNav(s.src);
  try {
    await settle();
    assert.match(said[0], /^Map navigation for Mayfield\. Getting the storms from the radars\. 0 alerts\. Currently in Storms mode\./);
    const panel = document.getElementById("mapnav-panel")!;
    assertFocused(panel);
    assert.equal(document.getElementById(panel.getAttribute("aria-describedby")!)!.textContent, "Getting the storms from the radars.");
    said.length = 0;
    key("ArrowDown");
    assert.deepEqual(said, ["Getting the storms from the radars."], "a key on the empty list is answered");

    s.set({ state: "ready", storms: [], radars: [], newest: new Date() });
    await settle();
    assert.match(panel.textContent!, /No storms on the radars\./, "no radar named, no gap");
    s.set({ state: "ready", storms: [], radars: ["Paducah"], newest: new Date(), quiet: [{ site: "KHPX", text: "No new scan from the Fort Campbell radar in 40 minutes." }] });
    await settle();
    said.length = 0;
    key("v");
    assert.match(said.join(" "), /No new scan from the Fort Campbell radar in 40 minutes\./, "V on no storms says the quiet radar");

    s.set({ state: "unreachable", storms: [], radars: ["Paducah"], newest: null });
    await settle();
    assert.match(panel.textContent!, /The radars can't be reached right now; trying again automatically\./);

    said.length = 0;
    s.land(scan("03_23_49", 2));
    await settle();
    assertFocused(listbox(), "focus into the list");
    assert.equal(listbox().getAttribute("aria-label"), "Storms");
    assert.equal(document.getElementById(listbox().getAttribute("aria-describedby")!)!.textContent, RADAR_STORMS_HINT);
    assert.deepEqual(said, ["34 storms on radar."]);
    const label = selected().getAttribute("aria-label")!;
    assert.match(label, /^Storm W0: possible tornado, hail 2 inches, 5 miles north-northeast, moving east-northeast \d+ miles an hour\.$/, "most urgent first");
    assert.ok(label.split(" ").length <= 20, label);
    assert.equal(selected().querySelector(".ws-map-nav-code")!.textContent, "TVS", "shorthand for the eye");
    assert.ok([...selected().children].every((c) => c.getAttribute("aria-hidden") === "true"));
  } finally {
    m.unmount();
  }
});

test("the letters ask about the selected storm; P goes back three scans at a time", async () => {
  const s = source();
  s.land(scan("03_23_49", 8));
  s.land(scan("03_29_39", 2));
  const { m, said } = mapNav(s.src);
  try {
    await settle();
    assert.match(said[0], /^Map navigation for Mayfield\. 34 storms on radar\. /);
    assertFocused(listbox(), "storms already in: focus goes straight into the list");
    assert.equal(said.length, 1, "the count is said once, on entry");
    const ask = (k: string) => { said.length = 0; key(k, listbox()); return said.join(" "); };
    assert.match(ask("r"), /^Possible tornado: very tight rotation reaching down /);
    assert.match(ask("h"), /^Hail up to 2 inches, hen egg size\./);
    assert.match(ask("s"), /^Tops /);
    assert.match(ask("t"), /^Over the last 6 minutes: /);
    assert.match(ask("v"), /^Seen from Paducah radar, \d+:\d\d [AP]M scan, 2 minutes ago\./);
    assert.doesNotMatch(ask("v"), /minutes old/, "fresh scans aren't called old");
    assert.match(ask("p"), /First seen /, "two scans: one page");
    const quiet = { site: "KPAH", text: "No new scan from the Paducah radar in 30 minutes." };
    const other = { site: "KHPX", text: "No new scan from the Fort Campbell radar in 40 minutes." };
    s.set({ ...s.src.storms(), quiet: [other] });
    assert.match(ask("v"), /up there\. No new scan from the Fort Campbell radar in 40 minutes\.$/, "another radar's silence too");
    s.set({ ...s.src.storms(), quiet: [other, quiet] });
    assert.match(ask("v"), / No new scan from the Paducah radar in 30 minutes\. No new scan from the Fort Campbell radar in 40 minutes\.$/, "its own radar's first");
    assert.match(ask("Enter"), / No new scan from the Paducah radar in 30 minutes\. No new scan from the Fort Campbell radar in 40 minutes\.$/);
    s.set({ ...s.src.storms(), quiet: [] });
    assert.match(ask("Enter"), /^Storm W0: possible tornado.*Seen from Paducah radar/);
    assert.equal(ask("l"), "Lightning isn't read. Turn on Announce lightning near your places, in Settings, What to tell me.");
    const shifted = new KeyboardEvent("keydown", { key: "R", shiftKey: true, bubbles: true, cancelable: true });
    act(() => { listbox().dispatchEvent(shifted); });
    assert.equal(shifted.defaultPrevented, false, "Shift+letter is left alone");
  } finally {
    m.unmount();
  }
});

test("L says the selected storm's lightning while lightning near places is on", async () => {
  const s = source();
  s.land(scan("03_29_39", 2));
  const asked: string[] = [];
  const rates: Array<ReturnType<NonNullable<LightningCheck["stormRate"]>>> = [
    { now: 18, before: 6, minutesAgo: 10, covered: 14, lastFlashAt: Date.now() },
    { now: 0, before: 3, minutesAgo: 10, covered: 14, lastFlashAt: Date.now() - 7 * 60_000 },
    "far"
  ];
  const stormLightning: LightningCheck = {
    busy: false,
    check: async () => [],
    forget() {},
    stormRate: (storm) => (asked.push(storm.id), rates.shift() ?? null)
  };
  const { m, said, settings } = mapNav(s.src, { stormLightning });
  try {
    await settle();
    settings.update({ lightningNearPlaces: true });
    const ask = (k: string) => { said.length = 0; key(k, listbox()); return said.join(" "); };
    assert.equal(ask("l"), "Lightning: 18 flashes a minute, up from 6 ten minutes ago.");
    assert.equal(ask("l"), "No lightning seen in the last 5 minutes.");
    assert.equal(ask("l"), "Lightning is read only for storms within 50 miles of home or a favorite.");
    assert.equal(ask("l"), "No lightning read for this storm yet.");
    assert.deepEqual(asked, ["W0", "W0", "W0", "W0"], "the selected storm");
  } finally {
    m.unmount();
  }
});

test("C says the selected storm's chances from NOAA's storm model while it's on", async () => {
  const s = source();
  s.land(scan("03_29_39", 2));
  const asked: string[] = [];
  const answers: Array<ReturnType<ProbSevereCheck["chances"]>> = ["none", "far"];
  const stormModel: ProbSevereCheck = { check: async () => [], forget() {}, chances: (storm) => (asked.push(storm.id), answers.shift() ?? null) };
  const { m, said, settings } = mapNav(s.src, { stormModel });
  try {
    await settle();
    const ask = (k: string) => { said.length = 0; key(k, listbox()); return said.join(" "); };
    assert.equal(ask("c"), "NOAA's storm model has no estimate for this storm.", "on at first");
    assert.equal(ask("c"), "NOAA's storm model is read only for storms within 50 miles of home or a favorite.");
    assert.equal(ask("c"), "No recent estimate from NOAA's storm model.");
    assert.deepEqual(asked, ["W0", "W0", "W0"], "the selected storm");
    settings.update({ probSevere: false });
    assert.equal(ask("c"), "NOAA's storm chances aren't read. Turn on Announce NOAA's storm chances (ProbSevere), in Settings, What to tell me.");
    assert.equal(asked.length, 3, "not asked while off");
  } finally {
    m.unmount();
  }
});

test("the order holds as scans land: the selection stays on its storm, and a storm that goes is marked and said once", async () => {
  const s = source();
  const first = s.land(scan("03_23_49", 8));
  const firstIds = first.map((x) => x.id);
  const { m, said } = mapNav(s.src);
  try {
    await settle();
    const ids = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.id);
    // Select a storm that the next scan drops.
    const tracker = new StormTracker("KPAH");
    tracker.update(scan("03_23_49", 8));
    const nextIds = new Set(tracker.update(scan("03_29_39", 2)).active.map((x) => x.id));
    const goner = firstIds.find((id) => !nextIds.has(id));
    assert.ok(goner, "the second scan drops a storm");
    const order = ids();
    const at = order.findIndex((id) => id.endsWith(`_${goner}_`) || id.includes(`_${goner}_`));
    assert.ok(at > 0, goner);
    for (let i = 0; i < at; i++) key("ArrowDown", listbox());
    await settle();
    const was = selected().id;
    said.length = 0;
    s.land(scan("03_29_39", 2));
    await settle();
    assert.equal(selected().id, was, "the selection stays on its storm");
    assert.deepEqual(ids().slice(0, order.length), order, "nothing moved");
    assert.match(selected().getAttribute("aria-label")!, new RegExp(`^Storm ${goner}, no longer tracked\\. Last seen `));
    assert.deepEqual(said, [`Storm ${goner} is no longer tracked.`]);
    assert.equal(selected().querySelector(".ws-map-nav-code")!.textContent, "Gone");
    said.length = 0;
    key("r", listbox());
    assert.match(said[0], /no longer tracked/, "a gone storm has only its brief");
  } finally {
    m.unmount();
  }
});

test("O sorts nearest first, keeping the storm selected, and is kept for the session", async () => {
  const s = source();
  s.land(scan("03_23_49", 2));
  const { m, said } = mapNav(s.src);
  try {
    await settle();
    said.length = 0;
    key("o", listbox());
    assert.match(said[0], /^Nearest first\. Storm W0, \d+ of 34\.$/);
    assert.match(document.getElementById("mapnav-panel")!.textContent!, /34 storms on radar, nearest first\./);
  } finally {
    m.unmount();
  }
  const again = mapNav(s.src);
  try {
    await settle();
    assert.match(document.getElementById("mapnav-panel")!.textContent!, /nearest first/, "the order chosen is kept");
    again.said.length = 0;
    key("o", listbox());
    assert.match(again.said[0], /^Most urgent first\. Storm W0, 1 of 34\.$/);
  } finally {
    again.m.unmount();
  }
});

test("old scans are said to be old, on entry, in the panel and on V", async () => {
  const s = source();
  s.land(scan("03_23_49", 22));
  const { m, said } = mapNav(s.src);
  try {
    await settle();
    assert.match(said[0], /34 storms on radar\. Newest radar scan is 22 minutes old\./);
    assert.match(document.getElementById("mapnav-panel")!.textContent!, /Newest radar scan is 22 minutes old\./);
    said.length = 0;
    key("v", listbox());
    assert.match(said[0], /22 minutes ago\..*Newest radar scan is 22 minutes old\.$/);
  } finally {
    m.unmount();
  }
});

test("a tornado reported under a storm sorts it with the tornado signatures, ends its brief, and is in Enter; the report names the storm", async () => {
  const s = source();
  s.land(scan("03_23_49", 8));
  const active = s.land(scan("03_29_39", 2));
  const p0 = active.find((x) => x.id === "P0")!.history[1];
  const tornado: StormReport = {
    kind: "tornado", at: new Date(Date.now() - 2 * 60_000), coord: p0.cell.position.coord, magnitude: null, qualifier: null,
    source: "TRAINED SPOTTER", town: "Princeton", state: "KY", county: "Caldwell", remark: "Brief touchdown in a field."
  };
  const { m, said } = mapNav(s.src, { recentReports: () => [tornado], reports: async () => [reportAt(tornado, [MAYFIELD])!] });
  try {
    await settle();
    assert.match(selected().getAttribute("aria-label")!, /^Storm W0: /, "the nearer of the two first");
    key("ArrowDown", listbox());
    assert.match(selected().getAttribute("aria-label")!, /^Storm P0: moderate rotation, .* miles an hour, tornado reported 2 minutes ago\.$/);
    said.length = 0;
    key("Enter", listbox());
    assert.match(said.join(" "), /Storm report near its track: tornado at \d+:\d+ [AP]M near Princeton, by a trained spotter\. Seen from Paducah radar/);

    key("PageUp", listbox());
    key("PageUp");
    key("PageUp");
    await settle();
    said.length = 0;
    key("Enter");
    assert.match(said.join(" "), /^Tornado reported .*, by a trained spotter\. Storm P0 on Paducah radar was under a mile from there at the time\. It is .*\. The report says: Brief touchdown in a field\.$/);
  } finally {
    m.unmount();
  }
});
