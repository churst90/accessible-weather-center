import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { AnnouncementQueue, type AnnouncementChannel, type AnnouncementQueueOptions } from "../src/a11y/AnnouncementQueue";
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

test("a stale polite item is never spoken", (t) => {
  // Scene dwell is ~10s. Narration for a scene that already left the screen is
  // worse than silence, because the user will act on it.
  //
  // On the mock clock: on real time a busy CI runner can take longer than the
  // 5 ms TTL to fire the first item's zero-delay drain, and both expire.
  const { q, log, tick } = clocked(t, { intervalMs: 25, politeTtlMs: 5 });

  // The first item drains immediately (nothing has been written yet, so there
  // is no gap to wait out) and sets the pacing clock. The second then has to
  // wait a full interval — by which point it is older than the TTL.
  q.announce("current scene narration", "polite");
  q.announce("forecast for a scene that has already gone", "polite");
  tick(90);

  assert.deepEqual(log, ["0 polite: current scene narration"]);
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
  // milliseconds in and the four-tone NWS pattern came out as a blip.
  //
  // Now the sound is not the sequencer's at all: AlertTones plays it on its
  // own bus, and App awaits it before it changes scene. The scene's script
  // has no beep, only the narrator's announcement.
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

  // What the code does: the sound first, then the scene.
  const playCue = () => new Promise<void>((resolve) => setTimeout(() => {
    events.push("finished:alert-sound");
    resolve();
  }, 20));
  const enterAlertsScene = async () => {
    sequencer.stop();                       // narration effect's first act
    await sequencer.playOne("alerts-script"); // the spoken warning
  };
  await playCue();
  await enterAlertsScene();

  assert.deepEqual(events, ["finished:alert-sound", "finished:alerts-script"],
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

// ─── Exact pacing, on a mock clock ───
//
// The tests above wait real milliseconds, so they can tell "spoken" from
// "not spoken" but not WHEN. Pacing is the whole reason two warnings are not
// one Blink mutation, so these pin it on a mock clock: every write is logged
// with the time it happened.

/** A queue on a mock clock that logs each write as "ms channel: text". */
function clocked(t: TestContext, opts: AnnouncementQueueOptions) {
  // Far from zero: the queue's "last write" clocks start at 0, so a clock
  // near zero would make the very first item wait.
  const T0 = 1_000_000;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: T0 });
  const q = new AnnouncementQueue(opts);
  const log: string[] = [];
  const lastId: Record<string, number> = {};
  q.subscribe((s) => {
    for (const ch of ["alert", "ui", "navigation", "polite"] as AnnouncementChannel[]) {
      const a = s[ch];
      if (a && a.id !== lastId[ch]) {
        lastId[ch] = a.id;
        log.push(`${Date.now() - T0} ${ch}: ${a.text}`);
      }
    }
  });
  // One millisecond at a time. A single long tick moves the clock to its end
  // before running anything, and skips timers set during it, so it would
  // misreport both when a write happened and whether a chained one did.
  const tick = (ms: number) => {
    t.mock.timers.tick(0);
    for (let i = 0; i < ms; i++) t.mock.timers.tick(1);
  };
  return { q, log, tick };
}

test("a second warning waits a full interval after the first", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 250 });
  q.announce("Tornado Warning.", "alert");
  tick(0);
  tick(10);
  q.announce("Flash Flood Warning.", "alert");
  tick(239);
  assert.deepEqual(log, ["0 alert: Tornado Warning."], "too soon: Blink would merge the two writes");
  tick(1);
  assert.deepEqual(log, ["0 alert: Tornado Warning.", "250 alert: Flash Flood Warning."]);
  q.dispose();
});

test("coalesced warnings are joined with a space, and each is spoken once", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 250 });
  q.announce("Tornado Warning.", "alert");
  q.announce("Severe Thunderstorm Warning.", "alert");
  tick(0);
  tick(1000);
  q.announce("Flood Advisory.", "alert");
  tick(1000);
  assert.deepEqual(log, [
    "0 alert: Tornado Warning. Severe Thunderstorm Warning.",
    "1000 alert: Flood Advisory."
  ]);
  q.dispose();
});

test("polite items are spoken one per interval, not all in one tick", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 250 });
  for (const n of [1, 2, 3]) q.announce(`item ${n}`, "polite");
  tick(0);
  tick(249);
  assert.deepEqual(log, ["0 polite: item 1"]);
  tick(1);
  tick(250);
  assert.deepEqual(log, ["0 polite: item 1", "250 polite: item 2", "500 polite: item 3"]);
  q.dispose();
});

test("polite holds exactly four; a fifth drops the oldest", (t) => {
  const four = clocked(t, { intervalMs: 10 });
  for (const n of [1, 2, 3, 4]) four.q.announce(`item ${n}`, "polite");
  four.tick(0);
  four.tick(100);
  assert.deepEqual(four.log.map((l) => l.split(": ")[1]), ["item 1", "item 2", "item 3", "item 4"]);
  four.q.dispose();
  t.mock.timers.reset();

  const five = clocked(t, { intervalMs: 10 });
  for (const n of [1, 2, 3, 4, 5]) five.q.announce(`item ${n}`, "polite");
  five.tick(0);
  five.tick(100);
  assert.deepEqual(five.log.map((l) => l.split(": ")[1]), ["item 2", "item 3", "item 4", "item 5"]);
  five.q.dispose();
});

test("polite TTL: an item exactly at its age limit is still spoken", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 100, politeTtlMs: 100 });
  q.announce("first", "polite");
  q.announce("second, 100 ms old when its turn comes", "polite");
  q.announce("third, 200 ms old", "polite");
  tick(0);
  tick(100);
  tick(100);
  assert.deepEqual(log, ["0 polite: first", "100 polite: second, 100 ms old when its turn comes"]);
  q.dispose();
});

test("ui is debounced from the LAST press, not the first", (t) => {
  const { q, log, tick } = clocked(t, { uiDebounceMs: 200 });
  q.announce("Volume 40 percent", "ui");
  tick(150);
  q.announce("Volume 45 percent", "ui");
  tick(199);
  assert.deepEqual(log, [], "the first press's timer must have been cancelled");
  tick(1);
  assert.deepEqual(log, ["350 ui: Volume 45 percent"]);
  q.dispose();
});

test("ui feedback older than its TTL is dropped", (t) => {
  // The debounce normally fires well inside the TTL; a throttled window is
  // what stretches it. A debounce longer than the TTL stands in for that.
  const late = clocked(t, { uiDebounceMs: 101, uiTtlMs: 100 });
  late.q.announce("Volume 45 percent", "ui");
  late.tick(101);
  assert.deepEqual(late.log, []);
  late.q.dispose();
  t.mock.timers.reset();

  const onTime = clocked(t, { uiDebounceMs: 100, uiTtlMs: 100 });
  onTime.q.announce("Volume 45 percent", "ui");
  onTime.tick(100);
  assert.deepEqual(onTime.log, ["100 ui: Volume 45 percent"], "exactly at the TTL is still in time");
  onTime.q.dispose();
});

test("ui TTL defaults to two seconds", (t) => {
  const late = clocked(t, { uiDebounceMs: 2001 });
  late.q.announce("Paused.", "ui");
  late.tick(2001);
  assert.deepEqual(late.log, []);
  late.q.dispose();
  t.mock.timers.reset();

  const onTime = clocked(t, { uiDebounceMs: 2000 });
  onTime.q.announce("Paused.", "ui");
  onTime.tick(2000);
  assert.deepEqual(onTime.log, ["2000 ui: Paused."]);
  onTime.q.dispose();
});

test("cancel with a ui press pending writes nothing later", (t) => {
  const { q, log, tick } = clocked(t, { uiDebounceMs: 200 });
  q.announce("Paused.", "ui");
  q.cancel();
  tick(1000);
  assert.deepEqual(log, []);
  q.dispose();
});

test("a dialog discards the whole polite backlog, not just the next item", (t) => {
  resetModality();
  const { q, log, tick } = clocked(t, { intervalMs: 100 });
  pushModal();
  for (const n of [1, 2, 3]) q.announce(`scene line ${n}`, "polite");
  tick(0);
  popModal();
  tick(1000);
  assert.deepEqual(log, [], "lines queued behind a dialog must not play once it closes");
  resetModality();
  q.dispose();
});

test("cancel clears whichever single channel is showing", async () => {
  for (const ch of ["polite", "ui", "navigation"] as const) {
    const q = new AnnouncementQueue({ intervalMs: 1, uiDebounceMs: 1 });
    q.announce(`${ch} text`, ch);
    await drain(q);
    assert.ok(q.getState()[ch], `precondition: ${ch} is showing`);
    q.cancel();
    assert.equal(q.getState()[ch], null, `${ch} survived cancel`);
    q.dispose();
  }
});

test("cancel with nothing showing does not notify", () => {
  const q = new AnnouncementQueue();
  let calls = 0;
  q.subscribe(() => calls++);
  q.cancel();
  assert.equal(calls, 1, "only the initial call from subscribe");
  q.dispose();
});

test("dispose drops everything pending and every subscriber", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 100, uiDebounceMs: 100 });
  q.announce("spoken", "polite");
  tick(0);
  q.announce("never spoken", "polite");
  q.announce("Tornado Warning.", "alert");
  q.announce("Paused.", "ui");
  q.dispose();
  tick(1000);
  q.announce("after dispose", "navigation");
  assert.deepEqual(log, ["0 polite: spoken"]);
});

test("empty text is never announced", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 1, uiDebounceMs: 1 });
  for (const ch of ["alert", "ui", "navigation", "polite"] as const) q.announce("", ch);
  tick(100);
  assert.deepEqual(log, []);
  q.dispose();
});

test("the default channel is polite", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 1 });
  q.announce("Hourly forecast.");
  tick(0);
  assert.deepEqual(log, ["0 polite: Hourly forecast."]);
  q.dispose();
});

test("ids increase across channels", (t) => {
  const { q, tick } = clocked(t, { intervalMs: 1 });
  q.announce("a", "navigation");
  const a = q.getState().navigation!.id;
  q.announce("b", "alert");
  tick(0);
  const b = q.getState().alert!.id;
  q.announce("c", "navigation");
  const c = q.getState().navigation!.id;
  assert.ok(a < b && b < c, `ids ${a}, ${b}, ${c}`);
  q.dispose();
});

// News kept on the polite channel: a mesoscale discussion, a warning at a
// favorite. Said once and never again, so not aged out, not pushed off by
// narration, and held through a dialog.

test("kept news outlives the polite TTL", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 100, politeTtlMs: 50 });
  q.announce("first", "polite");
  q.announce("second, too old", "polite");
  q.announce("third, too old", "polite");
  q.announce("Mesoscale discussion 423.", "polite", { keep: true });
  tick(0);
  tick(300);
  assert.deepEqual(log, ["0 polite: first", "100 polite: Mesoscale discussion 423."]);
  q.dispose();
});

test("kept news isn't pushed off the backlog, and doesn't count toward its four", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 10 });
  q.announce("Mesoscale discussion 423.", "polite", { keep: true });
  q.announce("Mesoscale discussion 424.", "polite", { keep: true });
  for (const n of [1, 2, 3, 4, 5]) q.announce(`item ${n}`, "polite");
  tick(0);
  tick(100);
  assert.deepEqual(log.map((l) => l.split(": ")[1]), [
    "Mesoscale discussion 423.", "Mesoscale discussion 424.", "item 2", "item 3", "item 4", "item 5"
  ]);
  q.dispose();
});

test("a dialog holds kept news until it closes, and drops the narration around it", (t) => {
  resetModality();
  const { q, log, tick } = clocked(t, { intervalMs: 100 });
  pushModal();
  q.announce("scene line 1", "polite");
  q.announce("Mesoscale discussion 423.", "polite", { keep: true });
  q.announce("scene line 2", "polite");
  tick(0);
  tick(1000);
  assert.deepEqual(log, [], "nothing over the dialog");
  popModal();
  tick(100);
  assert.deepEqual(log.map((l) => l.split(": ")[1]), ["Mesoscale discussion 423."]);
  tick(1000);
  assert.equal(log.length, 1, "said once");
  resetModality();
  q.dispose();
});

test("Escape clears kept news too", (t) => {
  const { q, log, tick } = clocked(t, { intervalMs: 100 });
  q.announce("scene line", "polite");
  q.announce("Mesoscale discussion 423.", "polite", { keep: true });
  tick(0);
  q.cancel();
  tick(1000);
  assert.deepEqual(log, ["0 polite: scene line"]);
  q.dispose();
});
