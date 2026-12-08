/**
 * The radar in Settings: a switch for the rain and snow the app finds on
 * the map, and one for what the radars detect, with its wording and how
 * much it tells after it, described, saved as they change, and disabled,
 * not hidden, while it is off.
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
    const storms = group("What the radars detect");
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
    for (const [name, extra, when] of [
      ["Radar words", /longest/, /Available when\s+"Announce what the radars detect in storms",\s+"Announce lightning near your places" or\s+"Announce NOAA's storm chances \(ProbSevere\)" is on\./],
      ["How much to tell", /includes the ones above it/, /Available when "Announce what the radars detect in storms" or\s+"Announce NOAA's storm chances \(ProbSevere\)" is on\./]
    ] as const) {
      const id = group(name).getAttribute("aria-describedby");
      assert.ok(id, `${name} is described`);
      const help = document.getElementById(id)!.textContent!;
      assert.match(help, extra);
      assert.match(help, when);
      assert.ok(!help.includes(name), "the help doesn't repeat the legend");
      const [first, ...others] = radios(name).map((r) => r.input);
      assert.equal(first.getAttribute("aria-describedby"), id, "heard when Tab lands in the group");
      assert.ok(others.every((r) => !r.hasAttribute("aria-describedby")), "not at every arrow press");
    }
  } finally {
    m.unmount();
  }
});

test("with the detections off, their groups stay, disabled; the rain and snow switch is its own", () => {
  const store = new SettingsStore();
  store.update({ radarDetections: false, probSevere: false });
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, true, name);
    const rain = group("Rain and snow on radar").querySelector("input[type=checkbox]") as HTMLInputElement;
    assert.equal(rain.checked, true, "the rain and snow switch isn't the detections'");
    act(() => { rain.click(); });
    assert.deepEqual([store.get().radarNowcasts, store.get().radarDetections], [false, false]);
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, true, name);
    act(() => { (group("What the radars detect").querySelector("input[type=checkbox]") as HTMLInputElement).click(); });
    assert.equal(store.get().radarDetections, true);
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, false, name);
  } finally {
    m.unmount();
  }
});

test("lightning is its own switch, off at first, described with its cost, and keeps the radar words available", () => {
  const store = new SettingsStore();
  store.update({ radarDetections: false, probSevere: false });
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const box = group("Lightning").querySelector("input[type=checkbox]") as HTMLInputElement;
    assert.equal(box.checked, false);
    const help = document.getElementById(box.getAttribute("aria-describedby")!)!.textContent!;
    assert.match(help, /80 megabytes an hour/);
    assert.match(help, /in the tray/);
    assert.equal(group("Radar words").disabled, true);
    act(() => { box.click(); });
    assert.equal(store.get().lightningNearPlaces, true);
    assert.equal(group("Radar words").disabled, false, "lightning is told in them");
    assert.equal(group("How much to tell").disabled, true, "lightning isn't held to it");
  } finally {
    m.unmount();
  }
});

test("the storm model is its own switch, on at first, said to be an estimate, and keeps the words and the tier available", () => {
  const store = new SettingsStore();
  store.update({ radarDetections: false });
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const box = group("Storm model").querySelector("input[type=checkbox]") as HTMLInputElement;
    assert.equal(box.checked, true);
    assert.equal(box.parentElement!.textContent!.trim(), "Announce NOAA's storm chances (ProbSevere)");
    const help = document.getElementById(box.getAttribute("aria-describedby")!)!.textContent!;
    assert.match(help, /An estimate, not a warning: it does not replace NWS\s+warnings\./);
    assert.match(help, /30, 50 or 70 percent/);
    assert.match(help, /in the tray/);
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, false, `${name}: its news is told in them and held to it`);
    const tiers = document.getElementById(group("How much to tell").getAttribute("aria-describedby")!)!.textContent!;
    assert.match(tiers, /tornado chance of 50 percent or more is\s+told from "Strong rotation and large hail too", its other chances from "Routine changes\s+too"\./);
    act(() => { box.click(); });
    assert.equal(store.get().probSevere, false);
    for (const name of ["Radar words", "How much to tell"]) assert.equal(group(name).disabled, true, name);
  } finally {
    m.unmount();
  }
});

test("velocity's colours are a choice of two under Display, the usual first and chosen, and saved", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const colors = radios("Velocity colours");
    assert.deepEqual(colors.map((c) => c.label), [
      "Green toward the radar, red away (the usual)",
      "Blue toward the radar, orange away (colour-blind friendly)"
    ]);
    assert.equal(colors[0].input.checked, true);
    assert.match(document.getElementById(colors[0].input.getAttribute("aria-describedby")!)!.textContent!, /toward the radar is the lighter colour/);
    assert.equal(group("Velocity colours").disabled, false, "not tied to the detections");
    act(() => { colors[1].input.click(); });
    assert.equal(store.get().radarVelocityColors, "blue-orange");
  } finally {
    m.unmount();
  }
});
