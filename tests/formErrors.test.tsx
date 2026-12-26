/**
 * An error has to reach the person who caused it, once, and say how to fix it.
 *
 * First run spoke a failed ZIP twice (a role="alert" and the announcer) and
 * left the field unmarked; offline, it could not be left at all. Favorites
 * spoke its error and showed nothing. The Weather Radio picker was a
 * <datalist>, and its failed station refresh was dim 11px text nobody was
 * told about.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, assertFocused, mount, React } from "./dom";
import { FirstRunSetup } from "../src/ui/semantic/FirstRunSetup";
import { ModalDialog } from "../src/ui/semantic/ModalDialog";
import { StationCombobox } from "../src/ui/settings/StationCombobox";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { placeFromCoordinates } from "../src/core/places/zipLookup";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { NwrStation } from "../src/audio/nwrStations";

/** Type the way a keyboard does; see zipFocus.test.tsx for why it's shaped so. */
function typeInto(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
  act(() => {
    input.focus();
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

function submit(form: HTMLFormElement) {
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

function keyOn(el: Element, key: string, init: Partial<KeyboardEventInit> = {}) {
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });
}

function click(el: Element) {
  act(() => {
    (el as HTMLElement).click();
  });
}

const byId = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find((b) => b.textContent === name);
}

function listener() {
  const said: string[] = [];
  return { said, announcer: { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue };
}

// ---- coordinates ------------------------------------------------------------

test("coordinates become a place, rounded, with the state in capitals", () => {
  const r = placeFromCoordinates({ lat: " 39.739236 ", lon: "-104.990251", city: "Denver", state: "co" });
  assert.ok("place" in r);
  assert.equal(r.place.coord.lat, 39.7392);
  assert.equal(r.place.coord.lon, -104.9903);
  assert.equal(r.place.state, "CO");
  assert.equal(r.place.name, "Denver");
});

const badCoords: Array<[string, Partial<Record<"lat" | "lon" | "city" | "state", string>>, string]> = [
  ["no latitude", { lat: "" }, "lat"],
  ["a latitude past the pole", { lat: "91" }, "lat"],
  ["a latitude in words", { lat: "north" }, "lat"],
  ["a longitude past the date line", { lon: "-181" }, "lon"],
  ["no city", { city: "  " }, "city"],
  ["a state spelled out", { state: "Colorado" }, "state"],
];
for (const [name, patch, field] of badCoords) {
  test(`coordinates refused: ${name}`, () => {
    const r = placeFromCoordinates({ lat: "39.74", lon: "-104.99", city: "Denver", state: "CO", ...patch });
    assert.ok("field" in r, "refused");
    assert.equal(r.field, field);
    assert.ok(r.message.length > 0);
  });
}

// ---- first run --------------------------------------------------------------

test("first run can be finished with coordinates when the ZIP lookup can't be reached", () => {
  resetModality();
  const { said, announcer } = listener();
  let home: { name: string } | null = null;
  const m = mount(<FirstRunSetup open announcer={announcer} onComplete={(p) => { home = p; }} />);
  try {
    click(buttonNamed("Enter coordinates instead")!);
    assertFocused(byId("awc-firstrun-lat"), "switching forms puts focus on its first field");
    typeInto(byId("awc-firstrun-lat"), "39.74");
    typeInto(byId("awc-firstrun-lon"), "-104.99");
    typeInto(byId("awc-firstrun-city"), "Denver");
    typeInto(byId("awc-firstrun-state"), "co");
    submit(byId<HTMLFormElement>("awc-firstrun-lat").form!);
    assert.equal(home!.name, "Denver");
    assert.ok(said.some((s) => s.startsWith("Home set to Denver, CO")), said.join(" | "));
    click(buttonNamed("Use a ZIP code instead")!);
    assertFocused(byId("awc-firstrun-zip"));
  } finally {
    m.unmount();
  }
});

test("a bad coordinate marks its field, and focus going there is what says it", () => {
  resetModality();
  const { said, announcer } = listener();
  const m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
  try {
    click(buttonNamed("Enter coordinates instead")!);
    typeInto(byId("awc-firstrun-lat"), "139");
    typeInto(byId("awc-firstrun-lon"), "-104.99");
    typeInto(byId("awc-firstrun-city"), "Denver");
    typeInto(byId("awc-firstrun-state"), "CO");
    const before = said.length;
    submit(byId<HTMLFormElement>("awc-firstrun-state").form!);
    const lat = byId("awc-firstrun-lat");
    assertFocused(lat, "focus goes to the field at fault");
    assert.equal(lat.getAttribute("aria-invalid"), "true");
    assert.ok(lat.getAttribute("aria-describedby")!.split(" ").includes("awc-firstrun-error"));
    assert.ok(byId("awc-firstrun-error").textContent!.includes("Latitude"));
    assert.equal(said.length, before, "the field reads the error as focus arrives; the announcer stays quiet");
    assert.equal(byId("awc-firstrun-error").getAttribute("role"), null, "not an alert as well");
    for (const f of ["lat", "lon", "city", "state"]) assert.equal(byId(`awc-firstrun-${f}`).required, true, `${f} is marked required`);
    assert.ok(byId("awc-firstrun-lat").closest("fieldset")!.querySelector("legend")!.textContent!.includes("coordinates"));
    typeInto(lat, "39.74");
    assert.equal(lat.getAttribute("aria-invalid"), null, "fixing the field clears the mark");
  } finally {
    m.unmount();
  }
});

test("an error on the field that already has focus is said once, by the announcer", () => {
  resetModality();
  const { said, announcer } = listener();
  const m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
  try {
    const zip = byId("awc-firstrun-zip");
    typeInto(zip, "123");
    submit(zip.form!);
    assertFocused(zip);
    assert.equal(zip.getAttribute("aria-invalid"), "true");
    assert.equal(said.filter((s) => s.includes("five digits")).length, 1, said.join(" | "));
  } finally {
    m.unmount();
  }
});

test("first run offers Quit only where there is an app to quit", () => {
  resetModality();
  const w = window as unknown as { awc?: unknown };
  const { announcer } = listener();
  let m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
  assert.equal(buttonNamed("Quit"), undefined, "a browser has no app to quit");
  m.unmount();
  let quit = 0;
  w.awc = { quit: async () => { quit++; } };
  try {
    m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
    click(buttonNamed("Quit")!);
    assert.equal(quit, 1);
    m.unmount();
  } finally {
    delete w.awc;
  }
});

test("Escape on first run says how to get out, coordinates and all", () => {
  resetModality();
  const { said, announcer } = listener();
  const m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
  try {
    keyOn(byId("awc-firstrun-zip"), "Escape");
    assert.ok(said.some((s) => s.includes("Enter coordinates instead")), said.join(" | "));
  } finally {
    m.unmount();
  }
});

test("the ZIP forms leave checking to the app, not the browser's tooltip", () => {
  // Enter in a field whose pattern fails runs the browser's own validation,
  // which stops the submit: the app's message never ran. Tests dispatch
  // submit directly, so they can't see that; this checks the switch.
  resetModality();
  const { announcer } = listener();
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  const m = mount(
    <>
      <FirstRunSetup open announcer={announcer} onComplete={() => {}} />
      <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={[]} weather={{} as WeatherService} announcer={announcer} store={store} active onDrillIn={() => {}} />
    </>
  );
  try {
    assert.equal(byId("awc-firstrun-zip").form!.noValidate, true, "first run");
    assert.equal(byId("awc-zip-input").form!.noValidate, true, "favorites");
  } finally {
    m.unmount();
  }
});

// ---- favorites --------------------------------------------------------------

test("a refused ZIP in favorites is shown and tied to the field, not only spoken", () => {
  resetModality();
  const { announcer } = listener();
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  const m = mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true} places={[]} weather={{} as WeatherService} announcer={announcer} store={store} active onDrillIn={() => {}} />
  );
  try {
    const input = byId("awc-zip-input");
    typeInto(input, "123");
    submit(input.form!);
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.ok(input.getAttribute("aria-describedby")!.split(" ").includes("awc-zip-error"));
    assert.ok(byId("awc-zip-error").textContent!.includes("five digits"));
    typeInto(input, "1234");
    assert.equal(byId("awc-zip-error"), null, "typing again clears it");
    assert.equal(input.getAttribute("aria-invalid"), null);
  } finally {
    m.unmount();
  }
});

// ---- the Weather Radio station picker ---------------------------------------

const STATIONS: NwrStation[] = [
  { callSign: "KEC76", city: "Boulder", state: "CO", coord: null },
  { callSign: "KEC49", city: "Denver", state: "CO", coord: null },
  { callSign: "KEC55_2", city: "Dallas", state: "TX", coord: null },
  { callSign: "WXK27", city: "Austin", state: "TX", coord: null },
  { callSign: "KHB37_3", city: "Wakefield", state: "VA", coord: null },
  { callSign: "KEC56", city: "Fort Worth", state: "TX", coord: null },
];

function picker(initial: string | null = null) {
  const saved: Array<string | null> = [];
  const m = mount(
    <StationCombobox id="cs" value={initial} stations={STATIONS} onChange={(v) => saved.push(v)} describedBy="note" />
  );
  return { m, saved, input: byId("cs"), list: byId<HTMLUListElement>("cs-list") };
}

test("the station picker is a combobox that owns its list", () => {
  const { m, input, list } = picker();
  try {
    assert.equal(input.getAttribute("role"), "combobox");
    assert.equal(input.getAttribute("aria-autocomplete"), "list");
    assert.equal(input.getAttribute("aria-controls"), "cs-list");
    assert.equal(input.getAttribute("aria-expanded"), "false");
    assert.equal(list.getAttribute("role"), "listbox");
    assert.equal(document.querySelector("datalist"), null);
  } finally {
    m.unmount();
  }
});

test("typing a city filters the stations, and arrows walk them without moving focus", () => {
  const { m, saved, input, list } = picker();
  try {
    typeInto(input, "denv");
    assert.equal(input.getAttribute("aria-expanded"), "true");
    const options = [...list.querySelectorAll('[role="option"]')];
    assert.deepEqual(options.map((o) => o.textContent), ["KEC49, Denver, CO"]);
    keyOn(input, "ArrowDown");
    assert.equal(input.getAttribute("aria-activedescendant"), options[0].id);
    assert.equal(options[0].getAttribute("aria-selected"), "true");
    assertFocused(input);
    keyOn(input, "Enter");
    assert.deepEqual(saved, ["KEC49"]);
    assert.equal(input.value, "KEC49");
    assert.equal(input.getAttribute("aria-expanded"), "false");
  } finally {
    m.unmount();
  }
});

test("call signs match from their start, places from a word's start", () => {
  const { m, input, list } = picker();
  const shown = () => [...list.querySelectorAll('[role="option"]')].map((o) => o.textContent!.split(",")[0]);
  try {
    typeInto(input, "ke");
    assert.deepEqual(shown(), ["KEC76", "KEC49", "KEC55_2", "KEC56"], "not WaKEfield");
    typeInto(input, "worth");
    assert.deepEqual(shown(), ["KEC56"]);
    typeInto(input, "tx");
    assert.deepEqual(shown(), ["KEC55_2", "WXK27", "KEC56"]);
  } finally {
    m.unmount();
  }
});

test("with nothing matching, the field isn't expanded but says why", async () => {
  const { m, input } = picker();
  try {
    typeInto(input, "WXK99");
    assert.equal(input.getAttribute("aria-expanded"), "false");
    await new Promise((r) => setTimeout(r, 650));
    act(() => {});
    assert.ok([...document.querySelectorAll('[role="status"]')].some((el) => el.textContent!.startsWith("No stations match")));
  } finally {
    m.unmount();
  }
});

test("the first Escape closes the station list and leaves Settings open", () => {
  resetModality();
  let closed = 0;
  const m = mount(
    <ModalDialog open onClose={() => { closed++; }} labelledBy="h">
      <h2 id="h">Settings</h2>
      <StationCombobox id="cs" value={null} stations={STATIONS} onChange={() => {}} />
    </ModalDialog>
  );
  try {
    const input = byId("cs");
    typeInto(input, "KEC");
    assert.equal(input.getAttribute("aria-expanded"), "true");
    keyOn(input, "Escape");
    assert.equal(input.getAttribute("aria-expanded"), "false");
    assert.equal(closed, 0, "the list closed, not the dialog");
    keyOn(input, "Escape");
    assert.equal(closed, 1, "the second Escape closes Settings");
  } finally {
    m.unmount();
  }
});

test("an unlisted call sign can be typed; a word that isn't one is refused, shown and said", async () => {
  const { m, saved, input } = picker("KEC49");
  try {
    typeInto(input, "wxk99");
    act(() => { input.blur(); });
    assert.deepEqual(saved, ["WXK99"], "shaped like a call sign, so saved");
    typeInto(input, "Denver");
    act(() => { input.blur(); });
    assert.deepEqual(saved, ["WXK99"], "a city name filters; it isn't saved as a call sign");
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.deepEqual(input.getAttribute("aria-describedby")!.split(" "), ["note", "cs-error"]);
    assert.ok(byId("cs-error").textContent!.includes("isn't a call sign"));
    await new Promise((r) => setTimeout(r, 80));
    act(() => {});
    assert.ok([...document.querySelectorAll('[role="status"]')].some((el) => el.textContent!.includes("wasn't saved")),
      "the refusal is said, not only shown: the field has already been left");
    typeInto(input, "");
    act(() => { input.blur(); });
    assert.deepEqual(saved, ["WXK99", null], "clearing it goes back to the favorite's station");
  } finally {
    m.unmount();
  }
});

test("a second mount's call sign, KEC55_2, is a call sign", () => {
  const { m, saved, input } = picker();
  try {
    typeInto(input, "kec55_2");
    act(() => { input.blur(); });
    assert.deepEqual(saved, ["KEC55_2"]);
  } finally {
    m.unmount();
  }
});
