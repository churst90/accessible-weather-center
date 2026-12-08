import { isModalOpen } from "./modality";

/**
 * The app's single channel for "say this to the user".
 *
 * All speech reaches the user through exactly two paths, by design:
 *   1. The user's screen reader (NVDA, JAWS, Orca, VoiceOver) reading the
 *      aria-live regions this store feeds (see AnnouncementRegion).
 *   2. Recorded narrator clips played by the PhraseSequencer.
 *
 * There is deliberately NO built-in TTS. The application's accessibility
 * contract is to cooperate with whatever screen reader the user runs, not
 * to bring its own voice.
 *
 * ---------------------------------------------------------------------------
 * Four channels, one DOM shape, four different queue policies
 * ---------------------------------------------------------------------------
 *
 *   alert       NWS products and nothing else. role="alert", so JAWS prefixes
 *               "Alert" and NVDA gives it precedence. That prefix is a free
 *               earcon for "this is weather, not chrome" — and it is worth
 *               exactly nothing if a volume nudge can fire it, which is why
 *               `ui` exists. Coalescing, never dropped, never cleared.
 *
 *   ui          Mode and transport chrome: volume, "Paused.", "Music muted.",
 *               "Returning to scenes.", Weather Radio, first-run prompts.
 *               Assertive delivery, but NO role="alert". Latest-wins and
 *               debounced: holding the volume key writes once, not once per
 *               5% step.
 *
 *   navigation  The readout for the key the user just pressed. Assertive, no
 *               role, latest-wins, and no pacing at all — an answer that
 *               arrives after the question is over is the wrong answer.
 *
 *   polite      Scene narration, storm nowcasts, background status. The only
 *               channel with a real FIFO, because it is the only one a screen
 *               reader queues rather than interrupts.
 *
 * ---------------------------------------------------------------------------
 * Why the policies differ — this is the part that is easy to "simplify" wrong
 * ---------------------------------------------------------------------------
 *
 * The bug this file was rebuilt to fix: each channel used to be a single
 * latest-wins slot, and React 18 batches synchronous writes into one commit.
 * NWS routinely issues a Tornado Warning and a Severe Thunderstorm Warning in
 * the same poll; the loop announced both, React committed once, and the user
 * heard whichever came last in NWS response order. A rendering probe confirmed
 * three alerts written in one tick left only the third in the DOM.
 *
 * The obvious fix — one FIFO for every channel, drained one item per commit —
 * is wrong twice over:
 *
 *   - On an ASSERTIVE channel a FIFO does not queue, it interrupts. Draining
 *     three warnings 250ms apart means item 2 cuts off item 1 mid-word and
 *     item 3 cuts off item 2. "The user hears one of three warnings" becomes
 *     "the user hears the first two words of each of three warnings", which is
 *     not an improvement. So `alert` COALESCES: everything landing inside one
 *     window becomes a single atomic utterance.
 *
 *   - On `navigation` and `ui` a FIFO re-creates the original bug in mirror
 *     image. Hold Down through a twenty-item list and a FIFO leaves the user
 *     listening to items they passed five seconds ago. Latest-wins IS the
 *     correct semantics there; it is what the channel was created for.
 *
 * Pacing exists because of Blink, not because of the screen reader. NVDA and
 * JAWS snapshot the region text at the live-region event and enqueue the
 * string, so a burst does get spoken. What drops writes is Chromium's own
 * accessibility-tree serialization coalescing several mutations to one node
 * into a single report at the final value. 250ms clears that window with
 * margin. Do not try to derive the interval from utterance length: ARIA has no
 * completion event, and a user reading at 700 wpm should not wait on our guess
 * of 200.
 *
 * requestAnimationFrame is deliberately NOT the drain mechanism. It fires at
 * ~16ms (below the coalescing window it would be hired to clear), and Chromium
 * suspends it entirely for hidden windows — which is the tray-minimized state
 * this app is designed to live in.
 */

export type AnnouncementChannel = "alert" | "ui" | "navigation" | "polite";

export interface Announcement {
  /** Monotonic across all channels. The region uses it as a React `key` so a
   *  byte-identical repeat still replaces the DOM node and still announces. */
  id: number;
  text: string;
}

export interface AnnouncementState {
  alert: Announcement | null;
  ui: Announcement | null;
  navigation: Announcement | null;
  polite: Announcement | null;
}

export interface AnnouncementQueueOptions {
  /** Drain cadence for the polite FIFO, and the minimum gap between two alert
   *  utterances. Injectable so tests do not wait in real seconds. */
  intervalMs?: number;
  /** How long `ui` waits for a burst to stop before it writes. */
  uiDebounceMs?: number;
  /** Scene dwell is ~10s; narration for a scene that has already left the
   *  screen is worse than silence, because the user will act on it. */
  politeTtlMs?: number;
  /** "Music volume 45 percent" two seconds after you stopped pressing is noise. */
  uiTtlMs?: number;
}

interface Queued {
  text: string;
  /** Enqueue time, for the TTL check at drain. */
  at: number;
  /** News: see `AnnounceOptions.keep`. */
  keep?: boolean;
  group?: string;
}

export interface AnnounceOptions {
  /**
   * Polite only. News that stays true for hours, a mesoscale discussion or a
   * warning at a favorite, said once and not again: so never aged out, never
   * pushed off the backlog by narration, and held while a dialog is open
   * rather than dropped. Escape (`cancel`) still clears it; the user asked
   * for quiet, and Map Navigation re-reads it.
   */
  keep?: boolean;
  /** Polite only. A name for `drop`: a radar replay's narration, dropped
   *  when the replay ends, while the live news queued with it is kept. */
  group?: string;
}

/** Polite backlog cap. Beyond this the OLDEST is dropped: during an outbreak
 *  the newest four statements are the true ones. Kept items don't count and
 *  are never dropped. */
const POLITE_MAX = 4;

export class AnnouncementQueue {
  private subscribers = new Set<(state: AnnouncementState) => void>();
  private state: AnnouncementState = { alert: null, ui: null, navigation: null, polite: null };
  private nextId = 0;

  private readonly intervalMs: number;
  private readonly uiDebounceMs: number;
  private readonly politeTtlMs: number;
  private readonly uiTtlMs: number;

  private politeQueue: Queued[] = [];
  private politeTimer: ReturnType<typeof setTimeout> | null = null;
  private politeLastWriteAt = 0;

  private alertPending: string[] = [];
  private alertTimer: ReturnType<typeof setTimeout> | null = null;
  private alertLastWriteAt = 0;

  private uiPending: Queued | null = null;
  private uiTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: AnnouncementQueueOptions = {}) {
    this.intervalMs = opts.intervalMs ?? 250;
    this.uiDebounceMs = opts.uiDebounceMs ?? 200;
    this.politeTtlMs = opts.politeTtlMs ?? 8000;
    this.uiTtlMs = opts.uiTtlMs ?? 2000;
  }

  announce(text: string, channel: AnnouncementChannel = "polite", opts: AnnounceOptions = {}): void {
    if (!text) return;
    const now = Date.now();

    switch (channel) {
      case "alert":
        // Never dropped, never capped. A 90-second-old tornado warning is
        // still a tornado warning — the polygon is valid for half an hour.
        this.alertPending.push(text);
        this.scheduleAlert();
        return;

      case "ui":
        this.uiPending = { text, at: now };
        if (this.uiTimer) clearTimeout(this.uiTimer);
        this.uiTimer = setTimeout(() => this.flushUi(), this.uiDebounceMs);
        return;

      case "navigation":
        // No pacing whatsoever. Several presses inside one tick collapse to
        // the last one through React's own batching, which is precisely the
        // behaviour wanted: answer the key the user is on now.
        this.write("navigation", text);
        return;

      case "polite":
        this.politeQueue.push({ text, at: now, keep: opts.keep === true, group: opts.group });
        if (this.politeQueue.filter((q) => !q.keep).length > POLITE_MAX) {
          this.politeQueue.splice(this.politeQueue.findIndex((q) => !q.keep), 1);
        }
        this.schedulePolite();
        return;
    }
  }

  /** Drop what's queued from one group, not yet said; the rest is kept. */
  drop(group: string): void {
    this.politeQueue = this.politeQueue.filter((q) => q.group !== group);
  }

  /**
   * Clear the interruptible channels.
   *
   * `alert` is deliberately EXEMPT. Escape reaches this from bare scene mode,
   * and a user pressing it to shut up a narration clip in the second after a
   * Tornado Warning lands must not thereby delete the warning from the
   * accessibility tree before their screen reader has read it.
   *
   * Note what this does and does not buy: emptying a live region cannot
   * retract speech a screen reader has already enqueued. It stops the NEXT
   * thing. Only the user's own silence key stops the current utterance.
   */
  cancel(): void {
    this.politeQueue = [];
    this.uiPending = null;
    if (this.politeTimer) { clearTimeout(this.politeTimer); this.politeTimer = null; }
    if (this.uiTimer) { clearTimeout(this.uiTimer); this.uiTimer = null; }

    if (!this.state.polite && !this.state.ui && !this.state.navigation) return;
    this.state = { ...this.state, polite: null, ui: null, navigation: null };
    this.emit();
  }

  getState(): AnnouncementState {
    return this.state;
  }

  subscribe(fn: (state: AnnouncementState) => void): () => void {
    this.subscribers.add(fn);
    fn(this.state);
    return () => this.subscribers.delete(fn);
  }

  /** Tests and teardown: a pending timer otherwise keeps the runner alive.
   *  (This suite has been bitten by exactly that once already — see the
   *  test-harness note in docs/TODO.md.) */
  dispose(): void {
    if (this.politeTimer) { clearTimeout(this.politeTimer); this.politeTimer = null; }
    if (this.alertTimer) { clearTimeout(this.alertTimer); this.alertTimer = null; }
    if (this.uiTimer) { clearTimeout(this.uiTimer); this.uiTimer = null; }
    this.politeQueue = [];
    this.alertPending = [];
    this.uiPending = null;
    this.subscribers.clear();
  }

  // -- draining ------------------------------------------------------------

  private scheduleAlert(): void {
    if (this.alertTimer) return;
    const wait = Math.max(0, this.intervalMs - (Date.now() - this.alertLastWriteAt));
    // Even at wait === 0 this is a separate macrotask, which is the point:
    // every alert announced synchronously in this tick has already landed in
    // alertPending by the time the timer runs, so they merge into ONE
    // utterance instead of interrupting each other.
    this.alertTimer = setTimeout(() => { this.alertTimer = null; this.flushAlert(); }, wait);
  }

  private flushAlert(): void {
    if (this.alertPending.length === 0) return;
    const text = this.alertPending.join(" ");
    this.alertPending = [];
    this.alertLastWriteAt = Date.now();
    this.write("alert", text);
  }

  private flushUi(): void {
    this.uiTimer = null;
    const pending = this.uiPending;
    this.uiPending = null;
    if (!pending) return;
    if (Date.now() - pending.at > this.uiTtlMs) return;
    this.write("ui", pending.text);
  }

  private schedulePolite(): void {
    if (this.politeTimer || this.politeQueue.length === 0) return;
    const wait = Math.max(0, this.intervalMs - (Date.now() - this.politeLastWriteAt));
    this.politeTimer = setTimeout(() => { this.politeTimer = null; this.drainPolite(); }, wait);
  }

  private drainPolite(): void {
    const now = Date.now();
    let item: Queued | null = null;
    while (this.politeQueue.length > 0) {
      const candidate = this.politeQueue.shift()!;
      if (candidate.keep || now - candidate.at <= this.politeTtlMs) { item = candidate; break; }
    }

    if (item) {
      // A dialog owns the screen: scene narration talking over Settings is
      // the failure the portal fix would otherwise introduce. `alert` and
      // `ui` stay live — an emergency and the user's own key feedback both
      // still need through.
      if (isModalOpen()) {
        // News waits for the dialog to close; narration is dropped. Looked
        // at again an interval on, not at once: that would spin.
        this.politeQueue = [item, ...this.politeQueue].filter((q) => q.keep);
        if (this.politeQueue.length > 0) {
          this.politeTimer = setTimeout(() => { this.politeTimer = null; this.drainPolite(); }, this.intervalMs);
        }
        return;
      }
      this.politeLastWriteAt = Date.now();
      this.write("polite", item.text);
    }
    this.schedulePolite();
  }

  private write(channel: AnnouncementChannel, text: string): void {
    this.state = { ...this.state, [channel]: { id: ++this.nextId, text } };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.subscribers) fn(this.state);
  }
}
