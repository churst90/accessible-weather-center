// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { parseEventMotion } from "../src/core/alerts/warningMotion";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place, WeatherAlert } from "../src/core/types";

/**
 * Map Navigation's Alerts mode: Enter on a warning says where its storm is,
 * after the headline. The brief that arrowing reads stays as it was.
 */

const HOME: Place = {
  id: "home", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 },
  isHome: true, timeZone: "America/Chicago"
};

// NWS Norman's Moore fix, 20 May 2013, timed two minutes ago.
const at = new Date(Date.now() - 2 * 60_000).toISOString().replace(/\.\d+Z$/, "-00:00");
const WARNING: WeatherAlert = {
  id: "w", event: "Tornado Warning",
  headline: "Tornado Warning issued May 20 at 2:40PM CDT until May 20 at 3:15PM CDT by NWS Norman OK",
  description: "", instruction: "TAKE COVER NOW!", severity: "Extreme", certainty: "Observed", urgency: "Immediate",
  sent: new Date(), effective: new Date(), expires: new Date(Date.now() + 30 * 60_000),
  polygon: null, affectedZones: [], affectedAreaDescription: "Cleveland, OK",
  motion: parseEventMotion(`${at}...tornado...255DEG...17KT...35.31,-97.6`)
};

test("Enter on a warning says where its storm is, after the headline; the brief doesn't", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const scanner = {
    getSnapshot: () => ({ storms: [] }),
    subscribe: () => () => {},
    probeAt: () => ({ cell: null, nearestStorm: null, stormDistanceMi: null })
  } as unknown as StormScanner;
  const weather = {
    getActiveAlerts: async () => [WARNING],
    getRadarSites: async () => [],
    reverseGeocode: () => new Promise(() => {})
  } as unknown as WeatherService;
  const rv = { getManifest: async () => ({ host: "", radar: { past: [], nowcast: [] } }) } as unknown as RainViewerClient;
  const m = mount(
    <MapNavView place={HOME} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={new SettingsStore()} active />
  );
  const key = (k: string) => act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });
  try {
    await settle();
    key("PageDown");
    key("PageDown");
    await settle();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Alerts");
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!)!;
    assert.doesNotMatch(opt.getAttribute("aria-label")!, /The storm was/, "the brief stays short");
    said.length = 0;
    key("Enter");
    assert.match(said[0], /by NWS Norman OK\. The storm was 7 miles west of you at \d+:\d\d [AP]M, moving east-northeast at 20 miles an hour\. .*Severity: Extreme\./);
  } finally {
    m.unmount();
  }
});
