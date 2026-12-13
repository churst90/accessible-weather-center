import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { PhraseSequencer } from "../src/audio/PhraseSequencer";
import type { AudioMixer } from "../src/audio/AudioMixer";
import type { PhraseScript } from "../src/audio/PhraseComposer";

/**
 * Gapless narration: clips decoded to AudioBuffers and started on the audio
 * clock one after another, each load begun at once, so nothing waits on a
 * fetch between clips. The fake context's clock is the wall clock.
 */

interface Started { src: string; at: number; stopped: boolean }
let started: Started[] = [];
let fetched: string[] = [];
let elementPlayed: string[] = [];
const DURATION: Record<string, number> = { "/intro.mp3": 0.05, "/72.mp3": 0.03, "/sunny.mp3": 0.04 };
const t0 = Date.now();

class FakeAudio {
  src = "";
  crossOrigin: string | null = null;
  preload = "";
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  async play(): Promise<void> {
    const mine = this.src;
    elementPlayed.push(mine);
    setTimeout(() => this.onended?.(), 5);
  }
  pause(): void {}
}

function makeMixer(state = "running"): AudioMixer {
  const node = { connect: () => {}, disconnect: () => {} };
  const ctx = {
    state,
    get currentTime() { return (Date.now() - t0) / 1000; },
    createMediaElementSource: () => node,
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const src = new TextDecoder().decode(bytes);
      if (src === "/broken.mp3") throw new Error("EncodingError");
      return { duration: DURATION[src] ?? 0.02, length: 1000, numberOfChannels: 1, src };
    },
    createBufferSource: () => {
      const s = {
        buffer: null as null | { src: string },
        onended: null as null | (() => void),
        connect: () => {},
        disconnect: () => {},
        start(at: number) { started.push((this.rec = { src: this.buffer!.src, at, stopped: false })); },
        stop() { if (this.rec) this.rec.stopped = true; },
        rec: null as Started | null
      };
      return s;
    }
  };
  return { context: () => ctx, voiceBus: () => node, musicBus: () => node,
    radioBus: () => node, duck: () => {}, unduck: () => {} } as unknown as AudioMixer;
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  started = []; fetched = []; elementPlayed = [];
  (globalThis as { Audio?: unknown }).Audio = FakeAudio;
  globalThis.fetch = (async (src: string) => {
    fetched.push(src);
    // Later clips load faster than earlier ones; order must still hold.
    await new Promise((r) => setTimeout(r, src === "/intro.mp3" ? 15 : 1));
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(src).buffer };
  }) as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

const script = (...srcs: string[]): PhraseScript =>
  srcs.map((src) => ({ clip: { src, text: "", confidence: "confirmed" as const }, fallbackText: "" }));

test("clips are started on the clock, each 80 ms after the one before ends, in order", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script("/intro.mp3", "/72.mp3", "/sunny.mp3"));
  assert.deepEqual(started.map((s) => s.src), ["/intro.mp3", "/72.mp3", "/sunny.mp3"]);
  assert.ok(Math.abs(started[1].at - (started[0].at + 0.05 + 0.08)) < 1e-9);
  assert.ok(Math.abs(started[2].at - (started[1].at + 0.03 + 0.08)) < 1e-9);
  assert.deepEqual(elementPlayed, []);
  assert.equal(seq.isPlaying(), false, "done once the last has played");
});

test("a decoded clip is kept and not fetched again", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script("/intro.mp3", "/72.mp3"));
  await seq.play(script("/intro.mp3", "/sunny.mp3"));
  assert.deepEqual(fetched, ["/intro.mp3", "/72.mp3", "/sunny.mp3"]);
});

test("stop() stops what's started and ends play() at once", async () => {
  const seq = new PhraseSequencer(makeMixer());
  const playing = seq.play(script("/intro.mp3", "/72.mp3", "/sunny.mp3"));
  await new Promise((r) => setTimeout(r, 30));
  seq.stop();
  const before = Date.now();
  await playing;
  assert.ok(Date.now() - before < 20);
  assert.ok(started.length > 0 && started.every((s) => s.stopped));
});

test("a clip that won't decode plays through the media element, in its place", async () => {
  const seq = new PhraseSequencer(makeMixer());
  await seq.play(script("/intro.mp3", "/broken.mp3", "/72.mp3"));
  assert.deepEqual(started.map((s) => s.src), ["/intro.mp3", "/72.mp3"]);
  assert.deepEqual(elementPlayed, ["/broken.mp3"]);
  assert.ok(started[1].at > started[0].at + 0.05 + 0.08, "after the element's clip");
  await seq.play(script("/broken.mp3"));
  assert.equal(fetched.filter((s) => s === "/broken.mp3").length, 2, "a failure isn't kept");
});

test("a suspended context plays through the media element", async () => {
  const seq = new PhraseSequencer(makeMixer("suspended"));
  await seq.playOne("/intro.mp3");
  assert.deepEqual(started, []);
  assert.deepEqual(elementPlayed, ["/intro.mp3"]);
});
