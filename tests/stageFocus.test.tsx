/**
 * The stage's accessibility structure, and the policy for when it takes focus.
 *
 * Background, because the bug was invisible and the fix looks like nothing:
 * `role="application"` was on <main>, and the README claimed NVDA entered
 * focus mode automatically. It does not. NVDA switches only when DOM focus is
 * INSIDE the application element, and outside the dialogs and the ZIP input
 * there was not one focusable element in src/ — no tabIndex, no <button>, and
 * nothing ever called .focus(). Focus sat on <body> for the whole session, so
 * `n` ran NVDA's skip-block, the digits ran heading quick-nav, and the arrows
 * drove the virtual cursor instead of the app's own handlers.
 *
 * What this file cannot prove: that NVDA actually enters focus mode. Nothing
 * in happy-dom models a screen reader. That needs a manual pass on a real
 * build — press `n` and check Map Nav opens rather than skip-block, press `3`
 * and check alerts are read rather than a heading jump.
 *
 * Harness note: happy-dom's focus() does NOT check whether an element is
 * focusable — any connected, non-inert element will take focus regardless of
 * tabindex. So `activeElement === stage` is never evidence that tabIndex was
 * applied; the attribute is asserted separately.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertFocused, mount, React } from "./dom";
import { WeatherscanFrame } from "../src/ui/weatherscan/WeatherscanFrame";
import { focusStage, refocusStage, stageHasFocus, stageIsOnlyTabStop } from "../src/a11y/stageFocus";
import { pushModal, popModal, resetModality } from "../src/a11y/modality";

function frame(sceneTitle = "Current Conditions") {
  return mount(
    <WeatherscanFrame sceneTitle={sceneTitle} alertCount={0}>
      <div data-testid="scene-content">the scene</div>
    </WeatherscanFrame>
  );
}

function stageOf(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[role="application"]');
  assert.ok(el, "the application wrapper must exist");
  return el!;
}

test("<main> keeps its landmark role", () => {
  // An explicit role overrides the implicit one, so role="application" on
  // <main> deleted the only `main` landmark in the document — NVDA's D
  // cycling and main quick-nav had nowhere to land.
  const view = frame();
  const main = view.container.querySelector("main");
  assert.ok(main, "there must be a <main>");
  assert.equal(main!.getAttribute("role"), null, "<main> must not carry an explicit role");
  assert.equal(main!.getAttribute("aria-label"), null,
    "one main per page needs no name; naming it is how the 20-word sentence got there");
  view.unmount();
});

test("exactly one application region, inside main, and focusable", () => {
  const view = frame();
  const apps = view.container.querySelectorAll('[role="application"]');
  assert.equal(apps.length, 1);

  const stage = stageOf(view.container);
  assert.equal(stage.closest("main"), view.container.querySelector("main"));
  assert.equal(stage.getAttribute("tabindex"), "0",
    "role=application does nothing until something can put focus inside it, and NVDA's browse cursor never will: Tab is the way in");
  assert.ok(stage.querySelector('[data-testid="scene-content"]'),
    "the scene has to be inside the application region, or focus mode covers nothing");
  view.unmount();
});

test("the scene heading stays outside the application region", () => {
  // The heading names the landmark, not the widget. Inside, a browse-mode
  // user reads it as part of an application region rather than as the
  // structure they navigate by.
  const view = frame();
  const main = view.container.querySelector("main")!;
  const stage = stageOf(view.container);

  assert.ok(main.querySelector(":scope > h2.ws-scene-title"),
    "the h2 must be a direct child of <main>");
  assert.equal(stage.querySelector("h2.ws-scene-title"), null,
    "and must not be inside the application wrapper");
  view.unmount();
});

test("the stage's accessible name is a constant that never names the scene", () => {
  // The scene name is already spoken by the h2 and by the scene's region,
  // which the h2 names. This used to be a third copy with twenty words of
  // instructions bolted on, re-read on every focus.
  const a = frame("Current Conditions");
  const nameA = stageOf(a.container).getAttribute("aria-label");
  a.unmount();

  const b = frame("Hourly Forecast");
  const nameB = stageOf(b.container).getAttribute("aria-label");
  b.unmount();

  assert.ok(nameA && nameA.length > 0, "role=application with no name announces as bare 'application'");
  assert.equal(nameA, nameB, "the name must not change between scenes");
  assert.ok(!nameA!.includes("Current Conditions"));
  assert.ok(!nameB!.includes("Hourly Forecast"));
  assert.ok(nameA!.split(/\s+/).length <= 4, "spoken on every focus — keep it short");
});

test("focusStage puts focus on the application region", () => {
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);
  focusStage(stage);
  assertFocused(stage);
  view.unmount();
});

test("an auto-advance must NOT steal focus", async () => {
  // The highest-value assertion in this file. The rotation advances every
  // 8-18 seconds on its own; the frame is reconciled, never remounted, so
  // focus placed on the stage survives an advance unaided. Re-focusing on
  // every scene token would buy nothing and cost a spoken focus event every
  // 8-18 seconds on top of the narration the same commit already emits.
  //
  // This pins the decision so it cannot be "simplified" back into an
  // unconditional focus.
  resetModality();
  const view = frame("Current Conditions");
  const stage = stageOf(view.container);

  const probe = document.createElement("button");
  document.body.appendChild(probe);
  probe.focus();
  assertFocused(probe, "precondition");

  // What the scene-token effect does on an auto-advance.
  view.rerender(
    <WeatherscanFrame sceneTitle="Hourly Forecast" alertCount={0}>
      <div data-testid="scene-content">the next scene</div>
    </WeatherscanFrame>
  );
  focusStage(stage, { onlyIfLost: true });

  assertFocused(probe,
    "focus was somewhere valid; the advance must leave it alone");
  probe.remove();
  view.unmount();
});

test("a scene change DOES recover focus that was actually lost", () => {
  // The case the recovery exists for: the user was inside scene content that
  // the advance unmounted, so focus fell to <body> and NVDA silently dropped
  // back into browse mode.
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);

  const orphan = document.createElement("button");
  document.body.appendChild(orphan);
  orphan.focus();
  orphan.remove();                       // what an unmount does to focus

  focusStage(stage, { onlyIfLost: true });
  assertFocused(stage);
  view.unmount();
});

test("focusStage never steals a caret out of an input", () => {
  // scheduler.interrupt() bumps the scene token from the alert watcher
  // regardless of view mode, so without this guard a severe-weather alert
  // would yank the user out of the ZIP field mid-entry.
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);

  const input = document.createElement("input");
  document.body.appendChild(input);
  input.focus();

  focusStage(stage);                     // even unconditionally
  assertFocused(input);
  input.remove();
  view.unmount();
});

test("focusStage does nothing while a dialog owns the keyboard", () => {
  // The rotation keeps running behind Settings and Help, so this guard is
  // load-bearing and is checked explicitly rather than trusting `inert`.
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);

  const probe = document.createElement("button");
  document.body.appendChild(probe);
  probe.focus();

  pushModal();
  focusStage(stage);
  assertFocused(probe, "a modal owns focus; leave it alone");
  popModal();

  focusStage(stage);
  assertFocused(stage, "and works again once the dialog closes");
  probe.remove();
  resetModality();
  view.unmount();
});

test("the scene keys change scene only while the stage holds focus", () => {
  // The router cancels the browser default the moment a registered spec
  // matches. Claiming a key unconditionally is what once trapped focus on the
  // Add button in Favorites, when the scene key was Tab. Page Down has to keep
  // scrolling a dialog, and Ctrl+arrows keep moving by word in a field.
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);

  const button = document.createElement("button");
  document.body.appendChild(button);

  focusStage(stage);
  assert.equal(stageHasFocus(stage), true, "on the stage, the scene keys change scene");

  button.focus();
  assert.equal(stageHasFocus(stage), false, "anywhere else they keep their own meaning");

  button.remove();
  view.unmount();
});

test("the stage says only its name on focus: NVDA read its keys out each time", () => {
  const view = frame();
  try {
    const stage = stageOf(view.container);
    assert.equal(stage.getAttribute("aria-keyshortcuts"), null);
    assert.equal(stage.getAttribute("aria-label"), "Weather display");
    assert.equal(stage.getAttribute("aria-describedby"), null);
  } finally {
    // A frame left mounted keeps its clock ticking, and the run never ends.
    view.unmount();
  }
});

test("the stage is the only tab stop in the scene loop, until something else can take focus", () => {
  // In the desktop app Tab is held on the stage only when there is nowhere
  // else for it to go, or focus would land on <body>.
  const view = frame();
  const stage = stageOf(view.container);
  assert.equal(stageIsOnlyTabStop(stage), true, "the frame, tickers and L-bar add no tab stops");

  const button = document.createElement("button");
  document.body.appendChild(button);
  assert.equal(stageIsOnlyTabStop(stage), false, "a real control must be reachable with Tab");

  const inert = document.createElement("div");
  inert.setAttribute("inert", "");
  document.body.appendChild(inert);
  inert.appendChild(button);
  assert.equal(stageIsOnlyTabStop(stage), true, "an inert control is not reachable");

  inert.remove();
  view.unmount();
});

test("refocusStage fires a fresh focus even when the stage already has it", () => {
  // A screen reader that missed the first focus stays in browse mode, with
  // the arrows its own. Tab on the stage refocuses it so it hears one now.
  resetModality();
  const view = frame();
  const stage = stageOf(view.container);
  focusStage(stage);
  let heard = 0;
  stage.addEventListener("focus", () => { heard++; });
  refocusStage(stage);
  assert.equal(heard, 1);
  assertFocused(stage);
  pushModal();
  refocusStage(stage);
  assert.equal(heard, 1, "not from behind a dialog");
  popModal();
  view.unmount();
});
