import type { AudioMixer } from "./AudioMixer";
import { renderCue, type CueLevel } from "./alertCues";
import { getNamedClip } from "./manifests/clipSchema";
import type { NarratorId } from "./manifests/narratorSchema";

/**
 * Plays the alert sounds (alertCues.ts) on the mixer's alert bus.
 *
 * Not through the PhraseSequencer. Entering the alerts scene stops the
 * sequencer, so a sound played there was cut a few hundred milliseconds in.
 * Here each sound is its own buffer source, and nothing but its own end
 * stops it.
 *
 * We never play the EAS Attention Signal (47 CFR §11.45) or NOAA Weather
 * Radio's 1050 Hz alarm, and the synthesized sounds keep clear of both.
 */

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
}

export class AlertTones {
  private synth = new Map<CueLevel, AudioBuffer>();
  /** Recorded beeps by URL. A failed load is cached too, as null: the web
   *  build has no recordings, and it should not ask again every alert. */
  private recorded = new Map<string, Promise<AudioBuffer | null>>();
  /** The sound playing now. A new one cuts it off rather than playing over it. */
  private playing: AudioBufferSourceNode | null = null;

  constructor(private readonly mixer: AudioMixer) {}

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
    const buffer = (opts.machineSrc && (await this.load(opts.machineSrc))) || this.synthesized(ctx, level);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.mixer.alertBus());
    try { this.playing?.stop(); } catch { /* never started */ }
    this.playing = src;
    this.mixer.holdForAlert();
    try {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, (buffer.duration + 0.5) * 1000);
        src.onended = () => { clearTimeout(timer); resolve(); };
        src.start();
      });
    } finally {
      this.mixer.releaseAlert();
      src.disconnect();
      if (this.playing === src) this.playing = null;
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
