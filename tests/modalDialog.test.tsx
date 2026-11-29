import { test } from "node:test";
import assert from "node:assert/strict";
import { assertFocused, mount, pressKey, React } from "./dom";
import { ModalDialog } from "../src/ui/semantic/ModalDialog";
import { resetModality } from "../src/a11y/modality";

function dialog(onClose: () => void) {
  return (
    <ModalDialog open onClose={onClose} labelledBy="t">
      <h2 id="t">Settings</h2>
      <input aria-label="first" />
      <input aria-label="call sign" />
    </ModalDialog>
  );
}

test("a re-render with a new onClose leaves focus where the user put it", () => {
  resetModality();
  const m = mount(dialog(() => {}));
  try {
    const callSign = document.querySelector<HTMLInputElement>('[aria-label="call sign"]')!;
    callSign.focus();
    // App passes a fresh arrow on every scene advance.
    m.rerender(dialog(() => {}));
    m.rerender(dialog(() => {}));
    assertFocused(callSign);
  } finally {
    m.unmount();
  }
});

test("Escape calls the latest onClose, not the one from opening", () => {
  resetModality();
  const calls: string[] = [];
  const m = mount(dialog(() => calls.push("first")));
  try {
    m.rerender(dialog(() => calls.push("latest")));
    pressKey("Escape");
    assert.deepEqual(calls, ["latest"]);
  } finally {
    m.unmount();
  }
});

test("focus is in the dialog before the app behind it goes inert", () => {
  // Made inert while it holds focus, the stage drops focus to <body> first,
  // and NVDA hears two focus changes: Settings and its first control were
  // read twice over.
  resetModality();
  const root = document.createElement("div");
  root.id = "root";
  const stage = document.createElement("div");
  stage.tabIndex = 0;
  root.append(stage);
  document.body.append(root);
  stage.focus();
  let focusedWhenInert: Element | null = null;
  const set = root.setAttribute.bind(root);
  root.setAttribute = (name: string, value: string) => {
    if (name === "inert") focusedWhenInert = document.activeElement;
    set(name, value);
  };
  const m = mount(dialog(() => {}));
  try {
    assert.equal(focusedWhenInert, document.querySelector('[aria-label="first"]'));
    assert.ok(root.hasAttribute("inert"));
  } finally {
    m.unmount();
    root.remove();
  }
});
