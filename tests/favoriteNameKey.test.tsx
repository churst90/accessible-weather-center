/**
 * N in Favorites names the highlighted place, in a dialog. The list then
 * reads the name with the town; the rest of the app says the name alone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, pressKey, settle, assertFocused, React, act } from "./dom";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { resetModality, isModalOpen } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "moore", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 }, label: "Mom's house" };

function setup(places: Place[]) {
  resetModality();
  const said: string[] = [];
  const changes: [string, Partial<Place>][] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = {
    patch: (id: string, change: Partial<Place>) => { changes.push([id, change]); },
    upsert: () => {},
    remove: () => {}
  } as unknown as PlacesStore;
  const weather = { getObservation: () => new Promise(() => {}) } as unknown as WeatherService;
  const el = (active: boolean) => (
    <PlacesMode
      places={places} weather={weather} announcer={announcer} store={store} active={active} onDrillIn={() => {}}
      homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
    />
  );
  const m = mount(el(true));
  return { said, changes, m, leave: () => m.rerender(el(false)) };
}

const input = () => document.querySelector<HTMLInputElement>("#awc-name-input");

/** Open the dialog on the highlighted place, type a name and press Save. */
async function save(text: string) {
  const field = input()!;
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    // What React listens for under happy-dom; see zipFocus.test.tsx.
    field.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
  act(() => { field.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await settle();
}

test("N names the place, home included, and says so", async () => {
  const { said, changes, m } = setup([HOME, MOORE]);
  try {
    await settle();
    pressKey("n");
    await settle();
    assertFocused(input()!);
    assert.equal(document.querySelector("#awc-name-title")!.textContent, "Name Norman, OK");
    said.length = 0;
    await save("  Home  ");
    assert.deepEqual(changes, [["home", { label: "Home" }]]);
    assert.deepEqual(said, ["Norman, OK is now called Home."]);
    assert.equal(input(), null);
    assert.equal(isModalOpen(), false);
    assert.equal(document.activeElement?.getAttribute("role"), "listbox", "back on the list");
  } finally {
    m.unmount();
  }
});

test("a named place reads its name and its town in the list, and empty clears the name", async () => {
  const { said, changes, m } = setup([HOME, MOORE]);
  try {
    assert.match(m.container.querySelector("#place-moore")!.textContent ?? "", /Mom's house, Moore, OK/);
    pressKey("ArrowDown");
    await settle();
    // At the end of the list the press says the place again.
    pressKey("ArrowDown");
    await settle();
    assert.match(said.join(" | "), /Mom's house, Moore, OK/);
    for (const text of ["", "Moore, OK"]) {
      pressKey("n");
      await settle();
      assert.equal(input()!.value, "Mom's house");
      said.length = 0;
      changes.length = 0;
      await save(text);
      assert.deepEqual(changes, [["moore", { label: undefined }]]);
      assert.deepEqual(said, ["Mom's house is Moore, OK again."]);
    }
  } finally {
    m.unmount();
  }
});

test("a name another place has is refused, with the reason on the field", async () => {
  const { said, changes, m } = setup([HOME, MOORE]);
  try {
    await settle();
    pressKey("n");
    await settle();
    for (const [text, reason] of [
      ["mom's house", "You already call Moore, OK Mom's house. Choose another name."],
      ["Moore", "Moore, OK is another of your places. Choose another name."]
    ]) {
      said.length = 0;
      await save(text);
      assert.deepEqual(said, [reason]);
      assertFocused(input()!);
      assert.equal(input()!.getAttribute("aria-invalid"), "true");
      const described = input()!.getAttribute("aria-describedby")!.split(" ");
      assert.ok(described.some((id) => document.getElementById(id)?.textContent?.includes(reason)));
    }
    assert.deepEqual(changes, []);
  } finally {
    m.unmount();
  }
});

test("Escape, Cancel and the same name change nothing", async () => {
  const { said, changes, m } = setup([HOME, MOORE]);
  try {
    await settle();
    pressKey("n");
    await settle();
    said.length = 0;
    pressKey("Escape");
    await settle();
    assert.equal(input(), null);
    assert.deepEqual(said, ["Name not changed."]);
    pressKey("n");
    await settle();
    said.length = 0;
    await save("");
    assert.deepEqual(said, ["Name not changed."]);
    assert.deepEqual(changes, []);
  } finally {
    m.unmount();
  }
});

test("the dialog goes when Favorites does, and Ctrl+N isn't it", async () => {
  const { m, leave } = setup([HOME, MOORE]);
  try {
    await settle();
    pressKey("n", { ctrlKey: true });
    await settle();
    assert.equal(input(), null);
    pressKey("n");
    await settle();
    assert.ok(input());
    leave();
    await settle();
    assert.equal(input(), null);
    assert.equal(isModalOpen(), false);
  } finally {
    m.unmount();
  }
});
