/**
 * R in Favorites turns river floods on or off for the highlighted place,
 * on its own switch beside the others. Home's are a setting, and R there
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
    setWatchRivers: (id: string, on: boolean) => { toggled.push([id, on]); },
    setWatchTropical: () => { other.push("tropical"); },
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
      homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => home} homeQuakes={() => true}
    />
  );
  const m = mount(el(places));
  return { said, toggled, other, m, rerender: (list: Place[]) => m.rerender(el(list)), setHome: (on: boolean) => { home = on; } };
}

test("R turns river floods on for a favorite, then off, and leaves the other switches alone", async () => {
  const { said, toggled, other, m, rerender } = setup([HOME, DYERSBURG]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("r");
    assert.deepEqual(toggled, [["dyer", true]]);
    assert.deepEqual(other, []);
    assert.match(said.join(" | "), /River floods on for Dyersburg, TN\. You'll hear when a river or tide gauge within 15 miles floods or is forecast to, when that worsens, and when it's over\. Nothing is said while none is\./);

    rerender([HOME, { ...DYERSBURG, watchRivers: true }]);
    assert.match(m.container.querySelector("#place-dyer")!.textContent ?? "", /Dyersburg, TN, river floods on/);

    said.length = 0;
    pressKey("R");
    assert.deepEqual(toggled, [["dyer", true], ["dyer", false]]);
    assert.match(said.join(" | "), /River floods off for Dyersburg, TN\./);
  } finally {
    m.unmount();
  }
});

test("R on home says how the setting is, as it is when pressed", async () => {
  const { said, toggled, m, setHome } = setup([HOME, DYERSBURG]);
  try {
    await settle();
    said.length = 0;
    pressKey("r");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Memphis, TN is home\. River floods at home are on\. Change that in Settings, under River and coastal floods\./);
    setHome(false);
    said.length = 0;
    pressKey("r");
    assert.match(said.join(" | "), /River floods at home are off\./);
  } finally {
    m.unmount();
  }
});

test("home never lists river floods as switched on: it's a setting", () => {
  assert.equal(switchesText({ ...HOME, watchRivers: true }), "");
  assert.equal(switchesText({ ...DYERSBURG, watchTropical: true, watchRivers: true }), ", hurricanes and river floods on");
});
