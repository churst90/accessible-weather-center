/**
 * H in Favorites turns hurricanes on or off for the highlighted place, on
 * its own switch beside the others. Home's are a setting, and H there says
 * which way it is set and where to change it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, pressKey, settle, React } from "./dom";
import { PlacesMode, switchesText } from "../src/ui/mapnav/PlacesMode";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "home", name: "Memphis", state: "TN", coord: { lat: 35.15, lon: -90.05 }, isHome: true };
const DYERSBURG: Place = { id: "dyer", name: "Dyersburg", state: "TN", coord: { lat: 36.03, lon: -89.39 } };

function setup(places: Place[]) {
  resetModality();
  const said: string[] = [];
  const toggled: [string, boolean][] = [];
  const other: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = {
    setWatchTropical: (id: string, on: boolean) => { toggled.push([id, on]); },
    setWatchOutlooks: () => { other.push("outlooks"); },
    setWatchQuakes: () => { other.push("quakes"); },
    setWatchDiscussions: () => { other.push("discussions"); },
    setWatchAlerts: () => { other.push("alerts"); },
    setWatchAfd: () => { other.push("afd"); },
    upsert: () => {},
    remove: () => {}
  } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  let home = true;
  const el = (list: Place[]) => (
    <PlacesMode
      places={list} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}}
      homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => home} homeRivers={() => true} homeQuakes={() => true}
    />
  );
  const m = mount(el(places));
  return { said, toggled, other, m, rerender: (list: Place[]) => m.rerender(el(list)), setHome: (on: boolean) => { home = on; } };
}

test("H turns hurricanes on for a favorite, then off, and leaves the other switches alone", async () => {
  const { said, toggled, other, m, rerender } = setup([HOME, DYERSBURG]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("h");
    assert.deepEqual(toggled, [["dyer", true]]);
    assert.deepEqual(other, []);
    assert.match(said.join(" | "), /Hurricanes on for Dyersburg, TN\. You'll hear of a hurricane or tropical storm forecast to come within 500 miles, and as it nears or changes\. Nothing is said while none is near\./);

    rerender([HOME, { ...DYERSBURG, watchTropical: true }]);
    assert.match(m.container.querySelector("#place-dyer")!.textContent ?? "", /Dyersburg, TN, hurricanes on/);

    said.length = 0;
    pressKey("H");
    assert.deepEqual(toggled, [["dyer", true], ["dyer", false]]);
    assert.match(said.join(" | "), /Hurricanes off for Dyersburg, TN\./);
  } finally {
    m.unmount();
  }
});

test("H on home says how the setting is, as it is when pressed", async () => {
  const { said, toggled, m, setHome } = setup([HOME, DYERSBURG]);
  try {
    await settle();
    said.length = 0;
    pressKey("h");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Memphis, TN is home\. Hurricanes at home are on\. Change that in Settings, under Hurricanes\./);
    setHome(false);
    said.length = 0;
    pressKey("h");
    assert.match(said.join(" | "), /Hurricanes at home are off\./);
  } finally {
    m.unmount();
  }
});

test("home never lists hurricanes as switched on: it's a setting", () => {
  assert.equal(switchesText({ ...HOME, watchTropical: true }), "");
  assert.equal(switchesText({ ...DYERSBURG, watchOutlooks: true, watchTropical: true }), ", storm outlooks and hurricanes on");
});
