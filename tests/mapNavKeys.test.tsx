// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { TrackedStorm } from "../src/core/radar/StormTracker";
import type { Place, WeatherAlert } from "../src/core/types";
import type { RadarSite } from "../src/core/radar/beam";
import { RadarPictures } from "../src/radar/level3/pictures";
import { RadarHistory } from "../src/radar/level3/history";
import type { Level3FetchResult } from "../src/radar/level3/fetch";
import { destinationPoint } from "../src/core/radar/TileMath";
import { readFileSync } from "node:fs";

/**
 * Map Navigation's keys, after Tab was given back to the browser: Page Down
 * and Page Up change mode, the modes are real tabs, and the lists take focus
 * so a screen reader can read the selection from aria-activedescendant.
 */

const PLACE: Place = { id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true };

const STORM = {
  id: "track_1", band: "heavy", precipType: "rain", centroid: { lat: 36.4, lon: -82.2 },
  cells: [], peakMmPerHour: 12.4, radiusMi: 6.2, distanceFromHomeMi: 28.5,
  bearingFromHomeDeg: 315, movementDeg: 90, movementMph: 22, etaMinutes: 41,
  isNew: false, intensifiedBands: 0,
} as unknown as TrackedStorm;
const STORMS = [STORM, { ...STORM, id: "track_2", band: "moderate", distanceFromHomeMi: 41 } as unknown as TrackedStorm];

const ALERT = {
  id: "https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.abc", event: "Tornado Warning",
  headline: "Tornado Warning issued May 20 at 2:40PM CDT by NWS Norman OK", description: "", instruction: null,
  severity: "Extreme", certainty: "Observed", urgency: "Immediate", sent: new Date(0), effective: new Date(0),
  expires: new Date(3_600_000), polygon: null, affectedZones: [], affectedAreaDescription: "Cleveland, OK"
} as unknown as WeatherAlert;

function mapNav(opts: { place?: Place; pictures?: RadarPictures; history?: RadarHistory; sites?: RadarSite[] } = {}) {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const scanner = {
    getSnapshot: () => ({ storms: STORMS }),
    subscribe: () => () => {},
    probeAt: () => ({ cell: null, nearestStorm: null, stormDistanceMi: null })
  } as unknown as StormScanner;
  const weather = {
    getActiveAlerts: async () => [ALERT],
    getRadarSites: async () => opts.sites ?? [],
    reverseGeocode: () => new Promise(() => {})
  } as unknown as WeatherService;
  const rv = { getManifest: async () => ({ host: "", radar: { past: [], nowcast: [] } }) } as unknown as RainViewerClient;
  const m = mount(
    <MapNavView place={opts.place ?? PLACE} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={new SettingsStore()} pictures={opts.pictures} history={opts.history} active />
  );
  return { m, said };
}

function keyOn(target: EventTarget, key: string, init: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => { target.dispatchEvent(e); });
  return e;
}

const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLElement;

test("entering Map Navigation focuses the radar's storm list; Rain and snow lists the rain, naming its selection", async () => {
  const { m, said } = mapNav();
  try {
    await settle();
    const storms = document.querySelector('[role="listbox"]') ?? document.getElementById("mapnav-panel");
    assertFocused(storms as HTMLElement, "focus on entry");
    assert.equal(tab("Storms").getAttribute("aria-selected"), "true");
    assert.match(said[0], /Page Down or Page Up to switch modes/);
    assert.doesNotMatch(said.join(" "), /Tab to switch/);

    keyOn(document.activeElement!, "PageDown");
    await settle();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assertFocused(list, "focus follows the mode");
    assert.equal(list.getAttribute("aria-label"), "Rain and snow");
    const active = document.getElementById(list.getAttribute("aria-activedescendant")!);
    assert.equal(active?.getAttribute("aria-selected"), "true");
    assert.doesNotMatch(active!.getAttribute("aria-label")!, /\d+ of \d+/, "the screen reader gives the position");
    // The visible shorthand ("H", "mi NE", "ETA") is for the eye; the label says it in words.
    assert.equal(active!.querySelector(".ws-map-nav-code")!.textContent, "H");
    const shown = [...active!.children];
    assert.ok(shown.length > 0);
    assert.ok(shown.every((c) => c.getAttribute("aria-hidden") === "true"), "the letters aren't read as a bare \"VL\"");
  } finally {
    m.unmount();
  }
});

test("Page Down and Page Up change mode and move focus into it; Tab is left alone", async () => {
  const { m, said } = mapNav();
  try {
    await settle();
    const tabKey = keyOn(document.activeElement!, "Tab");
    assert.equal(tabKey.defaultPrevented, false, "Tab belongs to the browser");
    assert.equal(tab("Storms").getAttribute("aria-selected"), "true");

    const pd = keyOn(document.activeElement!, "PageDown");
    assert.equal(pd.defaultPrevented, true);
    await settle();
    assert.equal(tab("Rain and snow").getAttribute("aria-selected"), "true");
    keyOn(document.activeElement!, "PageDown");
    await settle();
    assert.equal(tab("Alerts").getAttribute("aria-selected"), "true");
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Alerts");
    assertFocused(list, "focus follows the mode");
    // A URL id is no good as an IDREF; the option's own id is.
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!);
    assert.ok(opt, "activedescendant points at a real option");
    assert.match(opt!.textContent!, /Act now/, "the level is a word, not only a colour");
    assert.ok(said.some((t) => /Alerts mode/.test(t)));

    keyOn(document.activeElement!, "ArrowLeft", { ctrlKey: true });
    await settle();
    assert.equal(tab("Rain and snow").getAttribute("aria-selected"), "true");
    keyOn(document.activeElement!, "PageUp");
    await settle();
    assert.equal(tab("Storms").getAttribute("aria-selected"), "true");

    keyOn(document.activeElement!, "PageUp");
    await settle();
    assert.equal(tab("Grid Explorer").getAttribute("aria-selected"), "true", "wraps around");
    assertFocused(document.querySelector('[role="group"][aria-label="Grid explorer"]')!);
    assert.ok(document.querySelector('[role="group"] dl dt'), "the readout is label and value pairs");
  } finally {
    m.unmount();
  }
});

test("on the tabs, arrows switch and focus stays on the tab; they do not walk the list", async () => {
  const { m } = mapNav();
  try {
    await settle();
    const storms = tab("Storms");
    act(() => storms.focus());
    assert.equal(storms.getAttribute("tabindex"), "0");
    assert.equal(tab("Alerts").getAttribute("tabindex"), "-1", "one tab stop for the set");
    keyOn(storms, "ArrowRight");
    await settle();
    assertFocused(tab("Rain and snow"));
    assert.equal(tab("Rain and snow").getAttribute("aria-selected"), "true");
    assert.equal(document.getElementById("mapnav-panel")!.getAttribute("aria-labelledby"), tab("Rain and snow").id);
    keyOn(tab("Rain and snow"), "End");
    await settle();
    assertFocused(tab("Grid Explorer"));
  } finally {
    m.unmount();
  }
});

test("walking a focused list leaves the reading to the screen reader, except at the ends", async () => {
  const { m, said } = mapNav();
  try {
    await settle();
    keyOn(document.activeElement!, "PageDown");
    await settle();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    said.length = 0;
    keyOn(list, "ArrowDown");
    await settle();
    assert.equal(said.length, 0, "the option is read from aria-activedescendant");
    assert.equal(list.getAttribute("aria-activedescendant"), "storm-opt-track_2");
    keyOn(list, "ArrowDown");
    assert.match(said.join(" "), /2 of 2/, "a press that moved nothing still answers");
    keyOn(document.body, "ArrowUp");
    assert.match(said.at(-1)!, /1 of 2\.$/, "unfocused, the readout speaks, with the position");
  } finally {
    m.unmount();
  }
});

test("the Favorites list takes focus on entry and is not read twice", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const m = mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={[PLACE]} weather={{ getObservation: () => new Promise(() => {}) } as unknown as WeatherService}
      announcer={announcer} store={{} as unknown as PlacesStore} active onDrillIn={() => {}} />
  );
  try {
    await settle();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assertFocused(list);
    assert.equal(list.getAttribute("aria-label"), "Favorite places");
    assert.equal(said.filter((t) => /^Testville/.test(t)).length, 0);
    assert.match(list.textContent!, /Home: Testville/);
  } finally {
    m.unmount();
  }
});

// Sean, with NVDA: each arrow press in the grid said the keys and the whole
// readout, twice, because both were the focused group's description and NVDA
// says a description again when it changes.
test("the grid's description doesn't change as the cursor moves or the step changes", async () => {
  const { m, said } = mapNav();
  try {
    await settle();
    keyOn(document.activeElement!, "PageUp");
    await settle();
    const group = document.querySelector('[role="group"][aria-label="Grid explorer"]') as HTMLElement;
    assertFocused(group);
    assert.equal(group.getAttribute("aria-describedby"), "mapnav-grid-hint", "the readout isn't in it");
    const hint = () => document.getElementById("mapnav-grid-hint")!.textContent;
    const before = hint();
    assert.doesNotMatch(before!, /\d/, "no step in it");
    said.length = 0;
    keyOn(group, "ArrowUp");
    keyOn(group, "]");
    await settle();
    assert.equal(hint(), before);
    assert.match(said.join(" "), /Grid step/, "the step is said when it changes");
    assert.doesNotMatch(said.join(" "), /Arrow keys/, "and the keys aren't said again");
    said.length = 0;
    keyOn(group, "Enter");
    assert.match(said.join(" "), /\. Each press moves \d+ miles\.$/, "Enter says the step, last");
  } finally {
    m.unmount();
  }
});

// The radar's layers: L says the layer and fetches its scan; the value is
// said when it lands, unless a key was pressed meanwhile, as it would be for
// a box already left.
test("L changes the grid's layer; a scan that lands after another key is said for where the cursor is now", async () => {
  const pending: Array<() => void> = [];
  const pictures = new RadarPictures({
    fetch: (_site, product) =>
      new Promise<Level3FetchResult>((done) => {
        pending.push(() => done({
          ok: true, changed: true, lastModified: null,
          bytes: new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${product}_2021_12_11_03_29_39`))
        }));
      })
  });
  const paducah: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
  const mayfield: Place = { ...PLACE, coord: destinationPoint(paducah.coord, 152, 22), timeZone: "America/Chicago" };
  const { m, said } = mapNav({ place: mayfield, pictures, sites: [paducah] });
  const land = async () => {
    while (pending.length) pending.shift()!();
    await settle();
  };
  try {
    await settle();
    keyOn(document.activeElement!, "PageUp");
    await settle();
    const group = document.querySelector('[role="group"][aria-label="Grid explorer"]') as HTMLElement;
    const hint = document.getElementById("mapnav-grid-hint")!.textContent;
    const row = (label: string) =>
      [...document.querySelectorAll("dt")].find((d) => d.textContent === label)?.nextElementSibling?.textContent;
    assert.equal(row("Layer"), "Rain and snow, from RainViewer");

    said.length = 0;
    const l = keyOn(group, "l");
    assert.equal(l.defaultPrevented, true);
    assert.deepEqual(said, ["Reflectivity, 2 of 5: getting the Paducah radar's scan."]);
    await land();
    assert.match(said[1], /^Here: -?\d+ dBZ.*\. From the Paducah radar's \d+:29 PM scan\.$/);
    assert.match(row("Layer")!, /^Reflectivity, the Paducah radar's \d+:29 PM scan$/);
    assert.match(row("On the layer")!, /dBZ/);
    assert.equal(document.getElementById("mapnav-grid-hint")!.textContent, hint, "the description stays put");

    said.length = 0;
    keyOn(group, "l");
    keyOn(group, "ArrowUp");
    assert.match(said[1], /miles north.*Getting the Paducah radar's scan\.$/);
    await land();
    assert.equal(said.length, 3, "the move's value only");
    assert.match(said[2], /^Velocity: (\d+ knots (toward|away from) the radar \((in|out)bound\)|Nothing on the radar here \(no echo\))\. Scan \d+ days old\.$/);

    said.length = 0;
    keyOn(group, "L", { shiftKey: true });
    assert.match(said[0], /^Reflectivity, 2 of 5, the Paducah radar's/, "Shift+L goes back, and the scan is held");
    keyOn(group, "Enter");
    assert.match(said[1], /Reflectivity: .*dBZ.*From the Paducah radar, \d+ miles \w+ of it, its lowest beam roughly [\d,]+ feet up there\. The \d+:29 PM scan, /);
    assert.doesNotMatch(said[1], /Nothing on radar at this location/, "the layer in place of the mosaic");

    // The map shows the layer in every mode: described, said once on
    // leaving the grid, and noted under the other modes' panels.
    const map = () => [...document.querySelectorAll("p.sr-only")].map((p) => p.textContent).join(" ");
    assert.match(map(), /Showing reflectivity from the Paducah radar, the Dec 10,? \d+:29 PM scan, an old one\. Reflectivity in dBZ: .* A single scan, not a loop\./);
    assert.match(map(), /radar from the National Weather Service/);
    said.length = 0;
    keyOn(document.activeElement!, "PageDown");
    await settle();
    assert.match(said.join(" "), /mode\. The map is showing reflectivity\.$/);
    assert.equal(
      document.querySelector(".ws-map-nav-layer-note")?.textContent,
      "The map is showing reflectivity from the Paducah radar. L in the Grid Explorer changes it."
    );
    said.length = 0;
    keyOn(document.activeElement!, "PageDown");
    await settle();
    assert.doesNotMatch(said.join(" "), /The map is showing/, "said once");
  } finally {
    m.unmount();
  }
});

// Past scans: comma and period step the radar layer through the scans held,
// and Space loops them on the map, unless Reduce motion is on.
test("comma steps the layer back a scan, the map shows it, and Space loops the map until stopped", async () => {
  const at: Record<string, string> = { "sn.0001": "2021_12_11_03_23_49", "sn.0002": "2021_12_11_03_29_39", "sn.last": "2021_12_11_03_29_39" };
  const listing = new TextEncoder().encode(
    `<a href="sn.0001">sn.0001</a></td><td align="right">11-Dec-2021 03:23  </td>\n<a href="sn.0002">sn.0002</a></td><td align="right">11-Dec-2021 03:29  </td>\n`
  );
  const fetch = async (_site: string, product: string, file: string = "sn.last"): Promise<Level3FetchResult> =>
    file === ""
      ? { ok: true, changed: true, lastModified: null, bytes: listing }
      : { ok: true, changed: true, lastModified: null, bytes: new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${product}_${at[file]}`)) };
  const paducah: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
  const mayfield: Place = { ...PLACE, coord: destinationPoint(paducah.coord, 152, 22), timeZone: "America/Chicago" };
  const { m, said } = mapNav({
    place: mayfield, sites: [paducah],
    pictures: new RadarPictures({ fetch: (site, product) => fetch(site, product) }),
    history: new RadarHistory({ fetch })
  });
  const map = () => [...document.querySelectorAll("p.sr-only")].map((p) => p.textContent).join(" ");
  try {
    await settle();
    keyOn(document.activeElement!, "PageUp");
    await settle();
    const group = document.querySelector('[role="group"][aria-label="Grid explorer"]') as HTMLElement;
    said.length = 0;
    keyOn(group, ",");
    assert.deepEqual(said, ["Past scans are of the radar's own layers; L chooses one."]);
    keyOn(group, " ");
    assert.equal(said[1], "The loop is of the radar's own layers; L chooses one.");

    keyOn(group, "l");
    await settle();
    said.length = 0;
    const comma = keyOn(group, ",");
    assert.equal(comma.defaultPrevented, true);
    assert.deepEqual(said, ["Getting the Paducah radar's past scans."]);
    await settle();
    assert.match(said[1], /^Scan 1 of 2, \d+:23 PM\. Here: .*dBZ/);
    assert.match(map(), /Showing reflectivity from the Paducah radar, the Dec 10,? \d+:23 PM scan, 1 of the last 2\. /);

    said.length = 0;
    const space = keyOn(group, " ");
    assert.equal(space.defaultPrevented, true);
    assert.match(said[0], /^Looping the last 2 reflectivity scans from the Paducah radar, \d+:23 PM to \d+:29 PM\. Space stops\.$/);
    assert.match(map(), /Looping reflectivity from the Paducah radar, its last 2 scans, /);
    keyOn(group, " ");
    assert.equal(said[1], "Loop stopped.");
    assert.match(map(), /the Dec 10,? \d+:23 PM scan, 1 of the last 2\. /, "back to the scan stepped to");

    keyOn(group, " ");
    keyOn(group, "Shift", { shiftKey: true });
    keyOn(group, "Insert");
    assert.match(map(), /Looping/, "Shift and the screen reader's key leave it running");
    keyOn(group, "ArrowUp");
    assert.doesNotMatch(map(), /Looping/, "a grid key stops it");

    // A step during the loop starts from the scan it was showing: the first, here.
    keyOn(group, ">");
    keyOn(group, " ");
    said.length = 0;
    keyOn(group, ",");
    assert.doesNotMatch(map(), /Looping/);
    assert.match(said[0], /^No earlier scan is held\. Scan 1 of 2, /, "from the loop's first frame, not the newest");

    said.length = 0;
    keyOn(group, ">");
    assert.match(said[0], /^The newest scan, 2 of 2, \d+:29 PM\. /);
    assert.doesNotMatch(map(), /of the last/);

    document.body.dataset.motion = "reduce";
    await settle();
    said.length = 0;
    keyOn(group, " ");
    assert.deepEqual(said, ["The loop is off while Reduce motion is on. Comma and period step through the scans."]);
    assert.doesNotMatch(map(), /Looping/);
  } finally {
    delete document.body.dataset.motion;
    m.unmount();
  }
});
