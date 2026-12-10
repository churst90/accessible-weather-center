/**
 * Replaying a past storm from the radar archive, scan by scan, through the
 * same narration as the live radar.
 *
 * A replay steps through the radar's volume scans, the times its
 * detections were made. Each step forward past the furthest reached is
 * handed to a narration service of the replay's own, whose clock is the
 * replay's time, and what it says comes back from `step`. Stepping back,
 * or forward again over scans already heard, says nothing new: the
 * service is rebuilt silently from the first scan to the one shown, so
 * its storms are as they were, and narration picks up past the furthest.
 * `restart` hears it all again from the first.
 *
 * What NOAA's mosaic shows near the replay's town, hail and rotation that
 * passed, is read at each new scan's time and told with that scan's news,
 * as live. Rebuilding quietly reads it only at the scan landed on, so what
 * was said before isn't said again as new. The satellite's lightning near
 * the town, given `lightning`, is read and told the same way.
 *
 * Each scan with a storm within STORMS_WITHIN_MI of the town is measured
 * for rotation and debris from its own pictures (measure.ts), as live. The
 * higher tilts' lists are fetched only when debris first shows. A scan's
 * measure is kept, so a rebuild doesn't read its pictures again.
 *
 * What it says is only ever returned as words. Nothing here can notify:
 * the replay's service is given no messages feed, and the news it hands
 * over keeps only what's spoken, never its notices or sound.
 *
 * The pictures the Grid Explorer reads come from `pictures` and `history`,
 * which serve the archived file at or before the replay's time. Their own
 * clock only moves forward, a step at a time, so going back in the replay
 * still counts as due to look again.
 *
 * Files are fetched as asked for and kept while the replay is open.
 *
 * Storms from before the Level III archive begins, in 2020, are replayed
 * from Level II, the radar's full-detail data (level2/volumes.ts). There
 * the app finds and follows the storms itself, and measures them, reading
 * each volume once and in order; the scans carry those storms in place of
 * the radar's tracking, and the pictures are served from the volumes'
 * lowest tilts. NOAA's mosaic and the satellite's lightning aren't archived
 * that far back, so neither is read.
 */
import type { RadarSite } from "../../core/radar/beam";
import { archiveSite, fetchArchived, listArchive, type ArchiveIO, type ArchiveProduct, type ArchivedFile } from "./archive";
import { LEVEL3_PRODUCTS, type Level3FeedOptions, type Level3Scan } from "./feed";
import type { Level3FetchResult, Level3Name } from "./fetch";
import { RadarHistory, type ListedScan } from "./history";
import type { NarrationPlace, RadarWording } from "./narrate";
import { summarize, type Tier } from "./narrator";
import { RadarPictures } from "./pictures";
import { readLevel3, type Level3Product } from "./product";
import { readRadial, type RadialField } from "./radial";
import { stormCells } from "./detections";
import { measureScan, type Measured } from "./measure";
import type { Tilt } from "./couplets";
import { haversineMiles } from "../../core/radar/TileMath";
import { STORMS_WITHIN_MI } from "../glm/stormLightning";
import { RadarNarrationService, speechOrder, type RadarStormsNow } from "./service";
import type { MosaicCheck } from "../mrms/mosaicWatch";
import type { LightningCheck } from "../glm/lightningWatch";
import { Level2Volumes } from "../level2/volumes";

export interface ReplayEvent {
  id: string;
  /** "Rolling Fork, Mississippi" */
  name: string;
  /** "Rolling Fork" */
  short: string;
  site: RadarSite;
  /** The span replayed, UTC. */
  from: number;
  to: number;
  /** Distances are said from here. */
  place: NarrationPlace;
  timeZone: string;
  /** What the archive lacks for this one, said at the start, and in the list unless `brief` is. */
  lacks: string | null;
  /** A shorter `lacks` for the list, so walking it stays quick. */
  brief?: string;
  /** Replayed from Level II, the radar's full-detail data, for a storm before the Level III archive. */
  level2?: boolean;
}

const MS = (iso: string) => Date.parse(iso);

export const REPLAY_EVENTS: readonly ReplayEvent[] = [
  {
    id: "mayfield-2021",
    name: "Mayfield, Kentucky",
    short: "Mayfield",
    site: { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } },
    from: MS("2021-12-11T02:30:00Z"),
    to: MS("2021-12-11T04:15:00Z"),
    place: { name: "Mayfield", coord: { lat: 36.7418, lon: -88.6367 }, timeZone: "America/Chicago" },
    timeZone: "America/Chicago",
    lacks: null
  },
  {
    id: "rolling-fork-2023",
    name: "Rolling Fork, Mississippi",
    short: "Rolling Fork",
    site: { id: "KDGX", name: "Jackson", coord: { lat: 32.28, lon: -89.984 } },
    from: MS("2023-03-25T00:15:00Z"),
    to: MS("2023-03-25T01:50:00Z"),
    place: { name: "Rolling Fork", coord: { lat: 32.9068, lon: -90.8782 }, timeZone: "America/Chicago" },
    timeZone: "America/Chicago",
    lacks: "For this storm the archive has the radar's rotation and storm tracking, but not its tornado signatures or hail estimates. The app still measures rotation and debris from the radar's pictures, and NOAA's mosaic gives hail and rotation near Rolling Fork."
  },
  {
    id: "joplin-2011",
    name: "Joplin, Missouri",
    short: "Joplin",
    site: { id: "KSGF", name: "Springfield", coord: { lat: 37.2353, lon: -93.4003 } },
    from: MS("2011-05-22T22:10:00Z"),
    to: MS("2011-05-22T23:05:00Z"),
    place: { name: "Joplin", coord: { lat: 37.084, lon: -94.513 }, timeZone: "America/Chicago" },
    timeZone: "America/Chicago",
    lacks:
      "This replay uses the radar's raw data, so the storm names, tracks and rotation come from the app, not from the radar's own detections. " +
      "The app names a storm about five minutes after it first shows, so early scans can be quiet. " +
      "This radar could not yet show debris. NOAA's mosaic isn't archived this far back, so there is no hail or rotation track from it. " +
      "It downloads about 40 megabytes as it plays.",
    brief: "Radar data only; the app finds the storms itself. About 40 megabytes.",
    level2: true
  },
  {
    id: "moore-2013",
    name: "Moore, Oklahoma",
    short: "Moore",
    site: { id: "KTLX", name: "Oklahoma City", coord: { lat: 35.3331, lon: -97.2778 } },
    from: MS("2013-05-20T19:45:00Z"),
    to: MS("2013-05-20T20:40:00Z"),
    place: { name: "Moore", coord: { lat: 35.339, lon: -97.487 }, timeZone: "America/Chicago" },
    timeZone: "America/Chicago",
    lacks:
      "This replay uses the radar's raw data, so the storm names, tracks and rotation come from the app, not from the radar's own detections. " +
      "The app names a storm about five minutes after it first shows, so early scans can be quiet. The app also measures debris. " +
      "NOAA's mosaic isn't archived this far back, so there is no hail or rotation track from it. " +
      "It downloads about 120 megabytes as it plays.",
    brief: "Radar data only; the app finds the storms itself. About 120 megabytes.",
    level2: true
  }
];

/** The archive's pictures, the gateway's first and the super-resolution ones from 2022 after. */
const PICTURE_FILES: Partial<Record<Level3Name, ArchiveProduct[]>> = {
  N0Q: ["N0Q", "N0B"],
  N0U: ["N0U", "N0G"],
  N0C: ["N0C"]
};
/** The next tilts up, by tilt, each as velocity, correlation coefficient and reflectivity, newer names last. */
const HIGHER_FILES: ReadonlyArray<readonly [ArchiveProduct[], ArchiveProduct[], ArchiveProduct[]]> = [
  [["N1U", "N1G"], ["N1C"], ["N1Q", "N1B"]],
  [["N2U"], ["N2C"], ["N2Q", "N2B"]],
  [["N3U"], ["N3C"], ["N3Q", "N3B"]]
];
const CACHE_FILES = 80;
/** The pictures' own clock moves this much each step, past their refresh times. */
const TICK_MS = 10 * 60_000;
/** A scan measured within this long before another counts as the one before it. */
const BEFORE_MS = 12 * 60_000;

export interface ReplaySessionOptions {
  io?: ArchiveIO;
  /** Read at each scan, as the live narration's are. */
  settings(): { wording: RadarWording; maxTier: Tier };
  /** NOAA's mosaic, read at each scan's time; none, and it isn't. */
  mosaic?: MosaicCheck;
  /** The satellite's lightning, read up to each scan's time; none, and it isn't. */
  lightning?: LightningCheck;
}

export interface ReplayStep {
  /** 1-based. */
  index: number;
  count: number;
  time: Date;
  /** What's new, for scans not heard before; empty otherwise. */
  spoken: string[];
}

export type ReplayLoad = { ok: true; scans: number } | { ok: false; error: string };

export class ReplaySession {
  readonly event: ReplayEvent;
  private readonly io: ArchiveIO | undefined;
  private readonly opts: ReplaySessionOptions;
  /** Each detection product's files, by scan time. */
  private readonly detections = new Map<number, Partial<Record<Level3Name, string>>>();
  private volumes: number[] = [];
  /** Each picture's files, oldest first. */
  private readonly pictureFiles = new Map<Level3Name, ArchivedFile[]>();
  private readonly bytes = new Map<string, Promise<Uint8Array>>();
  private readonly products = new Map<string, Level3Product | null>();
  /** Each scan's measure, by scan time. */
  private readonly measures = new Map<number, Map<string, Measured> | null>();
  /** The higher tilts' files, by tilt and by scan time; listed when debris first shows. */
  private higherFiles: Promise<Array<Array<Map<number, string>>>> | null = null;
  /** Level II only: the volumes, standing in for the detections and pictures. */
  private readonly level2: Level2Volumes | null;
  private service: RadarNarrationService | null = null;
  private onScan: ((scan: Level3Scan) => void) | null = null;
  private flushNow: (() => void) | null = null;
  private heard: string[] = [];
  /** The scan shown, -1 before the first, and the furthest narrated. */
  private at = -1;
  private furthest = -1;
  private ticks = 0;
  readonly pictures: RadarPictures;
  readonly history: RadarHistory;

  constructor(event: ReplayEvent, opts: ReplaySessionOptions) {
    this.event = event;
    this.io = opts.io;
    this.opts = opts;
    this.level2 = event.level2
      ? new Level2Volumes({ site: event.site.id, radar: event.site.coord, near: event.place.coord, withinMi: STORMS_WITHIN_MI, io: opts.io })
      : null;
    const clock = () => this.ticks * TICK_MS;
    this.pictures = new RadarPictures({ fetch: (site, product, since) => this.servePicture(site, product, since), now: clock });
    this.history = new RadarHistory({
      fetch: (site, product, file) => this.serveHistory(site, product, file),
      list: async (site, product) => this.listHistory(site, product),
      now: clock
    });
  }

  /** Finds the replay's files. Nothing is fetched but the archive's lists. */
  async load(): Promise<ReplayLoad> {
    const { site, from, to } = this.event;
    if (this.level2) {
      try {
        this.volumes = await this.level2.list(from, to);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      if (this.volumes.length === 0) return { ok: false, error: "the archive has no scans from this radar then" };
      return { ok: true, scans: this.volumes.length };
    }
    try {
      const det = await Promise.all(LEVEL3_PRODUCTS.map(async (p) => [p, await listArchive(site.id, p, from, to, this.io)] as const));
      for (const [product, files] of det) {
        for (const f of files) {
          const at = this.detections.get(f.time) ?? {};
          at[product] = f.key;
          this.detections.set(f.time, at);
        }
      }
      this.volumes = [...this.detections.keys()].sort((a, b) => a - b);
      // Pictures reach back before the first scan, for stepping back through them.
      for (const [product, names] of Object.entries(PICTURE_FILES) as Array<[Level3Name, ArchiveProduct[]]>) {
        for (const name of names) {
          const files = await listArchive(site.id, name, from - 2 * 3_600_000, to, this.io);
          if (files.length) {
            this.pictureFiles.set(product, files);
            break;
          }
        }
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (this.volumes.length === 0) return { ok: false, error: "the archive has no scans from this radar then" };
    return { ok: true, scans: this.volumes.length };
  }

  get count(): number {
    return this.volumes.length;
  }

  /** The scan shown, 1-based; 0 before the first. */
  get index(): number {
    return this.at + 1;
  }

  /** The replay's time: the scan shown. */
  get time(): Date {
    return new Date(this.volumes[Math.max(this.at, 0)] ?? this.event.from);
  }

  get atEnd(): boolean {
    return this.at >= this.volumes.length - 1;
  }

  /** The furthest scan narrated, 1-based; 0 before the first. */
  get heardTo(): number {
    return this.furthest + 1;
  }

  /** The scan shown in one line, as the first scan's summary says it. */
  stateText(): string {
    return summarize(this.storms().storms, {
      radarName: this.event.site.name,
      places: [this.event.place],
      wording: this.opts.settings().wording
    });
  }

  /** The storms in the scan shown. */
  storms(): RadarStormsNow {
    return this.service?.storms() ?? { state: "waiting", storms: [], radars: [this.event.site.name], newest: null };
  }

  /** Goes to scan `index` (1-based). Narrates any scans past the furthest heard. */
  async step(index: number): Promise<ReplayStep> {
    const target = Math.max(0, Math.min(this.volumes.length - 1, index - 1));
    this.ticks++;
    if (target < this.at || !this.service) {
      this.rebuild();
      this.at = -1;
    }
    const spoken: string[] = [];
    while (this.at < target) {
      this.at++;
      const loud = this.at > this.furthest;
      // NOAA's mosaic is read at the scan stopped on, and at the furthest heard before going
      // past it, so what was heard there isn't said again as new.
      const mosaic = loud || this.at === target || (this.at === this.furthest && target > this.furthest);
      spoken.push(...(await this.deliver(this.at, loud, mosaic)));
      if (loud) this.furthest = this.at;
    }
    return { index: this.at + 1, count: this.volumes.length, time: this.time, spoken };
  }

  /** Back to before the first scan, to be heard again from there. */
  restart(): void {
    this.rebuild();
    this.at = -1;
    this.furthest = -1;
    this.ticks++;
  }

  stop(): void {
    this.service?.stop();
    this.service = null;
  }

  private rebuild(): void {
    this.service?.stop();
    this.opts.mosaic?.forget();
    this.opts.lightning?.forget();
    this.onScan = null;
    this.flushNow = null;
    this.service = new RadarNarrationService({
      settings: this.opts.settings,
      onNews: (news) => {
        this.heard.push(...speechOrder(news));
      },
      makeFeed: (o: Level3FeedOptions) => {
        this.onScan = o.onScan;
        return { start() {}, stop() {} };
      },
      clock: () => this.volumes[Math.max(this.at, 0)] ?? this.event.from,
      // Each scan's news is told when it's handed over, not after a wait.
      setTimer: (fn) => {
        this.flushNow = fn;
        return 1;
      },
      clearTimer: () => {
        this.flushNow = null;
      }
    });
    this.service.watch([this.event.site], [this.event.place]);
  }

  /** Hands scan `i` to the narration; `mosaic`, and NOAA's mosaic is read at its time too. */
  private async deliver(i: number, loud: boolean, mosaic: boolean): Promise<string[]> {
    const time = this.volumes[i];
    const files = this.detections.get(time) ?? {};
    const products: Level3Scan["products"] = {};
    const archived = mosaic && !this.level2;
    const [places, lightning, level2] = await Promise.all([
      archived ? this.mosaicAt(time) : [],
      archived ? this.lightningAt(time) : [],
      this.level2?.scan(i) ?? null,
      ...(Object.entries(files) as Array<[Level3Name, string]>).map(async ([name, key]) => {
        const p = await this.product(key);
        if (p) products[name] = p;
      })
    ]);
    this.heard = [];
    const scan: Level3Scan = { site: this.event.site.id.toUpperCase(), scanTime: new Date(time), products };
    if (level2?.cells) scan.cells = level2.cells;
    const measured = level2 ? level2.measured : await this.measureAt(time, products.NST);
    if (measured) scan.measured = measured;
    this.service?.tellPlaces([...(places ?? []), ...(lightning ?? [])]);
    this.onScan?.(scan);
    const flush = this.flushNow;
    this.flushNow = null;
    flush?.();
    const said = this.heard;
    this.heard = [];
    return loud ? said : [];
  }

  /** Scan `time`'s storms measured from its pictures, or null with no storm near the town or no velocity. */
  private async measureAt(time: number, tracking: Level3Product | undefined): Promise<Map<string, Measured> | null> {
    if (this.measures.has(time)) return this.measures.get(time)!;
    let out: Map<string, Measured> | null = null;
    const cells = tracking ? stormCells(tracking) : [];
    if (cells.some((c) => haversineMiles(this.event.place.coord, c.position.coord) <= STORMS_WITHIN_MI)) {
      const lowest = (product: Level3Name) => this.radialAt(this.pictureFiles.get(product)?.find((f) => f.time === time)?.key);
      const [velocity, cc, reflectivity] = await Promise.all([lowest("N0U"), lowest("N0C"), lowest("N0Q")]);
      if (velocity) out = await measureScan(cells, { lowest: { velocity, cc, reflectivity }, higher: () => this.higherAt(time), before: this.measuredBefore(time) });
    }
    this.measures.set(time, out);
    return out;
  }

  /** The measure of the scan just before `time`, if it's been measured, for keeping each couplet with its storm. */
  private measuredBefore(time: number): Map<string, Measured> | undefined {
    let at = -Infinity;
    for (const t of this.measures.keys()) if (t < time && t > at) at = t;
    return time - at <= BEFORE_MS ? (this.measures.get(at) ?? undefined) : undefined;
  }

  /** The next tilts up at scan `time`, up to the first without its correlation coefficient. */
  private async higherAt(time: number): Promise<Tilt[]> {
    this.higherFiles ??= this.listHigher();
    const tilts: Tilt[] = [];
    for (const files of await this.higherFiles) {
      const [velocity, cc, reflectivity] = await Promise.all(files.map((byTime) => this.radialAt(byTime.get(time))));
      if (!cc) break;
      tilts.push({ velocity, cc, reflectivity });
    }
    return tilts;
  }

  private async listHigher(): Promise<Array<Array<Map<number, string>>>> {
    const { site, from, to } = this.event;
    const list = async (names: ArchiveProduct[]) => {
      for (const name of names) {
        const files = await listArchive(site.id, name, from, to, this.io).catch(() => []);
        if (files.length) return new Map(files.map((f) => [f.time, f.key]));
      }
      return new Map<number, string>();
    };
    return Promise.all(HIGHER_FILES.map((tilt) => Promise.all(tilt.map(list))));
  }

  private async radialAt(key: string | undefined): Promise<RadialField | null> {
    if (!key) return null;
    try {
      return readRadial(await this.file(key));
    } catch {
      return null;
    }
  }

  /** What NOAA's mosaic shows near the town at `time`; nothing when it can't be read. */
  private async mosaicAt(time: number) {
    const m = this.opts.mosaic;
    if (!m) return [];
    try {
      return await m.check([this.event.place], this.opts.settings().wording, time, time);
    } catch {
      return [];
    }
  }

  /** The satellite's lightning near the town up to `time`; nothing when it can't be read. */
  private async lightningAt(time: number) {
    const l = this.opts.lightning;
    if (!l) return [];
    try {
      // The storms of the scan before: the jump test moves each along its motion.
      const storms = { list: this.service?.storms().storms ?? [], radarName: () => this.event.site.name };
      return await l.check([this.event.place], this.opts.settings().wording, time, time, storms);
    } catch {
      return [];
    }
  }

  private async product(key: string): Promise<Level3Product | null> {
    if (this.products.has(key)) return this.products.get(key)!;
    let p: Level3Product | null = null;
    try {
      p = readLevel3(await this.file(key));
    } catch {
      p = null;
    }
    this.products.set(key, p);
    return p;
  }

  private file(key: string): Promise<Uint8Array> {
    let f = this.bytes.get(key);
    if (f) {
      this.bytes.delete(key);
      this.bytes.set(key, f);
      return f;
    }
    f = fetchArchived(key, this.io);
    f.catch(() => this.bytes.delete(key));
    this.bytes.set(key, f);
    for (const old of this.bytes.keys()) {
      if (this.bytes.size <= CACHE_FILES) break;
      this.bytes.delete(old);
    }
    return f;
  }

  private shownTime(): number {
    return this.volumes[Math.max(this.at, 0)] ?? this.event.from;
  }

  /** The file a picture is at the replay's time: the newest at or before it. */
  private fileAt(product: Level3Name): ArchivedFile | null {
    const t = this.shownTime();
    if (product === "NST") {
      const time = [...this.volumes].reverse().find((v) => v <= t);
      const key = time === undefined ? undefined : this.detections.get(time)?.NST;
      return key && time !== undefined ? { key, time } : null;
    }
    const files = this.pictureFiles.get(product) ?? [];
    for (let i = files.length - 1; i >= 0; i--) if (files[i].time <= t) return files[i];
    return null;
  }

  private async servePicture(site: string, product: Level3Name, since: string | null): Promise<Level3FetchResult> {
    if (archiveSite(site) !== archiveSite(this.event.site.id)) return { ok: false, error: "not this replay's radar" };
    if (this.level2) return this.serveLevel2(product, Math.max(this.at, 0), since);
    const f = this.fileAt(product);
    if (!f) return { ok: false, error: "the archive has no such scan then" };
    if (f.key === since) return { ok: true, changed: false };
    try {
      return { ok: true, changed: true, bytes: await this.file(f.key), lastModified: f.key };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Past scans at the replay's time, named by their place in the archive's list. */
  private listHistory(site: string, product: Level3Name): ListedScan[] | null {
    if (archiveSite(site) !== archiveSite(this.event.site.id)) return null;
    if (this.level2) {
      const out: ListedScan[] = [];
      for (let i = Math.max(this.at, 0); i >= 0; i--) out.push({ file: `sn.${String(i).padStart(4, "0")}`, time: this.volumes[i] });
      return out;
    }
    const t = this.shownTime();
    const files = this.pictureFiles.get(product) ?? [];
    const out: ListedScan[] = [];
    for (let i = files.length - 1; i >= 0; i--) {
      if (files[i].time <= t) out.push({ file: `sn.${String(i).padStart(4, "0")}`, time: files[i].time });
    }
    return out.length ? out : null;
  }

  private async serveHistory(site: string, product: Level3Name, file: string): Promise<Level3FetchResult> {
    const i = /^sn\.(\d{4})$/.exec(file);
    if (this.level2) {
      if (!i || archiveSite(site) !== archiveSite(this.event.site.id)) return { ok: false, error: "the archive has no such scan" };
      return this.serveLevel2(product, +i[1], null);
    }
    const f = i ? this.pictureFiles.get(product)?.[+i[1]] : undefined;
    if (!f || archiveSite(site) !== archiveSite(this.event.site.id)) return { ok: false, error: "the archive has no such scan" };
    try {
      return { ok: true, changed: true, bytes: await this.file(f.key), lastModified: null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Volume `i`'s picture, from its lowest tilt, or for NST its storms; unchanged when it's the volume `since` names. */
  private async serveLevel2(product: Level3Name, i: number, since: string | null): Promise<Level3FetchResult> {
    const key = this.level2!.key(i);
    if (!key) return { ok: false, error: "the archive has no such scan" };
    if (key === since) return { ok: true, changed: false };
    const empty = new Uint8Array(0);
    if (product === "NST") {
      const { cells } = await this.level2!.scan(i);
      if (!cells) return { ok: false, error: "the archive's scan couldn't be read" };
      return { ok: true, changed: true, bytes: empty, lastModified: key, cells };
    }
    const tilt = await this.level2!.lowest(i);
    if (!tilt) return { ok: false, error: "the archive's scan couldn't be read" };
    const field = product === "N0Q" ? tilt.reflectivity : product === "N0U" ? tilt.velocity : product === "N0C" ? tilt.cc : null;
    if (!field) return { ok: false, error: product === "N0C" ? "the radar couldn't measure correlation coefficient yet" : "the radar has no such picture" };
    return { ok: true, changed: true, bytes: empty, lastModified: key, field };
  }
}
