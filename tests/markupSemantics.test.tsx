// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { LocalRadarView } from "../src/ui/scenes/LocalRadarView";
import { SceneUnavailable } from "../src/ui/scenes/SceneUnavailable";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { HelpDialog } from "../src/ui/semantic/HelpDialog";
import { KeyboardRouter } from "../src/a11y/KeyboardRouter";
import { bandCode, radarKeySentence } from "../src/core/radar/IntensityLegend";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";

/**
 * Markup that a screen reader reads differently from how it looks: names
 * that hide captions, headings said twice, sliders that read "45" with no
 * unit, groups with no name.
 */

const PLACE = { id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true };
const RV = { getManifest: async () => ({ radar: { past: [] } }) } as unknown as RainViewerClient;

test("the radar table is named by its caption, and the map has a text key beside it", () => {
  const q = new AnnouncementQueue({ speak() {}, cancel() {} } as never);
  const view = mount(
    <AnnouncerContext.Provider value={q}>
      <LocalRadarView data={{ place: PLACE, capturedAt: null, storms: [], summary: "All clear.", error: null } as never} rainviewer={RV} />
    </AnnouncerContext.Provider>
  );
  try {
    const table = view.container.querySelector("table");
    if (table) {
      assert.equal(table.getAttribute("aria-label"), null, "an aria-label would replace the caption");
      assert.match(table.querySelector("caption")!.textContent!, /Testville/);
    }
    const key = [...view.container.querySelectorAll("p.sr-only")].find((p) => /Storm markers/.test(p.textContent!));
    assert.ok(key, "the map's key is in text");
    assert.equal(key!.closest('[aria-hidden="true"]'), null, "and not inside the hidden map");
    assert.match(key!.textContent!, /OpenStreetMap/);
  } finally {
    view.unmount();
  }
});

test("an unavailable scene does not repeat the frame's heading", () => {
  const view = mount(<SceneUnavailable title="Local Radar" reason="Offline." />);
  try {
    assert.equal(view.container.querySelector("h1, h2, h3"), null);
    assert.match(view.container.textContent!, /Local Radar/);
  } finally {
    view.unmount();
  }
});

test("every Settings slider says its unit, and the scene toggles are named groups", () => {
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    const sliders = [...document.querySelectorAll('input[type="range"]')];
    assert.ok(sliders.length >= 3);
    for (const s of sliders) {
      assert.match(s.getAttribute("aria-valuetext") ?? "", /\d+ (percent|seconds?)$/, s.outerHTML);
    }
    const legends = [...document.querySelectorAll("fieldset > legend")].map((l) => l.textContent);
    assert.ok(legends.includes("Core Loop"), legends.join(", "));
  } finally {
    m.unmount();
  }
});

test("each intensity has letters, and the key sentence names them all", () => {
  const bands = ["trace", "light", "moderate", "heavy", "very-heavy", "extreme"];
  const codes = bands.map(bandCode);
  assert.deepEqual(codes, ["VL", "L", "M", "H", "VH", "X"]);
  assert.equal(new Set(codes).size, codes.length);
  const s = radarKeySentence();
  for (const c of codes) assert.match(s, new RegExp(`\\b${c} `));
});

test("Settings has a single-key shortcuts switch, described, and it updates the store", () => {
  const store = new SettingsStore();
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} />);
  try {
    const box = [...document.querySelectorAll('input[type="checkbox"]')]
      .find((b) => /Single-key shortcuts/.test(b.closest("label")?.textContent ?? "")) as HTMLInputElement;
    assert.ok(box, "the checkbox is labelled");
    assert.equal(box.checked, true, "on by default");
    assert.match(document.getElementById(box.getAttribute("aria-describedby")!)!.textContent!, /Ctrl\+comma opens settings/);
    act(() => box.click());
    assert.equal(store.get().singleKeyShortcuts, false);
  } finally {
    m.unmount();
  }
});

test("Escape in a dialog silences speech, then closes it", () => {
  const calls: string[] = [];
  const router = new KeyboardRouter();
  router.register({ id: "s", keys: "ctrl+,", group: "Settings", description: "Open settings panel", handler: () => {} });
  router.register({ id: "p", keys: "ctrl+ ", group: "Scenes", description: "Pause or resume the loop", handler: () => {} });
  const m = mount(
    <HelpDialog router={router} open onClose={() => calls.push("close")} onEscape={() => calls.push("silence")} />
  );
  try {
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    assert.deepEqual(calls, ["silence", "close"]);
    assert.match(document.body.textContent!, /Ctrl \+ Comma/, "the help list names the key a screen reader would skip");
    assert.match(document.body.textContent!, /Ctrl \+ Space/, "Space is named, not printed as a blank");
  } finally {
    m.unmount();
  }
});
