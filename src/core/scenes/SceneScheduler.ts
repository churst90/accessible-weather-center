import type { Scene, SceneContext, RenderedScene } from "./Scene";

export type SchedulerStatus = "running" | "paused" | "stopped";

export interface SchedulerEvent {
  status: SchedulerStatus;
  index: number;
  scene: RenderedScene | null;
  /** True when the current scene was forced via an interrupt (e.g. severe alert). */
  interrupted: boolean;
  /**
   * Bumped once per *entry* into a scene, never by a silent data refresh.
   *
   * `scene` is a fresh object whenever the scene's data is re-prepared, so
   * subscribers can't use its identity to tell "the user moved to a new
   * screen" from "the screen you're on just got newer numbers". The first
   * should stop clips and narrate; the second must stay silent. Compare
   * this token against the last one you narrated.
   */
  sceneToken: number;
}

/**
 * Cycles a list of scenes. Holds each for its hold time, prepares the next in
 * the background so transitions are crisp. The user can pause, step, or jump
 * to a specific scene by id or index.
 *
 * Flavors (scenes) can be enabled or disabled at runtime via the `isEnabled`
 * predicate passed at construction. Disabled flavors are skipped during
 * normal cycling but can still be reached by explicit jumpToId().
 *
 * No DOM, no React. Subscribers receive plain events and decide how to render.
 */
export class SceneScheduler {
  private status: SchedulerStatus = "stopped";
  private index = 0;
  private current: RenderedScene | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(e: SchedulerEvent) => void>();
  private isEnabled: (id: string) => boolean;
  private autoCycle = true;
  private interrupted = false;
  private preInterruptIndex = 0;
  private narrationPromise: Promise<void> | null = null;
  /** Seconds to wait after narration finishes before the hold timer starts. */
  private postNarrationDelaySec = 3;
  /** Monotonic generation counter — bumped on each enter() so stale
   *  prepare() resolutions can be detected and dropped. Without this,
   *  rapid Tab presses cause a "lag then catch-up" effect where the UI
   *  flashes through every transitional scene as each prepare resolves. */
  private generation = 0;
  /** Incremented on each scene entry only — see SchedulerEvent.sceneToken. */
  private sceneToken = 0;
  /** The Scene length setting: every hold is multiplied by this. */
  private holdScale = 1;
  /** Words per minute the scene's speech is assumed to be read at, or 0 for
   *  no reading floor. See setReadingRate. */
  private readingWpm = 0;
  /** When the scene on screen was entered, or its speech last repeated. */
  private readingFrom = 0;
  /** How long a new scene waits to hear whether narration will play. */
  private narrationGraceMs = 0;
  /** Releases that wait early, when App says what narration is playing. */
  private decideNarration: (() => void) | null = null;
  /** The clock, for the reading floor. Tests swap it. */
  now: () => number = () => Date.now();

  private ctx: SceneContext;
  /** Scenes whose last prepare had nothing to show, so the loop passes
   *  over them. Up Next leaves them out of what's coming. */
  private lastEmpty = new Set<string>();

  constructor(
    private scenes: Scene[],
    ctx: SceneContext,
    isEnabled: (id: string) => boolean = () => true
  ) {
    this.ctx = ctx;
    this.isEnabled = isEnabled;
  }

  /**
   * Reorder scenes to match the given id order. Scenes not in the order
   * array are appended at the end in their original relative order.
   * The currently-playing scene id is preserved so the user doesn't see
   * a jarring jump.
   */
  setSceneOrder(order: string[]): void {
    const currentId = this.current?.id ?? null;
    const byId = new Map(this.scenes.map((s) => [s.id, s]));
    const ordered: Scene[] = [];
    for (const id of order) {
      const s = byId.get(id);
      if (s) {
        ordered.push(s);
        byId.delete(id);
      }
    }
    // Append any remaining scenes not in the explicit order
    for (const s of byId.values()) ordered.push(s);
    this.scenes = ordered;
    // Restore the index so we stay on the same scene
    if (currentId) {
      const newIdx = this.scenes.findIndex((s) => s.id === currentId);
      if (newIdx >= 0) this.index = newIdx;
    }
  }

  /** Replace the enabled-predicate. The next advance will honor it. */
  setEnabledPredicate(fn: (id: string) => boolean): void {
    this.isEnabled = fn;
  }

  /** Swap the active place (and/or weather service). The current scene is
   *  re-prepared so the UI reflects the new location immediately. */
  setContext(ctx: SceneContext): void {
    this.ctx = ctx;
    if (this.status !== "stopped") {
      void this.enter(this.index);
    }
  }

  /** Toggle automatic advance on the hold timer. Manual next/prev still work. */
  setAutoCycle(on: boolean): void {
    if (this.autoCycle === on) return;
    this.autoCycle = on;
    if (!on && this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    if (on && this.status === "running" && this.current && !this.holdTimer) {
      this.scheduleAdvance(this.fullHold());
    }
  }

  /**
   * The Scene length setting: 0.5 halves every hold, 10 makes each ten times
   * as long (WCAG 2.2.1). Applies from the next hold that starts.
   */
  setHoldScale(scale: number): void {
    this.holdScale = Number.isFinite(scale) ? Math.min(10, Math.max(0.5, scale)) : 1;
  }

  /**
   * Hold each scene at least as long as its speech takes to read at this
   * many words a minute, counted from when the scene came up, and scaled
   * like every other hold. Without it a scene's text could be cut off by the
   * next scene: the Extended Forecast's runs to about 150 words.
   */
  setReadingRate(wordsPerMinute: number): void {
    this.readingWpm = Math.max(0, wordsPerMinute);
  }

  /**
   * Wait up to this long, on entering a scene, for setNarrationPromise() to
   * say what narration is playing, before starting the hold without it. App
   * calls it from an effect after the scene renders, and how long after is
   * React's business: a fixed zero-delay wait used to lose that race now and
   * then, and the scene moved on under its own narration.
   */
  setNarrationGrace(ms: number): void {
    this.narrationGraceMs = Math.max(0, ms);
  }

  /**
   * The user is reading this scene: arrowing through it, or asking for it
   * again. A hold that has started begins again in full. Before that, the
   * scene is still narrating and nothing needs to change.
   */
  extendHold(): void {
    if (this.holdTimer && this.current) this.scheduleAdvance(this.fullHold());
  }

  /** Say that again: the reading floor counts from now, and the hold restarts. */
  restartReading(): void {
    this.readingFrom = this.now();
    this.extendHold();
  }

  subscribe(fn: (e: SchedulerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async start(): Promise<void> {
    if (this.status === "running") return;
    this.status = "running";
    await this.enter(this.index);
  }

  pause(): void {
    if (this.status !== "running") return;
    this.status = "paused";
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    this.emit();
  }

  resume(): void {
    if (this.status !== "paused") return;
    this.status = "running";
    if (this.current) {
      if (this.autoCycle) this.scheduleAdvance(this.fullHold());
    } else {
      void this.enter(this.index);
    }
    this.emit();
  }

  stop(): void {
    this.status = "stopped";
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    this.emit();
  }

  async next(): Promise<void> {
    const i = this.findNextEnabled(this.index, +1);
    if (i < 0) return;
    await this.enter(i);
  }

  /** The hold timer's next(): passes over scenes with nothing to show. */
  private async advance(): Promise<void> {
    const i = this.findNextEnabled(this.index, +1);
    if (i < 0) return;
    await this.enter(i, { skipEmpty: true });
  }

  async prev(): Promise<void> {
    const i = this.findNextEnabled(this.index, -1);
    if (i < 0) return;
    await this.enter(i);
  }

  /**
   * The titles of the current scene and the ones queued behind it.
   *
   * The IntelliStar 2 LOT8s bar showed the product on air and the one coming
   * up next — `headlineList` in `_LOT8Setup.rs`. Deriving that in the UI from
   * the configured scene order would get it wrong whenever a product is
   * switched off in Settings, because the rotation skips disabled scenes and
   * only the scheduler knows which those are.
   *
   * Returns fewer than `count` entries when fewer scenes are enabled, and an
   * empty array when none are. The current scene is always first.
   */
  upcoming(count: number): string[] {
    const out: string[] = [];
    const n = this.scenes.length;
    if (n === 0 || count <= 0) return out;
    let idx = this.index;
    for (let i = 0; i < count; i++) {
      const scene = this.scenes[idx];
      if (!scene) break;
      // i === 0 is the scene on air. It is listed until it ends, even when
      // it was switched off while showing: the rundown names what is on
      // screen. Before anything is on air, it counts only if enabled.
      const onAir = i === 0 && this.current?.id === scene.id;
      if (i > 0 || onAir || this.isEnabled(scene.id)) out.push(scene.title);
      const nextIdx = this.findNextEnabled(idx, +1);
      if (nextIdx < 0 || nextIdx === this.index) break;
      idx = nextIdx;
    }
    return out;
  }

  /**
   * Whether the scene `id` comes on later in this pass: after the one on
   * air and before the rotation starts again from the top, with the loop
   * moving on by itself. A scene that's switched off, or came up empty last
   * time, won't. So a scene can say what's "coming up" only when it is.
   */
  comesLater(id: string): boolean {
    if (!this.autoCycle || this.interrupted) return false;
    for (let idx = this.findNextEnabled(this.index, +1); idx > this.index; idx = this.findNextEnabled(idx, +1)) {
      if (this.scenes[idx].id === id) return !this.lastEmpty.has(id);
    }
    return false;
  }

  /** The context a scene is prepared with: the shared one, plus what follows it. */
  private sceneCtx(): SceneContext {
    return { ...this.ctx, upcoming: (count) => this.following(count) };
  }

  /**
   * The titles of the next `count` enabled scenes after the current one, as
   * the loop will reach them. A scene the loop will pass over is left out:
   * one that says it's empty now (Alerts, from its cache), or, for one that
   * can't say, one that came up empty last time. Stops short rather than
   * coming back round to the current scene.
   */
  private async following(count: number): Promise<string[]> {
    const out: string[] = [];
    const from = this.index;
    let idx = from;
    for (let steps = 0; out.length < count && steps < this.scenes.length; steps++) {
      idx = this.findNextEnabled(idx, +1);
      if (idx < 0 || idx === from) break;
      const scene = this.scenes[idx];
      if (!(await this.willBeEmpty(scene))) out.push(scene.title);
    }
    return out;
  }

  private async willBeEmpty(scene: Scene): Promise<boolean> {
    if (scene.isEmpty) {
      try {
        return await scene.isEmpty(this.ctx);
      } catch {
        // Fall back on the last pass.
      }
    }
    return this.lastEmpty.has(scene.id);
  }

  /**
   * Walk in the given direction until we find an enabled scene. Returns -1
   * if no scenes are enabled at all (in which case the scheduler should
   * pause and announce the empty state — caller decides).
   */
  private findNextEnabled(from: number, step: 1 | -1): number {
    const n = this.scenes.length;
    if (n === 0) return -1;
    for (let i = 1; i <= n; i++) {
      const idx = (from + step * i + n * i) % n;
      if (this.isEnabled(this.scenes[idx].id)) return idx;
    }
    return -1;
  }

  async jump(index: number): Promise<void> {
    if (index < 0 || index >= this.scenes.length) return;
    await this.enter(index);
  }

  async jumpToId(id: string): Promise<void> {
    const i = this.scenes.findIndex((s) => s.id === id);
    if (i >= 0) await this.enter(i);
  }

  /**
   * Interrupt the normal cycle and jump to a scene by id. The scheduler
   * remembers where it was so `clearInterrupt()` can resume. Used for
   * severe weather alerts that preempt the loop.
   */
  async interrupt(sceneId: string): Promise<void> {
    if (this.interrupted) return; // already in an interrupt
    this.preInterruptIndex = this.index;
    this.interrupted = true;
    const i = this.scenes.findIndex((s) => s.id === sceneId);
    if (i >= 0) await this.enter(i);
  }

  /**
   * End the interrupt and resume the normal cycle from where it was.
   */
  async clearInterrupt(): Promise<void> {
    if (!this.interrupted) return;
    this.interrupted = false;
    await this.enter(this.preInterruptIndex);
  }

  isInterrupted(): boolean {
    return this.interrupted;
  }

  getStatus(): SchedulerStatus {
    return this.status;
  }

  getCurrent(): RenderedScene | null {
    return this.current;
  }

  /**
   * Re-prepare the scene that is currently on screen and push the new data
   * to subscribers WITHOUT counting as a scene entry.
   *
   * This is what makes the display live. Scene data is a snapshot taken
   * when the scene was entered, so without this the temperature on screen
   * was frozen from the moment the scene came up until the cycle brought it
   * around again — and if the loop was paused, or the user was parked on
   * one screen, it was frozen indefinitely. Refreshing the upstream caches
   * alone did nothing; somebody had to ask the scene to re-read them.
   *
   * Deliberately does NOT: bump the generation, touch the hold timer, or
   * clear the narration promise. The scene keeps its place in the cycle and
   * whatever clips are playing keep playing; only `data` and `speech`
   * change underneath. `sceneToken` stays put so App knows not to re-narrate.
   */
  async refreshCurrent(): Promise<boolean> {
    if (this.status === "stopped" || !this.current) return false;
    const scene = this.scenes[this.index];
    if (!scene || scene.id !== this.current.id) return false;
    const myGen = this.generation;
    let prepared: RenderedScene;
    try {
      prepared = await scene.prepare(this.sceneCtx());
    } catch {
      // A failed refresh must never replace good data with an error card.
      // Keep showing what we have; the next tick tries again.
      return false;
    }
    // The user moved (or the place/theme changed) while we were preparing.
    // enter() owns the screen now; dropping this result is the whole point
    // of the generation counter.
    if (myGen !== this.generation) return false;
    if (!this.current || this.current.id !== prepared.id) return false;
    this.current = prepared;
    this.emit();
    return true;
  }

  /** Set the post-narration delay in seconds. */
  setPostNarrationDelay(seconds: number): void {
    this.postNarrationDelaySec = Math.max(0, seconds);
  }

  /**
   * Tell the scheduler to wait for this promise before starting the hold
   * timer. Use this when clip narration is playing — the scene stays up
   * until clips finish, then a post-narration delay elapses, then the
   * hold timer starts its countdown. Null says no narration is playing,
   * which ends the narration grace at once.
   *
   * `token` is the sceneToken the narration belongs to. One for a scene the
   * user has already left is dropped, so it can't hold up the next.
   */
  setNarrationPromise(p: Promise<void> | null, token?: number): void {
    if (token !== undefined && token !== this.sceneToken) return;
    // Caught here rather than where it is awaited: that is a timer tick
    // later, and a clip that fails first is an unhandled rejection. A failed
    // clip counts as finished narration.
    this.narrationPromise = p ? p.catch(() => {}) : null;
    this.decideNarration?.();
  }

  /** The hold for the scene on screen, scaled, and long enough to read it. */
  private fullHold(): number {
    const hold = (this.current?.holdMs ?? 0) * this.holdScale;
    return Math.max(hold, this.readingFrom + this.readingMs() - this.now());
  }

  /** How long the scene's speech takes to read. A longer Scene length
   *  stretches it; a shorter one does not shrink it, so no setting moves on
   *  before the text has been read. */
  private readingMs(): number {
    if (!this.readingWpm || !this.current) return 0;
    const words = this.current.speech.split(/\s+/).filter(Boolean).length;
    return (words / this.readingWpm) * 60_000 * Math.max(1, this.holdScale);
  }

  /**
   * `skipEmpty`: the loop got here on its own, so a scene with nothing to
   * show is passed over. `passed` counts those, so a rotation of nothing but
   * empty scenes still stops somewhere instead of spinning.
   */
  private async enter(index: number, opts: { skipEmpty?: boolean; passed?: number } = {}): Promise<void> {
    this.index = index;
    const myGen = ++this.generation;
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    this.narrationPromise = null;
    const scene = this.scenes[index];
    let prepared: RenderedScene;
    try {
      prepared = await scene.prepare(this.sceneCtx());
    } catch (err) {
      prepared = {
        id: scene.id,
        title: scene.title,
        data: { error: String(err) },
        speech: `${scene.title} is unavailable right now.`,
        // The scene's own hold, not a short fixed one: this used to be 5 s,
        // the shortest hold in the app, so the screen with the least on it
        // was also the one most likely to go by before anyone could read it.
        holdMs: scene.defaultHoldMs
      };
    }
    // Stale-result guard: if a newer enter() has started (user pressed
    // Tab again before our prepare resolved), drop this result so the
    // UI doesn't flash through every transitional scene.
    if (myGen !== this.generation) return;
    if (prepared.empty) this.lastEmpty.add(prepared.id);
    else this.lastEmpty.delete(prepared.id);
    // Nothing to show, and the loop got here on its own: go on to the next.
    if (opts.skipEmpty && prepared.empty) {
      const passed = (opts.passed ?? 0) + 1;
      const i = this.findNextEnabled(index, +1);
      if (i >= 0 && i !== index && passed < this.scenes.length) {
        await this.enter(i, { skipEmpty: true, passed });
        return;
      }
    }
    this.current = prepared;
    this.readingFrom = this.now();
    // A real entry: publish a new token so App narrates this scene.
    this.sceneToken++;
    // Armed before the emit, so a subscriber that answers at once is heard.
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const decided = new Promise<void>((resolve) => {
      this.decideNarration = resolve;
      graceTimer = setTimeout(resolve, this.narrationGraceMs);
    }).finally(() => {
      clearTimeout(graceTimer);
      this.decideNarration = null;
    });
    // Emit so the UI renders and the narration effect fires.
    this.emit();
    if (this.status === "running" && this.autoCycle) {
      const stillHere = () =>
        myGen === this.generation && this.status === "running" && this.autoCycle;
      void decided.then(() => {
        if (!stillHere()) return;
        // With voice clips off there is no narration promise. The delay
        // still applies: it used to sit inside the narration branch, so
        // turning clips off cut 3 s from every scene.
        void this.narrationDone().then(() => {
          if (!stillHere()) return;
          const delayMs = this.postNarrationDelaySec * 1000;
          if (delayMs > 0) {
            setTimeout(() => {
              if (stillHere()) this.scheduleAdvance(this.fullHold());
            }, delayMs);
          } else {
            this.scheduleAdvance(this.fullHold());
          }
        });
      });
    }
  }

  /**
   * Resolves when the scene's narration ends, fails, or overruns.
   *
   * A clip whose audio never fires `ended` used to leave this promise
   * pending forever, and the loop sat on that scene until the user pressed
   * Tab. The longest narration in the app (Extended Forecast) runs about
   * 45 s, so 90 s only ever cuts off a stall.
   */
  private narrationDone(): Promise<void> {
    const p = this.narrationPromise;
    if (!p) return Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const overrun = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SceneScheduler.NARRATION_TIMEOUT_MS);
    });
    return Promise.race([p, overrun]).finally(() => clearTimeout(timer));
  }

  /** Longest a scene waits on its narration before holding anyway. */
  static NARRATION_TIMEOUT_MS = 90_000;

  private scheduleAdvance(ms: number): void {
    if (!this.autoCycle) return;
    // Never two timers at once: resume() can schedule while a narration
    // wait from before the pause is still due to schedule its own.
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      void this.advance();
    }, ms);
  }

  private emit(): void {
    const event: SchedulerEvent = {
      status: this.status,
      index: this.index,
      scene: this.current,
      interrupted: this.interrupted,
      sceneToken: this.sceneToken
    };
    for (const fn of this.listeners) fn(event);
  }
}
