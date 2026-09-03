/**
 * The DOM projection of the announcer — where announcements actually die.
 *
 * This file exists because tests/AnnouncementQueue.test.ts passed cleanly over
 * a bug that silenced weather warnings. It asserts the queue's in-memory state,
 * and the state model was never wrong: `announce()` faithfully recorded every
 * call. What broke was the projection. Each channel was one latest-wins slot,
 * React 18 batches synchronous writes into a single commit, and the alert loop
 * announced every fresh NWS product in one tick — so three warnings became one
 * DOM mutation and the user heard whichever came last in NWS response order.
 *
 * Two rules for anything added here:
 *
 *   1. Mount AnnouncementRegion. A test that only touches the queue cannot see
 *      this class of defect.
 *   2. Assert on the SEQUENCE of mutations, never on final DOM state. Final
 *      state is exactly what a latest-wins bug leaves looking healthy — the
 *      last announcement is sitting right there, correct and alone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, act } from "./dom";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { AnnouncementRegion } from "../src/ui/semantic/AnnouncementRegion";
import { pushModal, popModal, resetModality } from "../src/a11y/modality";

function region(testId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  assert.ok(el, `live region ${testId} must exist`);
  return el!;
}

/**
 * Record every text the region ever holds, in order.
 *
 * This is the whole point of the file: "what did the user get a chance to
 * hear", not "what is on screen now".
 */
function recorder(testId: string): { log: string[]; stop(): void } {
  const el = region(testId);
  const log: string[] = [];
  const obs = new MutationObserver(() => {
    log.push((el.textContent ?? "").trim());
  });
  obs.observe(el, { subtree: true, childList: true, characterData: true });
  return { log, stop: () => obs.disconnect() };
}

/**
 * Let the queue's pacing timers run, then flush what they scheduled.
 *
 * Deliberately NOT `await act(async () => ...)`. That form leaves React's act
 * queue holding a handle, and this runner has no --test-force-exit (on
 * purpose — see scripts/run-tests.mjs), so the whole file hangs at exit rather
 * than failing. A plain awaited sleep plus a synchronous act() flush gives the
 * same result and terminates.
 */
async function drain(ms = 60): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
  act(() => {});
}

function setup(opts = {}) {
  const q = new AnnouncementQueue({ intervalMs: 2, uiDebounceMs: 2, ...opts });
  const view = mount(<AnnouncementRegion queue={q} />);
  return {
    q,
    teardown() { view.unmount(); q.dispose(); },
  };
}

test("all four regions exist and are empty before anything is announced", () => {
  const { teardown } = setup();
  // Content already present in an alert region at load is NOT announced, so
  // empty-at-load is what makes the first announcement work at all.
  for (const id of ["awc-live-alert", "awc-live-ui", "awc-live-navigation", "awc-live-polite"]) {
    assert.equal(region(id).textContent, "", `${id} must start empty`);
  }
  teardown();
});

test("the attribute contract each channel depends on", () => {
  const { teardown } = setup();

  const alert = region("awc-live-alert");
  assert.equal(alert.getAttribute("role"), "alert");
  assert.equal(alert.getAttribute("aria-live"), "assertive");
  assert.equal(alert.getAttribute("aria-atomic"), "true");

  // role="alert" is the earcon. JAWS prefixes "Alert", NVDA gives it
  // precedence — and that is worth something only because NOTHING but an NWS
  // product can fire it. Chrome carrying the alert prefix is what trained
  // users to ignore the prefix, thirty times an hour on volume changes.
  for (const id of ["awc-live-ui", "awc-live-navigation"]) {
    assert.equal(region(id).getAttribute("aria-live"), "assertive");
    assert.equal(region(id).getAttribute("role"), null, `${id} must not be role=alert`);
  }

  assert.equal(region("awc-live-polite").getAttribute("role"), "status");
  assert.equal(region("awc-live-polite").getAttribute("aria-live"), "polite");

  // aria-relevant "all" would add `removals`, and every write removes the
  // previous child.
  for (const id of ["awc-live-alert", "awc-live-ui", "awc-live-navigation", "awc-live-polite"]) {
    assert.notEqual(region(id).getAttribute("aria-relevant"), "all");
  }
  teardown();
});

test("THE REGRESSION: three warnings in one tick all reach the DOM", async () => {
  // A rendering probe on the old implementation confirmed three alerts written
  // in one tick left only the third in the DOM. The OS toasts still fired for
  // all three, so a sighted person saw three and a screen-reader user heard
  // one. This is the test the whole rewrite exists for.
  const { q, teardown } = setup();
  const rec = recorder("awc-live-alert");

  q.announce("Tornado Warning.", "alert");
  q.announce("Severe Thunderstorm Warning.", "alert");
  q.announce("Flash Flood Warning.", "alert");
  await drain();

  const everything = rec.log.join(" | ");
  assert.match(everything, /Tornado Warning/);
  assert.match(everything, /Severe Thunderstorm Warning/);
  assert.match(everything, /Flash Flood Warning/);

  // And specifically: ONE utterance, not three. The channel is assertive, so
  // three separate writes would mean each interrupts the last and the user
  // hears the first two words of each.
  assert.equal(rec.log.length, 1,
    "the batch must coalesce — separate assertive writes cut each other off");
  rec.stop();
  teardown();
});

test("a burst of volume nudges produces exactly one announcement", async () => {
  // The inverse failure, and the reason the FIFO is not applied to every
  // channel. Holding the volume key fires one announce per 5% step.
  const { q, teardown } = setup();
  const rec = recorder("awc-live-ui");

  for (let pct = 50; pct <= 80; pct += 5) q.announce(`Music volume ${pct} percent.`, "ui");
  await drain();

  assert.equal(rec.log.length, 1, "seven key repeats must not become seven utterances");
  assert.match(rec.log[0], /80 percent/, "and the one that lands is the one they stopped on");
  rec.stop();
  teardown();
});

test("arrowing fast answers the key you are on, not the ones you passed", async () => {
  const { q, teardown } = setup();
  const rec = recorder("awc-live-navigation");

  q.announce("Item 1 of 20.", "navigation");
  q.announce("Item 2 of 20.", "navigation");
  q.announce("Item 3 of 20.", "navigation");
  await drain();

  assert.equal(rec.log.length, 1);
  assert.match(rec.log[0], /Item 3 of 20/);
  rec.stop();
  teardown();
});

test("a storm nowcast and a scene narration both get spoken", async () => {
  // These shared one latest-wins slot: whichever landed second overwrote the
  // first before it was spoken, and an entire hourly forecast could vanish.
  const { q, teardown } = setup();
  const rec = recorder("awc-live-polite");

  q.announce("Storm approaching. Heavy rain 12 miles west.", "polite");
  q.announce("Hourly forecast for Denver. At 3 PM, 78 degrees.", "polite");
  await drain(120);

  const everything = rec.log.join(" | ");
  assert.match(everything, /Storm approaching/);
  assert.match(everything, /Hourly forecast for Denver/);
  rec.stop();
  teardown();
});

test("byte-identical repeats still mutate the DOM", async () => {
  // aria-live only fires on mutation, so announcing the same string twice used
  // to say nothing the second time. The old fix suffixed a zero-width space on
  // alternating ids — which failed whenever two same-channel announcements
  // landed on the same parity, because one id counter was shared across every
  // channel. Interleaving another channel between them is what reproduced it.
  const { q, teardown } = setup();
  const rec = recorder("awc-live-navigation");

  q.announce("Humidity 64 percent. 2 of 5.", "navigation");
  await drain(10);
  q.announce("something on another channel entirely", "polite");
  await drain(10);
  q.announce("Humidity 64 percent. 2 of 5.", "navigation");
  await drain(10);

  assert.equal(rec.log.length, 2, "the second identical readout must announce too");
  rec.stop();
  teardown();
});

test("no zero-width space ever reaches the text", async () => {
  // The old repeat-breaker leaked U+200B into textContent, which means it
  // reached braille displays as a stray cell.
  const { q, teardown } = setup();
  q.announce("Paused.", "ui");
  await drain();
  assert.equal(region("awc-live-ui").textContent, "Paused.");
  assert.ok(!region("awc-live-ui").textContent!.includes("​"));
  teardown();
});

test("cancel produces an empty the DOM can actually observe", async () => {
  // `cancel(); announce(...)` used to land both mutations in one React batch,
  // so the intermediate empty never reached the DOM and the clear was inert.
  const { q, teardown } = setup();
  const rec = recorder("awc-live-polite");

  q.announce("a long scene narration the user wants to stop", "polite");
  await drain();
  q.cancel();
  await drain();
  q.announce("the replacement", "polite");
  await drain();

  const emptyAt = rec.log.indexOf("");
  assert.ok(emptyAt > 0, "the clear must be an observable DOM state, not a batched no-op");
  assert.ok(rec.log.slice(emptyAt).some((t) => t.includes("the replacement")));
  rec.stop();
  teardown();
});

test("SAFETY: cancel does not retract a weather alert", async () => {
  // Escape reaches cancel() from bare scene mode. A user pressing it to shut
  // up a narration clip in the second after a Tornado Warning lands must not
  // thereby delete the warning from the accessibility tree.
  const { q, teardown } = setup();
  q.announce("Tornado Warning. Take shelter now.", "alert");
  await drain();
  assert.match(region("awc-live-alert").textContent!, /Tornado Warning/);

  q.cancel();
  await drain();
  assert.match(region("awc-live-alert").textContent!, /Tornado Warning/,
    "Escape silences narration; it must never silence a warning");
  teardown();
});

test("the regions live outside #root, so `inert` cannot silence them", async () => {
  // ModalDialog marks #root inert while a dialog is open, and an inert subtree
  // is removed from the accessibility tree — so every channel went dark for
  // the lifetime of any dialog. That included severe-weather alerts, because
  // the rotation and AlertWatcher keep running behind it, and it included the
  // whole first-run flow, whose only feedback channel is this component: on a
  // fresh install "enter your five digit ZIP code" was never spoken.
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  const { teardown } = setup();

  for (const id of ["awc-live-alert", "awc-live-ui", "awc-live-navigation", "awc-live-polite"]) {
    const el = region(id);
    assert.ok(!root.contains(el), `${id} must not be inside #root`);
    assert.equal(el.closest("[inert]"), null);
    // Blink implements aria-modal by pruning the accessibility tree outside
    // the dialog, which would prune these regions in their new home too.
    // ModalDialog therefore drops aria-modal and relies on inert alone; this
    // pins that decision.
    assert.equal(el.closest("[aria-modal='true']"), null);
  }
  teardown();
  root.remove();
});

test("scene narration is held back while a dialog owns the screen", async () => {
  // The flip side of making the regions audible during a modal.
  resetModality();
  const { q, teardown } = setup();
  const politeRec = recorder("awc-live-polite");
  const alertRec = recorder("awc-live-alert");

  pushModal();
  q.announce("Hourly forecast for Denver. At 3 PM, 78 degrees.", "polite");
  q.announce("Tornado Warning.", "alert");
  await drain(80);

  assert.deepEqual(politeRec.log, [], "narration must not talk over a dialog");
  assert.ok(alertRec.log.join(" ").includes("Tornado Warning"),
    "an emergency still has to get through a dialog");

  popModal();
  resetModality();
  politeRec.stop();
  alertRec.stop();
  teardown();
});
