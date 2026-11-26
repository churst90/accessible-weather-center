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
