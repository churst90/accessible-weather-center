/**
 * The Night sky group in Settings: home's northern-lights switch, on by
 * default, described in one sentence, saved as it changes, and the S key
 * named for the reader.
 */
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";

function group(): HTMLFieldSetElement {
  const legend = [...document.querySelectorAll("legend")].find((l) => l.textContent === "Night sky");
  assert.ok(legend, "a Night sky group");
  return legend.parentElement as HTMLFieldSetElement;
}

test("the northern lights at home: on, described in one sentence, and saved when turned off", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const label = [...group().querySelectorAll("label")].find((l) => l.textContent?.trim() === "Tell when the northern lights may be visible from home");
    assert.ok(label);
    const box = label.querySelector("input") as HTMLInputElement;
    assert.equal(box.checked, true);
    const desc = document.getElementById(box.getAttribute("aria-describedby")!)!;
    assert.match(desc.textContent ?? "", /at most once a night/);
    assert.equal((desc.textContent ?? "").trim().split(/\. /).length, 1, "one sentence");
    assert.match(group().textContent ?? "", /Press S from the scenes for tonight's sky/);
    act(() => { box.click(); });
    assert.equal(store.get().skyAuroraHome, false);
  } finally {
    m.unmount();
  }
});
