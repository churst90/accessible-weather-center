/**
 * A in Favorites turns warnings on or off for the highlighted place, says
 * which way it went, and the row says so too. Home always has warnings, and
 * pressing A there says that rather than doing nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, pressKey, settle, React } from "./dom";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";
import { keysHereSpeech } from "../src/a11y/keyHelp";

const HOME: Place = { id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 } };

function setup(places: Place[]) {
  resetModality();
  const said: string[] = [];
  const toggled: [string, boolean][] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = {
    patch: (id: string, change: Partial<Place>) => {
      if (change.watchAlerts !== undefined) toggled.push([id, change.watchAlerts]);
    },
    upsert: () => {},
    remove: () => {}
  } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  const el = (list: Place[]) => (
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={list} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}} />
  );
  const m = mount(el(places));
  return { said, toggled, m, rerender: (list: Place[]) => m.rerender(el(list)) };
}

test("A turns warnings on for a favorite, then off again", async () => {
  const { said, toggled, m, rerender } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("a");
    assert.deepEqual(toggled, [["moore", true]]);
    assert.match(said.join(" | "), /Warnings on for Moore, OK/);

    rerender([HOME, { ...MOORE, watchAlerts: true }]);
    const row = m.container.querySelector("#place-moore")!;
    assert.match(row.textContent ?? "", /Moore, OK, warnings on/, "the row says so, in the option's name");

    said.length = 0;
    pressKey("A");
    assert.deepEqual(toggled, [["moore", true], ["moore", false]]);
    assert.match(said.join(" | "), /Warnings off for Moore, OK\./);
  } finally {
    m.unmount();
  }
});

test("A on home says home always has warnings, and changes nothing", async () => {
  const { said, toggled, m } = setup([HOME, MOORE]);
  try {
    await settle();
    said.length = 0;
    pressKey("a");
    assert.deepEqual(toggled, []);
    assert.match(said.join(" | "), /Home always gets warnings/);
    const row = m.container.querySelector("#place-home")!;
    assert.doesNotMatch(row.textContent ?? "", /warnings on/);
  } finally {
    m.unmount();
  }
});

test("a favorite with warnings off shows no label", () => {
  const { m } = setup([HOME, MOORE]);
  try {
    assert.doesNotMatch(m.container.querySelector("#place-moore")!.textContent ?? "", /warnings/);
  } finally {
    m.unmount();
  }
});

test("A typed in the ZIP field is a letter, not a toggle", async () => {
  const { toggled, m } = setup([HOME, MOORE]);
  try {
    const input = document.getElementById("awc-zip-input") as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }));
    await settle();
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("Ctrl+A, Alt+A and a held A leave the setting alone", async () => {
  const { toggled, m } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    pressKey("a", { ctrlKey: true });
    pressKey("a", { altKey: true });
    pressKey("a", { metaKey: true });
    pressKey("a", { repeat: true });
    assert.deepEqual(toggled, []);
  } finally {
    m.unmount();
  }
});

test("a held Delete removes one place, not one per repeat", async () => {
  const { m } = setup([HOME, MOORE]);
  const removed: string[] = [];
  // setup's store ignores removals; count them through a fresh mount instead.
  m.unmount();
  resetModality();
  const announcer = { announce: () => {} } as unknown as AnnouncementQueue;
  const store = { remove: (id: string) => { removed.push(id); } } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  const m2 = mount(<PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={[HOME, MOORE]} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}} />);
  try {
    pressKey("ArrowDown");
    await settle();
    pressKey("Delete");
    pressKey("Delete", { repeat: true });
    pressKey("Delete", { repeat: true });
    assert.deepEqual(removed, ["moore"]);
  } finally {
    m2.unmount();
  }
});

test("turning warnings on with focus off the list doesn't re-read the place over the confirmation", async () => {
  const { said, m, rerender } = setup([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    (document.getElementById("awc-zip-input") as HTMLInputElement).blur();
    (m.container.querySelector("button") as HTMLButtonElement).focus();
    said.length = 0;
    pressKey("a");
    rerender([HOME, { ...MOORE, watchAlerts: true }]);
    await settle();
    assert.deepEqual(said, ["Warnings on for Moore, OK. You'll hear warnings there as well as at home."]);
  } finally {
    m.unmount();
  }
});

test("the list is described by the keys that work in it", () => {
  const { m } = setup([HOME, MOORE]);
  try {
    const list = m.container.querySelector('[role="listbox"]')!;
    const help = document.getElementById(list.getAttribute("aria-describedby")!)!;
    // Short and unchanging: NVDA says a description again when it changes.
    assert.equal(help.textContent?.trim(), "Up and down arrows walk your places; Enter makes one home. Shift+F1 says every key here.");
    assert.match(keysHereSpeech("places", true), /A: turn warnings here on or off\. Home always has them\./);
  } finally {
    m.unmount();
  }
});
