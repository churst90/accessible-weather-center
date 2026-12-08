// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { parseQuakes, quakeAt, quakeBrief, quakeDetail, type QuakeAt } from "../src/core/quakes/quake";
import type { QuakeList } from "../src/core/quakes/QuakeWatcher";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

/**
 * Map Navigation's Earthquakes mode: the past week's quakes near the user's
 * places, fetched on each switch to it, walked like the discussions, Enter
 * for the shaking, the estimate and whether it has been reviewed.
 */

const HOME: Place = {
  id: "home", name: "Memphis", state: "TN", coord: { lat: 35.15, lon: -90.05 },
  isHome: true, timeZone: "America/Chicago"
};
const QUAKES = parseQuakes(JSON.parse(readFileSync("tests/fixtures/quakes/usgs-near-st-louis.json", "utf8")));
const LIST: QuakeAt[] = QUAKES.map((q) => quakeAt(q, HOME));

function mapNav(get: () => Promise<QuakeAt[] | QuakeList>) {
  const list = async (): Promise<QuakeList> => {
    const got = await get();
    return Array.isArray(got) ? { quakes: got, missed: [] } : got;
  };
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
  const m = mount(
    <MapNavView place={HOME} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={new SettingsStore()} quakes={list} active />
  );
  return { m, said };
}

function key(k: string): void {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
}

const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLElement;

async function toQuakes(): Promise<void> {
  await settle();
  key("PageDown");
  key("PageDown");
  key("PageDown");
  key("PageDown");
  await settle();
  assert.equal(tab("Earthquakes").getAttribute("aria-selected"), "true");
}

test("the fifth mode, before the grid, lists the quakes newest first, each read as its brief", async () => {
  const { m } = mapNav(async () => LIST);
  try {
    assert.deepEqual(
      [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent),
      ["Storms", "Rain and snow", "Alerts", "Discussions", "Earthquakes", "Storm reports", "Replay", "Grid Explorer"]
    );
    await toQuakes();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Earthquakes");
    assertFocused(list, "focus follows the mode");
    const opts = [...document.querySelectorAll('[role="option"]')];
    assert.equal(opts.length, 8);
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!)!;
    assert.equal(opt, opts[0]);
    assert.match(opt.getAttribute("aria-label")!, /^Magnitude 2\.3, \d+ miles \w+ of home, 6 miles deep, .*near Tiptonville, Tennessee\. 2 people reported feeling it\.$/);
    assert.match(opt.textContent!, /Magnitude 2\.3near Tiptonville, Tennessee/);
    // The count is beside the description, not in it: the list is fetched
    // again on each visit, and NVDA says a changed description over again.
    const hint = document.getElementById(list.getAttribute("aria-describedby")!)!;
    assert.match(hint.textContent!, /^Up and down arrows walk the earthquakes; Enter for details\.$/);
    assert.match(hint.parentElement!.textContent!, /8 earthquakes in the past 7 days, magnitude 2 and up, newest first/);
  } finally {
    m.unmount();
  }
});

test("arrows walk them and Enter reads the detail of the one landed on", async () => {
  const { m, said } = mapNav(async () => LIST);
  try {
    await toQuakes();
    key("ArrowDown");
    key("ArrowDown");
    said.length = 0;
    key("Enter");
    assert.equal(said.length, 1);
    assert.match(said[0], /^Magnitude 3\.1, .*near Dyersburg, Tennessee\. 75 people reported feeling it\. /);
    assert.match(said[0], /Reviewed by a seismologist\.$/);
    assert.equal(said[0].split(" Reviewed")[0], quakeDetail(LIST[2], Date.now()).split(" Reviewed")[0]);
    key("End");
    said.length = 0;
    key("ArrowDown");
    assert.deepEqual(said, [`${quakeBrief(LIST[7], Date.now())} 8 of 8.`], "clamped at the end: said");
  } finally {
    m.unmount();
  }
});

test("while fetching it says so; with none, it says how far it looked and how to add a favorite", async () => {
  let answer: (l: QuakeAt[]) => void = () => {};
  const { m, said } = mapNav(() => new Promise((r) => { answer = r; }));
  try {
    await toQuakes();
    const panel = document.getElementById("mapnav-panel")!;
    assert.match(panel.textContent!, /Loading earthquakes from the US Geological Survey/);
    // Focused and empty, its words are its description, or NVDA says only
    // "property page".
    assert.match(document.getElementById(panel.getAttribute("aria-describedby")!)!.textContent!, /Loading earthquakes/);
    said.length = 0;
    key("ArrowDown");
    assert.match(said.join(" "), /Loading earthquakes/);
    said.length = 0;
    await act(async () => { answer([]); });
    await settle();
    assert.match(panel.textContent!, /No earthquakes of magnitude 2 or more within 250 miles of your places in the past 7 days/);
    assert.match(said.join(" "), /No earthquakes of magnitude 2/, "the change under focus is said");
    assert.equal(panel.getAttribute("tabindex"), "0", "the empty panel takes focus itself");
    said.length = 0;
    key("ArrowDown");
    assert.match(said.join(" "), /E in Favorites/);
  } finally {
    m.unmount();
  }
});

test("a list that arrives while the panel holds focus takes it", async () => {
  let answer: (l: QuakeAt[]) => void = () => {};
  const { m } = mapNav(() => new Promise((r) => { answer = r; }));
  try {
    await toQuakes();
    assertFocused(document.getElementById("mapnav-panel")!, "the loading panel first");
    await act(async () => { answer(LIST); });
    await settle();
    assertFocused(document.querySelector('[role="listbox"]')!, "then the list");
  } finally {
    m.unmount();
  }
});

test("a failed fetch says the USGS couldn't be reached, never that there are none", async () => {
  const { m, said } = mapNav(() => Promise.reject(new Error("offline")));
  try {
    await toQuakes();
    await settle();
    const text = document.getElementById("mapnav-panel")!.textContent!;
    assert.match(text, /Couldn't reach the US Geological Survey, so the earthquakes can't be listed\. Switch to another mode and back to try again\./);
    assert.doesNotMatch(text, /No earthquakes/);
    assert.match(said.join(" "), /Couldn't reach the US Geological Survey/);
    assert.doesNotMatch(said.join(" "), /No earthquakes/);
  } finally {
    m.unmount();
  }
});

test("a place that couldn't be checked is named with the list", async () => {
  const moore: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 } };
  const { m, said } = mapNav(async () => ({ quakes: LIST, missed: [moore] }));
  try {
    await toQuakes();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.match(document.getElementById(list.getAttribute("aria-describedby")!)!.parentElement!.textContent!,
      /8 earthquakes in the past 7 days, magnitude 2 and up, newest first\. Couldn't reach the US Geological Survey for Moore, OK, so its earthquakes aren't listed\./);
    // Out of the description, so said as the list comes in.
    assert.match(said.join(" "), /Couldn't reach the US Geological Survey for Moore, OK/);
  } finally {
    m.unmount();
  }
});

test("switching to it says it's loading, and a list arriving with focus on the tab is said", async () => {
  let answer: (l: QuakeAt[]) => void = () => {};
  const { m, said } = mapNav(() => new Promise((r) => { answer = r; }));
  try {
    await settle();
    key("PageDown");
    key("PageDown");
    key("PageDown");
    said.length = 0;
    key("PageDown");
    assert.match(said.join(" "), /Earthquakes mode\. Loading earthquakes from the US Geological Survey\./);
    tab("Earthquakes").focus();
    said.length = 0;
    await act(async () => { answer(LIST); });
    await settle();
    assert.deepEqual(said, ["8 earthquakes in the past 7 days, magnitude 2 and up, newest first."]);
    assertFocused(tab("Earthquakes"), "focus is left where it is");
  } finally {
    m.unmount();
  }
});

test("the list is fetched again on each switch to it, so a new quake is there", async () => {
  let now: QuakeAt[] = [];
  let asked = 0;
  const { m } = mapNav(async () => { asked++; return now; });
  try {
    await toQuakes();
    assert.equal(document.querySelectorAll('[role="option"]').length, 0);
    key("PageUp");
    await settle();
    now = LIST.slice(0, 1);
    key("PageDown");
    await settle();
    assert.equal(asked, 2);
    assert.equal(document.querySelectorAll('[role="option"]').length, 1);
  } finally {
    m.unmount();
  }
});
