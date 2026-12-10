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
 * While pictures are on (`setPictures`), each round also asks for the lowest
 * tilt's velocity, correlation coefficient and reflectivity, kept by scan,
 * and a scan handed over with them carries our own measure of its storms'
 * rotation and debris (measure.ts). The scan's lowest tilt comes first and
 * its detections last, so its pictures are in hand by then. When debris
 * shows, the next three tilts are fetched once, for how high it goes; one
 * from a later scan than the detections isn't used.
 *
 * The time is injectable so tests can run the clock.
 */
import { readLevel3, type Level3Product } from "./product";
import { fetchLevel3, type Level3FetchResult, type Level3Name } from "./fetch";
import { readRadial, type RadialField } from "./radial";
import { stormCells, type StormCell } from "./detections";
import { measureScan, type Measured, type ScanPictures } from "./measure";
import type { Tilt } from "./couplets";

export const LEVEL3_PRODUCTS: readonly Level3Name[] = ["NST", "NMD", "NTV", "NHI", "NSS"];
/** The lowest tilt's velocity, correlation coefficient and reflectivity, for measuring rotation and debris. */
export const LOWEST_PICTURES: readonly Level3Name[] = ["N0U", "N0C", "N0Q"];
/** The next tilts up, by tilt: velocity, correlation coefficient, reflectivity. */
export const HIGHER_PICTURES: ReadonlyArray<readonly [Level3Name, Level3Name, Level3Name]> = [
  ["N1U", "N1C", "N1Q"],
  ["N2U", "N2C", "N2Q"],
  ["N3U", "N3C", "N3Q"]
];
/** Scans' pictures kept, by scan, while their detections are awaited. */
const PICTURE_SCANS = 3;

export interface Level3Scan {
  site: string;
  scanTime: Date;
  /** Each product that came with this scan. A missing one didn't arrive in time. */
  products: Partial<Record<Level3Name, Level3Product>>;
  /** Our own measure of each storm's rotation and debris, by the radar's name for it, when the pictures were read. */
  measured?: Map<string, Measured>;
  /** The storms the app found itself, from Level II, used in place of the radar's tracking (NST), which Level II hasn't got. */
  cells?: StormCell[];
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
  /** Each picture product's fields, by scan time. */
  private readonly pictures = new Map<Level3Name, Map<number, RadialField>>();
  private picturesOn = false;
  /** The newest scan time seen, and when we first saw it. */
  private pending: { time: number; seenAt: number } | null = null;
  private lastSent = 0;
  /** The last scan's measure, so a couplet stays with the storm that had it. */
  private measured: Map<string, Measured> | null = null;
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

  /** Ask for the lowest tilt's pictures each round, or stop. Off forgets those held. */
  setPictures(on: boolean): void {
    this.picturesOn = on;
    if (on) return;
    this.pictures.clear();
    for (const name of LOWEST_PICTURES) this.since.delete(name);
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
    const pictures = this.picturesOn ? LOWEST_PICTURES : [];
    await Promise.all([...LEVEL3_PRODUCTS, ...pictures].map(async (name) => {
      const result = await fetchOne(this.site, name, this.since.get(name) ?? null);
      // A picture that can't be had leaves the storms unmeasured, which isn't a fault worth telling.
      if (pictures.includes(name)) {
        if (result.ok && result.changed) this.keepPicture(name, result);
        return;
      }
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
    await this.settle();
  }

  private keepPicture(name: Level3Name, result: Extract<Level3FetchResult, { changed: true }>): void {
    const field = readRadial(result.bytes);
    if (!field) return;
    if (result.lastModified) this.since.set(name, result.lastModified);
    const byScan = this.pictures.get(name) ?? new Map<number, RadialField>();
    byScan.set(field.scanTime.getTime(), field);
    for (const t of [...byScan.keys()].sort((a, b) => a - b).slice(0, -PICTURE_SCANS)) byScan.delete(t);
    this.pictures.set(name, byScan);
  }

  /** The scan's pictures, or null without its lowest velocity. */
  private picturesFor(time: number): ScanPictures | null {
    const at = (name: Level3Name) => this.pictures.get(name)?.get(time) ?? null;
    const velocity = at("N0U");
    if (!velocity) return null;
    return {
      lowest: { velocity, cc: at("N0C"), reflectivity: at("N0Q") },
      higher: () => this.higherTilts(time)
    };
  }

  /** The next tilts up from scan `time`, up to the first that isn't to be had for it. */
  private async higherTilts(time: number): Promise<Tilt[]> {
    const fetchOne = this.opts.fetch ?? fetchLevel3;
    const read = async (name: Level3Name) => {
      const result = await fetchOne(this.site, name, null);
      const field = result.ok && result.changed ? readRadial(result.bytes) : null;
      return field && field.scanTime.getTime() === time ? field : null;
    };
    const got = await Promise.all(HIGHER_PICTURES.map(async (names) => {
      const [velocity, cc, reflectivity] = await Promise.all(names.map(read));
      return { velocity, cc, reflectivity };
    }));
    const tilts: Tilt[] = [];
    for (const t of got) {
      if (!t.cc) break;
      tilts.push(t);
    }
    return tilts;
  }

  private async settle(): Promise<void> {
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
    const scan: Level3Scan = { site: this.site, scanTime: new Date(newest), products };
    const pictures = this.picturesOn ? this.picturesFor(newest) : null;
    if (pictures && products.NST) scan.measured = await measureScan(stormCells(products.NST), { ...pictures, before: this.measured ?? undefined });
    this.measured = scan.measured ?? null;
    this.opts.onScan(scan);
  }
}
