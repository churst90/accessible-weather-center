/**
 * A replay's Level II volumes: listed from the archive, each read once and
 * in order, so its storms are found and followed from the ones before
 * (cells.ts), and those near the town measured for rotation and debris from
 * its lowest tilts (measure.ts), each couplet kept with the storm that had
 * it the scan before. What's kept of each is small: its storms and their
 * measure. The lowest tilt, for the pictures, is kept for the last
 * KEEP_VOLUMES asked for and read again from the archive when it's needed
 * after that; the higher tilts are dropped once measured. The next volume
 * is fetched while one is heard, so playing doesn't wait on the download.
 *
 * A volume that can't be fetched or read has no storms, and the tracking
 * carries its storms over it as the radar's does a scan it missed.
 */
import type { LatLon } from "../../core/types";
import { haversineMiles } from "../../core/radar/TileMath";
import type { ArchiveIO, ArchivedFile } from "../level3/archive";
import type { StormCell } from "../level3/detections";
import { measureScan, type Measured } from "../level3/measure";
import { readLevel2File, type Level2Tilt } from "./archive2";
import { CellTracker, findCells } from "./cells";
import { fetchLevel2, listLevel2 } from "./source";

/** Volumes whose lowest tilt is kept for the pictures. Each is two to four megabytes. */
const KEEP_VOLUMES = 6;
/** Tilts read for debris: the lowest and the next three up, as live. */
const MEASURE_TILTS = 4;

export interface Level2Scan {
  /** Null when the volume couldn't be had: then nothing is known of its storms. */
  cells: StormCell[] | null;
  /** Null with no storm near the town, or no velocity. */
  measured: Map<string, Measured> | null;
}

export interface Level2VolumesOptions {
  site: string;
  radar: LatLon;
  /** Storms within `withinMi` of here are measured. */
  near: LatLon;
  withinMi: number;
  io?: ArchiveIO;
}

export class Level2Volumes {
  private readonly opts: Level2VolumesOptions;
  private files: ArchivedFile[] = [];
  private readonly tracker: CellTracker;
  private readonly scans: Array<Promise<Level2Scan>> = [];
  private readonly lowests = new Map<number, Promise<Level2Tilt | null>>();
  private lastMeasured: Map<string, Measured> | null = null;
  /** The next volume's bytes, fetched while this one's heard. */
  private readonly ahead = new Map<number, Promise<Uint8Array>>();

  constructor(opts: Level2VolumesOptions) {
    this.opts = opts;
    this.tracker = new CellTracker(opts.radar);
  }

  /** The volumes' times between two times, oldest first. Throws when the archive can't be listed. */
  async list(from: number, to: number): Promise<number[]> {
    this.files = (await listLevel2(this.opts.site, from, to, this.opts.io)).filter((f) => !f.key.endsWith("_MDM"));
    return this.files.map((f) => f.time);
  }

  /** Volume `i`'s storms and measure, reading every volume before it first. */
  scan(i: number): Promise<Level2Scan> {
    for (let j = this.scans.length; j <= i; j++) {
      const before = j > 0 ? this.scans[j - 1] : Promise.resolve(null);
      this.scans.push(before.then(() => this.read(j)).catch(() => ({ cells: null, measured: null })));
    }
    return this.scans[i];
  }

  /** Volume `i`'s lowest tilt, from the archive again if it's no longer kept. Null when it can't be had. */
  lowest(i: number): Promise<Level2Tilt | null> {
    const kept = this.lowests.get(i);
    if (kept) {
      this.lowests.delete(i);
      this.lowests.set(i, kept);
      return kept;
    }
    // Kept while it's fetched, so the pictures asking at once fetch it once.
    const p = this.volume(i).then((tilts) => tilts?.[0] ?? null);
    this.keep(i, p);
    p.then((t) => {
      if (!t && this.lowests.get(i) === p) this.lowests.delete(i);
    });
    return p;
  }

  /** The key a volume is filed under, standing for its pictures. */
  key(i: number): string | null {
    return this.files[i]?.key ?? null;
  }

  private async read(i: number): Promise<Level2Scan> {
    const tilts = await this.volume(i);
    if (this.files[i + 1] && !this.ahead.has(i + 1)) {
      const next = fetchLevel2(this.files[i + 1].key, this.opts.io);
      next.catch(() => this.ahead.delete(i + 1));
      this.ahead.set(i + 1, next);
    }
    const reflectivity = tilts?.[0]?.reflectivity;
    if (!tilts || !reflectivity) return { cells: null, measured: null };
    const cells = this.tracker.update(this.files[i].time, findCells(reflectivity));
    let measured: Map<string, Measured> | null = null;
    const { near, withinMi } = this.opts;
    if (tilts[0].velocity && cells.some((c) => haversineMiles(near, c.position.coord) <= withinMi)) {
      measured = await measureScan(cells, {
        lowest: tilts[0],
        higher: async () => tilts.slice(1, MEASURE_TILTS),
        before: this.lastMeasured ?? undefined
      });
    }
    this.lastMeasured = measured;
    return { cells, measured };
  }

  /** Volume `i`'s tilts, fetched and read, its lowest kept. */
  private async volume(i: number): Promise<Level2Tilt[] | null> {
    const file = this.files[i];
    if (!file) return null;
    let tilts: Level2Tilt[] | null = null;
    try {
      const bytes = this.ahead.get(i) ?? fetchLevel2(file.key, this.opts.io);
      this.ahead.delete(i);
      tilts = (await readLevel2File(await bytes))?.tilts ?? null;
    } catch {
      tilts = null;
    }
    if (tilts?.length && !this.lowests.has(i)) this.keep(i, Promise.resolve(tilts[0]));
    return tilts;
  }

  private keep(i: number, lowest: Promise<Level2Tilt | null>): void {
    this.lowests.delete(i);
    this.lowests.set(i, lowest);
    for (const old of this.lowests.keys()) {
      if (this.lowests.size <= KEEP_VOLUMES) break;
      this.lowests.delete(old);
    }
  }
}
