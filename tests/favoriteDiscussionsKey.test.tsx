/**
 * D in Favorites turns mesoscale discussions on or off for the highlighted
 * place, on its own switch beside A's warnings. Home's are a setting, and D
 * there says which way it is set and where to change it.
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

const HOME: Place = { id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 } };

function setup(places: Place[], homeOn = true) {
  resetModality();
  const said: string[] = [];
  const toggled: [string, boolean][] = [];
  const warned: [string, boolean][] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = {
    setWatchDiscussions: (id: string, on: boolean) => { toggled.push([id, on]); },
    setWatchAlerts: (id: string, on: boolean) => { warned.push([id, on]); },
    upsert: () => {},
    remove: () => {}
  } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  let home = homeOn;
  const el = (list: Place[]) => (
    <PlacesMode
      places={list} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}}
      homeDiscussions={() => home} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
    />
  );
  const m = mount(el(places));
  return { said, toggled, warned, m, rerender: (list: Place[]) => m.rerender(el(list)), setHome: (on: boolean) => { home = on; } };
}

test("D turns discussions on for a favorite, then off, and leaves warnings alone", async () => {
  const { said, toggled, warned, m, rerender } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("d");
    assert.deepEqual(toggled, [["moore", true]]);
    assert.deepEqual(warned, []);
    assert.match(said.join(" | "), /Discussions on for Moore, OK\. You'll hear mesoscale discussions that cover it\./);

    rerender([HOME, { ...MOORE, watchDiscussions: true }]);
    assert.match(m.container.querySelector("#place-moore")!.textContent ?? "", /Moore, OK, mesoscale discussions on/);

    said.length = 0;
    pressKey("D");
    assert.deepEqual(toggled, [["moore", true], ["moore", false]]);
    assert.match(said.join(" | "), /Discussions off for Moore, OK\./);
  } finally {
    m.unmount();
  }
});

test("D on home says how the setting is, as it is when pressed", async () => {
  const { said, toggled, m, setHome } = setup([HOME, MOORE]);
  try {
    await settle();
    said.length = 0;
    pressKey("d");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Norman, OK is home\. Discussions at home are on\. Change that in Settings, under Discussions\./);
    setHome(false);
    said.length = 0;
    pressKey("d");
    assert.match(said.join(" | "), /Discussions at home are off\./);
  } finally {
    m.unmount();
  }
});

test("Ctrl+D, Alt+D and a held D leave the setting alone", async () => {
  const { toggled, m } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    pressKey("d", { ctrlKey: true });
    pressKey("d", { altKey: true });
    pressKey("d", { metaKey: true });
    pressKey("d", { repeat: true });
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("D typed in the ZIP field is a letter, not a toggle", async () => {
  const { toggled, m } = setup([HOME, MOORE]);
  try {
    const input = document.getElementById("awc-zip-input") as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true, cancelable: true }));
    await settle();
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("the row says what is switched on, in one phrase", () => {
  assert.equal(switchesText(MOORE), "");
  assert.equal(switchesText({ ...MOORE, watchAlerts: true }), ", warnings on");
  assert.equal(switchesText({ ...MOORE, watchDiscussions: true }), ", mesoscale discussions on");
  assert.equal(switchesText({ ...MOORE, watchAlerts: true, watchDiscussions: true }), ", warnings and mesoscale discussions on");
  assert.equal(switchesText({ ...HOME, watchAlerts: true, watchDiscussions: true }), "", "home has neither switch");
});

test("the help line names D", () => {
  const { m } = setup([HOME, MOORE]);
  try {
    const list = m.container.querySelector('[role="listbox"]')!;
    const help = document.getElementById(list.getAttribute("aria-describedby")!)!;
    assert.match(help.textContent ?? "", /D turns mesoscale discussions on or off/);
  } finally {
    m.unmount();
  }
});
