/**
 * Watches one radar and hands over each new scan's detections.
 *
 * Every 30 seconds it asks the gateway for the five detection products,
 * passing the Last-Modified it already has, so between scans each answer is
 * a bodiless 304. A scan takes 4 to 6 minutes in severe weather and the
 * products land within a minute of each other, so the feed waits until all
 * five carry the new scan's time and then hands them over together. If one
 * hasn't come by `settleMs` after the first, the scan goes out without it:
 * late is better than silent.
 *
 * The time is injectable so tests can run the clock.
 */
import { readLevel3, type Level3Product } from "./product";
import { fetchLevel3, type Level3FetchResult, type Level3Name } from "./fetch";

export const LEVEL3_PRODUCTS: readonly Level3Name[] = ["NST", "NMD", "NTV", "NHI", "NSS"];

export interface Level3Scan {
  site: string;
  scanTime: Date;
  /** Each product that came with this scan. A missing one didn't arrive in time. */
  products: Partial<Record<Level3Name, Level3Product>>;
}

export interface Level3FeedOptions {
  /** The radar, as api.weather.gov names it: "KPAH". */
  site: string;
  onScan(scan: Level3Scan): void;
  /** A product couldn't be fetched or read. The feed keeps going. */
  onError?(product: Level3Name, error: string): void;
  intervalMs?: number;
  settleMs?: number;
  fetch?: (site: string, product: Level3Name, since: string | null) => Promise<Level3FetchResult>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class Level3Feed {
  readonly site: string;
  private readonly opts: Level3FeedOptions;
  private readonly intervalMs: number;
  private readonly settleMs: number;
  private readonly since = new Map<Level3Name, string>();
  private readonly latest = new Map<Level3Name, Level3Product>();
  /** The newest scan time seen, and when we first saw it. */
  private pending: { time: number; seenAt: number } | null = null;
  private lastSent = 0;
  private timer: unknown = null;
  private running = false;
  private polling: Promise<void> | null = null;

  constructor(opts: Level3FeedOptions) {
    this.opts = opts;
    this.site = opts.site.toUpperCase();
    this.intervalMs = opts.intervalMs ?? 30_000;
    this.settleMs = opts.settleMs ?? 90_000;
  }

  /** The start of the newest scan handed over, or null before the first. */
  get lastScanTime(): Date | null {
    return this.lastSent ? new Date(this.lastSent) : null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) (this.opts.clearTimer ?? clearTimeout)(this.timer as ReturnType<typeof setTimeout>);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    await this.poll();
    if (!this.running) return;
    this.timer = (this.opts.setTimer ?? setTimeout)(() => void this.tick(), this.intervalMs);
  }

  /** One round of fetches. Concurrent calls share the round already running. */
  poll(): Promise<void> {
    this.polling ??= this.pollProducts().finally(() => { this.polling = null; });
    return this.polling;
  }

  private async pollProducts(): Promise<void> {
    const fetchOne = this.opts.fetch ?? fetchLevel3;
    await Promise.all(LEVEL3_PRODUCTS.map(async (name) => {
      const result = await fetchOne(this.site, name, this.since.get(name) ?? null);
      if (!result.ok) {
        this.opts.onError?.(name, result.error);
        return;
      }
      if (!result.changed) return;
      const product = readLevel3(result.bytes);
      if (!product) {
        this.opts.onError?.(name, "unreadable product");
        return;
      }
      if (result.lastModified) this.since.set(name, result.lastModified);
      this.latest.set(name, product);
    }));
    this.settle();
  }

  private settle(): void {
    const now = (this.opts.now ?? Date.now)();
    let newest = 0;
    for (const p of this.latest.values()) newest = Math.max(newest, p.scanTime.getTime());
    if (newest <= this.lastSent) return;
    if (!this.pending || this.pending.time !== newest) this.pending = { time: newest, seenAt: now };

    const products: Level3Scan["products"] = {};
    for (const [name, p] of this.latest) if (p.scanTime.getTime() === newest) products[name] = p;
    const complete = LEVEL3_PRODUCTS.every((name) => products[name]);
    if (!complete && now - this.pending.seenAt < this.settleMs) return;

    this.lastSent = newest;
    this.pending = null;
    this.opts.onScan({ site: this.site, scanTime: new Date(newest), products });
  }
}
