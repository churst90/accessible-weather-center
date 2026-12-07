/**
 * The radar's wording and how much it tells, in Settings: two radio groups
 * after the switch they depend on, described, saved as they change, and
 * disabled, not hidden, while the switch is off.
 */
import { mount, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";

function group(name: string): HTMLFieldSetElement {
  const legend = [...document.querySelectorAll("legend")].find((l) => l.textContent === name);
  assert.ok(legend, `a ${name} group`);
  return legend.parentElement as HTMLFieldSetElement;
}

const radios = (name: string) =>
  [...group(name).querySelectorAll("label")].map((l) => ({ label: l.textContent!.trim(), input: l.querySelector("input")! }));

test("two radio groups follow the switch, with both and routine changes chosen first, and each saves", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const storms = group("Storms on radar");
    const order = [...storms.querySelectorAll("input")];
    assert.equal(order[0].type, "checkbox", "the switch comes first");
    assert.ok(order.slice(1).every((i) => i.type === "radio"));

    const words = radios("Radar words");
    assert.deepEqual(words.map((w) => w.label), [
      "Plain words",
      "Radar terms (TVS, mesocyclone, delta-V)",
      "Both: plain words, then radar terms in brackets"
    ]);
    assert.equal(words.find((w) => w.input.checked)?.label.startsWith("Both"), true);

    const tiers = radios("How much to tell");
    assert.deepEqual(tiers.map((t) => t.label), [
      "Tornado signatures only",
      "Strong rotation and large hail too",
      "Routine changes too",
      "Everything, including every new storm"
    ]);
    assert.equal(tiers.find((t) => t.input.checked)?.label, "Routine changes too");

    act(() => { words[0].input.click(); });
    act(() => { tiers[0].input.click(); });
    assert.equal(store.get().radarWording, "plain");
    assert.equal(store.get().radarMaxTier, 1);
  } finally {
    m.unmount();
  }
});

test("each group is described, and says it's cumulative and when it's available", () => {
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    for (const [name, extra] of [["Radar words", /longest/], ["How much to tell", /includes the ones above it/]] as const) {
      const id = group(name).getAttribute("aria-describedby");
      assert.ok(id, `${name} is described`);
      const help = document.getElementById(id)!.textContent!;
      assert.match(help, extra);
      assert.match(help, /Available when "Announce storms found on radar" is on\./);
      assert.ok(!help.includes(name), "the help doesn't repeat the legend");
      const [first, ...others] = radios(name).map((r) => r.input);
      assert.equal(first.getAttribute("aria-describedby"), id, "heard when Tab lands in the group");
      assert.ok(others.every((r) => !r.hasAttribute("aria-describedby")), "not at every arrow press");
    }
  } finally {
    m.unmount();
  }
});

test("with the switch off, the groups stay, disabled", () => {
  const store = new SettingsStore();
  store.update({ radarNowcasts: false });
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, true, name);
    act(() => { (group("Storms on radar").querySelector("input[type=checkbox]") as HTMLInputElement).click(); });
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, false, name);
  } finally {
    m.unmount();
  }
});
