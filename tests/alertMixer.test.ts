import { test } from "node:test";
import assert from "node:assert/strict";
import { AudioMixer } from "../src/audio/AudioMixer";
import { machineBeepSrc } from "../src/audio/AlertTones";

/** A gain node that remembers where it was last told to go. */
class FakeGain {
  target = 1;
  gain = {
    value: 1,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    linearRampToValueAtTime: (v: number) => { this.target = v; this.gain.value = v; }
  };
  connect() {}
}

function mixer() {
  const gains: FakeGain[] = [];
  class FakeContext {
    currentTime = 0;
    destination = {};
    createGain() { const g = new FakeGain(); gains.push(g); return g; }
  }
  (globalThis as { window?: unknown }).window = { AudioContext: FakeContext };
  const m = new AudioMixer();
  m.ensureStarted();
  const [music, voice, radio] = gains;
  return { m, music, voice, radio };
}

test("an alert sound holds music, voice and radio down, and lets them back up after", () => {
  const { m, music, voice, radio } = mixer();
  m.setMusicLevel(0.6);
  m.setRadioLevel(0.5);
  m.holdForAlert();
  assert.ok(music.target <= 0.15 && voice.target <= 0.15 && radio.target <= 0.15);
  m.releaseAlert();
  assert.equal(music.target, 0.6);
  assert.equal(voice.target, 1);
  assert.equal(radio.target, 0.5);
});

test("narration ending under an alert sound does not bring the music back up", () => {
  const { m, music } = mixer();
  m.setMusicLevel(0.6);
  m.duck();
  m.holdForAlert();
  m.unduck();
  assert.ok(music.target <= 0.15, "still held for the alert");
  m.releaseAlert();
  assert.equal(music.target, 0.6);
});

test("two overlapping alert sounds release only when both have", () => {
  const { m, radio } = mixer();
  m.setRadioLevel(0.5);
  m.holdForAlert();
  m.holdForAlert();
  m.releaseAlert();
  assert.ok(radio.target <= 0.15);
  m.releaseAlert();
  m.releaseAlert(); // one too many is harmless
  assert.equal(radio.target, 0.5);
});

test("a volume change during an alert sound waits for its end", () => {
  const { m, radio, music } = mixer();
  m.holdForAlert();
  m.setRadioLevel(0.9);
  m.setMusicLevel(0.9);
  assert.ok(radio.target <= 0.15 && music.target <= 0.15);
  m.releaseAlert();
  assert.equal(radio.target, 0.9);
  assert.equal(music.target, 0.9);
});

test("in the background the music stays silent through volume, narration and alerts, and comes back at the user's level", () => {
  const { m, music, voice } = mixer();
  m.setMusicLevel(0.6);
  m.silenceMusic(true, 1.5);
  assert.equal(music.target, 0);
  m.setMusicLevel(0.8);
  m.duck();
  m.unduck();
  m.holdForAlert();
  m.releaseAlert();
  assert.equal(music.target, 0, "nothing brings it back but leaving the background");
  assert.equal(voice.target, 1, "alert sounds still play");
  m.silenceMusic(false, 0.5);
  assert.equal(music.target, 0.8);
});

test("the machine's own beeps: what each voice recorded, and nothing it did not", () => {
  assert.match(machineBeepSrc("allan-jackson", "actNow")!, /severe_weather_tone\.mp3$/);
  assert.match(machineBeepSrc("allan-jackson", "prepare")!, /severe_weather_tone\.mp3$/);
  assert.equal(machineBeepSrc("allan-jackson", "watch"), null);
  assert.match(machineBeepSrc("jim-cantore", "emergency")!, /4_Beep\.mp3$/);
  assert.match(machineBeepSrc("jim-cantore", "prepare")!, /2_Beep\.mp3$/);
  assert.match(machineBeepSrc("jim-cantore", "watch")!, /1_Beep\.mp3$/);
  for (const level of ["advisory", "allClear"] as const) {
    assert.equal(machineBeepSrc("allan-jackson", level), null);
    assert.equal(machineBeepSrc("jim-cantore", level), null);
  }
  assert.equal(machineBeepSrc("silent", "actNow"), null);
});
