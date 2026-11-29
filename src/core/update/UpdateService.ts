/**
 * Updates, as the page runs them: a check soon after start and every six
 * hours while the setting is on, told once per version per run, and the
 * download Settings → Updates and media starts. Lives as long as the app, so a
 * download goes on with Settings closed.
 *
 * The main process (electron/updater.ts, main.ts) does the fetching; in the
 * browser build there is no bridge and this does nothing.
 */
import type { UpdateBridge, UpdateProgress, UpdateStatus } from "./updateTypes";

export const FIRST_CHECK_MS = 45_000;
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export interface UpdateState {
  /** The last check's answer. */
  status: UpdateStatus | null;
  checking: boolean;
  downloading: boolean;
  stopping: boolean;
  progress: UpdateProgress | null;
  /** What happened last, in words, for Settings to show. */
  note: string;
}

export interface UpdateHooks {
  /** Say something politely, Settings open or not. */
  say(text: string): void;
  /** A newer version found by a check nobody asked for: chime, speak, toast. */
  found(status: UpdateStatus): void;
}

/** "Version 0.19.0 is available. You have 0.18.0." */
export function availableText(s: UpdateStatus): string {
  return `Version ${s.latest} is available. You have ${s.current}.`;
}

export class UpdateService {
  private state: UpdateState = { status: null, checking: false, downloading: false, stopping: false, progress: null, note: "" };
  private readonly subs = new Set<() => void>();
  /** Versions already told about this run. */
  private readonly told = new Set<string>();
  private lastQuarter = 0;

  constructor(
    private readonly bridge: UpdateBridge | undefined,
    private readonly hooks: UpdateHooks
  ) {}

  get supported(): boolean {
    return !!this.bridge;
  }

  get(): UpdateState {
    return this.state;
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => { this.subs.delete(fn); };
  }

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.subs) fn();
  }

  /**
   * Ask the server. `asked`: from Settings' Check now, which says the answer
   * whatever it is; otherwise only a newer version not yet told is told.
   */
  async check(asked: boolean): Promise<UpdateStatus | null> {
    if (!this.bridge) return null;
    if (this.state.checking) {
      if (asked) this.hooks.say("Already checking for updates.");
      return this.state.status;
    }
    this.set({ checking: true, ...(asked ? { note: "Checking for updates." } : {}) });
    let status: UpdateStatus;
    try {
      status = await this.bridge.check();
    } catch (err) {
      status = { supported: true, current: "", kind: "manual", error: err instanceof Error ? err.message : String(err) };
    }
    let note = this.state.note;
    if (asked) {
      note = !status.supported ? status.reason ?? "This copy can't check for updates."
        : status.error ? `Couldn't check for updates. ${status.error}`
        : status.available ? availableText(status)
        : `You have the newest version, ${status.current}.`;
      this.hooks.say(note);
    }
    this.set({ checking: false, status, note });
    if (status.available && status.latest && !this.told.has(status.latest)) {
      this.told.add(status.latest);
      if (!asked) this.hooks.found(status);
    }
    return status;
  }

  /** Check soon after start, then every six hours, while `enabled()` says so. */
  start(enabled: () => boolean): () => void {
    if (!this.bridge) return () => {};
    const run = () => { if (enabled()) void this.check(false); };
    const first = setTimeout(run, FIRST_CHECK_MS);
    const every = setInterval(run, CHECK_EVERY_MS);
    return () => { clearTimeout(first); clearInterval(every); };
  }

  /** Download the newest version and install it (or save it beside a portable copy). */
  async install(): Promise<void> {
    const { status } = this.state;
    if (!this.bridge || !status?.available) return;
    if (this.state.downloading) {
      this.hooks.say("Already downloading the update.");
      return;
    }
    this.lastQuarter = 0;
    this.set({ downloading: true, stopping: false, progress: null, note: `Downloading version ${status.latest}.` });
    this.hooks.say(`Downloading version ${status.latest}.`);
    const off = this.bridge.onProgress((p) => {
      const quarter = Math.floor((p.done / Math.max(1, p.total)) * 4);
      if (quarter > this.lastQuarter && quarter < 4) {
        this.lastQuarter = quarter;
        this.hooks.say(`Update download, ${quarter * 25} percent.`);
      }
      this.set({ progress: p });
    });
    try {
      const r = await this.bridge.install().catch((err: unknown) => ({ ok: false as const, reason: err instanceof Error ? err.message : String(err), stopped: false }));
      let note: string;
      if (r.ok && r.then === "portable") {
        note = `Version ${r.version} is saved as ${r.path}. Quit this one with Control+Q, then start that one.`;
      } else if (r.ok) {
        note = `Version ${r.version} is ready. The app will close, update and open again by itself in a minute or so.`;
      } else if (r.stopped) {
        note = "Update download stopped. Choose the update button again to carry on.";
      } else {
        note = `The update couldn't be downloaded. ${r.reason}`;
      }
      this.hooks.say(note);
      this.set({ downloading: false, stopping: false, progress: null, note });
    } finally {
      off();
      if (this.state.downloading) this.set({ downloading: false, stopping: false, progress: null });
    }
  }

  stop(): void {
    if (!this.bridge || !this.state.downloading || this.state.stopping) return;
    this.set({ stopping: true });
    this.hooks.say("Stopping the update download.");
    void this.bridge.cancel();
  }

  openDownloads(): void {
    void this.bridge?.openDownloads();
  }
}
