/**
 * An arrow that can't move still says something: at either end of Favorites,
 * with one place, or on a scene with nothing to step through. Silence there
 * sounds like a dropped key.
 */
import { mount, pressKey, settle, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { useArrowList } from "../src/a11y/useArrowList";
import { useArrowGrid } from "../src/a11y/useArrowGrid";
import { setSceneRepeat } from "../src/a11y/sceneRepeat";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 } };

function favorites(places: Place[]) {
  resetModality();
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  const m = mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={places} weather={weather} announcer={announcer} store={store} active onDrillIn={() => {}} />
  );
  return { said, m };
}

test("Favorites with one place says it again on every arrow", async () => {
  const { said, m } = favorites([HOME]);
  try {
    await settle();
    said.length = 0;
    pressKey("ArrowDown");
    pressKey("ArrowUp");
    pressKey("End");
    pressKey("ArrowDown", { repeat: true });
    assert.equal(said.length, 3, "a held arrow is said once: " + said.join(" | "));
    for (const s of said) assert.match(s, /^Norman, OK.*1 of 1\.$/);
  } finally {
    m.unmount();
  }
});

test("Favorites says the last place again past the end, and the first before the start", async () => {
  const { said, m } = favorites([HOME, MOORE]);
  try {
    pressKey("ArrowDown");
    await settle();
    said.length = 0;
    pressKey("ArrowDown");
    assert.equal(said.length, 1);
    assert.match(said[0], /^Moore, OK.*2 of 2\.$/);
    pressKey("Home");
    await settle();
    said.length = 0;
    pressKey("ArrowUp");
    assert.match(said.join(" | "), /^Norman, OK.*1 of 2\.$/);
  } finally {
    m.unmount();
  }
});

test("Favorites with no places says so on an arrow", async () => {
  const { said, m } = favorites([]);
  try {
    await settle();
    said.length = 0;
    pressKey("ArrowDown");
    assert.deepEqual(said, ["No places saved. Press Z to add a ZIP code."]);
  } finally {
    m.unmount();
  }
});

test("a scene with nothing to step through says the scene on an arrow, in a list or a grid", () => {
  resetModality();
  const announcer = { announce: () => {} } as unknown as AnnouncementQueue;
  let repeats = 0;
  const off = setSceneRepeat(() => { repeats++; });
  function Empty() {
    useArrowList<string>([], (x) => x, announcer);
    useArrowGrid<string>([], 3, (x) => x, announcer);
    return null;
  }
  const m = mount(<Empty />);
  try {
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })); });
    assert.equal(repeats, 2, "once from each hook");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })); });
    assert.equal(repeats, 3, "Right is a grid move only");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" })); });
    assert.equal(repeats, 3, "not other keys");
  } finally {
    m.unmount();
    off();
  }
});
