/** At most this often while polling: SPC updates Day 1 five times a day. */
export const FETCH_EVERY_MS = 10 * 60_000;

/** One day's outlook as last read. */
export interface DayRead<D extends number, L> {
  day: D;
  /** Null when it has never been read. */
  layers: L | null;
  /** The latest try failed, so `layers` is from an earlier one. */
  stale: boolean;
}

/**
 * The outlook files of each day, shared by the watcher that tells changes
 * and the reader that shows what's in effect. A day that fails keeps its
 * last read, and is remembered as failed, so neither takes it for no risk.
 */
export class DayFiles<D extends number, L> {
  private readonly layers = new Map<D, L>();
  private readonly failed = new Set<D>();
  private lastFetch = -Infinity;
  private fetching: Promise<void> | null = null;

  constructor(
    private readonly days: readonly D[],
    private readonly read: (day: D) => Promise<L | null>,
    /** Whether every file of a day was read. One that wasn't is tried again. */
    private readonly complete: (day: D, layers: L) => boolean,
    private readonly now: () => number
  ) {}

  get(day: D): L | undefined {
    return this.layers.get(day);
  }

  values(): L[] {
    return [...this.layers.values()];
  }

  /** Fetch if the files are due. A fetch already running is waited for. */
  refresh(): Promise<void> {
    if (this.fetching) return this.fetching;
    return this.now() - this.lastFetch >= FETCH_EVERY_MS ? this.fetch() : Promise.resolve();
  }

  /** Every day as it is now, trying again at once for any that's missing. */
  async current(): Promise<DayRead<D, L>[]> {
    const missing = this.days.some((d) => {
      const l = this.layers.get(d);
      return this.failed.has(d) || !l || !this.complete(d, l);
    });
    await (this.fetching ?? (missing ? this.fetch() : this.refresh()));
    return this.days.map((day) => ({ day, layers: this.layers.get(day) ?? null, stale: this.failed.has(day) }));
  }

  private fetch(): Promise<void> {
    this.lastFetch = this.now();
    const run = Promise.all(this.days.map(async (d) => {
      const l = await this.read(d);
      if (l) {
        this.layers.set(d, l);
        this.failed.delete(d);
      } else {
        this.failed.add(d);
      }
    })).then(() => undefined).finally(() => { this.fetching = null; });
    this.fetching = run;
    return run;
  }
}
