import type { AudioMixer } from "./AudioMixer";
import { renderCue, type CueLevel } from "./alertCues";
import { getNamedClip } from "./manifests/clipSchema";
import type { NarratorId } from "./manifests/narratorSchema";
import { voiceSrc, type VoiceLine } from "./voiceLines";

/**
 * Plays the alert sounds (alertCues.ts) on the mixer's alert bus.
 *
 * Not through the PhraseSequencer. Entering the alerts scene stops the
 * sequencer, so a sound played there was cut a few hundred milliseconds in.
 * Here each sound is its own buffer source, and nothing but its own end
 * stops it.
 *
 * After the sound, its recorded line (voiceLines.ts): VOICE_GAP_S after it,
 * and LINE_GAP_S between the lines when there are two, as "Tornado
 * warning." "Has ended." Only while the window is closed (setLines): open,
 * the scenes' narration and the screen reader say it, and the line would
 * talk over them, so opening it stops one that's playing. A line that won't load is left out, and
 * the sound plays alone.
 *
 * We never play the EAS Attention Signal (47 CFR §11.45) or NOAA Weather
 * Radio's 1050 Hz alarm, and the synthesized sounds keep clear of both.
 */

/** Silence between the sound and its line, and between two lines. */
export const VOICE_GAP_S = 0.15;
export const LINE_GAP_S = 0.1;

const JC_CRAWL = "/assets/shared/narration/Jim Cantore/Crawl audio";

/**
 * The beep a machine's own voice recorded for a level, or null to use the
 * synthesized sound. Allan Jackson's machines used the NWS four-beep for
 * every warning; Jim Cantore's crawl has 4-, 2- and 1-beep tiers. Neither
 * recorded an advisory or all-clear sound.
 */
export function machineBeepSrc(voice: NarratorId, level: CueLevel): string | null {
  if (voice === "allan-jackson") {
    if (level === "emergency" || level === "actNow" || level === "prepare") return getNamedClip("warning_beep")?.src ?? null;
    return null;
  }
  if (voice === "jim-cantore") {
    const tier: Partial<Record<CueLevel, number>> = { emergency: 4, actNow: 4, prepare: 2, watch: 1 };
    return tier[level] ? `${JC_CRAWL}/${tier[level]}_Beep.mp3` : null;
  }
  return null;
}

export interface CueOptions {
  /** Play this recorded beep instead, if it loads. */
  machineSrc?: string | null;
  /** The lines to say after it, in order. */
  voice?: readonly VoiceLine[];
}

export class AlertTones {
  private synth = new Map<CueLevel, AudioBuffer>();
  /** Recorded beeps by URL. A failed load is cached too, as null: the web
   *  build has no recordings, and it should not ask again every alert. */
  private recorded = new Map<string, Promise<AudioBuffer | null>>();
  /** The sound playing now, and its lines. A new one cuts them off rather than playing over them. */
  private playing: AudioBufferSourceNode[] = [];
  /** Whether the lines are said: only while the window is closed. */
  private lines = false;

  constructor(private readonly mixer: AudioMixer) {}

  /** Say the lines after the sounds from now on, or not. Not: the lines playing stop too. */
  setLines(on: boolean): void {
    this.lines = on;
    if (on) return;
    for (const src of this.playing.slice(1)) {
      try { src.stop(); } catch { /* never started */ }
    }
  }

  /**
   * Play one alert sound. Resolves when it has finished, or a little after
   * it should have: a suspended AudioContext never fires `ended`, and the
   * caller waits on this before it changes scene.
   */
  async playCue(level: CueLevel, opts: CueOptions = {}): Promise<void> {
    const ctx = this.mixer.context();
    // Chromium starts a context suspended until a user gesture. A sample
    // button is one; an alert is not, and then the timeout below stands in.
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const [machine, ...lines] = await Promise.all([
      opts.machineSrc ? this.load(opts.machineSrc) : Promise.resolve(null),
      ...(this.lines ? opts.voice ?? [] : []).map((id) => this.load(voiceSrc(id)))
    ]);
    const parts = [machine || this.synthesized(ctx, level), ...lines.filter((b): b is AudioBuffer => b !== null)];
    for (const src of this.playing) {
      try { src.stop(); } catch { /* never started */ }
    }
    const sources = parts.map((buffer) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.mixer.alertBus());
      return src;
    });
    this.playing = sources;
    this.mixer.holdForAlert();
    try {
      await new Promise<void>((resolve) => {
        let at = ctx.currentTime;
        sources.forEach((src, i) => {
          if (i > 0) at += i === 1 ? VOICE_GAP_S : LINE_GAP_S;
          src.start(at);
          at += src.buffer!.duration;
        });
        const last = sources[sources.length - 1];
        const timer = setTimeout(resolve, (at - ctx.currentTime + 0.5) * 1000);
        last.onended = () => { clearTimeout(timer); resolve(); };
      });
    } finally {
      this.mixer.releaseAlert();
      for (const src of sources) src.disconnect();
      if (this.playing === sources) this.playing = [];
    }
  }

  private synthesized(ctx: AudioContext, level: CueLevel): AudioBuffer {
    let b = this.synth.get(level);
    if (!b) {
      const samples = renderCue(level, ctx.sampleRate);
      b = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      b.getChannelData(0).set(samples);
      this.synth.set(level, b);
    }
    return b;
  }

  private load(url: string): Promise<AudioBuffer | null> {
    let p = this.recorded.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((bytes) => this.mixer.context().decodeAudioData(bytes))
        .catch(() => null);
      this.recorded.set(url, p);
    }
    return p;
  }
}
