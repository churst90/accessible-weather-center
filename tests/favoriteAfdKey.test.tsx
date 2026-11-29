/**
 * F in Favorites turns new forecast discussions on or off for the
 * highlighted place, home included: its own switch beside A and D.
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

function setup(places: Place[]) {
  resetModality();
  const said: string[] = [];
  const toggled: [string, boolean][] = [];
  const other: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = {
    setWatchAfd: (id: string, on: boolean) => { toggled.push([id, on]); },
    setWatchDiscussions: () => { other.push("discussions"); },
    setWatchAlerts: () => { other.push("warnings"); },
    upsert: () => {},
    remove: () => {}
  } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  const el = (list: Place[]) => (
    <PlacesMode
      places={list} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}}
      homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
    />
  );
  const m = mount(el(places));
  return { said, toggled, other, m, rerender: (list: Place[]) => m.rerender(el(list)) };
}

test("F turns forecast discussions on for a favorite, then off, and leaves the others alone", async () => {
  const { said, toggled, other, m, rerender } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("f");
    assert.deepEqual(toggled, [["moore", true]]);
    assert.deepEqual(other, []);
    assert.match(said.join(" | "),
      /Forecast discussions on for Moore, OK\. While the app is running, you'll hear when its office issues a new one, and which sections changed\. T reads them\./);

    rerender([HOME, { ...MOORE, watchAfd: true }]);
    assert.match(m.container.querySelector("#place-moore")!.textContent ?? "", /Moore, OK, forecast discussions on/);

    said.length = 0;
    pressKey("F");
    assert.deepEqual(toggled, [["moore", true], ["moore", false]]);
    assert.match(said.join(" | "), /Forecast discussions off for Moore, OK\./);
  } finally {
    m.unmount();
  }
});

test("F on home switches home, which has no other switch", async () => {
  const { said, toggled, m, rerender } = setup([HOME, MOORE]);
  try {
    await settle();
    said.length = 0;
    pressKey("f");
    assert.deepEqual(toggled, [["home", true]]);
    assert.match(said.join(" | "), /Forecast discussions on for Norman, OK\./);
    rerender([{ ...HOME, watchAfd: true }, MOORE]);
    assert.match(m.container.querySelector("#place-home")!.textContent ?? "", /Norman, OK, forecast discussions on/);
  } finally {
    m.unmount();
  }
});

test("Ctrl+F, Alt+F, a held F and F in the ZIP field leave it alone", async () => {
  const { toggled, m } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    pressKey("f", { ctrlKey: true });
    pressKey("f", { altKey: true });
    pressKey("f", { metaKey: true });
    pressKey("f", { repeat: true });
    const input = document.getElementById("awc-zip-input") as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true }));
    await settle();
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("the row lists three switches with commas and one and", () => {
  assert.equal(switchesText({ ...MOORE, watchAfd: true }), ", forecast discussions on");
  assert.equal(switchesText({ ...MOORE, watchAlerts: true, watchAfd: true }), ", warnings and forecast discussions on");
  assert.equal(switchesText({ ...MOORE, watchAlerts: true, watchDiscussions: true, watchAfd: true }),
    ", warnings, mesoscale discussions and forecast discussions on");
  assert.equal(switchesText({ ...HOME, watchAlerts: true, watchDiscussions: true, watchAfd: true }),
    ", forecast discussions on", "home's warnings and discussions aren't its switches");
});

test("the help line names F", () => {
  const { m } = setup([HOME, MOORE]);
  try {
    const list = m.container.querySelector('[role="listbox"]')!;
    const help = document.getElementById(list.getAttribute("aria-describedby")!)!;
    assert.match(help.textContent ?? "", /F turns new forecast discussions on or off/);
  } finally {
    m.unmount();
  }
});
