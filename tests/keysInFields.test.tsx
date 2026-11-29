/**
 * Keys aimed at a text field or a button belong to that control.
 *
 * The list and grid hooks and Favorites all listen for keys on window, so
 * they see keystrokes meant for whatever has focus. Arrows in a text field
 * must move the caret, not the list behind it, and Enter on a button must
 * click the button, not open the highlighted list entry.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, mount, React } from "./dom";
import { useArrowList } from "../src/a11y/useArrowList";
import { useArrowGrid } from "../src/a11y/useArrowGrid";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

function listener() {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  return { said, announcer };
}

function press(target: Element, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

const ITEMS = ["Wind", "Humidity", "Pressure", "Dew point"];

function ListWithField({ announcer, grid }: { announcer: AnnouncementQueue; grid?: boolean }) {
  if (grid) useArrowGrid(ITEMS, 2, (s) => s, announcer);
  else useArrowList(ITEMS, (s) => s, announcer);
  return <input id="field" aria-label="Notes" />;
}

for (const grid of [false, true]) {
  const name = grid ? "grid" : "list";
  test(`arrows typed in a text field don't move the ${name}`, () => {
    resetModality();
    const { said, announcer } = listener();
    const m = mount(<ListWithField announcer={announcer} grid={grid} />);
    try {
      const field = document.getElementById("field")!;
      press(field, "ArrowDown");
      press(field, "ArrowRight");
      assert.deepEqual(said, [], "the field's arrows walked the list");
      // Outside the field the keys still work.
      press(document.body, "ArrowDown");
      assert.equal(said.length, 1, "arrows outside the field stopped working");
    } finally {
      m.unmount();
    }
  });
}

const PLACES: Place[] = [
  { id: "a", name: "Knoxville", state: "TN", coord: { lat: 36, lon: -84 } },
  { id: "b", name: "Bristol", state: "TN", coord: { lat: 36.6, lon: -82.2 } }
];

function favorites(onDrillIn: (p: Place) => void) {
  const { announcer } = listener();
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  return mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
      places={PLACES}
      weather={{ getObservation: () => new Promise(() => {}) } as unknown as WeatherService}
      announcer={announcer}
      store={store}
      active
      onDrillIn={onDrillIn}
    />
  );
}

test("Enter on Favorites' Add button doesn't open the highlighted place", () => {
  resetModality();
  const opened: string[] = [];
  const m = favorites((p) => opened.push(p.name));
  try {
    const add = document.getElementById("awc-zip-input")!.closest("form")!.querySelector("button")!;
    press(add, "Enter");
    assert.deepEqual(opened, []);
    // Enter away from the button still opens the place.
    press(document.body, "Enter");
    assert.deepEqual(opened, ["Knoxville"]);
  } finally {
    m.unmount();
  }
});

test("Enter in Favorites' ZIP field doesn't open the highlighted place", () => {
  resetModality();
  const opened: string[] = [];
  const m = favorites((p) => opened.push(p.name));
  try {
    press(document.getElementById("awc-zip-input")!, "Enter");
    assert.deepEqual(opened, []);
  } finally {
    m.unmount();
  }
});
