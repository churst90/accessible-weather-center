// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { parseDiscussion } from "../src/core/discussions/discussion";
import { discussionBrief, type DiscussionNotice } from "../src/core/discussions/DiscussionWatcher";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

/**
 * Map Navigation's Discussions mode: the one place to hear a mesoscale
 * discussion again after its announcement, which polite speech can lose to
 * a key press. Walked like the alerts, Enter for the forecaster's text.
 */

const HOME: Place = {
  id: "home", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 },
  isHome: true, timeZone: "America/Chicago"
};
const d423 = parseDiscussion(
  readFileSync("tests/fixtures/discussions/spc-0423-tornado-watch-likely.txt", "utf8"),
  new Date("2026-04-14T19:50:00Z")
)!;
const N423: DiscussionNotice = { discussion: d423, places: [HOME] };

function mapNav(list: () => DiscussionNotice[]) {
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
      announcer={announcer} settings={new SettingsStore()} discussions={list} active />
  );
  return { m, said };
}

function key(k: string): void {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
}

const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLElement;

async function toDiscussions(): Promise<void> {
  await settle();
  key("PageDown");
  key("PageDown");
  key("PageDown");
  await settle();
  assert.equal(tab("Discussions").getAttribute("aria-selected"), "true");
}

test("the fourth mode lists the discussions, each named by what the announcement said", async () => {
  const { m, said } = mapNav(() => [N423]);
  try {
    assert.match(said[0], /Getting the storms from the radars\. 0 alerts, 1 discussion\. /, "counted on entry");
    await toDiscussions();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Discussions");
    assertFocused(list, "focus follows the mode");
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!)!;
    assert.equal(opt.getAttribute("aria-selected"), "true");
    assert.equal(
      opt.getAttribute("aria-label"),
      "Mesoscale discussion 423 for Oklahoma City, OK: Severe potential, Tornado Watch likely, 95 percent chance of a watch. Until 5:15 PM CDT."
    );
    assert.equal(opt.getAttribute("aria-label"), discussionBrief(N423));
    assert.match(opt.textContent!, /Mesoscale discussion 423/);
    assert.match(opt.textContent!, /For Oklahoma City, OK · 95% chance of a watch/);
    assert.match(document.getElementById(list.getAttribute("aria-describedby")!)!.textContent!, /1 discussion in effect, newest first/);
  } finally {
    m.unmount();
  }
});

test("Enter reads the forecaster's discussion in full, to its last paragraph", async () => {
  const { m, said } = mapNav(() => [N423]);
  try {
    await toDiscussions();
    said.length = 0;
    key("Enter");
    const [detail] = said;
    assert.ok(detail.startsWith(discussionBrief(N423)), "the headline first");
    assert.match(detail, /Areas affected: /);
    assert.match(detail, /a transition toward severe wind gusts as the primary threat\.$/, "the last paragraph, nothing after it");
    assert.doesNotMatch(detail, /ATTN|LAT\.\.\.LON|Chalmers/, "not the routing lines or the signature");
  } finally {
    m.unmount();
  }
});

test("with none, the panel and the keys both say so, and how to get them", async () => {
  const { m, said } = mapNav(() => []);
  try {
    assert.match(said[0], /Getting the storms from the radars\. 0 alerts\. Currently/, "no discussion count when there are none");
    await toDiscussions();
    const panel = document.getElementById("mapnav-panel")!;
    assert.match(panel.textContent!, /No mesoscale discussions cover your places/);
    assert.equal(panel.getAttribute("tabindex"), "0", "the empty panel takes focus itself");
    said.length = 0;
    key("ArrowDown");
    assert.match(said.join(" "), /No mesoscale discussions cover your places\. .*D in Favorites/);
  } finally {
    m.unmount();
  }
});

test("the list is asked for again on each switch to it, so one issued meanwhile is there", async () => {
  let now: DiscussionNotice[] = [];
  const { m } = mapNav(() => now);
  try {
    await toDiscussions();
    assert.equal(document.querySelectorAll('[role="option"]').length, 0);
    key("PageUp");
    await settle();
    now = [N423];
    key("PageDown");
    await settle();
    assert.equal(document.querySelectorAll('[role="option"]').length, 1);
  } finally {
    m.unmount();
  }
});

test("arrows, Home and End walk the discussions; the screen reader reads each, and an end is said", async () => {
  const d422 = { ...d423, number: 422, issued: new Date("2026-04-14T18:39:00Z") };
  const N422: DiscussionNotice = { discussion: d422, places: [HOME] };
  const { m, said } = mapNav(() => [N423, N422]);
  try {
    await toDiscussions();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    const active = () => document.getElementById(list.getAttribute("aria-activedescendant")!)!.getAttribute("aria-label");
    said.length = 0;
    key("ArrowDown");
    assert.equal(active(), discussionBrief(N422));
    assert.deepEqual(said, [], "moved, so the option itself is read");
    key("ArrowDown");
    assert.deepEqual(said, [`${discussionBrief(N422)} 2 of 2.`], "clamped at the end: said, or it sounds like a dropped key");
    key("Home");
    assert.equal(active(), discussionBrief(N423));
    key("End");
    assert.equal(active(), discussionBrief(N422));
  } finally {
    m.unmount();
  }
});
