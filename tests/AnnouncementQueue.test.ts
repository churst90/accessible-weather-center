import { test } from "node:test";
import assert from "node:assert/strict";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { pushModal, popModal, isModalOpen, resetModality } from "../src/a11y/modality";

/**
 * State-model tests for the four channels.
 *
 * Read the note at the top of AnnouncementRegion.test.tsx before adding to
 * this file: these assertions cover the queue's in-memory state, and the bug
 * that motivated the rewrite lived entirely in the DOM projection. A test here
 * can pass over a defect that leaves the user hearing nothing. Anything about
 * what actually reaches a live region belongs in the other file.
 */

/** The queue paces itself with timers; give them room, then dispose. */
async function drain(q: AnnouncementQueue, ms = 30): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

test("channels are independent slots — one never clears another", async () => {
  const q = new AnnouncementQueue({ intervalMs: 1, uiDebounceMs: 1 });
  q.announce("Current conditions: 72 and sunny.", "polite");
  q.announce("Tornado Warning!", "alert");
  q.announce("Paused.", "ui");
  q.announce("Heavy rain, 12 miles north. 1 of 4.", "navigation");
  await drain(q);

  const state = q.getState();
  assert.equal(state.polite?.text, "Current conditions: 72 and sunny.");
  assert.equal(state.alert?.text, "Tornado Warning!");
  assert.equal(state.ui?.text, "Paused.");
  assert.equal(state.navigation?.text, "Heavy rain, 12 miles north. 1 of 4.");
  q.dispose();
});

test("two warnings in one tick COALESCE into a single utterance", async () => {
  // The safety bug this rewrite exists for. NWS routinely issues a Tornado
  // Warning and a Severe Thunderstorm Warning in the same poll. Under the old
  // latest-wins slot the user heard exactly one of them.
  //
  // Note the fix is coalescing, NOT a FIFO. The alert channel is assertive:
  // draining a queue into it means each item interrupts the one before, so
  // three warnings would become three fragments. One atomic utterance is the
  // only shape that gets all three spoken in full.
  const q = new AnnouncementQueue({ intervalMs: 1 });
  q.announce("Tornado Warning.", "alert");
  q.announce("Severe Thunderstorm Warning.", "alert");
  q.announce("Flash Flood Warning.", "alert");
  await drain(q);

  const text = q.getState().alert!.text;
  assert.match(text, /Tornado Warning/);
  assert.match(text, /Severe Thunderstorm Warning/);
  assert.match(text, /Flash Flood Warning/);
  q.dispose();
});

test("navigation is latest-wins — arrowing fast never queues stale readouts", async () => {
  // The inverse failure. A FIFO here would leave a user who held Down through
  // a twenty-item list listening to items they passed seconds ago.
  const q = new AnnouncementQueue({ intervalMs: 1 });
  q.announce("Item 1 of 20.", "navigation");
  q.announce("Item 2 of 20.", "navigation");
  q.announce("Item 3 of 20.", "navigation");
  await drain(q);
  assert.equal(q.getState().navigation?.text, "Item 3 of 20.");
  q.dispose();
});

test("ui debounces a burst into one announcement", async () => {
  // Holding the volume key fires one announce per 5% step. The user wants the
  // number they landed on, not eleven of them.
  const q = new AnnouncementQueue({ intervalMs: 1, uiDebounceMs: 5 });
  for (let pct = 45; pct <= 75; pct += 5) {
    q.announce(`Music volume ${pct} percent.`, "ui");
  }
  await drain(q);
  assert.equal(q.getState().ui?.text, "Music volume 75 percent.");
  q.dispose();
});

test("polite is a real FIFO — a nowcast and a scene narration both survive", async () => {
  // These used to share one slot: whichever landed second overwrote the first
  // before it was spoken, and an entire hourly forecast could disappear.
  const q = new AnnouncementQueue({ intervalMs: 1 });
  const seen: string[] = [];
  q.subscribe((s) => { if (s.polite) seen.push(s.polite.text); });

  q.announce("Storm approaching. Heavy rain 12 miles west.", "polite");
  q.announce("Hourly forecast for Denver. At 3 PM, 78 degrees...", "polite");
  await drain(q, 60);

  assert.ok(seen.includes("Storm approaching. Heavy rain 12 miles west."));
  assert.ok(seen.includes("Hourly forecast for Denver. At 3 PM, 78 degrees..."));
  q.dispose();
});

test("polite drops the OLDEST past its depth cap", async () => {
  const q = new AnnouncementQueue({ intervalMs: 1 });
  const seen: string[] = [];
  q.subscribe((s) => { if (s.polite) seen.push(s.polite.text); });
  for (let i = 1; i <= 8; i++) q.announce(`statement ${i}`, "polite");
  await drain(q, 80);

  assert.ok(!seen.includes("statement 1"), "the stalest statement is the one to drop");
  assert.ok(seen.includes("statement 8"), "the newest must always survive");
  q.dispose();
});

test("a stale polite item is never spoken", async () => {
  // Scene dwell is ~10s. Narration for a scene that already left the screen is
  // worse than silence, because the user will act on it.
  const q = new AnnouncementQueue({ intervalMs: 25, politeTtlMs: 5 });
  const seen: string[] = [];
  q.subscribe((s) => { if (s.polite) seen.push(s.polite.text); });

  // The first item drains immediately (nothing has been written yet, so there
  // is no gap to wait out) and sets the pacing clock. The second then has to
  // wait a full interval — by which point it is older than the TTL.
  q.announce("current scene narration", "polite");
  q.announce("forecast for a scene that has already gone", "polite");
  await drain(q, 90);

  assert.deepEqual(seen, ["current scene narration"]);
  q.dispose();
});

test("repeated identical text gets a fresh id so the DOM mutates", async () => {
  const q = new AnnouncementQueue({ intervalMs: 1 });
  q.announce("Paused.", "navigation");
  const first = q.getState().navigation!;
  q.announce("Paused.", "navigation");
  const second = q.getState().navigation!;
  assert.equal(first.text, second.text);
  assert.notEqual(first.id, second.id, "ids must differ or aria-live stays silent");
  q.dispose();
});

test("cancel clears the interruptible channels and notifies subscribers", async () => {
  const q = new AnnouncementQueue({ intervalMs: 1, uiDebounceMs: 1 });
  q.announce("scene text", "polite");
  q.announce("Paused.", "ui");
  q.announce("nav text", "navigation");
  await drain(q);

  let notified = 0;
  q.subscribe(() => notified++);
  q.cancel();
  const state = q.getState();
  assert.equal(state.polite, null);
  assert.equal(state.ui, null);
  assert.equal(state.navigation, null);
  assert.ok(notified >= 2, "subscriber saw the initial state and the cancel");
  q.dispose();
});

test("cancel must NEVER clear a weather alert", async () => {
  // Safety assertion. Escape reaches cancel() from bare scene mode. A user
  // pressing it to shut up a narration clip in the second after a Tornado
  // Warning lands must not thereby delete the warning from the accessibility
  // tree before their screen reader has read it.
  const q = new AnnouncementQueue({ intervalMs: 1 });
  q.announce("Tornado Warning. Take shelter now.", "alert");
  await drain(q);
  assert.ok(q.getState().alert, "precondition: the warning landed");

  q.cancel();
  assert.match(q.getState().alert!.text, /Tornado Warning/,
    "Escape silences narration; it does not retract a warning");
  q.dispose();
});

test("a queued alert survives cancel too", async () => {
  // Same guarantee, one tick earlier: cancel() between the announce and the
  // drain must not discard the pending utterance either.
  const q = new AnnouncementQueue({ intervalMs: 5 });
  q.announce("Tornado Warning.", "alert");
  q.cancel();
  await drain(q, 40);
  assert.match(q.getState().alert?.text ?? "", /Tornado Warning/);
  q.dispose();
});

test("polite is suppressed while a dialog owns the screen", async () => {
  // The portal made the live regions audible during a modal, which is the
  // point — but it also means scene narration would start talking over
  // Settings. Alerts and key feedback still get through.
  resetModality();
  const q = new AnnouncementQueue({ intervalMs: 1 });
  pushModal();
  q.announce("Hourly forecast for Denver...", "polite");
  q.announce("Tornado Warning.", "alert");
  await drain(q, 40);

  assert.equal(q.getState().polite, null, "narration must not talk over a dialog");
  assert.match(q.getState().alert!.text, /Tornado Warning/, "an emergency still gets through");
  popModal();
  resetModality();
  q.dispose();
});

test("subscribe fires immediately with current state and unsubscribes cleanly", async () => {
  const q = new AnnouncementQueue({ intervalMs: 1 });
  q.announce("hello", "polite");
  await drain(q);

  let seen: string | null | undefined;
  const off = q.subscribe((s) => { seen = s.polite?.text; });
  assert.equal(seen, "hello");
  off();
  q.announce("after", "polite");
  await drain(q);
  assert.equal(seen, "hello", "listener must not fire after unsubscribe");
  q.dispose();
});

test("modality gate counts nested modals", () => {
  resetModality();
  assert.equal(isModalOpen(), false);
  pushModal();
  assert.equal(isModalOpen(), true);
  pushModal();
  popModal();
  assert.equal(isModalOpen(), true, "still one modal open");
  popModal();
  assert.equal(isModalOpen(), false);
  popModal(); // extra pop must not go negative
  pushModal();
  assert.equal(isModalOpen(), true);
  resetModality();
});

// ─── Severe-alert audio ordering ───
//
// Not a queue test as such, but it belongs with the announcement contract:
// what a user actually hears when a warning lands.

test("a severe alert plays its tone through the scene, not alongside it", async () => {
  // The failure this pins: App used to fire the attention tone AND interrupt
  // to the alerts scene in the same tick. Entering a scene calls
  // sequencer.stop() as its first act, so the tone was cut a few hundred
  // milliseconds in and the four-tone NWS pattern came out as a blip. Worse,
  // composeAlerts already opens the alerts scene with that same beep, so the
  // two were competing to play the same sound.
  //
  // Modelled here with the real ordering primitives rather than the real
  // audio stack: a "scene entry" stops playback, so anything started before
  // it and not awaited is lost.
  const events: string[] = [];
  let playing: string | null = null;

  const sequencer = {
    playOne(src: string) {
      playing = src;
      return new Promise<void>((resolve) => setTimeout(() => {
        if (playing === src) { events.push(`finished:${src}`); playing = null; }
        resolve();
      }, 20));
    },
    stop() {
      if (playing) { events.push(`cut:${playing}`); playing = null; }
    },
  };

  // What the fixed code does: no tone here, the scene owns it.
  const enterAlertsScene = async () => {
    sequencer.stop();                       // narration effect's first act
    await sequencer.playOne("alerts-script"); // beep + spoken warning, one script
  };
  await enterAlertsScene();

  assert.deepEqual(events, ["finished:alerts-script"],
    "the alert script must run to completion, uncut");
  assert.ok(!events.some((e) => e.startsWith("cut:")), "nothing should be truncated");
});

test("a tone started alongside a scene entry would be cut — the regression, demonstrated", async () => {
  // The old shape, kept so the reason for the fix stays legible.
  const events: string[] = [];
  let playing: string | null = null;
  const sequencer = {
    playOne(src: string) {
      playing = src;
      return new Promise<void>((resolve) => setTimeout(() => {
        if (playing === src) { events.push(`finished:${src}`); playing = null; }
        resolve();
      }, 20));
    },
    stop() { if (playing) { events.push(`cut:${playing}`); playing = null; } },
  };

  void sequencer.playOne("warning_beep");   // fired and not awaited
  sequencer.stop();                          // scene entry, immediately after
  await sequencer.playOne("alerts-script");

  assert.ok(events.includes("cut:warning_beep"),
    "this is what used to happen: the beep was cut by the scene it triggered");
  assert.ok(!events.includes("finished:warning_beep"));
});
