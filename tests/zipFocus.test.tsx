/**
 * Submitting a ZIP must leave focus in the ZIP field.
 *
 * Both ZIP forms used to set `disabled` on the field while the lookup ran.
 * Disabling the focused element drops focus to <body>, so the screen reader
 * lost its place at the moment it was told "Looking up ZIP", and the user had
 * to find the field again to correct a typo.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, assertFocused, mount, React } from "./dom";
import { FirstRunSetup } from "../src/ui/semantic/FirstRunSetup";
import { PlacesMode } from "../src/ui/mapnav/PlacesMode";
import { resetModality } from "../src/a11y/modality";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { PlacesStore } from "../src/core/places/PlacesStore";
import type { WeatherService } from "../src/core/weather/WeatherService";

/** Hold the ZIP lookup open until the test answers it. */
function stallFetch() {
  const original = globalThis.fetch;
  let answer: (r: unknown) => void = () => {};
  globalThis.fetch = (() => new Promise((r) => { answer = r; })) as typeof fetch;
  return {
    notFound: () => answer({ status: 404, ok: false }),
    restore: () => { globalThis.fetch = original; }
  };
}

/**
 * Type into a React-controlled input the way a keyboard does.
 *
 * The value goes in through the prototype setter so React's change tracker
 * sees a difference. Under happy-dom, React decides at load time that the
 * `input` event is unsupported and falls back to watching key events on the
 * focused field, so the field is focused and a keyup follows.
 */
function typeInto(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
  act(() => {
    input.focus();
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

function submit(input: HTMLInputElement) {
  act(() => {
    input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function expectFocusKept(input: HTMLInputElement) {
  const button = input.form!.querySelector("button")!;
  const lookup = stallFetch();
  try {
    typeInto(input, "99999");
    submit(input);
    assertFocused(input, "during the lookup");
    assert.equal(input.readOnly, true);
    assert.equal(input.disabled, false);
    assert.equal(button.getAttribute("aria-disabled"), "true");
    assert.equal(button.disabled, false);
    lookup.notFound();
    // Not settle(): an async act() here leaves a handle open and the file
    // never exits. Let the rejected lookup run out, then flush synchronously.
    await new Promise((r) => setTimeout(r, 10));
    act(() => {});
    assertFocused(input, "after the lookup fails");
    assert.equal(input.readOnly, false);
  } finally {
    lookup.notFound();
    lookup.restore();
  }
}

test("first-run setup keeps focus in the ZIP field while it looks the ZIP up", async () => {
  resetModality();
  const announcer = { announce: () => {} } as unknown as AnnouncementQueue;
  const m = mount(<FirstRunSetup open announcer={announcer} onComplete={() => {}} />);
  try {
    await expectFocusKept(document.getElementById("awc-firstrun-zip") as HTMLInputElement);
  } finally {
    m.unmount();
  }
});

test("favorites keeps focus in the ZIP field while it looks the ZIP up", async () => {
  resetModality();
  const announcer = { announce: () => {} } as unknown as AnnouncementQueue;
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  const m = mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
      places={[]}
      weather={{} as WeatherService}
      announcer={announcer}
      store={store}
      active
      onDrillIn={() => {}}
    />
  );
  try {
    await expectFocusKept(document.getElementById("awc-zip-input") as HTMLInputElement);
  } finally {
    m.unmount();
  }
});

test("a short ZIP in favorites is refused out loud, not silently", () => {
  resetModality();
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;
  const store = { upsert: () => {}, remove: () => {} } as unknown as PlacesStore;
  const m = mount(
    <PlacesMode homeDiscussions={() => true} homeOutlooks={() => true} homeTropical={() => true} homeRivers={() => true} homeQuakes={() => true}
      places={[]}
      weather={{} as WeatherService}
      announcer={announcer}
      store={store}
      active
      onDrillIn={() => {}}
    />
  );
  try {
    const input = document.getElementById("awc-zip-input") as HTMLInputElement;
    typeInto(input, "123");
    submit(input);
    assert.ok(said.includes("Enter all five digits of the ZIP code."), `heard: ${said.join(" | ")}`);
  } finally {
    m.unmount();
  }
});
