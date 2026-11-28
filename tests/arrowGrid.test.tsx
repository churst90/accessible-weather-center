import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { useArrowGrid } from "../src/a11y/useArrowGrid";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";

const said: string[] = [];
const announcer = { announce: async (t: string) => { said.push(t); } } as unknown as AnnouncementQueue;

// Two rows of three.
function Grid() {
  const { index } = useArrowGrid(["a", "b", "c", "d", "e", "f"], 3, (x) => x, announcer);
  return <output>{index}</output>;
}

function press(key: string, mods: KeyboardEventInit = {}) {
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key, ...mods })); });
}

test("the scene keys are not grid moves: Page Down / Page Up and Ctrl+arrows leave the cursor alone", () => {
  // They change scene, and both listeners hear a key pressed on the stage.
  // Moving a row as well would read a cell from the scene that is leaving.
  const m = mount(<Grid />);
  const at = () => Number(m.container.querySelector("output")!.textContent);
  try {
    press("ArrowRight");
    assert.equal(at(), 0);
    press("PageDown");
    press("ArrowRight", { ctrlKey: true });
    press("ArrowLeft", { ctrlKey: true });
    press("ArrowRight", { ctrlKey: true, shiftKey: true });
    assert.equal(at(), 0);
    press("ArrowDown");
    assert.equal(at(), 3, "a plain arrow still moves a row");
  } finally {
    m.unmount();
  }
});

test("Shift+Up / Shift+Down scroll the stage and are not moves, in a grid or a list", async () => {
  const { useArrowList } = await import("../src/a11y/useArrowList");
  function List() {
    const { index } = useArrowList(["a", "b", "c"], (x) => x, announcer);
    return <output id="list">{index}</output>;
  }
  const g = mount(<Grid />);
  const l = mount(<List />);
  const at = (m: typeof g) => Number(m.container.querySelector("output")!.textContent);
  try {
    press("ArrowDown");
    assert.equal(at(g), 0);
    assert.equal(at(l), 0);
    press("ArrowDown", { shiftKey: true });
    press("ArrowUp", { shiftKey: true });
    assert.equal(at(g), 0);
    assert.equal(at(l), 0);
  } finally {
    g.unmount();
    l.unmount();
  }
});
