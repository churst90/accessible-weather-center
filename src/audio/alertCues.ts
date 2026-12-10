/**
 * The alert sounds, one per level, synthesized.
 *
 * The level is in the number of beeps, which can be counted with hearing loss,
 * over speech and on laptop speakers, and which matches Weatherscan's own
 * 1-, 2- and 4-beep crawl tiers. Pitch contour is second: rising for a watch,
 * falling for an all-clear.
 *
 * Rules every cue keeps (tests/alertCues.test.ts checks them):
 *   - Fundamentals between 500 and 2000 Hz. High pitches go first with
 *     hearing loss, and low ones vanish on small speakers.
 *   - Nothing within 50 Hz of 853, 960 or 1050 Hz. Those are the Emergency
 *     Alert System's two-tone attention signal and NOAA Weather Radio's alarm
 *     tone. The app also plays live NWR, so its own sound must never be
 *     mistaken for the radio's.
 *   - Under two seconds, and never looped, so the narrator follows quickly.
 *   - Odd harmonics with a rolloff, rather than a pure sine, so the cue cuts
 *     through speech and survives a laptop speaker. Built from a few
 *     partials, so nothing aliases. The radar's sounds are the exception:
 *     plain sine, triangle and sawtooth waves, cut short of aliasing.
 *
 * Pure: returns samples. AlertTones plays them, and
 * scripts/render-alert-cues.mjs writes them to WAV files for listening.
 */

export type CueLevel = "emergency" | "actNow" | "prepare" | "watch" | "advisory" | "discussion" | "forecastDiscussion" | "outlook" | "tropical" | "river" | "earthquake" | "aurora" | "radar" | "radarCritical" | "radarUrgent" | "radarEstimate" | "radarUpdate" | "radarOffline" | "stormReport" | "tornadoReport" | "update" | "allClear";

export const CUE_LEVELS: readonly CueLevel[] = ["emergency", "actNow", "prepare", "watch", "advisory", "discussion", "forecastDiscussion", "outlook", "tropical", "river", "earthquake", "aurora", "radar", "radarCritical", "radarUrgent", "radarEstimate", "radarUpdate", "radarOffline", "stormReport", "tornadoReport", "update", "allClear"];

/** What each sound is and means, for Settings' samples and for Help. */
export const CUE_GUIDE: ReadonlyArray<{ level: CueLevel; name: string; sound: string; meaning: string }> = [
  { level: "emergency", name: "Emergency", sound: "A rising sweep, then eight fast high-low beeps",
    meaning: "A Tornado or Flash Flood Emergency, or a destructive or particularly dangerous warning" },
  { level: "actNow", name: "Act now", sound: "Four high-low beeps",
    meaning: "Tornado, severe thunderstorm, flash flood and other short-notice warnings" },
  { level: "prepare", name: "Prepare", sound: "Two steady low beeps",
    meaning: "Other warnings, such as winter storm or flood warnings, and particularly dangerous watches" },
  { level: "watch", name: "Watch", sound: "Two rising notes",
    meaning: "Watches: conditions favor the hazard" },
  { level: "advisory", name: "Advisory", sound: "One soft high chime",
    meaning: "Advisories and statements, and a warning extended" },
  { level: "discussion", name: "Mesoscale discussion", sound: "One soft low chime",
    meaning: "A mesoscale discussion covers one of your places: forecasters are watching it, and a watch may follow" },
  { level: "forecastDiscussion", name: "Forecast discussion", sound: "One short, soft middle tick",
    meaning: "Your forecast office has written a new forecast discussion for a place you switched on. Routine: a few times a day" },
  { level: "outlook", name: "Storm or fire outlook", sound: "One soft, open two-note chord",
    meaning: "The Storm Prediction Center's severe storm risk or fire weather risk for one of your places, today or in the next few days, is new or has changed. Planning, not a warning" },
  { level: "tropical", name: "Hurricane", sound: "Four quick soft notes that rise, then curl back down",
    meaning: "A hurricane or tropical storm is forecast to come within 500 miles of one of your places, or nearer, or has strengthened or weakened. Its watches and warnings come as alerts" },
  { level: "river", name: "River flood", sound: "Three soft notes stepping up, like rising water",
    meaning: "A river or tide gauge near one of your places is flooding or forecast to, is worse, or is over. Its flood warnings come as alerts" },
  { level: "earthquake", name: "Earthquake", sound: "One soft chime that falls",
    meaning: "An earthquake has happened near one of your places. Told after it, so not a warning of shaking" },
  { level: "aurora", name: "Northern lights", sound: "One soft chime that rises slowly",
    meaning: "The northern lights may be visible from home now: the sky is dark and mostly clear" },
  { level: "radar", name: "Radar", sound: "One smooth beep, then a tick",
    meaning: "The app's radar sees a storm heading for home, a new one, or one that has grown stronger. Its own reading of the radar, not a warning" },
  { level: "radarCritical", name: "Radar: tornado signs", sound: "Three buzzing beeps, then a tick",
    meaning: "A radar sees debris, a tornado signature, or rotation down to its lowest scan: signs of a possible tornado. The radar's reading, not a warning: a tornado warning comes as an alert" },
  { level: "radarUrgent", name: "Radar: urgent", sound: "Two buzzing beeps, then a tick",
    meaning: "A radar sees strong rotation, rotation growing stronger, a tornado signature high in a storm, a bow echo with strong winds, or large hail" },
  { level: "radarEstimate", name: "NOAA estimate: urgent", sound: "Two buzzing beeps, with no tick",
    meaning: "NOAA's radar mosaic estimates giant hail or tracked strong rotation near one of your places, NOAA's storm model gives a storm a high chance of a tornado, or the weather satellite sees lightning within about 3 miles. Without the tick: NOAA's estimate, not one radar's reading" },
  { level: "radarUpdate", name: "Radar: update", sound: "One soft hollow beep",
    meaning: "A tornado signature or debris the radar told you about is no longer seen, a radar is sending again, or several of the radar's notices were gathered into one on a busy day" },
  { level: "radarOffline", name: "Radar: stopped", sound: "Two soft hollow beeps",
    meaning: "One of the radars you rely on has stopped sending scans. Its silence doesn't mean the storms have gone" },
  { level: "stormReport", name: "Storm report", sound: "Two quick knocks",
    meaning: "Someone reported a funnel cloud, a waterspout, hail, damaging wind, flash flooding or a debris flow to the Weather Service near one of your places. It has already happened: a report, not a warning" },
  { level: "tornadoReport", name: "Tornado report", sound: "Two quick knocks, twice, a little louder",
    meaning: "Someone reported a tornado to the Weather Service near one of your places. A report of what was seen, not a warning: a tornado warning comes as an alert" },
  { level: "update", name: "Update", sound: "Two soft chimes, the second an octave higher",
    meaning: "A new version of the app is ready to install, from Settings, on the Updates and media tab" },
  { level: "allClear", name: "All clear", sound: "Two falling chimes",
    meaning: "A warning was cancelled or has ended" }
];

export interface Note {
  /** Start, seconds. */
  at: number;
  dur: number;
  /** Fundamental, Hz. With `to`, a sweep from `hz` to `to`. */
  hz: number;
  to?: number;
  /** Peak level, 0-1. */
  gain: number;
  /** Relative strengths of harmonics 1, 3, 5, 7. */
  partials: readonly number[];
  /** "beep": held, then released. "bell": struck, then decays. "tick": a
   *  bell too short to ring. */
  shape: "beep" | "bell" | "tick";
  /** A plain waveform in place of `partials`, as the radar's sounds use. */
  wave?: Wave;
}

type Wave = "sine" | "triangle" | "saw";

const BRIGHT = [1, 0.33, 0.15, 0.07];
const MELLOW = [1, 0.18, 0.05];
const SOFT = [1, 0.08];

function beeps(start: number, pitches: readonly number[], on: number, gap: number, gain: number, partials = BRIGHT): Note[] {
  return pitches.map((hz, i) => ({ at: start + i * (on + gap), dur: on, hz, gain, partials, shape: "beep" as const }));
}

const ACT_NOW_PITCHES = [1175, 784, 1175, 784];

/** The radar's beep: C sharp, as its old ping was: clear of the NWR tone a
 *  semitone below, and of every warning's and report's note. */
const RADAR_HZ = 1109;

/**
 * The radar's sounds are one pattern: `count` even beeps on one note, as
 * the EAS's attention signal is a plain repeated beep. The count is how
 * urgent: one routine, two urgent, three for a tornado's signs. The
 * waveform is the kind: a smooth sine for routine news, a buzzing sawtooth
 * for urgent news, a soft hollow triangle for the radar's own updates. A
 * short tick after the beeps marks the radar's own reading; NOAA's mosaic,
 * its storm model and the satellite have none.
 */
function radarBeeps(count: number, wave: Wave, tick: boolean): Note[] {
  const gain = { sine: 0.4, saw: 0.45, triangle: 0.4 }[wave];
  const out: Note[] = Array.from({ length: count }, (_, i) => ({ at: i * 0.26, dur: 0.16, hz: RADAR_HZ, gain, partials: [], wave, shape: "beep" as const }));
  if (tick) out.push({ at: count * 0.26 + 0.1, dur: 0.05, hz: 1661, gain: 0.3, partials: [], wave: "sine", shape: "tick" });
  return out;
}

/** The notes of each cue. */
export function cueNotes(level: CueLevel): Note[] {
  switch (level) {
    case "emergency": {
      // A rising sweep, then the act-now pattern twice, faster.
      const sweep: Note = { at: 0, dur: 0.4, hz: 600, to: 1500, gain: 0.85, partials: BRIGHT, shape: "beep" };
      return [sweep, ...beeps(0.5, ACT_NOW_PITCHES, 0.1, 0.06, 0.9), ...beeps(1.34, ACT_NOW_PITCHES, 0.1, 0.06, 0.9)];
    }
    case "actNow":
      return beeps(0, ACT_NOW_PITCHES, 0.13, 0.08, 0.85);
    case "prepare":
      return beeps(0, [660, 660], 0.24, 0.16, 0.7, MELLOW);
    case "watch":
      return [
        { at: 0, dur: 0.22, hz: 587, gain: 0.55, partials: MELLOW, shape: "beep" },
        { at: 0.24, dur: 0.3, hz: 784, gain: 0.55, partials: MELLOW, shape: "beep" }
      ];
    case "advisory":
      return [{ at: 0, dur: 0.7, hz: 1319, gain: 0.45, partials: SOFT, shape: "bell" }];
    // One note, so no more urgent than an advisory, and told from it by
    // pitch: more than an octave lower, and left to ring.
    case "discussion":
      return [{ at: 0, dur: 0.9, hz: 587, gain: 0.45, partials: SOFT, shape: "bell" }];
    // Routine, every few hours, so the quietest and shortest: one held note
    // between the discussion's and the advisory's, a fourth above the one
    // and a sixth below the other, and told from every other chime, which
    // all ring, by stopping almost at once.
    case "forecastDiscussion":
      return [{ at: 0, dur: 0.25, hz: 784, gain: 0.4, partials: SOFT, shape: "bell" }];
    // Days ahead, so no more urgent than a discussion: one strike. Two notes
    // a fifth apart struck together, C and G, an open sound told from every
    // other cue, which all sound one note at a time. Below the
    // discussion's root, held as long.
    case "outlook":
      return [
        { at: 0, dur: 0.9, hz: 523, gain: 0.4, partials: SOFT, shape: "bell" },
        { at: 0, dur: 0.9, hz: 784, gain: 0.3, partials: SOFT, shape: "bell" }
      ];
    // Days off, as an outlook is, so as soft: four quick struck notes, up a
    // third, then curling back below where they began, a swirl. The only
    // cue of more than two notes that isn't a warning's beeps.
    case "tropical":
      return [587, 740, 659, 523].map((hz, i) => ({ at: i * 0.16, dur: 0.4, hz, gain: 0.4, partials: SOFT, shape: "bell" as const }));
    // Rising water: three soft struck notes, each a step up, evenly paced.
    // Told from a watch, which rises in two beeps, by being struck and
    // three; from the hurricane's swirl by never turning back.
    case "river":
      return [523, 587, 659].map((hz, i) => ({ at: i * 0.22, dur: 0.45, hz, gain: 0.4, partials: SOFT, shape: "bell" as const }));
    // One note, like a discussion's, told from every other by its fall: the
    // only falling sweep.
    case "earthquake":
      return [{ at: 0, dur: 1, hz: 698, to: 523, gain: 0.45, partials: SOFT, shape: "bell" }];
    // The earthquake's chime turned over: one soft note rising slowly. The
    // emergency's sweep also rises, but it's loud, bright, a third as long,
    // and followed by eight beeps.
    case "aurora":
      return [{ at: 0, dur: 1.2, hz: 587, to: 784, gain: 0.45, partials: SOFT, shape: "bell" }];
    case "radar":
      return radarBeeps(1, "sine", true);
    case "radarCritical":
      return radarBeeps(3, "saw", true);
    case "radarUrgent":
      return radarBeeps(2, "saw", true);
    case "radarEstimate":
      return radarBeeps(2, "saw", false);
    case "radarUpdate":
      return radarBeeps(1, "triangle", false);
    case "radarOffline":
      return radarBeeps(2, "triangle", false);
    // People on the ground, not the radar or a forecaster: a knock at the
    // door, a pair of quick strikes. A tornado report knocks twice, so the
    // rhythm tells it, not the pitch alone: unlike the radar's even triple
    // and echo, and a warning's held beeps. A little louder, still under a
    // warning.
    case "stormReport":
      return [0, 0.16].map((at) => ({ at, dur: 0.4, hz: 740, gain: 0.5, partials: MELLOW, shape: "bell" as const }));
    case "tornadoReport":
      return [0, 0.16, 0.55, 0.71].map((at) => ({ at, dur: 0.4, hz: 740, gain: 0.6, partials: MELLOW, shape: "bell" as const }));
    // Not the weather at all, so unlike any of it: a leap of an octave, the
    // only interval that wide. Struck and soft, no more urgent than an
    // advisory.
    case "update":
      return [
        { at: 0, dur: 0.5, hz: 659, gain: 0.4, partials: SOFT, shape: "bell" },
        { at: 0.28, dur: 0.8, hz: 1319, gain: 0.35, partials: SOFT, shape: "bell" }
      ];
    case "allClear":
      return [
        { at: 0, dur: 0.45, hz: 784, gain: 0.45, partials: SOFT, shape: "bell" },
        { at: 0.3, dur: 0.7, hz: 587, gain: 0.45, partials: SOFT, shape: "bell" }
      ];
  }
}

export function cueDuration(level: CueLevel): number {
  return Math.max(...cueNotes(level).map((n) => n.at + n.dur));
}

const ATTACK = 0.005;
const RELEASE = 0.02;

function envelope(n: Note, t: number): number {
  if (t < 0 || t > n.dur) return 0;
  const attack = Math.min(1, t / ATTACK);
  if (n.shape === "bell" || n.shape === "tick") return attack * Math.exp((-5 * t) / n.dur);
  return attack * Math.min(1, (n.dur - t) / RELEASE);
}

/** A waveform's harmonics, at most, so the sawtooth buzzes without hiss;
 *  fewer where they'd pass half the sample rate. */
const WAVE_HARMONICS = 8;

/** Each harmonic's number and strength for a waveform, scaled to a peak of 1. */
function series(wave: Wave, hz: number, sampleRate: number): Array<[number, number]> {
  const top = Math.min(WAVE_HARMONICS, Math.floor((0.45 * sampleRate) / hz));
  const out: Array<[number, number]> = [];
  for (let k = 1; k <= top; k++) {
    if (wave === "sine" && k > 1) break;
    if (wave === "saw") out.push([k, 1 / k]);
    else if (k % 2 === 1) out.push([k, wave === "triangle" ? (k % 4 === 1 ? 1 : -1) / (k * k) : 1]);
  }
  let peak = 0;
  for (let i = 0; i < 360; i++) peak = Math.max(peak, Math.abs(out.reduce((v, [k, a]) => v + a * Math.sin((k * i * Math.PI) / 180), 0)));
  return out.map(([k, a]) => [k, a / peak]);
}

/** Mono samples of one cue at `sampleRate`, peak below 1. */
export function renderCue(level: CueLevel, sampleRate: number): Float32Array {
  const notes = cueNotes(level);
  const out = new Float32Array(Math.ceil(cueDuration(level) * sampleRate) + 1);
  for (const n of notes) {
    const harmonics: Array<[number, number]> = n.wave
      ? series(n.wave, Math.max(n.hz, n.to ?? n.hz), sampleRate)
      : n.partials.map((a, k) => [2 * k + 1, a / n.partials.reduce((x, y) => x + y, 0)]);
    const first = Math.floor(n.at * sampleRate);
    const count = Math.ceil(n.dur * sampleRate);
    let phase = 0;
    for (let i = 0; i < count && first + i < out.length; i++) {
      const t = i / sampleRate;
      const hz = n.to ? n.hz + (n.to - n.hz) * (t / n.dur) : n.hz;
      phase += (2 * Math.PI * hz) / sampleRate;
      let v = 0;
      for (const [k, a] of harmonics) v += a * Math.sin(k * phase);
      out[first + i] += n.gain * envelope(n, t) * v;
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak;
  return out;
}
