import { test } from "node:test";
import assert from "node:assert/strict";
import { CUE_LEVELS, cueDuration, cueNotes, renderCue } from "../src/audio/alertCues";

// The Emergency Alert System's attention pair and NOAA Weather Radio's alarm.
const RESERVED = [853, 960, 1050];

test("every held note sits between 500 and 2000 Hz, clear of the EAS and NWR tones", () => {
  for (const level of CUE_LEVELS) {
    for (const n of cueNotes(level)) {
      for (const hz of [n.hz, n.to ?? n.hz]) {
        assert.ok(hz >= 500 && hz <= 2000, `${level}: ${hz} Hz`);
      }
      // A sweep passes through everything briefly. A held note must not sit on one.
      if (n.to !== undefined) continue;
      for (const r of RESERVED) assert.ok(Math.abs(n.hz - r) > 50, `${level}: ${n.hz} Hz is near ${r} Hz`);
    }
  }
});

test("every cue is under two seconds", () => {
  for (const level of CUE_LEVELS) assert.ok(cueDuration(level) < 2, `${level}: ${cueDuration(level)} s`);
});

test("the level is in the beep count: more urgent, more beeps", () => {
  const count = (l: (typeof CUE_LEVELS)[number]) => cueNotes(l).length;
  assert.ok(count("emergency") > count("actNow"));
  assert.ok(count("actNow") > count("prepare"));
  assert.equal(count("advisory"), 1);
  assert.equal(count("discussion"), 1, "a discussion is no more urgent than an advisory");
  assert.equal(count("forecastDiscussion"), 1, "nor is a forecast discussion");
});

test("a discussion's chime is told from the advisory's by pitch", () => {
  const [d] = cueNotes("discussion");
  const [a] = cueNotes("advisory");
  assert.ok(a.hz / d.hz > 2, "more than an octave apart");
});

test("a forecast discussion's tick sits between the discussion's and the advisory's, and is the quietest and shortest", () => {
  const [f] = cueNotes("forecastDiscussion");
  const [d] = cueNotes("discussion");
  const [a] = cueNotes("advisory");
  assert.equal(f.to, undefined, "held, so not the earthquake's or the aurora's");
  assert.ok(f.hz / d.hz >= 1.3 && a.hz / f.hz >= 1.5, "a fourth or more from each");
  for (const level of CUE_LEVELS) {
    if (level === "forecastDiscussion") continue;
    // By its loudest note: the radar's tick is part of its sound.
    assert.ok(Math.max(...cueNotes(level).map((n) => n.gain)) >= f.gain, `${level} is quieter`);
    for (const n of cueNotes(level)) {
      if (n.shape === "bell") assert.ok(n.dur >= 1.5 * f.dur, `${level} stops as quickly`);
    }
  }
});

test("an earthquake's chime is one note, and falls where nothing else does", () => {
  const notes = cueNotes("earthquake");
  assert.equal(notes.length, 1, "no more urgent than an advisory");
  const [q] = notes;
  assert.ok(q.to !== undefined && q.to < q.hz, "it falls");
  for (const level of CUE_LEVELS) {
    if (level === "earthquake") continue;
    for (const n of cueNotes(level)) assert.ok(n.to === undefined || n.to > n.hz, `${level} also falls`);
  }
});

test("the northern lights' chime is one soft note rising slowly, unlike the emergency's sweep", () => {
  const notes = cueNotes("aurora");
  assert.equal(notes.length, 1, "no more urgent than an advisory");
  const [a] = notes;
  const [e] = cueNotes("emergency");
  assert.ok(a.to !== undefined && a.to > a.hz, "it rises");
  assert.equal(a.shape, "bell");
  assert.ok(a.dur >= 2.5 * e.dur, "far slower than the emergency's sweep");
  assert.ok(a.gain <= 0.5 && e.gain > 0.8, "and far softer");
});

const RADAR = ["radar", "radarCritical", "radarUrgent", "radarEstimate", "radarUpdate", "radarOffline"] as const;
const beepsOf = (level: (typeof RADAR)[number]) => cueNotes(level).filter((n) => n.shape === "beep");
const ticked = (level: (typeof RADAR)[number]) => cueNotes(level).some((n) => n.shape === "tick");

test("the radar's sounds are one pattern: even beeps on one note, nothing else but a tick", () => {
  const [first] = beepsOf("radar");
  for (const level of RADAR) {
    const beeps = beepsOf(level);
    assert.ok(beeps.every((n) => n.hz === first.hz && n.dur === first.dur && n.to === undefined), `${level}: one note, one length`);
    const gaps = beeps.slice(1).map((n, i) => n.at - beeps[i].at);
    assert.ok(gaps.every((g) => g === gaps[0]), `${level}: evenly paced`);
    assert.equal(cueNotes(level).length - beeps.length, ticked(level) ? 1 : 0, `${level}: no other sound`);
  }
});

test("the count of beeps is how urgent: one routine, two urgent, three for a tornado's signs", () => {
  assert.equal(beepsOf("radar").length, 1);
  assert.equal(beepsOf("radarUpdate").length, 1);
  assert.equal(beepsOf("radarUrgent").length, 2);
  assert.equal(beepsOf("radarEstimate").length, 2);
  assert.equal(beepsOf("radarOffline").length, 2);
  assert.equal(beepsOf("radarCritical").length, 3);
});

test("the waveform is the kind: sine for routine, sawtooth for urgent, triangle for the radar's updates", () => {
  const wave = (level: (typeof RADAR)[number]) => new Set(beepsOf(level).map((n) => n.wave));
  assert.deepEqual(wave("radar"), new Set(["sine"]));
  for (const level of ["radarCritical", "radarUrgent", "radarEstimate"] as const) assert.deepEqual(wave(level), new Set(["saw"]), level);
  for (const level of ["radarUpdate", "radarOffline"] as const) assert.deepEqual(wave(level), new Set(["triangle"]), level);
});

test("the tick after the beeps is the radar's own reading: NOAA's estimates and the updates have none", () => {
  for (const level of ["radar", "radarCritical", "radarUrgent"] as const) assert.ok(ticked(level), level);
  for (const level of ["radarEstimate", "radarUpdate", "radarOffline"] as const) assert.ok(!ticked(level), level);
  const notes = cueNotes("radarCritical");
  const tick = notes[notes.length - 1];
  assert.ok(tick.at > Math.max(...beepsOf("radarCritical").map((n) => n.at + n.dur)), "after the beeps");
  assert.ok(tick.gain < beepsOf("radarCritical")[0].gain && tick.dur < 0.1, "short and quieter");
});

test("the radar's beeps are softer than a warning's, and never its high-low pattern", () => {
  for (const level of RADAR) assert.ok(Math.max(...cueNotes(level).map((n) => n.gain)) < cueNotes("actNow")[0].gain, level);
});

test("a storm outlook's chord is struck once, so no more urgent than an advisory, and is the only chord", () => {
  const notes = cueNotes("outlook");
  assert.equal(new Set(notes.map((n) => n.at)).size, 1, "one strike");
  assert.ok(notes.length >= 2, "a chord");
  assert.ok(notes.every((n) => n.to === undefined && n.shape === "bell"));
  for (const level of CUE_LEVELS) {
    if (level === "outlook") continue;
    const starts = cueNotes(level).map((n) => n.at);
    assert.equal(new Set(starts).size, starts.length, `${level} also sounds two notes at once`);
  }
});

test("a hurricane's swirl rises, then curls back below where it began, softly", () => {
  const notes = cueNotes("tropical");
  const hz = notes.map((n) => n.hz);
  assert.ok(notes.length >= 3, "more than a chime");
  assert.ok(hz[1] > hz[0], "rises");
  assert.ok(hz[hz.length - 1] < hz[0], "and ends below its start");
  assert.ok(notes.every((n) => n.shape === "bell" && n.to === undefined), "struck, never beeped like a warning");
  assert.ok(Math.max(...notes.map((n) => n.gain)) <= cueNotes("advisory")[0].gain, "no louder than an advisory");
});

test("a river flood is water rising: struck notes, each a step up, never turning back", () => {
  const notes = cueNotes("river");
  const hz = notes.map((n) => n.hz);
  assert.equal(notes.length, 3, "more than a watch's two");
  assert.ok(hz.every((h, i) => i === 0 || h > hz[i - 1]), "each higher");
  assert.ok(notes.every((n) => n.shape === "bell" && n.to === undefined), "struck, never beeped like a warning");
  assert.ok(Math.max(...notes.map((n) => n.gain)) <= cueNotes("advisory")[0].gain, "no louder than an advisory");
});

test("a watch rises and an all-clear falls", () => {
  const [w1, w2] = cueNotes("watch");
  assert.ok(w2.hz > w1.hz);
  const [c1, c2] = cueNotes("allClear");
  assert.ok(c2.hz < c1.hz);
});

test("rendered samples never clip and are not silent", () => {
  for (const level of CUE_LEVELS) {
    const s = renderCue(level, 22050);
    let peak = 0;
    for (const v of s) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.3 && peak <= 0.95, `${level}: peak ${peak}`);
  }
});

test("a storm report knocks twice, a tornado report two pairs: told by rhythm from each other, the radar and a warning", () => {
  const knock = cueNotes("stormReport");
  const tornado = cueNotes("tornadoReport");
  assert.equal(knock.length, 2);
  assert.equal(tornado.length, 4);
  assert.ok([...knock, ...tornado].every((n) => n.shape === "bell" && n.hz === knock[0].hz), "struck, one note");
  const gaps = tornado.slice(1).map((n, i) => n.at - tornado[i].at);
  assert.ok(gaps[1] > 2 * gaps[0] && gaps[1] > 2 * gaps[2], "two pairs, with a pause between");
  assert.notEqual(knock[0].hz, cueNotes("radar")[0].hz, "not the radar's beep");
  assert.ok(tornado[0].gain > knock[0].gain, "a tornado report a little louder");
  assert.ok(tornado[0].gain < cueNotes("actNow")[0].gain, "still under a warning");
});
