import type { AudioMixer } from "./AudioMixer";
import type { PhraseScript, PhraseSegment } from "./PhraseComposer";
import { shouldUseClip } from "./PhraseComposer";

/**
 * Plays audio clips from a PhraseScript through the mixer's voice bus,
 * ducking music while clips play. Clips only — no TTS. NVDA reads the
 * full scene text via the aria-live region independently.
 *
 * Segments without clips are skipped. Only one script at a time.
 *
 * Gapless: each clip is fetched and decoded to an AudioBuffer, all of a
 * script's at once, and started on the audio clock GAP_S after the one
 * before ends, so there's no load between them. Decoded clips are kept, the
 * least recently played dropped past CACHE_BYTES, as scenes reuse intros
 * and numbers. A clip that won't fetch or decode, or a context that isn't
 * running (autoplay refused), plays through the shared media element below
 * as before.
 *
 * Concurrency safety: each play() call captures a generation number.
 * stop() bumps the generation, so stale loops see a mismatch and bail.
 * This prevents the classic "old finally unducks after new duck" race
 * and the "old loop resumes after new play() resets aborted" overlap.
 */
export class PhraseSequencer {
  private playing = false;
  private currentAudio: HTMLAudioElement | null = null;
  /** Resolves the current playClip promise when stop() is called externally. */
  private abortResolve: (() => void) | null = null;
  /** Generation counter — bumped by stop() and play(). Only the current
   *  generation may continue playing or unduck. */
  private generation = 0;
  /** Bumped per clip. The shared audio element delivers ended/error events
   *  that may belong to a clip we've already moved past; the token is how a
   *  handler knows the event is its own. */
  private clipToken = 0;

  /** Clips started on the audio clock and not yet ended, to stop them. */
  private scheduled = new Set<AudioBufferSourceNode>();
  /** Decoded clips by src, least recently played first; null when one wouldn't load. */
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private bufferBytes = new Map<string, number>();

  constructor(private readonly mixer: AudioMixer) {}

  async play(script: PhraseScript, confidenceThreshold: "confirmed" | "likely" | "guess" = "likely"): Promise<void> {
    // Always stop previous playback and unduck first.
    this.stop();

    const playable = script.filter((seg) => shouldUseClip(seg, confidenceThreshold));
    if (playable.length === 0) return;
    await this.run(playable);
  }

  private async run(playable: PhraseSegment[]): Promise<void> {
    // Capture this invocation's generation. stop() increments it,
    // so if another play()/stop() fires while we're awaiting,
    // our generation will be stale and we bail.
    const gen = this.generation;
    this.playing = true;
    this.mixer.duck();
    try {
      // Every clip's load starts now, so each is ready before the one before it ends.
      const loads = playable.map((seg) => (seg.clip ? this.buffer(seg.clip.src) : Promise.resolve(null)));
      const ctx = this.mixer.context();
      // When the last clip started on the audio clock ends; 0 for none.
      let endsAt = 0;
      for (let i = 0; i < playable.length; i++) {
        const buffer = await loads[i];
        if (this.generation !== gen) break;
        if (buffer && ctx.state === "running") {
          const node = ctx.createBufferSource();
          node.buffer = buffer;
          node.connect(this.mixer.voiceBus());
          const at = Math.max(endsAt ? endsAt + GAP_S : 0, ctx.currentTime + START_AHEAD_S);
          node.onended = () => this.scheduled.delete(node);
          this.scheduled.add(node);
          node.start(at);
          endsAt = at + buffer.duration;
          continue;
        }
        // Through the element, after what's started has ended.
        if (endsAt) await this.until(endsAt, gen);
        endsAt = 0;
        if (this.generation !== gen) break;
        if (i > 0) await sleep(GAP_S * 1000);
        if (this.generation !== gen) break;
        await this.playClip(playable[i]);
      }
      if (endsAt && this.generation === gen) await this.until(endsAt, gen);
    } finally {
      // Only unduck if this is still the active generation.
      if (this.generation === gen) {
        this.playing = false;
        this.mixer.unduck();
      }
    }
  }

  /**
   * Play a single clip, stopping any current narration first.
   * Used by ClipLibrary and AlertTones so all voice audio is serialized
   * through one player and can't overlap.
   */
  async playOne(src: string): Promise<void> {
    this.stop();
    await this.run([{ clip: { src, text: "", confidence: "confirmed" }, fallbackText: "" }]);
  }

  /** A clip decoded, from the cache or fetched; null when it won't fetch or decode, or there's no decoder. */
  private buffer(src: string): Promise<AudioBuffer | null> {
    const had = this.buffers.get(src);
    if (had) {
      // Most recently played last.
      this.buffers.delete(src);
      this.buffers.set(src, had);
      return had;
    }
    const ctx = this.mixer.context();
    if (typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") return Promise.resolve(null);
    let load: Promise<AudioBuffer | null> = Promise.resolve(null);
    load = (async () => {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        this.bufferBytes.set(src, buffer.length * buffer.numberOfChannels * 4);
        this.trim();
        return buffer;
      } catch (err) {
        if (narrationDebug()) console.warn("[narration] couldn't decode, playing it as media", src, (err as Error)?.message ?? err);
        // Not kept, so a clip that failed once (a library mid-install) is tried again next time.
        if (this.buffers.get(src) === load) this.buffers.delete(src);
        return null;
      }
    })();
    this.buffers.set(src, load);
    return load;
  }

  /** Drop the least recently played decoded clips past CACHE_BYTES. */
  private trim(): void {
    let total = 0;
    for (const bytes of this.bufferBytes.values()) total += bytes;
    for (const src of this.buffers.keys()) {
      if (total <= CACHE_BYTES) break;
      const bytes = this.bufferBytes.get(src);
      if (bytes === undefined) continue; // still loading
      total -= bytes;
      this.buffers.delete(src);
      this.bufferBytes.delete(src);
    }
  }

  /**
   * Wait until the audio clock reaches `t`, or stop(). By a timer, not the
   * last node's ended event: a context suspended mid-clip never sends it.
   */
  private until(t: number, gen: number): Promise<void> {
    if (this.generation !== gen) return Promise.resolve();
    const ms = Math.max(0, (t - this.mixer.context().currentTime) * 1000);
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, ms);
      // Superseded and left alone: stop() resolves the newest wait only.
      this.abortResolve = done;
      function done() {
        clearTimeout(timer);
        resolve();
      }
    }).then(() => {
      if (this.generation === gen) this.abortResolve = null;
    });
  }

  /** Stop playback immediately and unduck music. */
  stop(): void {
    // Bump generation so any in-flight play() loop sees the mismatch
    // and stops iterating. This is the key to preventing overlap —
    // the old loop will check `this.generation !== gen` on its next
    // await resumption and bail, even though we can't cancel the
    // microtask that resumes it.
    this.generation++;

    // Resolve any pending playClip promise so the play() loop unblocks.
    if (this.abortResolve) {
      this.abortResolve();
      this.abortResolve = null;
    }
    if (this.currentAudio) {
      // Detach handlers BEFORE touching the element. The element is shared,
      // so any error/abort this teardown provokes would otherwise be
      // delivered to whatever clip starts next and settle it instantly.
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
      this.currentAudio.pause();
      // Deliberately no removeAttribute("src") + load() here. Both exist to
      // force a reset, and both fire a spurious error on a later task — which
      // was safe when every clip had its own element and is not now. Pausing
      // stops the audio; the next clip overwrites src anyway.
      this.currentAudio = null;
    }
    // Any in-flight clip's token is now stale, so its late events no-op.
    this.clipToken++;
    for (const node of this.scheduled) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        /* not started yet in some engines; disconnecting is enough */
      }
      node.disconnect();
    }
    this.scheduled.clear();
    if (this.playing) {
      this.playing = false;
      this.mixer.unduck();
    }
  }

  /** @deprecated Use stop() instead. */
  abort(): void {
    this.stop();
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /**
   * The single audio element every clip plays through, and its single
   * source node. Created once, on first use, and reused forever.
   *
   * This must NOT be per-clip. `createMediaElementSource()` permanently
   * associates an element with the AudioContext — the context keeps a
   * reference, and `disconnect()` only detaches the node from the graph, it
   * does not release either object. Creating one per clip therefore leaks an
   * element plus a decoded stream every single time. Narration runs several
   * clips per scene and a scene every ~25 seconds, so an overnight session
   * accumulated thousands of them; the observed symptom was Chrome sitting
   * on 12 GB of RAM by morning.
   *
   * Reuse is safe here because playback is strictly serial by design — the
   * generation counter guarantees only one clip is in flight at a time.
   */
  private voiceEl: HTMLAudioElement | null = null;
  private voiceNode: MediaElementAudioSourceNode | null = null;

  private ensureVoiceElement(firstSrc: string): HTMLAudioElement {
    if (this.voiceEl && this.voiceNode) return this.voiceEl;
    const ctx = this.mixer.context();
    const audio = new Audio();
    // crossOrigin must be set before any src is assigned, or WebAudio refuses
    // the media once it is routed through a MediaElementAudioSourceNode.
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";
    // Give the element a real source BEFORE creating the source node.
    // createMediaElementSource() inspects the element's current media to
    // establish routing and cross-origin state; building the node against an
    // element with no src has been observed to leave the first clip inaudible
    // while every later clip plays, which is exactly the reported symptom
    // (scene intros missing, radar — whose script is only the intro — silent).
    audio.src = firstSrc;
    const node = ctx.createMediaElementSource(audio);
    node.connect(this.mixer.voiceBus());
    this.voiceEl = audio;
    this.voiceNode = node;
    return audio;
  }

  private async playClip(seg: PhraseSegment): Promise<void> {
    if (!seg.clip) return;
    const audio = this.ensureVoiceElement(seg.clip.src);
    const gen = this.generation;
    const token = ++this.clipToken;
    const src = seg.clip.src;
    this.currentAudio = audio;
    const startedAt = Date.now();
    let reason = "none";

    await new Promise<void>((resolve) => {
      this.abortResolve = resolve;

      // Guarded by a per-clip token, not just by generation.
      //
      // A media element fires `error`/`abort` on a LATER task when its src is
      // replaced or reloaded. With one element per clip that stale event hit
      // the old, discarded element harmlessly. Now the element is shared, so
      // an event belonging to the PREVIOUS clip can arrive while the next one
      // is starting — and settling on it would cut that clip off before a
      // note played. The first segment of every scene is the narrator's
      // intro, so the visible symptom is intros disappearing.
      //
      // The token makes each clip only answerable to its own events, and the
      // src check rejects events fired for media we've already moved past.
      let settled = false;
      const settle = (why: string) => {
        if (settled || token !== this.clipToken) return; // stale or done
        settled = true;
        reason = why;
        audio.onended = null;
        audio.onerror = null;
        if (this.abortResolve === resolve) this.abortResolve = null;
        if (this.generation === gen && this.currentAudio === audio) {
          this.currentAudio = null;
        }
        resolve();
      };

      // Attached BEFORE play() so a short clip cannot finish in the gap
      // between play() resolving and the handlers being wired up.
      audio.onended = () => settle("ended");
      audio.onerror = () => settle("error");

      // The element already holds this src when it was just constructed;
      // reassigning would restart the load for nothing.
      if (audio.src !== src && !String(audio.src).endsWith(src)) audio.src = src;
      audio.play().catch((err) => {
        // Autoplay refused, or stop() invalidated us mid-call. Release the
        // loop rather than hanging on a clip that will never end.
        if (narrationDebug()) console.warn("[narration] play() rejected", src, (err as Error)?.name ?? err);
        settle("play-rejected");
      });
    });
    // A clip that "finished" almost instantly did not actually play — it was
    // settled by a stale event, a load failure, or a rejected play(). That is
    // the failure mode behind every "the narrator went quiet" report, and it
    // is otherwise completely silent, so say something.
    const elapsed = Date.now() - startedAt;
    if (reason !== "none" && elapsed < 150) {
      console.warn(
        `[narration] clip settled after ${elapsed}ms via "${reason}" — probably never played: ${src}`
      );
    } else if (narrationDebug()) {
      console.info(`[narration] ${elapsed}ms ${reason} ${src}`);
    }

    // Deliberately no disconnect(): the node is permanent and shared. The
    // element is left holding the finished clip's src, which is harmless —
    // the next clip overwrites it, and stop() clears it.
  }

  /** Release the shared element and node. Call on teardown. */
  dispose(): void {
    this.stop();
    try { this.voiceNode?.disconnect(); } catch { /* ignore */ }
    if (this.voiceEl) {
      this.voiceEl.removeAttribute("src");
      try { this.voiceEl.load(); } catch { /* ignore */ }
    }
    this.voiceNode = null;
    this.voiceEl = null;
    this.buffers.clear();
    this.bufferBytes.clear();
  }
}

/** The pause between clips, seconds: as the clips were played before they were gapless. */
const GAP_S = 0.08;
/** How far ahead of the clock a clip is started, seconds, so the first isn't clipped. */
const START_AHEAD_S = 0.02;
/** Decoded clips kept, in bytes of samples: about six minutes of mono at 44.1 kHz. */
const CACHE_BYTES = 64 * 1024 * 1024;

/**
 * Verbose narration logging, opt-in so normal use stays quiet. Enable with
 * `localStorage.setItem("awc.debug.narration", "1")` then reload, or append
 * `?debug=narration` to the URL.
 */
let debugFlag: boolean | null = null;
function narrationDebug(): boolean {
  if (debugFlag !== null) return debugFlag;
  try {
    debugFlag =
      localStorage.getItem("awc.debug.narration") === "1" ||
      (typeof location !== "undefined" && location.search.includes("debug=narration"));
  } catch {
    debugFlag = false;
  }
  return debugFlag;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
