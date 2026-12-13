import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { PhraseSequencer } from "../src/audio/PhraseSequencer";
import { MusicPlayer, XFADE_S } from "../src/audio/MusicPlayer";
import type { AudioMixer } from "../src/audio/AudioMixer";
import type { PhraseScript } from "../src/audio/PhraseComposer";

/**
 * Guards the unbounded audio leak.
 *
 * `createMediaElementSource()` permanently associates a media element with
 * the AudioContext: the context retains it, and `disconnect()` only detaches
 * the node from the graph — it releases neither object. Creating one per clip
 * therefore leaks an element plus a decoded stream every single time.
 *
 * Narration plays several clips per scene and a scene starts every ~25
 * seconds, so an overnight run accumulated thousands. Observed in the field
 * as Chrome holding 12 GB of RAM by morning.
 *
 * These tests count constructions. They fail if either player goes back to
 * per-clip elements or per-clip source nodes.
 */

interface Counters {
  audioElements: number;
  sourceNodes: number;
}
let counts: Counters;
/** Every silenceMusic() call the fake mixer got, in order. */
let silenced: boolean[] = [];
/** Every play() on any fake element. */
let plays = 0;

/**
 * Every MusicPlayer a test starts, so it can be torn down again.
 *
 * This is not tidiness. `FakeAudio.play()` fires `ended` on the next tick, and
 * MusicPlayer's `ended` handler advances to the next track — which plays,
 * ends, and advances again, as fast as the event loop will go. A real element
 * makes that loop harmless by taking three minutes over each track; this one
 * makes it a spin that never stops.
 *
 * Left running it kept the process alive forever, which is why the whole
 * suite needed `--test-force-exit`, which in turn is what let the runner kill
 * files mid-execution and silently drop ten tests a run. One unstopped
 * playlist in one test file cost the suite its trustworthiness.
 */
const startedPlayers: MusicPlayer[] = [];
function makeMusic(): MusicPlayer {
  const m = new MusicPlayer(makeMixer());
  startedPlayers.push(m);
  return m;
}

afterEach(() => {
  for (const m of startedPlayers.splice(0)) m.dispose();
});

/** Minimal HTMLAudioElement stand-in. Resolves playback immediately. */
class FakeAudio {
  src = "";
  crossOrigin: string | null = null;
  preload = "";
  loop = false;
  paused = true;
  ended = false;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    counts.audioElements++;
  }
  async play(): Promise<void> {
    plays++;
    this.paused = false;
    this.ended = false;
    // Fire `ended` on a later turn, the way a real element would.
    setTimeout(() => {
      this.ended = true;
      this.paused = true;
      this.onended?.();
    }, 0);
  }
  pause(): void { this.paused = true; }
  load(): void { /* no-op */ }
  removeAttribute(): void { this.src = ""; }
}

function makeMixer(): AudioMixer {
  const node = { connect: () => {}, disconnect: () => {} };
  const ctx = {
    state: "running",
    currentTime: 0,
    createMediaElementSource: () => {
      counts.sourceNodes++;
      return node;
    },
    createGain: () => ({
      ...node,
      gain: { value: 1, cancelScheduledValues: () => {}, setValueAtTime: () => {}, setValueCurveAtTime: () => {} }
    })
  };
  return {
    context: () => ctx,
    voiceBus: () => node,
    musicBus: () => node,
    radioBus: () => node,
    duck: () => {},
    unduck: () => {},
    silenceMusic: (on: boolean) => { silenced.push(on); }
  } as unknown as AudioMixer;
}

beforeEach(() => {
  counts = { audioElements: 0, sourceNodes: 0 };
  silenced = [];
  (globalThis as { Audio?: unknown }).Audio = FakeAudio;
});

const script = (n: number): PhraseScript =>
  Array.from({ length: n }, (_, i) => ({
    clip: { src: `/assets/narration/clip${i}.mp3`, text: "", confidence: "confirmed" as const },
    fallbackText: ""
  }));

test("PhraseSequencer reuses one element and one source node across many clips", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script(12));
  assert.equal(counts.sourceNodes, 1, `created ${counts.sourceNodes} source nodes for 12 clips`);
  assert.equal(counts.audioElements, 1, `created ${counts.audioElements} audio elements for 12 clips`);
});

test("PhraseSequencer reuses the node across separate play() calls", async () => {
  const seq = new PhraseSequencer(makeMixer());
  for (let i = 0; i < 8; i++) await seq.play(script(3));
  assert.equal(counts.sourceNodes, 1, "a new scene must not mint a new source node");
  assert.equal(counts.audioElements, 1);
});

test("PhraseSequencer.playOne shares the same node as play()", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script(2));
  await seq.playOne("/assets/shared/sounds/TWC_Mnemonic.mp3");
  await seq.playOne("/assets/shared/sounds/severe_weather_tone.mp3");
  assert.equal(counts.sourceNodes, 1);
});

test("stop() does not discard the shared node", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script(2));
  seq.stop();
  await seq.play(script(2));
  assert.equal(counts.sourceNodes, 1, "stop() must not force a rebuild");
});

test("MusicPlayer reuses its two elements and nodes, one fading in as the other fades out, across track changes", async () => {
  const music = makeMusic();
  await music.start();
  for (let i = 0; i < 10; i++) await music.skip();
  assert.equal(counts.sourceNodes, 2, `created ${counts.sourceNodes} source nodes across 11 tracks`);
  assert.equal(counts.audioElements, 2);
});

test("MusicPlayer stop/start cycles do not leak nodes", async () => {
  const music = makeMusic();
  await music.start();
  for (let i = 0; i < 5; i++) {
    music.setEnabled(false);
    music.setEnabled(true);
  }
  assert.equal(counts.sourceNodes, 2, "Ctrl+M toggling must not mint nodes");
});

test("dispose() releases the shared node so a new one can be built", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script(2));
  assert.equal(counts.sourceNodes, 1);
  seq.dispose();
  await seq.play(script(2));
  assert.equal(counts.sourceNodes, 2, "after dispose the next play rebuilds exactly once");
});

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("closed to the tray, the music fades and stops, plays nothing more, and comes back on reopening", async () => {
  const music = makeMusic();
  await music.start();
  music.suspend(0.01);
  assert.deepEqual(silenced, [true]);
  await tick(40);
  assert.equal(music.current(), null, "stopped once the fade is done");
  await music.skip();
  assert.equal(music.current(), null, "nothing starts while in the background");
  music.resume();
  assert.deepEqual(silenced, [true, false]);
  await tick(0);
  assert.notEqual(music.current(), null, "a track again on reopening");
  assert.equal(counts.sourceNodes, 2);
});

test("reopened before the fade ends, the music carries on rather than stopping", async () => {
  const music = makeMusic();
  await music.start();
  music.suspend(0.05);
  music.resume();
  await tick(80);
  assert.notEqual(music.current(), null);
  assert.deepEqual(silenced, [true, false]);
});

test("a track that ends during the fade doesn't leave the music silent on reopening", async () => {
  const music = makeMusic();
  await music.start();
  music.suspend(5); // a long fade: the track ends inside it
  await tick(10);
  const before = plays;
  music.resume();
  await tick(0);
  assert.ok(plays > before, "the next track plays");
});

test("near a track's end the next fades in on the other element, and the first stops once faded out", async () => {
  const gains: Array<{ to: number; seconds: number }> = [];
  const mixer = makeMixer();
  const ctx = mixer.context() as unknown as { createGain: () => unknown };
  ctx.createGain = () => {
    const g = {
      value: 1,
      cancelScheduledValues: () => {},
      setValueAtTime: (v: number) => { g.value = v; gains.push({ to: v, seconds: 0 }); },
      setValueCurveAtTime: (c: Float32Array, _t: number, s: number) => { g.value = c[c.length - 1]; gains.push({ to: c[c.length - 1], seconds: s }); }
    };
    return { connect: () => {}, disconnect: () => {}, gain: g };
  };
  const music = new MusicPlayer(mixer);
  startedPlayers.push(music);
  // Long tracks: the fake's own ended would otherwise move on first.
  const RealAudio = (globalThis as { Audio?: unknown }).Audio as typeof FakeAudio;
  const els: Array<FakeAudio & { ontimeupdate?: () => void; duration?: number; currentTime?: number }> = [];
  (globalThis as { Audio?: unknown }).Audio = class extends RealAudio {
    duration = 180;
    currentTime = 0;
    ontimeupdate: (() => void) | null = null;
    constructor() { super(); els.push(this); }
    async play(): Promise<void> { plays++; this.paused = false; }
  };
  const before = plays;
  await music.start();
  const [a, b] = els;
  const first = music.current();
  a.currentTime = 178;
  a.ontimeupdate?.();
  assert.equal(a.paused, false, "still playing, fading out");
  assert.equal(b.paused, false, "the next fading in");
  assert.notEqual(music.current(), first);
  assert.deepEqual(gains.slice(-2).map((g) => [g.to, g.seconds]), [[0, XFADE_S], [1, XFADE_S]]);
  a.ontimeupdate?.();
  assert.equal(plays - before, 2, "the fade starts once");
  music.stop();
  assert.ok(a.paused && b.paused, "stop cuts both");
});
