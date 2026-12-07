import { parseWatchProbs, type WatchProbs } from "./watchProbs";

/**
 * The probabilities for the watches over the user's places (watchProbs.ts).
 *
 * App hands over each new watch over home or a favorite (`want`); `poll`
 * looks for their tables in SPC's WWP products on api.weather.gov, newest
 * first, and hands each over once, the first time it's known. A table is
 * usually out before the watch reaches the alerts; one that isn't is looked
 * for again each poll, for up to WANT_MS. The list is asked for at most
 * every LIST_EVERY_MS, and each product's text is read once. Tables are
 * kept, for the alerts' details. A watch that ends or is cancelled before
 * its table is found is let go (`unwant`), so it's never told once gone.
 */

export interface WatchProbsSource {
  listProducts(type: string): Promise<Array<{ id: string; issued: Date | null }>>;
  getProductText(id: string): Promise<string>;
}

/** A table to tell, and the place it was wanted for: "home", "Paducah, KY". */
export interface WatchProbsNews {
  probs: WatchProbs;
  over: string;
}

export const LIST_EVERY_MS = 2 * 60_000;
/** How long a watch's table is waited for. */
export const WANT_MS = 60 * 60_000;
/** Older tables are for last year's watches of the same number. */
const NEWEST_MS = 2 * 86_400_000;
/** Texts read at most per look, so a long list is never read whole. */
const READ_PER_LOOK = 10;

export class WatchProbsWatcher {
  private readonly known = new Map<number, WatchProbs>();
  private readonly read = new Set<string>();
  private readonly told = new Set<number>();
  /** Watches to tell: when they were wanted, and for where. */
  private readonly wanted = new Map<number, { since: number; over: string }>();
  private listedAt = -Infinity;
  private looking: Promise<void> | null = null;

  constructor(private readonly source: WatchProbsSource, private readonly clock: () => number = Date.now) {}

  /** The table for this watch, if it's been read. */
  get(number: number | null | undefined): WatchProbs | null {
    return number == null ? null : this.known.get(number) ?? null;
  }

  /** Looks for the tables of these watches not yet known. Never throws. */
  async load(numbers: Iterable<number>): Promise<void> {
    const wanted = new Set([...numbers].filter((n) => !this.known.has(n)));
    if (wanted.size === 0) return;
    if (this.looking) return this.looking;
    if (this.clock() - this.listedAt < LIST_EVERY_MS) return;
    this.listedAt = this.clock();
    this.looking = this.look(wanted).catch(() => {}).finally(() => { this.looking = null; });
    return this.looking;
  }

  private async look(wanted: Set<number>): Promise<void> {
    const now = this.clock();
    const list = await this.source.listProducts("WWP");
    let reads = 0;
    for (const p of list) {
      if (wanted.size === 0 || reads >= READ_PER_LOOK) break;
      if (this.read.has(p.id)) continue;
      if (p.issued && now - p.issued.getTime() > NEWEST_MS) break;
      reads++;
      let text: string;
      try {
        text = await this.source.getProductText(p.id);
      } catch {
        // Tried again next look, but never in the way of the ones after it.
        continue;
      }
      const probs = parseWatchProbs(text);
      this.read.add(p.id);
      // Newest first: a correction comes before what it corrects.
      if (probs && !this.known.has(probs.number)) {
        this.known.set(probs.number, probs);
        wanted.delete(probs.number);
      }
    }
  }

  /** These watches' tables are to be told once known, each for the place it's first wanted for. */
  want(watches: Iterable<{ number: number | null | undefined; over: string }>): void {
    for (const { number: n, over } of watches) {
      if (n != null && !this.told.has(n) && !this.wanted.has(n)) this.wanted.set(n, { since: this.clock(), over });
    }
  }

  /** These watches have ended or been cancelled: not to be told. */
  unwant(numbers: Iterable<number | null | undefined>): void {
    for (const n of numbers) if (n != null) this.wanted.delete(n);
  }

  /** The wanted watches' tables now known, each once, lowest number first. Never throws. */
  async poll(): Promise<WatchProbsNews[]> {
    const now = this.clock();
    for (const [n, { since }] of this.wanted) if (now - since > WANT_MS) this.wanted.delete(n);
    if (this.wanted.size === 0) return [];
    await this.load(this.wanted.keys());
    const out: WatchProbsNews[] = [];
    for (const [n, { over }] of [...this.wanted].sort(([a], [b]) => a - b)) {
      const probs = this.known.get(n);
      if (!probs) continue;
      this.wanted.delete(n);
      this.told.add(n);
      out.push({ probs, over });
    }
    return out;
  }
}
