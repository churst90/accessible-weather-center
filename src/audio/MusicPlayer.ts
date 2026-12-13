import type { AudioMixer } from "./AudioMixer";
import { musicCatalog, type MusicTrack } from "./manifests/musicCatalog";

/**
 * Continuous-shuffle music player. Plays the catalog in random order
 * end-to-end, completely independent of the scene loop. When a track ends,
 * the next track in the shuffled queue starts. When the queue empties, it's
 * reshuffled and playback continues.
 *
 * The original Weatherscan music behavior was *exactly this*: a continuous
 * background shuffle that the on-screen flavor cycle had no influence over.
 * Don't reintroduce mood-per-scene without a real reason — it makes the
 * music feel scrubby on a cycle this short.
 *
 * Master enable/disable still applies. Calling start() again after stop()
 * resumes from a freshly shuffled queue.
 *
 * Crossfaded: XFADE_S before a track ends, the next starts on the other of
 * two elements and comes up as this one goes down, each through its own
 * gain. A skip, a start or a track too short to fade cuts straight over.
 */
export class MusicPlayer {
  /** The element playing now: one of `slots`. */
  private element: HTMLAudioElement | null = null;
  private slots: Slot[] = [];
  private active = 0;
  /** The fading-out track's end, so stop() can cut it. */
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private currentTrack: MusicTrack | null = null;
  private enabled = true;
  private started = false;
  /** In the background (closed to the tray): quiet until resumed, whatever
   *  the setting says. The setting is the user's; this is the window's. */
  private suspended = false;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly fullCatalog: MusicTrack[] = musicCatalog();
  private catalog: MusicTrack[] = [...this.fullCatalog];
  private queue: MusicTrack[] = [];
  private lastTagKey = "";
  // Increments on every playTrack / stop so a late-resolving play() from a
  // prior advance knows it's been superseded and should clean itself up
  // instead of overwriting this.element.
  private generation = 0;

  constructor(private readonly mixer: AudioMixer) {
    this.reshuffle();
  }

  /**
   * Filter the catalog to tracks matching the given mood tags.
   * Called when the theme changes. If tags haven't changed, no-op.
   */
  setMusicTags(tags: string[]): void {
    const key = tags.slice().sort().join(",");
    if (key === this.lastTagKey) return;
    this.lastTagKey = key;

    if (tags.length === 0) {
      this.catalog = [...this.fullCatalog];
    } else {
      const filtered = this.fullCatalog.filter((t) =>
        t.moods.some((m) => tags.includes(m))
      );
      this.catalog = filtered.length > 0 ? filtered : [...this.fullCatalog];
    }
    // Only rebuild the queue if we're not mid-playback. If we are, the
    // next advance() after the current track ends will pull from the
    // updated catalog automatically.
    if (!this.element || this.element.paused) {
      this.reshuffle();
    } else {
      // Drain current queue and re-fill from new catalog so the next
      // track comes from the right pool, without interrupting playback.
      this.queue = [...this.catalog];
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
      }
    }
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) {
      this.stop();
    } else if (this.started) {
      // If music was running before being muted, kick off a fresh track.
      void this.advance();
    }
  }

  /**
   * Fade out and stop, for the background. Nothing plays until resume(),
   * even if music is switched on meanwhile.
   */
  suspend(fadeSeconds = 1.5): void {
    if (this.suspended) return;
    this.suspended = true;
    this.mixer.silenceMusic(true, fadeSeconds);
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = null;
      if (this.suspended) this.stop();
    }, fadeSeconds * 1000);
  }

  /** Back from the background: a fresh track, if music was playing. */
  resume(): void {
    if (!this.suspended) return;
    this.suspended = false;
    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.mixer.silenceMusic(false, 2);
    // Back within the fade, the track is still going and just comes up.
    // A track that ended during the fade didn't advance (suspended), so it
    // still counts as current: move on from it too.
    if (this.enabled && this.started && (!this.currentTrack || this.element?.ended)) void this.advance();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  list(): readonly MusicTrack[] {
    return this.catalog;
  }

  current(): MusicTrack | null {
    return this.currentTrack;
  }

  /**
   * Start the continuous shuffle. Call once after the audio context has been
   * unlocked by a user gesture. Subsequent calls are no-ops while music is
   * already playing.
   */
  async start(): Promise<void> {
    if (!this.enabled) {
      this.started = true;
      return;
    }
    if (this.element && !this.element.paused) return;
    this.started = true;
    await this.advance();
  }

  /** Stop playback entirely. The shuffle queue is preserved. */
  stop(): void {
    // Bumping generation invalidates any playTrack() still mid-await.
    this.generation++;
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    for (const slot of this.slots) silence(slot.el);
    // NOTE: the source nodes are deliberately NOT disconnected or discarded —
    // they are shared and permanent. See ensureSlots().
    this.currentTrack = null;
  }

  /**
   * The two audio elements and source nodes every track plays through, the
   * second for the track fading in.
   *
   * `createMediaElementSource()` permanently binds an element to the
   * AudioContext; the context retains it and `disconnect()` does not release
   * it. Creating a node per track therefore leaked an element and a decoded
   * stream on every song change — small per track, unbounded over a night.
   * So two are made once and used in turn.
   */
  private ensureSlots(): Slot[] {
    if (this.slots.length) return this.slots;
    const ctx = this.mixer.context();
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.crossOrigin = "anonymous";
      el.loop = false;
      el.preload = "auto";
      const node = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      node.connect(gain);
      gain.connect(this.mixer.musicBus());
      this.slots.push({ el, node, gain });
    }
    return this.slots;
  }

  /** Release the shared elements and nodes. Call on teardown. */
  dispose(): void {
    this.stop();
    for (const slot of this.slots) {
      try { slot.node.disconnect(); slot.gain.disconnect(); } catch { /* ignore */ }
    }
    this.slots = [];
    this.element = null;
  }

  /** Skip to the next shuffled track manually. */
  async skip(): Promise<void> {
    if (!this.enabled) return;
    await this.advance();
  }

  // ──────────── internals ────────────

  private async advance(fade = false): Promise<void> {
    if (this.suspended) return;
    if (this.queue.length === 0) this.reshuffle();
    const track = this.queue.shift();
    if (!track) return;
    await this.playTrack(track, fade);
  }

  private reshuffle(): void {
    this.queue = [...this.catalog];
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
  }

  private async playTrack(track: MusicTrack, fade = false): Promise<void> {
    const slots = this.ensureSlots();
    const ctx = this.mixer.context();
    const from = slots[this.active];
    if (fade) {
      // Superseded: its ended and timeupdate no longer move the music on.
      this.generation++;
      from.el.onended = null;
      from.el.onerror = null;
      from.el.ontimeupdate = null;
      rampGain(from.gain, ctx, 0, XFADE_S);
      if (this.fadeTimer) clearTimeout(this.fadeTimer);
      this.fadeTimer = setTimeout(() => {
        this.fadeTimer = null;
        silence(from.el);
      }, XFADE_S * 1000 + 100);
      this.active = 1 - this.active;
    } else {
      this.stop();
    }
    // Claim this generation AFTER stop() has bumped it. Any other playTrack
    // or stop() that runs while we're awaiting play() will bump again and
    // our `myGen` will no longer match, so we stand down.
    const myGen = ++this.generation;
    const { el: audio, gain } = slots[this.active];
    this.element = audio;
    // Faded in from nothing: its gain may still be held at 1 from a cut.
    rampGain(gain, ctx, 1, fade ? XFADE_S : 0, fade ? 0 : 1);
    audio.src = track.src;
    this.currentTrack = track;
    let fading = false;
    audio.ontimeupdate = () => {
      if (myGen !== this.generation || fading) return;
      const left = audio.duration - audio.currentTime;
      // Too short to fade, or its length unknown: it ends, and the next starts.
      if (!(audio.duration > 3 * XFADE_S) || left > XFADE_S) return;
      fading = true;
      void this.advance(true);
    };
    audio.onended = () => {
      if (myGen !== this.generation) return;
      void this.advance();
    };
    audio.onerror = () => {
      if (myGen !== this.generation) return;
      void this.advance();
    };
    try {
      await audio.play();
      if (myGen !== this.generation) {
        // Superseded while awaiting. The shared element now belongs to a
        // newer track, so touch nothing.
        return;
      }
    } catch {
      // Autoplay blocked, or stop() invalidated us mid-await. The shared
      // element and node stay alive for the next attempt.
    }
  }
}

interface Slot {
  el: HTMLAudioElement;
  node: MediaElementAudioSourceNode;
  gain: GainNode;
}

/** How long one track fades into the next, seconds. */
export const XFADE_S = 3;

/** Stop an element, its handlers first so its teardown moves nothing on. */
function silence(el: HTMLAudioElement): void {
  el.onended = null;
  el.onerror = null;
  el.ontimeupdate = null;
  el.pause();
  el.removeAttribute("src");
  try { el.load(); } catch { /* ignore */ }
}

/**
 * A slot's gain to `to` over `seconds`, or at once. Equal-power, a quarter
 * sine, so the two tracks together don't dip in the middle of a fade.
 */
function rampGain(gain: GainNode, ctx: BaseAudioContext, to: number, seconds: number, from = gain.gain.value): void {
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  if (seconds <= 0 || from === to) {
    gain.gain.setValueAtTime(to, now);
    return;
  }
  const curve = new Float32Array(32);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * (Math.PI / 2);
    curve[i] = to > from ? from + (to - from) * Math.sin(x) : to + (from - to) * Math.cos(x);
  }
  curve[curve.length - 1] = to;
  gain.gain.setValueCurveAtTime(curve, now, seconds);
}
