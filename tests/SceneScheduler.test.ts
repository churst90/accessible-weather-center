import { test } from "node:test";
import assert from "node:assert/strict";
import { SceneScheduler } from "../src/core/scenes/SceneScheduler";
import type { Scene, SceneContext, RenderedScene } from "../src/core/scenes/Scene";
import type { Place } from "../src/core/types";
import type { WeatherService } from "../src/core/weather/WeatherService";

const PLACE: Place = { id: "p1", name: "Testville, TN", coord: { lat: 36, lon: -82 }, isHome: true };
const CTX: SceneContext = { place: PLACE, weather: {} as WeatherService };

function fakeScene(
  id: string,
  opts: { failWith?: string; prepareDelayMs?: number } = {}
): Scene {
  return {
    id,
    title: id,
    defaultHoldMs: 50,
    async prepare(): Promise<RenderedScene> {
      if (opts.prepareDelayMs) await new Promise((r) => setTimeout(r, opts.prepareDelayMs));
      if (opts.failWith) throw new Error(opts.failWith);
      return { id, title: id, data: { ok: id }, speech: `${id} speech`, holdMs: 50 };
    }
  };
}

test("start() prepares and emits the first scene", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  const cur = sched.getCurrent();
  assert.equal(cur?.id, "a");
  assert.equal(cur?.speech, "a speech");
  sched.stop();
});

test("prepare() failure produces the documented error fallback shape", async () => {
  const sched = new SceneScheduler([fakeScene("broken", { failWith: "NWS down" })], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  const cur = sched.getCurrent()!;
  assert.equal(cur.id, "broken", "keeps the real scene id");
  assert.match((cur.data as { error: string }).error, /NWS down/);
  assert.match(cur.speech, /unavailable/);
  sched.stop();
});

test("next() skips disabled flavors", async () => {
  const sched = new SceneScheduler(
    [fakeScene("a"), fakeScene("b"), fakeScene("c")],
    CTX,
    (id) => id !== "b"
  );
  sched.setAutoCycle(false);
  await sched.start();
  await sched.next();
  assert.equal(sched.getCurrent()?.id, "c", "b is disabled, so a → c");
  sched.stop();
});

test("wrap-around: prev() from the first scene lands on the last enabled", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b"), fakeScene("c")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.prev();
  assert.equal(sched.getCurrent()?.id, "c");
  sched.stop();
});

test("generation guard: a slow stale prepare cannot overwrite a newer scene", async () => {
  const sched = new SceneScheduler(
    [fakeScene("a"), fakeScene("slow", { prepareDelayMs: 60 }), fakeScene("c")],
    CTX
  );
  sched.setAutoCycle(false);
  await sched.start();
  // Kick off the slow scene, then immediately jump past it.
  const slowEnter = sched.next(); // → "slow", resolves in ~60ms
  await sched.next();             // → "c", resolves immediately
  await slowEnter;                // stale result must be dropped
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(sched.getCurrent()?.id, "c");
  sched.stop();
});

test("interrupt() jumps to the target and clearInterrupt() returns", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b"), fakeScene("alerts")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.next(); // on "b"
  await sched.interrupt("alerts");
  assert.equal(sched.getCurrent()?.id, "alerts");
  assert.equal(sched.isInterrupted(), true);
  await sched.clearInterrupt();
  assert.equal(sched.getCurrent()?.id, "b", "resumes where it left off");
  assert.equal(sched.isInterrupted(), false);
  sched.stop();
});

test("setSceneOrder reorders while preserving the current scene", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b"), fakeScene("c")], CTX);
  await sched.start(); // on "a"
  sched.setSceneOrder(["c", "b", "a"]);
  assert.equal(sched.getCurrent()?.id, "a", "current scene unchanged");
  await sched.next();
  assert.equal(sched.getCurrent()?.id, "c", "wraps to the new order's start");
  sched.stop();
});

test("refreshCurrent() re-prepares in place without counting as a scene entry", async () => {
  // The screen used to freeze on whatever the data looked like when the
  // scene was entered: refreshing the upstream caches changed nothing on
  // screen, because nobody asked the scene to re-read them. refreshCurrent
  // closes that gap — but it must stay SILENT, or App would stop the clips
  // and re-narrate the same scene once a minute, forever.
  let reading = 72;
  const scene: Scene = {
    id: "current",
    title: "Current Conditions",
    defaultHoldMs: 50,
    async prepare(): Promise<RenderedScene> {
      return { id: "current", title: "Current Conditions", data: { tempF: reading }, speech: `${reading} degrees`, holdMs: 50 };
    }
  };
  const sched = new SceneScheduler([scene, fakeScene("b")], CTX);
  sched.setAutoCycle(false);
  const seen: { id: string | null; token: number }[] = [];
  sched.subscribe((e) => seen.push({ id: e.scene?.id ?? null, token: e.sceneToken }));
  await sched.start();

  const entryToken = seen[seen.length - 1].token;
  assert.equal((sched.getCurrent()!.data as { tempF: number }).tempF, 72);

  reading = 68;
  assert.equal(await sched.refreshCurrent(), true);

  const after = seen[seen.length - 1];
  assert.equal((sched.getCurrent()!.data as { tempF: number }).tempF, 68, "new data reached the screen");
  assert.equal(sched.getCurrent()!.speech, "68 degrees");
  assert.equal(after.token, entryToken, "sceneToken must NOT advance — this was not an entry");
  assert.equal(sched.getStatus(), "running", "refresh must not disturb the loop");
  sched.stop();
});

test("entering a scene advances sceneToken; refreshing does not", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b")], CTX);
  sched.setAutoCycle(false);
  const tokens: number[] = [];
  sched.subscribe((e) => tokens.push(e.sceneToken));
  await sched.start();
  const afterStart = tokens[tokens.length - 1];
  await sched.refreshCurrent();
  assert.equal(tokens[tokens.length - 1], afterStart, "refresh is silent");
  await sched.next();
  assert.ok(tokens[tokens.length - 1] > afterStart, "a real entry advances the token");
  sched.stop();
});

test("refreshCurrent() drops its result if the user moved on mid-prepare", async () => {
  // Same hazard enter() guards with the generation counter: a slow refresh
  // must never overwrite the scene the user has since tabbed to.
  const slow = fakeScene("slow", { prepareDelayMs: 40 });
  const sched = new SceneScheduler([slow, fakeScene("b")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  assert.equal(sched.getCurrent()?.id, "slow");
  const refreshing = sched.refreshCurrent();
  await sched.next(); // user tabs to "b" while the refresh is in flight
  assert.equal(await refreshing, false, "stale refresh reports that it dropped");
  assert.equal(sched.getCurrent()?.id, "b", "the scene the user chose stands");
  sched.stop();
});

test("a failed refresh leaves the good data on screen", async () => {
  // A weather display must never trade a real reading for an error card
  // because one background poll timed out.
  let shouldFail = false;
  const scene: Scene = {
    id: "current",
    title: "Current",
    defaultHoldMs: 50,
    async prepare(): Promise<RenderedScene> {
      if (shouldFail) throw new Error("NWS down");
      return { id: "current", title: "Current", data: { tempF: 72 }, speech: "72 degrees", holdMs: 50 };
    }
  };
  const sched = new SceneScheduler([scene], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  shouldFail = true;
  assert.equal(await sched.refreshCurrent(), false);
  assert.equal((sched.getCurrent()!.data as { tempF: number }).tempF, 72, "still showing the last good reading");
  assert.equal(sched.getCurrent()!.speech, "72 degrees");
  sched.stop();
});

test("refreshCurrent() is a no-op before start and after stop", async () => {
  const sched = new SceneScheduler([fakeScene("a")], CTX);
  sched.setAutoCycle(false);
  assert.equal(await sched.refreshCurrent(), false, "nothing on screen yet");
  await sched.start();
  sched.stop();
  assert.equal(await sched.refreshCurrent(), false, "loop stopped");
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * When each scene was entered, in ms since this was called. These tests use
 * 50 ms holds, so polling getCurrent() can catch the loop after it has
 * wrapped back to the first scene; the entry times can't be fooled that way.
 */
function entryTimes(sched: SceneScheduler) {
  const t0 = Date.now();
  const seen: { id: string; at: number }[] = [];
  let token = -1;
  sched.subscribe((e) => {
    if (e.scene && e.sceneToken !== token) {
      token = e.sceneToken;
      seen.push({ id: e.scene.id, at: Date.now() - t0 });
    }
  });
  return (id: string) => seen.find((s) => s.id === id)?.at;
}

test("a failed scene holds for the scene's own time, not a short fixed one", async () => {
  const broken = { ...fakeScene("broken", { failWith: "NWS down" }), defaultHoldMs: 12_000 };
  const sched = new SceneScheduler([broken], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  assert.equal(sched.getCurrent()!.holdMs, 12_000);
  sched.stop();
});

test("the post-narration delay applies with voice clips off too", async () => {
  // No setNarrationPromise(): that is what the loop sees with clips off.
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b")], CTX);
  sched.setPostNarrationDelay(0.2);
  const enteredAt = entryTimes(sched);
  try {
    await sched.start();
    await wait(400);
    const b = enteredAt("b");
    assert.ok(b !== undefined, "b was never entered");
    assert.ok(b >= 240, `200 ms delay + 50 ms hold, but b came at ${b} ms`);
  } finally {
    sched.stop();
  }
});

test("a narration clip that never ends doesn't freeze the loop", async () => {
  const saved = SceneScheduler.NARRATION_TIMEOUT_MS;
  SceneScheduler.NARRATION_TIMEOUT_MS = 100;
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b")], CTX);
  sched.setPostNarrationDelay(0);
  const enteredAt = entryTimes(sched);
  try {
    await sched.start();
    // App sets this in an effect after the scene renders, before the
    // scheduler's zero-delay timer looks for it.
    sched.setNarrationPromise(new Promise<void>(() => {}));
    await wait(300);
    const b = enteredAt("b");
    assert.ok(b !== undefined, "stuck on a behind the stalled clip");
    assert.ok(b >= 140, `100 ms timeout + 50 ms hold, but b came at ${b} ms`);
  } finally {
    sched.stop();
    SceneScheduler.NARRATION_TIMEOUT_MS = saved;
  }
});

test("a narration clip that fails doesn't freeze the loop", async () => {
  const sched = new SceneScheduler([fakeScene("a"), fakeScene("b")], CTX);
  sched.setPostNarrationDelay(0);
  const enteredAt = entryTimes(sched);
  try {
    await sched.start();
    sched.setNarrationPromise(Promise.reject(new Error("clip 404")));
    await wait(150);
    assert.ok(enteredAt("b") !== undefined, "stuck on a behind the failed clip");
  } finally {
    sched.stop();
  }
});

// ─── The loop itself, on a mock clock ───
//
// Pause, resume, stop, auto-cycle and the hold timer had no tests: mutation
// testing could delete any of them without a failure. These run the real
// scheduler on node's mock setTimeout and log each scene entry with the
// mock time it happened at.

const HOLD = 100;

/** A scene whose prepare resolves at once with a HOLD-ms hold, counting calls and the place it was asked about. */
function heldScene(id: string, calls: string[] = []): Scene {
  return {
    id,
    title: id,
    defaultHoldMs: HOLD,
    async prepare(ctx: SceneContext): Promise<RenderedScene> {
      calls.push(`${id}@${ctx.place?.id}`);
      return { id, title: id, data: null, speech: "", holdMs: HOLD };
    }
  };
}

function loop(
  t: import("node:test").TestContext,
  ids = ["a", "b", "c"],
  isEnabled?: (id: string) => boolean,
  make: (id: string, calls: string[]) => Scene = heldScene
) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const prepares: string[] = [];
  const sched = new SceneScheduler(ids.map((id) => make(id, prepares)), CTX, isEnabled);
  sched.setPostNarrationDelay(0);
  let now = 0;
  sched.now = () => now;
  const entries: string[] = [];
  const events: string[] = [];
  let token = 0;
  sched.subscribe((e) => {
    events.push(e.status);
    if (e.scene && e.sceneToken !== token) {
      token = e.sceneToken;
      entries.push(`${now} ${e.scene.id}`);
    }
  });
  /** Let promise chains run. setImmediate is not mocked. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  };
  /** Advance the mock clock a millisecond at a time, letting promises run between. */
  const advance = async (ms: number) => {
    await settle();
    t.mock.timers.tick(0);
    await settle();
    for (let i = 0; i < ms; i++) {
      now++;
      t.mock.timers.tick(1);
      await settle();
      // Zero-delay timers set during that step are due now, not next step.
      t.mock.timers.tick(0);
      await settle();
    }
  };
  return { sched, entries, events, prepares, advance, settle };
}

test("the loop holds each scene, then moves on, and wraps", async (t) => {
  const { sched, entries, advance } = loop(t);
  assert.equal(sched.getStatus(), "stopped");
  await sched.start();
  await advance(3 * HOLD + 5);
  assert.deepEqual(entries, ["0 a", "100 b", "200 c", "300 a"]);
  sched.stop();
});

test("start while running does not re-enter the scene", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  await sched.start();
  await advance(10);
  assert.deepEqual(entries, ["0 a"]);
  sched.stop();
});

test("pause freezes the loop and says so; resume gives the scene a full hold", async (t) => {
  const { sched, entries, events, advance } = loop(t);
  await sched.start();
  await advance(50);
  events.length = 0;
  sched.pause();
  assert.deepEqual([sched.getStatus(), events], ["paused", ["paused"]]);
  await advance(500);
  assert.deepEqual(entries, ["0 a"], "paused, yet the loop moved on");
  sched.resume();
  assert.deepEqual([sched.getStatus(), events], ["running", ["paused", "running"]]);
  await advance(HOLD - 1);
  assert.deepEqual(entries, ["0 a"]);
  await advance(1);
  assert.deepEqual(entries, ["0 a", "650 b"]);
  sched.stop();
});

test("pause and resume out of turn change nothing and announce nothing", async (t) => {
  const { sched, events } = loop(t);
  sched.pause();
  sched.resume();
  assert.deepEqual([sched.getStatus(), events], ["stopped", []]);
  await sched.start();
  events.length = 0;
  sched.resume();
  assert.deepEqual(events, [], "resume while running");
  sched.pause();
  sched.pause();
  assert.deepEqual(events, ["paused"], "the second pause is silent");
  sched.stop();
});

test("resume before the first scene was ready enters it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let prepares = 0;
  const never: Scene = { id: "a", title: "a", defaultHoldMs: HOLD, prepare: () => { prepares++; return new Promise(() => {}); } };
  const sched = new SceneScheduler([never], CTX);
  void sched.start();
  sched.pause();
  sched.resume();
  assert.equal(prepares, 2, "resume with nothing on screen must try again");
  sched.stop();
});

test("stop halts the loop and says so", async (t) => {
  const { sched, entries, events, advance } = loop(t);
  await sched.start();
  await advance(50);
  events.length = 0;
  sched.stop();
  assert.deepEqual([sched.getStatus(), events], ["stopped", ["stopped"]]);
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
});

test("turning auto-cycle off cancels the pending advance; on gives a full hold", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  await advance(50);
  sched.setAutoCycle(false);
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
  sched.setAutoCycle(true);
  await advance(HOLD);
  assert.deepEqual(entries, ["0 a", "650 b"]);
  sched.stop();
});

test("turning auto-cycle on while paused does not start the loop", async (t) => {
  const { sched, entries, advance } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  sched.pause();
  sched.setAutoCycle(true);
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
  sched.stop();
});

test("a scene entered while paused stays put", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  sched.pause();
  await sched.next();
  await advance(500);
  assert.deepEqual(entries, ["0 a", "0 b"]);
  sched.stop();
});

test("jumping mid-hold cancels the old scene's timer", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  await advance(60);
  await sched.jump(2);
  await advance(HOLD - 1);
  assert.deepEqual(entries, ["0 a", "60 c"], "a's timer fired after the jump");
  await advance(1);
  assert.deepEqual(entries, ["0 a", "60 c", "160 a"]);
  sched.stop();
});

test("a new place re-prepares the scene on screen, only while running", async (t) => {
  const { sched, prepares, settle } = loop(t);
  const AWAY: Place = { ...PLACE, id: "p2" };
  sched.setContext({ ...CTX, place: AWAY });
  await settle();
  assert.deepEqual(prepares, [], "stopped: nothing to re-prepare");
  sched.setAutoCycle(false);
  await sched.start();
  sched.setContext(CTX);
  await settle();
  assert.deepEqual(prepares, ["a@p2", "a@p1"]);
  sched.stop();
});

test("a new enabled-predicate governs the next step", async (t) => {
  const { sched, entries, settle } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  sched.setEnabledPredicate((id) => id !== "b");
  await sched.next();
  await settle();
  assert.deepEqual(entries.map((e) => e.split(" ")[1]), ["a", "c"]);
  sched.stop();
});

test("next and prev do nothing when every scene is switched off", async (t) => {
  const { sched, entries } = loop(t, ["a", "b"]);
  sched.setAutoCycle(false);
  await sched.start();
  sched.setEnabledPredicate(() => false);
  await sched.next();
  await sched.prev();
  assert.deepEqual(entries, ["0 a"]);
  sched.stop();
});

test("jump ignores indexes off either end", async (t) => {
  const { sched, entries } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jump(-1);
  await sched.jump(3);
  await sched.jump(2);
  await sched.jump(0);
  assert.deepEqual(entries.map((e) => e.split(" ")[1]), ["a", "c", "a"]);
  sched.stop();
});

test("jumpToId reaches any scene, the first included, and ignores unknown ids", async (t) => {
  const { sched, entries } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jumpToId("c");
  await sched.jumpToId("nope");
  await sched.jumpToId("a");
  assert.deepEqual(entries.map((e) => e.split(" ")[1]), ["a", "c", "a"]);
  sched.stop();
});

test("an interrupt can target the first scene, and a second interrupt keeps the first return point", async (t) => {
  const { sched, entries } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jump(1);
  await sched.interrupt("a");
  await sched.interrupt("c");
  assert.equal(sched.getCurrent()!.id, "a", "a second interrupt must not take over");
  await sched.clearInterrupt();
  assert.equal(sched.getCurrent()!.id, "b", "back to where the user was");
  await sched.clearInterrupt();
  assert.deepEqual(entries.map((e) => e.split(" ")[1]), ["a", "b", "a", "b"], "clearing twice re-enters nothing");
  sched.stop();
});

test("pausing while narration plays keeps the loop paused when it ends", async (t) => {
  const { sched, entries, advance } = loop(t);
  let finish!: () => void;
  await sched.start();
  sched.setNarrationPromise(new Promise<void>((r) => { finish = r; }));
  await advance(10);
  sched.pause();
  finish();
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
  sched.stop();
});

test("pausing during the post-narration delay keeps the loop paused", async (t) => {
  const { sched, entries, advance } = loop(t);
  sched.setPostNarrationDelay(0.05);
  await sched.start();
  await advance(20);
  sched.pause();
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
  sched.stop();
});

test("resume during narration, then narration ending, still advances once", async (t) => {
  // resume() schedules a hold; the narration wait from before the pause then
  // schedules its own. Only the later may stand, or two timers both advance.
  const { sched, entries, advance } = loop(t);
  let finish!: () => void;
  await sched.start();
  sched.setNarrationPromise(new Promise<void>((r) => { finish = r; }));
  await advance(10);
  sched.pause();
  sched.resume();
  await advance(50);
  finish();
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "160 b"]);
  sched.stop();
});

test("a data refresh tells subscribers about the new data", async (t) => {
  const { sched } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  const seen: unknown[] = [];
  sched.subscribe((e) => seen.push(e.scene));
  assert.equal(await sched.refreshCurrent(), true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0], sched.getCurrent());
  sched.stop();
});

test("an unsubscribed listener hears nothing more", async (t) => {
  const { sched } = loop(t);
  let calls = 0;
  const off = sched.subscribe(() => calls++);
  off();
  sched.setAutoCycle(false);
  await sched.start();
  assert.equal(calls, 0);
  sched.stop();
});

test("reordering keeps the current scene even when it moves to the front, and drops unknown ids", async (t) => {
  const { sched } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jump(2);
  sched.setSceneOrder(["c", "zzz", "a"]);
  assert.deepEqual(sched.upcoming(3), ["c", "a", "b"], "unlisted scenes go on the end");
  await sched.next();
  assert.equal(sched.getCurrent()!.id, "a");
  sched.stop();
});

test("upcoming lists each scene once, even when asked for more", (t) => {
  const { sched } = loop(t, ["a", "b"]);
  assert.deepEqual(sched.upcoming(5), ["a", "b"]);
  assert.deepEqual(sched.upcoming(1), ["a"]);
});

test("re-asserting auto-cycle during narration does not cut the narration short", async (t) => {
  // Settings effects call setAutoCycle with the current value. While the
  // scene is still narrating there is no hold timer yet, so treating that as
  // a change would start one and cut the narration off.
  const { sched, entries, advance } = loop(t);
  let finish!: () => void;
  await sched.start();
  sched.setNarrationPromise(new Promise<void>((r) => { finish = r; }));
  await advance(10);
  sched.setAutoCycle(true);
  await advance(500);
  assert.deepEqual(entries, ["0 a"]);
  finish();
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "610 b"]);
  sched.stop();
});

test("jumping while the new scene narrates leaves the old hold timer dead", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  await advance(60);
  await sched.jump(2);
  sched.setNarrationPromise(new Promise<void>(() => {}));
  await advance(HOLD);
  assert.deepEqual(entries, ["0 a", "60 c"], "a's old timer moved the loop on mid-narration");
  sched.stop();
});

test("prev from the second scene goes to the first", async (t) => {
  const { sched } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jump(1);
  await sched.prev();
  assert.equal(sched.getCurrent()!.id, "a");
  sched.stop();
});

test("upcoming from mid-rotation runs on through the wrap", async (t) => {
  const { sched } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.jump(1);
  assert.deepEqual(sched.upcoming(3), ["b", "c", "a"]);
  sched.stop();
});

test("an empty rotation and an unknown interrupt are harmless", async (t) => {
  const empty = loop(t, []);
  await empty.sched.next();
  await empty.sched.prev();
  assert.equal(empty.sched.getCurrent(), null);
  t.mock.timers.reset();

  const { sched } = loop(t);
  sched.setAutoCycle(false);
  await sched.start();
  await sched.interrupt("no-such-scene");
  assert.equal(sched.getCurrent()!.id, "a");
  sched.stop();
});

// ─── Reading time (TODO M3) ───

/** A held scene with this speech and, optionally, nothing to show. */
function sceneWith(speech: (id: string) => string, empty: (id: string) => boolean = () => false) {
  return (id: string): Scene => ({
    id,
    title: id,
    defaultHoldMs: HOLD,
    async prepare(): Promise<RenderedScene> {
      return { id, title: id, data: null, speech: speech(id), holdMs: HOLD, empty: empty(id) };
    }
  });
}

test("Scene length multiplies every hold, within half to ten times", async (t) => {
  for (const [scale, at] of [[2, 200], [0.1, 50], [100, 1000], [Number.NaN, 100]] as const) {
    const { sched, entries, advance } = loop(t);
    sched.setHoldScale(scale);
    await sched.start();
    await advance(at + 5);
    assert.deepEqual(entries, ["0 a", `${at} b`], `scale ${scale}`);
    sched.stop();
    t.mock.timers.reset();
  }
});

test("arrowing through a scene mid-hold starts the hold again", async (t) => {
  const { sched, entries, advance } = loop(t);
  await sched.start();
  await advance(60);
  sched.extendHold();
  await advance(HOLD - 1);
  assert.deepEqual(entries, ["0 a"], "the scene changed under someone reading it");
  await advance(1);
  assert.deepEqual(entries, ["0 a", "160 b"]);
  sched.stop();
});

test("arrowing while the narrator speaks changes nothing; the full hold follows", async (t) => {
  const { sched, entries, advance } = loop(t);
  let finish!: () => void;
  await sched.start();
  sched.setNarrationPromise(new Promise<void>((r) => { finish = r; }));
  await advance(20);
  sched.extendHold();
  await advance(20);
  finish();
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "140 b"]);
  sched.stop();
});

test("a scene stays up long enough for its speech to be read", async (t) => {
  // 60 words at 18000 a minute is 200 ms, twice the 100 ms hold.
  const words = Array(60).fill("word").join(" ");
  const { sched, entries, advance } = loop(t, ["a", "b"], undefined, sceneWith((id) => (id === "a" ? words : "")));
  sched.setReadingRate(18_000);
  await sched.start();
  await advance(205);
  assert.deepEqual(entries, ["0 a", "200 b"]);
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "200 b", "300 a"], "a short scene keeps its own hold");
  sched.stop();
});

test("the reading time scales with Scene length", async (t) => {
  const words = Array(60).fill("word").join(" ");
  const { sched, entries, advance } = loop(t, ["a", "b"], undefined, sceneWith(() => words));
  sched.setReadingRate(18_000);
  sched.setHoldScale(1.5);
  await sched.start();
  await advance(305);
  assert.deepEqual(entries, ["0 a", "300 b"]);
  sched.stop();
});

test("a shorter Scene length shortens the hold, never the reading time", async (t) => {
  // Hold 100 × 0.5 = 50 ms; the 200 ms reading time stands.
  const words = Array(60).fill("word").join(" ");
  const { sched, entries, advance } = loop(t, ["a", "b"], undefined, sceneWith((id) => (id === "a" ? words : "")));
  sched.setReadingRate(18_000);
  sched.setHoldScale(0.5);
  await sched.start();
  await advance(205);
  assert.deepEqual(entries, ["0 a", "200 b"]);
  await advance(55);
  assert.deepEqual(entries, ["0 a", "200 b", "250 a"], "the hold itself halves");
  sched.stop();
});

test("say it again: the reading time counts from the repeat", async (t) => {
  const words = Array(60).fill("word").join(" ");
  const { sched, entries, advance } = loop(t, ["a", "b"], undefined, sceneWith(() => words));
  sched.setReadingRate(18_000);
  await sched.start();
  await advance(150);
  sched.restartReading();
  await advance(199);
  assert.deepEqual(entries, ["0 a"], "moved on before the repeat could be heard");
  await advance(1);
  assert.deepEqual(entries, ["0 a", "350 b"]);
  sched.stop();
});

test("the loop passes over a scene with nothing to show; Page Down still reaches it", async (t) => {
  const { sched, entries, advance } = loop(t, ["a", "b", "c"], undefined, sceneWith(() => "", (id) => id === "b"));
  await sched.start();
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "100 c"]);
  await sched.prev();
  assert.equal(sched.getCurrent()!.id, "b", "Page Up skipped the empty scene");
  sched.stop();
});

test("a rotation of nothing but empty scenes still stops somewhere", async (t) => {
  const { sched, entries, advance } = loop(t, ["a", "b", "c"], undefined, sceneWith(() => "", () => true));
  await sched.start();
  await advance(2 * HOLD + 5);
  assert.deepEqual(entries.map((e) => e.split(" ")[1]), ["a", "a", "a"], "it spun, or it stopped dead");
  sched.stop();
});

test("the hold waits for App to say whether narration plays", async (t) => {
  const { sched, entries, advance } = loop(t);
  sched.setNarrationGrace(1000);
  await sched.start();
  await advance(300);
  assert.deepEqual(entries, ["0 a"], "the hold started before the narration was known");
  sched.setNarrationPromise(null);
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "400 b"]);
  sched.stop();
});

test("no answer about narration: the hold starts when the grace runs out", async (t) => {
  const { sched, entries, advance } = loop(t);
  sched.setNarrationGrace(200);
  await sched.start();
  await advance(300 + 5);
  assert.deepEqual(entries, ["0 a", "300 b"]);
  sched.stop();
});

test("narration for a scene already left can't hold up the next", async (t) => {
  const { sched, entries, advance } = loop(t);
  let token = 0;
  sched.subscribe((e) => { token = e.sceneToken; });
  await sched.start();
  const stale = token - 1;
  sched.setNarrationPromise(new Promise<void>(() => {}), stale);
  await advance(HOLD + 5);
  assert.deepEqual(entries, ["0 a", "100 b"]);
  sched.stop();
});

test("comesLater: a scene after the one on air, before the pass starts again, while the loop runs", async (t) => {
  const ids = ["current", "localforecast", "extended", "radar", "almanac"];
  const { sched } = loop(t, ids);
  await sched.start();
  assert.equal(sched.comesLater("radar"), true);
  assert.equal(sched.comesLater("current"), false, "the one on air");
  await sched.jump(3);
  assert.equal(sched.comesLater("radar"), false, "the radar itself");
  await sched.jump(4);
  assert.equal(sched.comesLater("radar"), false, "the next pass is not this one");
  await sched.jump(1);
  sched.setAutoCycle(false);
  assert.equal(sched.comesLater("radar"), false, "stepping by hand, nothing is coming");
  sched.stop();
});

test("comesLater: not a scene that's switched off, or came up empty last time", async (t) => {
  const off = loop(t, ["current", "radar"], (id) => id !== "radar");
  await off.sched.start();
  assert.equal(off.sched.comesLater("radar"), false);
  off.sched.stop();
  t.mock.timers.reset();

  const empty = (id: string): Scene => ({
    id, title: id, defaultHoldMs: 50,
    async prepare() { return { id, title: id, data: {}, speech: "", holdMs: 50, empty: id === "radar" }; }
  });
  const { sched } = loop(t, ["current", "radar"], undefined, empty);
  await sched.start();
  await sched.jump(1);
  await sched.jump(0);
  assert.equal(sched.comesLater("radar"), false);
  sched.stop();
});
