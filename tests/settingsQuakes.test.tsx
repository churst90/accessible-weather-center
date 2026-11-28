/**
 * The Earthquakes group in Settings: home's switch, the smallest size and
 * the distance, each labelled and saved as it changes, and the line saying
 * this is no warning, with where a warning does come from.
 */
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { quakePrefs } from "../src/core/quakes/QuakeWatcher";

function group(): HTMLFieldSetElement {
  const legend = [...document.querySelectorAll("legend")].find((l) => l.textContent === "Earthquakes");
  assert.ok(legend, "an Earthquakes group");
  return legend.parentElement as HTMLFieldSetElement;
}

const labelled = (start: string) => {
  const l = [...group().querySelectorAll("label")].find((x) => x.textContent?.trim().startsWith(start));
  assert.ok(l, `a control labelled "${start}…"`);
  return l.querySelector("input, select") as HTMLInputElement & HTMLSelectElement;
};

function change(el: HTMLSelectElement, value: string) {
  act(() => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

test("on at home, magnitude 3.5, within 100 miles, and each saves on its own", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    assert.equal(labelled("Tell earthquakes near home").checked, true);
    const mag = labelled("Smallest to tell");
    const far = labelled("Farthest to tell");
    assert.equal(mag.selectedOptions[0].textContent, "Magnitude 3.5");
    assert.equal(far.selectedOptions[0].textContent, "Within 100 miles");
    change(mag, "4.5");
    change(far, "300");
    act(() => { labelled("Tell earthquakes near home").click(); });
    assert.deepEqual(quakePrefs(store.get()), { home: false, minMagnitude: 4.5, radiusMi: 300 });
  } finally {
    m.unmount();
  }
});

test("home's switch is described by what it does and that it is not a warning, and the group says where one comes from", () => {
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    const home = labelled("Tell earthquakes near home");
    const [what, warn] = home.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent ?? "");
    assert.match(what, /told a few minutes after they happen/);
    assert.equal(what.trim().split(/\. /).length, 1, "one sentence");
    assert.match(warn, /^\s*This is not an earthquake warning: .*ShakeAlert.*MyShake app\.\s*$/s, "Tab hears it too");
    const rest = group().textContent ?? "";
    assert.match(rest, /press E in Favorites/);
    assert.match(rest, /This is not an earthquake warning/);
    assert.match(rest, /ShakeAlert/);
    assert.match(rest, /Wireless Emergency Alerts/);
    assert.match(rest, /MyShake/);
    const mag = labelled("Smallest to tell");
    assert.match(document.getElementById(mag.getAttribute("aria-describedby")!)!.textContent ?? "", /smallest most people feel/);
  } finally {
    m.unmount();
  }
});
