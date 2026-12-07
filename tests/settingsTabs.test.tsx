/**
 * Settings' sections as tabs (SettingsTabs, SettingsPanel): five, or four
 * where there's nothing to update or download, opened on the one last used,
 * moved through with the arrows or Control+Tab from anywhere in Settings.
 */
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { UpdateService } from "../src/core/update/UpdateService";
import { resetModality } from "../src/a11y/modality";

const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const selected = () => tabs().find((t) => t.getAttribute("aria-selected") === "true")!;
const key = (el: Element, k: string, mods: KeyboardEventInit = {}) =>
  act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...mods })); });
function sectionOf(legendText: string): HTMLElement {
  const legend = [...document.querySelectorAll("legend")].find((l) => l.textContent === legendText)!;
  return legend.closest<HTMLElement>('[role="tabpanel"]')!;
}

test("the sections, each tab naming its panel, one shown, focus on the tab", () => {
  resetModality();
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    assert.equal(document.querySelector('[role="tablist"]')!.getAttribute("aria-label"), "Settings sections");
    assert.deepEqual(tabs().map((t) => t.textContent), ["General", "Sound", "What to tell me", "Scenes"], "no Updates and media in the browser");
    for (const t of tabs()) {
      const panel = document.getElementById(t.getAttribute("aria-controls")!)!;
      assert.equal(panel.getAttribute("role"), "tabpanel");
      assert.equal(panel.getAttribute("aria-labelledby"), t.id);
      assert.equal(panel.hidden, t !== selected());
    }
    assert.equal(document.activeElement, selected());
    assert.deepEqual(tabs().map((t) => t.tabIndex), [0, -1, -1, -1], "one Tab stop");
    for (const [legend, tab] of [["Accessibility", "General"], ["Display", "General"], ["Alert sounds", "Sound"], ["NOAA Weather Radio", "Sound"], ["Rain and snow on radar", "What to tell me"], ["What the radars detect", "What to tell me"], ["Hurricanes", "What to tell me"], ["Night sky", "What to tell me"], ["Scene Cycle", "Scenes"]]) {
      assert.equal(document.getElementById(sectionOf(legend).getAttribute("aria-labelledby")!)!.textContent, tab, legend);
    }
  } finally {
    m.unmount();
  }
});

test("arrows, Home and End move and show; Control+Tab and Page Down work from inside a section", async () => {
  resetModality();
  const updates = new UpdateService({
    check: async () => ({ supported: true, current: "0.18.0", kind: "setup" }),
    install: async () => ({ ok: false, reason: "" }), cancel: async () => {}, openDownloads: async () => {}, onProgress: () => () => {}
  }, { say: () => {}, found: () => {} });
  const props = { store: new SettingsStore(), onClose: () => {}, flavors: [], updates };
  const m = mount(<SettingsPanel {...props} open />);
  try {
    assert.equal(tabs().length, 5);
    key(selected(), "ArrowRight");
    assert.equal(selected().textContent, "Sound");
    assert.equal(document.activeElement, selected());
    key(selected(), "ArrowLeft");
    key(selected(), "ArrowLeft");
    assert.equal(selected().textContent, "Updates and media", "wraps");
    key(selected(), "Home");
    assert.equal(selected().textContent, "General");
    key(selected(), "End");
    assert.equal(selected().textContent, "Updates and media");
    assert.equal(sectionOf("Updates").hidden, false);

    const box = sectionOf("Updates").querySelector("input")!;
    act(() => { box.focus(); });
    key(box, "Tab", { ctrlKey: true });
    assert.equal(selected().textContent, "General");
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    assert.equal(document.activeElement, selected(), "focus goes to the section's tab");
    key(selected(), "PageUp", { ctrlKey: true });
    assert.equal(selected().textContent, "Updates and media");
    key(selected(), "Tab", { ctrlKey: true, shiftKey: true });
    assert.equal(selected().textContent, "Scenes");

    m.rerender(<SettingsPanel {...props} open={false} />);
    m.rerender(<SettingsPanel {...props} open />);
    assert.equal(selected().textContent, "Scenes", "opens where it was left");
    assert.equal(document.activeElement, selected());
  } finally {
    m.unmount();
  }
});

test("a tab is selected before focus reaches it, so NVDA says it once", () => {
  resetModality();
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  const atFocus: string[] = [];
  const onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute("role") === "tab") atFocus.push(`${t.textContent}:${t.getAttribute("aria-selected")}`);
  };
  document.addEventListener("focusin", onFocus);
  try {
    key(selected(), "ArrowRight");
    key(document.activeElement!, "Tab", { ctrlKey: true });
    key(document.activeElement!, "ArrowLeft");
    assert.deepEqual(atFocus, ["Sound:true", "What to tell me:true", "Sound:true"]);
    assert.equal(tabs().filter((t) => t.getAttribute("aria-selected") === "true").length, 1);
    assert.equal(document.activeElement, selected());
  } finally {
    document.removeEventListener("focusin", onFocus);
    m.unmount();
  }
});
