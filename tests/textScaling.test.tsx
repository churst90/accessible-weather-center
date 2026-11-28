// Import the DOM shim before anything that touches React or `document`.
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WeatherscanFrame } from "../src/ui/weatherscan/WeatherscanFrame";

/**
 * Text scaling (WCAG 1.4.4, 1.4.10). The frame is one screen tall, like the
 * set it copies, so at 175 or 200% zoom the bottom of every scene was cut
 * off with no way to reach it. The stage now scrolls, the item the arrows
 * are on is scrolled to, and text sized in vh has a floor zoom can enlarge.
 */

const CSS = readFileSync(join(process.cwd(), "src/ui/weatherscan/weatherscan.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

function body(selector: string): string {
  const at = CSS.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `${selector} has a rule`);
  return CSS.slice(at, CSS.indexOf("}", at));
}

test("the stage scrolls what no longer fits, rather than the frame hiding it", () => {
  assert.match(body(".ws-stage"), /overflow-y:\s*auto/);
  assert.match(body(".ws-stage"), /min-height:\s*0/, "a flex child won't shrink below its content without it");
});

test("no font size is in vh alone: each has a floor in rem that zoom enlarges", () => {
  const bare = [...CSS.matchAll(/font-size:\s*([^;]*vh[^;]*);/g)].map((m) => m[1]).filter((v) => !/^max\(.*rem\)$/.test(v.trim()));
  assert.deepEqual(bare, []);
});

test("the corner bug sits beside the title, not over the last column", () => {
  assert.match(body(".ws-bug"), /top:/);
  assert.doesNotMatch(body(".ws-bug"), /bottom:/);
});

test("the item the arrows move to is scrolled into view", async () => {
  const seen: Element[] = [];
  const real = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) { seen.push(this); };
  const m = mount(
    <WeatherscanFrame sceneTitle="Hourly Forecast" alertCount={0}>
      <div role="list"><div role="listitem" id="a">1</div><div role="listitem" id="b">2</div></div>
    </WeatherscanFrame>
  );
  try {
    m.container.querySelector("#b")!.setAttribute("aria-current", "true");
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(seen.map((e) => e.id), ["b"]);
    m.container.querySelector("#b")!.removeAttribute("aria-current");
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(seen.map((e) => e.id), ["b"], "losing the mark scrolls nothing");
  } finally {
    Element.prototype.scrollIntoView = real;
    m.unmount();
  }
});

test("the desktop zoom keys step as a browser's do, and a stored factor is checked", async () => {
  const { stepZoom, zoomKey, parseZoom } = await import("../electron/zoom");
  assert.equal(stepZoom(1, "in"), 1.1);
  assert.equal(stepZoom(1.75, "in"), 2);
  assert.equal(stepZoom(3, "in"), 3, "stops at the top");
  assert.equal(stepZoom(1, "out"), 0.9);
  assert.equal(stepZoom(0.5, "out"), 0.5);
  assert.equal(stepZoom(2, "reset"), 1);
  const k = (key: string, mods: Partial<{ control: boolean; meta: boolean; alt: boolean }> = { control: true }) =>
    zoomKey({ key, control: false, meta: false, alt: false, ...mods }, false);
  assert.equal(k("="), "in");
  assert.equal(k("+"), "in", "Ctrl+Shift+= and the number pad's plus");
  assert.equal(k("-"), "out");
  assert.equal(k("0"), "reset");
  assert.equal(k("=", {}), null, "not without Ctrl");
  assert.equal(k("0", { control: true, alt: true }), null);
  assert.equal(zoomKey({ key: "=", control: false, meta: true, alt: false }, true), "in", "Cmd on a Mac");
  assert.equal(parseZoom("1.5"), 1.5);
  assert.equal(parseZoom("7"), 1);
  assert.equal(parseZoom(null), 1);
});

test("Shift+Down scrolls the stage by most of a screen; a plain Down is left to the scene", () => {
  const m = mount(<WeatherscanFrame sceneTitle="Local Forecast" alertCount={0}><p>long</p></WeatherscanFrame>);
  const main = m.container.querySelector("main")!;
  Object.defineProperty(main, "scrollHeight", { value: 900, configurable: true });
  Object.defineProperty(main, "clientHeight", { value: 300, configurable: true });
  const by: number[] = [];
  main.scrollBy = ((o: ScrollToOptions) => { by.push(o.top!); }) as typeof main.scrollBy;
  const press = (key: string, shiftKey: boolean) => {
    const e = new KeyboardEvent("keydown", { key, shiftKey, cancelable: true });
    act(() => { window.dispatchEvent(e); });
    return e.defaultPrevented;
  };
  try {
    assert.equal(press("ArrowDown", true), true);
    assert.equal(press("ArrowUp", true), true);
    assert.deepEqual(by, [240, -240]);
    assert.equal(press("ArrowDown", false), false, "the frame doesn't take a plain arrow");
    assert.deepEqual(by, [240, -240]);
  } finally {
    m.unmount();
  }
});

test("a very short window lets the whole page scroll, chrome and all", () => {
  const at = CSS.indexOf("@media (max-height: 480px)");
  assert.ok(at >= 0);
  const block = CSS.slice(at, CSS.indexOf("}\n}", at));
  assert.match(block, /\.ws-frame \{[^}]*height: auto/);
  assert.match(block, /\.ws-stage \{[^}]*overflow: visible/);
});
