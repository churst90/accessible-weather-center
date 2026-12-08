// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { parseStormReports, reportAt, reportBrief, reportDetail, type ReportAt } from "../src/radar/reports/stormReports";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

/**
 * Map Navigation's Storm reports mode: the last 12 hours' reports near the
 * places, fetched on each switch to it and walked like the earthquakes, with
 * Enter for the county, the clock time and what the report says.
 */

const HOME: Place = {
  id: "home", name: "Centreville", state: "AL", coord: { lat: 32.91, lon: -86.88 },
  isHome: true, timeZone: "America/Chicago"
};
const today = JSON.parse(readFileSync("tests/fixtures/lsr/iem-2026-12-06-6h.geojson", "utf8"));
const trio = parseStormReports(today).find((r) => r.town === "Trio")!;
// The feed has each of these twice, from two products; the list has them once.
const others = ["Stewartville", "Gordonville"].map((t) => parseStormReports(today).find((r) => r.town === t)!);
const LIST: ReportAt[] = [trio, ...others].map((r) => reportAt(r, [HOME])!);

function mapNav(get: () => Promise<ReportAt[]>) {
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
      announcer={announcer} settings={new SettingsStore()} reports={get} active />
  );
  return { m, said };
}

function key(k: string): void {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
}

const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLElement;

/** Before Replay and the grid: Page Up three times from Storms, round the end. */
async function toReports(): Promise<void> {
  await settle();
  key("PageUp");
  key("PageUp");
  key("PageUp");
  await settle();
  assert.equal(tab("Storm reports").getAttribute("aria-selected"), "true");
}

test("the sixth mode, before Replay and the grid, lists the reports, each read as its brief", async () => {
  const { m } = mapNav(async () => LIST);
  try {
    assert.deepEqual(
      [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent),
      ["Storms", "Rain and snow", "Alerts", "Discussions", "Earthquakes", "Storm reports", "Replay", "Grid Explorer"]
    );
    await toReports();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Storm reports");
    assertFocused(list, "focus follows the mode");
    const opts = [...document.querySelectorAll('[role="option"]')];
    assert.equal(opts.length, LIST.length);
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!)!;
    assert.equal(opt, opts[0]);
    assert.match(opt.getAttribute("aria-label")!, /^Tornado, 8 miles west of you, near Trio, Alabama, .*, by the Weather Service\.$/);
    assert.match(opt.textContent!, /^Tornado8 mi W of homenear Trio, AL · 3:30 PM$/);
    const hint = document.getElementById(list.getAttribute("aria-describedby")!)!;
    assert.equal(hint.textContent, "Up and down arrows walk the reports; Enter for what each one says.");
    assert.match(hint.parentElement!.textContent!, /^3 storm reports in the past 12 hours, newest first\./);
  } finally {
    m.unmount();
  }
});

test("arrows walk them and Enter says the one landed on in full", async () => {
  const { m, said } = mapNav(async () => LIST);
  try {
    await toReports();
    said.length = 0;
    key("Enter");
    assert.equal(said.length, 1);
    assert.equal(said[0], reportDetail(LIST[0], Date.now()));
    assert.match(said[0], /in Bibb County, .*The report says: Tornado debris signature observed at County Road 29 and Highway 82\.$/);
    key("End");
    said.length = 0;
    key("ArrowDown");
    assert.deepEqual(said, [`${reportBrief(LIST[2], Date.now())} 3 of 3.`], "clamped at the end: said");
  } finally {
    m.unmount();
  }
});

test("while fetching it says so; with none, it says how near it looked", async () => {
  let answer: (l: ReportAt[]) => void = () => {};
  const { m, said } = mapNav(() => new Promise((r) => { answer = r; }));
  try {
    await settle();
    key("PageUp");
    key("PageUp");
    said.length = 0;
    key("PageUp");
    assert.match(said.join(" "), /Storm reports mode\. Loading storm reports from the Iowa Environmental Mesonet\./);
    const panel = document.getElementById("mapnav-panel")!;
    assert.match(document.getElementById(panel.getAttribute("aria-describedby")!)!.textContent!, /Loading storm reports/);
    said.length = 0;
    await act(async () => { answer([]); });
    await settle();
    const none = /No storm reports near your places in the past 12 hours: tornadoes and funnel clouds within 50 miles, hail, damaging wind and flash flooding within 30\./;
    assert.match(panel.textContent!, none);
    assert.match(said.join(" "), none, "the change under focus is said");
    said.length = 0;
    key("ArrowDown");
    assert.match(said.join(" "), none);
  } finally {
    m.unmount();
  }
});

test("a list that arrives while the panel holds focus takes it, and its count is said", async () => {
  let answer: (l: ReportAt[]) => void = () => {};
  const { m, said } = mapNav(() => new Promise((r) => { answer = r; }));
  try {
    await toReports();
    assertFocused(document.getElementById("mapnav-panel")!, "the loading panel first");
    said.length = 0;
    await act(async () => { answer(LIST); });
    await settle();
    assertFocused(document.querySelector('[role="listbox"]')!, "then the list");
    assert.deepEqual(said, ["3 storm reports in the past 12 hours, newest first."]);
  } finally {
    m.unmount();
  }
});

test("a failed fetch says the Mesonet couldn't be reached, never that there are none", async () => {
  const { m, said } = mapNav(() => Promise.reject(new Error("offline")));
  try {
    await toReports();
    await settle();
    const text = document.getElementById("mapnav-panel")!.textContent!;
    assert.match(text, /Couldn't reach the Iowa Environmental Mesonet, so the storm reports can't be listed\. Switch to another mode and back to try again\./);
    assert.doesNotMatch(text, /No storm reports/);
    assert.match(said.join(" "), /Couldn't reach the Iowa Environmental Mesonet/);
  } finally {
    m.unmount();
  }
});

test("fetched again on each switch, from the newest; a report arrowed to while it fetched stays selected", async () => {
  let now: ReportAt[] = LIST.slice(1);
  let fail = false;
  let release: () => void = () => {};
  let asked = 0;
  const { m } = mapNav(async () => {
    asked++;
    if (asked > 1) await new Promise<void>((r) => { release = r; });
    if (fail) throw new Error("down");
    return now;
  });
  const selected = () => document.getElementById(
    document.querySelector('[role="listbox"]')!.getAttribute("aria-activedescendant")!)!.getAttribute("aria-label");
  try {
    await toReports();
    key("ArrowDown");
    key("PageDown");
    await settle();
    now = LIST;
    key("PageUp");
    await settle();
    assert.equal(selected(), reportBrief(LIST[1], Date.now()), "back at the top of the list shown");
    key("ArrowDown");
    const was = selected();
    await act(async () => { release(); });
    await settle();
    assert.equal(asked, 2);
    assert.equal(document.querySelectorAll('[role="option"]').length, 3, "the new report is there, at the top");
    assert.equal(selected(), was, "by what it is, not where it was");

    key("PageDown");
    await settle();
    now = LIST.slice(0, 1).concat(LIST.slice(1));
    key("PageUp");
    await act(async () => { release(); });
    await settle();
    assert.equal(selected(), reportBrief(LIST[0], Date.now()), "not moved while fetching: the newest");

    fail = true;
    key("PageDown");
    await settle();
    key("PageUp");
    await act(async () => { release(); });
    await settle();
    assert.equal(document.querySelectorAll('[role="option"]').length, 3, "the list shown stays");
    assert.match(document.getElementById("mapnav-panel")!.textContent!,
      /Couldn't reach the Iowa Environmental Mesonet\. This list was loaded under a minute ago and may be out of date\./);
  } finally {
    m.unmount();
  }
});
