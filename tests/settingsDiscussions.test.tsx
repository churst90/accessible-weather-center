/**
 * The Discussions group in Settings: home's switch and the three kinds, on
 * by default, each a labelled checkbox that saves as it is ticked.
 */
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { discussionPrefs } from "../src/core/discussions/DiscussionWatcher";

function group(): HTMLFieldSetElement {
  const legend = [...document.querySelectorAll("legend")].find((l) => l.textContent === "Discussions");
  assert.ok(legend, "a Discussions group");
  return legend.parentElement as HTMLFieldSetElement;
}

const box = (label: string) => {
  const l = [...group().querySelectorAll("label")].find((x) => x.textContent?.trim() === label);
  assert.ok(l, `a "${label}" checkbox`);
  return l.querySelector("input") as HTMLInputElement;
};

const LABELS = [
  "Tell discussions covering home",
  "Severe storms and tornadoes",
  "Winter weather: snow, freezing rain and ice",
  "Heavy rain and flash flooding"
];

test("all on by default, and each saves on its own", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    for (const l of LABELS) assert.equal(box(l).checked, true, l);
    act(() => { box("Winter weather: snow, freezing rain and ice").click(); });
    assert.deepEqual(discussionPrefs(store.get()), { home: true, kinds: { severe: true, winter: false, rain: true } });
    act(() => { box("Tell discussions covering home").click(); });
    assert.equal(store.get().discussionsHome, false);
    assert.equal(box("Tell discussions covering home").checked, false);
  } finally {
    m.unmount();
  }
});

test("home's switch is described in one sentence by what a discussion is, and the kinds are a named group", () => {
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    const home = box("Tell discussions covering home");
    const desc = document.getElementById(home.getAttribute("aria-describedby")!)!;
    assert.match(desc.textContent ?? "", /watching an area for the next few hours/);
    // Read on every visit to the box, so one sentence; the rest is beside it.
    assert.doesNotMatch(desc.textContent ?? "", /press D in Favorites/);
    assert.ok((desc.textContent ?? "").split(/\. /).length === 1, "one sentence");
    const rest = desc.parentElement!.textContent ?? "";
    assert.match(rest, /press D in Favorites/);
    assert.match(rest, /Discussions mode reads them again/);
    assert.match(rest, /Kinds not listed below are always told/);
    const kinds = box("Severe storms and tornadoes").closest("fieldset")!;
    assert.notEqual(kinds, group(), "in a group of their own");
    assert.equal(kinds.querySelector("legend")!.textContent, "Kinds to tell, at home and favorites");
  } finally {
    m.unmount();
  }
});
