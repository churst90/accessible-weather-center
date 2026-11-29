/**
 * O in Favorites turns storm outlooks on or off for the highlighted place,
 * on its own switch beside the others. Home's are a setting, and O there
 * says which way it is set and where to change it.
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
    setWatchOutlooks: (id: string, on: boolean) => { toggled.push([id, on]); },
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
      homeDiscussions={() => true} homeOutlooks={() => home} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
    />
  );
  const m = mount(el(places));
  return { said, toggled, other, m, rerender: (list: Place[]) => m.rerender(el(list)), setHome: (on: boolean) => { home = on; } };
}

test("O turns storm outlooks on for a favorite, then off, and leaves the other switches alone", async () => {
  const { said, toggled, other, m, rerender } = setup([HOME, DYERSBURG]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("o");
    assert.deepEqual(toggled, [["dyer", true]]);
    assert.deepEqual(other, []);
    assert.match(said.join(" | "), /Storm outlooks on for Dyersburg, TN\. You'll hear the Storm Prediction Center's severe risk there for the next three days, its fire weather risk for the next two, and each change\. Nothing is said while there's no risk\./);

    rerender([HOME, { ...DYERSBURG, watchOutlooks: true }]);
    assert.match(m.container.querySelector("#place-dyer")!.textContent ?? "", /Dyersburg, TN, storm outlooks on/);

    said.length = 0;
    pressKey("O");
    assert.deepEqual(toggled, [["dyer", true], ["dyer", false]]);
    assert.match(said.join(" | "), /Storm outlooks off for Dyersburg, TN\./);
  } finally {
    m.unmount();
  }
});

test("O on home says how the setting is, as it is when pressed", async () => {
  const { said, toggled, m, setHome } = setup([HOME, DYERSBURG]);
  try {
    await settle();
    said.length = 0;
    pressKey("o");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Memphis, TN is home\. Storm outlooks at home are on\. Change that, and fire weather outlooks, in Settings, under Storm and fire outlooks\./);
    setHome(false);
    said.length = 0;
    pressKey("o");
    assert.match(said.join(" | "), /Storm outlooks at home are off\./);
  } finally {
    m.unmount();
  }
});

test("home never lists storm outlooks as switched on: it's a setting", () => {
  assert.equal(switchesText({ ...HOME, watchOutlooks: true }), "");
  assert.equal(switchesText({ ...DYERSBURG, watchOutlooks: true, watchQuakes: true }), ", storm outlooks and earthquakes on");
});
