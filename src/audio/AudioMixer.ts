/**
 * Web Audio mixer with four buses: music, voice, radio and alert. When voice
 * plays, music ducks to a low gain so the user can always hear narration.
 * The radio bus (NWR Weather Radio stream) is independent — it does not
 * get ducked by voice, because NWR audio is real-time weather information
 * that should remain audible alongside narration.
 *
 * The alert bus carries the alert sounds, at their own volume. While one
 * plays, everything else drops to the duck level, the radio included: an
 * alert sound is two seconds at most, and it must not be mistaken for
 * something inside the music or the broadcast.
 */
export class AudioMixer {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  /** In the background: the music bus is held at nothing. */
  private musicSilenced = false;
  private voiceGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private alertGain: GainNode | null = null;
  private alertLevel = 0.8;
  /** Alert sounds playing now. Each holds the other buses down. */
  private alertHolds = 0;
  private duckLevel = 0.15;
  private musicLevel = 0.6;
  private radioLevel = 0.5;
  /** True while narration holds the music bus down. setMusicLevel() must
   *  respect this — it used to ramp straight back to full volume, so any
   *  settings change mid-narration (volume keys!) surged music over the
   *  voice clips. */
  private ducked = false;

  ensureStarted(): AudioContext {
    if (!this.ctx) {
      const Ctor: typeof AudioContext = (window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
      this.ctx = new Ctor();
      this.musicGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();
      this.radioGain = this.ctx.createGain();
      this.alertGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicLevel;
      this.alertGain.gain.value = this.alertLevel;
      this.voiceGain.gain.value = 1.0;
      this.radioGain.gain.value = this.radioLevel;
      this.musicGain.connect(this.ctx.destination);
      this.voiceGain.connect(this.ctx.destination);
      this.radioGain.connect(this.ctx.destination);
      this.alertGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  context(): AudioContext {
    return this.ensureStarted();
  }

  musicBus(): GainNode {
    this.ensureStarted();
    return this.musicGain!;
  }

  voiceBus(): GainNode {
    this.ensureStarted();
    return this.voiceGain!;
  }

  radioBus(): GainNode {
    this.ensureStarted();
    return this.radioGain!;
  }

  alertBus(): GainNode {
    this.ensureStarted();
    return this.alertGain!;
  }

  duck(): void {
    this.ducked = true;
    this.rampMusicTo(this.musicTarget(), 0.15);
  }

  unduck(): void {
    this.ducked = false;
    this.rampMusicTo(this.musicTarget(), 0.2);
  }

  /**
   * Hold music, voice and radio down for an alert sound. Counted, so two
   * sounds overlapping release only when both have. Separate from duck():
   * narration's unduck() must not bring the music back up under an alert.
   */
  holdForAlert(): void {
    this.alertHolds++;
    if (this.alertHolds === 1) this.applyAll(0.05);
  }

  releaseAlert(): void {
    if (this.alertHolds === 0) return;
    this.alertHolds--;
    if (this.alertHolds === 0) this.applyAll(0.2);
  }

  /**
   * Fade the music to nothing, or back to its level. For the background
   * (the window closed to the tray); separate from the user's level, which
   * it leaves alone.
   */
  silenceMusic(on: boolean, seconds: number): void {
    this.musicSilenced = on;
    this.rampMusicTo(this.musicTarget(), seconds);
  }

  setMusicLevel(v: number): void {
    this.musicLevel = clamp01(v);
    // While narration is ducking, the new user level takes effect only in
    // the duck target; the full level applies at the next unduck().
    this.rampMusicTo(this.musicTarget(), 0.1);
  }

  setRadioLevel(v: number): void {
    this.radioLevel = clamp01(v);
    this.rampTo(this.radioGain, this.radioTarget(), 0.1);
  }

  setAlertLevel(v: number): void {
    this.alertLevel = clamp01(v);
    this.rampTo(this.alertGain, this.alertLevel, 0.1);
  }

  /** Never duck LOUDER than the user's chosen music level. */
  private duckTarget(): number {
    return Math.min(this.duckLevel, this.musicLevel);
  }

  private musicTarget(): number {
    if (this.musicSilenced) return 0;
    return this.ducked || this.alertHolds > 0 ? this.duckTarget() : this.musicLevel;
  }

  private radioTarget(): number {
    return this.alertHolds > 0 ? Math.min(this.duckLevel, this.radioLevel) : this.radioLevel;
  }

  private applyAll(seconds: number): void {
    this.rampMusicTo(this.musicTarget(), seconds);
    this.rampTo(this.radioGain, this.radioTarget(), seconds);
    this.rampTo(this.voiceGain, this.alertHolds > 0 ? this.duckLevel : 1, seconds);
  }

  private rampMusicTo(target: number, seconds: number): void {
    this.rampTo(this.musicGain, target, seconds);
  }

  private rampTo(node: GainNode | null, target: number, seconds: number): void {
    if (!node || !this.ctx) return;
    const gain = node.gain;
    // Anchor the ramp at the current value; without this, rapid
    // duck/unduck/setLevel sequences produce jumpy transitions because
    // linearRamp interpolates from the previous *scheduled* point.
    gain.cancelScheduledValues(this.ctx.currentTime);
    gain.setValueAtTime(gain.value, this.ctx.currentTime);
    gain.linearRampToValueAtTime(target, this.ctx.currentTime + seconds);
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
