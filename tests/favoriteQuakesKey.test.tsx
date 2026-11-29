/**
 * E in Favorites turns earthquakes on or off for the highlighted place, on
 * its own switch beside A's warnings and D's discussions. Home's are a
 * setting, and E there says which way it is set and where to change it.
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
    setWatchQuakes: (id: string, on: boolean) => { toggled.push([id, on]); },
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
      homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => home}
    />
  );
  const m = mount(el(places));
  return { said, toggled, other, m, rerender: (list: Place[]) => m.rerender(el(list)), setHome: (on: boolean) => { home = on; } };
}

test("E turns earthquakes on for a favorite, then off, and leaves the other switches alone", async () => {
  const { said, toggled, other, m, rerender } = setup([HOME, DYERSBURG]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("e");
    assert.deepEqual(toggled, [["dyer", true]]);
    assert.deepEqual(other, []);
    assert.match(said.join(" | "), /Earthquakes on for Dyersburg, TN\. You'll hear of earthquakes near it, at the size and distance set in Settings\./);

    rerender([HOME, { ...DYERSBURG, watchQuakes: true }]);
    assert.match(m.container.querySelector("#place-dyer")!.textContent ?? "", /Dyersburg, TN, earthquakes on/);

    said.length = 0;
    pressKey("E");
    assert.deepEqual(toggled, [["dyer", true], ["dyer", false]]);
    assert.match(said.join(" | "), /Earthquakes off for Dyersburg, TN\./);
  } finally {
    m.unmount();
  }
});

test("E on home says how the setting is, as it is when pressed", async () => {
  const { said, toggled, m, setHome } = setup([HOME, DYERSBURG]);
  try {
    await settle();
    said.length = 0;
    pressKey("e");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Memphis, TN is home\. Earthquakes at home are on\. Change that in Settings, under Earthquakes\./);
    setHome(false);
    said.length = 0;
    pressKey("e");
    assert.match(said.join(" | "), /Earthquakes at home are off\./);
  } finally {
    m.unmount();
  }
});

test("Ctrl+E, Alt+E and a held E leave the setting alone", async () => {
  const { toggled, m } = setup([HOME, DYERSBURG]);
  try {
    pressKey("ArrowDown");
    await settle();
    pressKey("e", { ctrlKey: true });
    pressKey("e", { altKey: true });
    pressKey("e", { metaKey: true });
    pressKey("e", { repeat: true });
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("E typed in the ZIP field is a letter, not a toggle", async () => {
  const { toggled, m } = setup([HOME, DYERSBURG]);
  try {
    const input = document.getElementById("awc-zip-input") as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }));
    await settle();
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("the row names earthquakes last among what is switched on, and never on home", () => {
  assert.equal(switchesText({ ...DYERSBURG, watchQuakes: true }), ", earthquakes on");
  assert.equal(
    switchesText({ ...DYERSBURG, watchAlerts: true, watchAfd: true, watchQuakes: true }),
    ", warnings, forecast discussions and earthquakes on"
  );
  assert.equal(switchesText({ ...HOME, watchQuakes: true }), "", "home's is a setting");
});

test("the help line names E", () => {
  const { m } = setup([HOME, DYERSBURG]);
  try {
    const list = m.container.querySelector('[role="listbox"]')!;
    const help = document.getElementById(list.getAttribute("aria-describedby")!)!;
    assert.match(help.textContent ?? "", /E turns earthquakes on or off/);
  } finally {
    m.unmount();
  }
});
