/**
 * Storms with a lasting identity and a scan-by-scan history, from one radar.
 *
 * The radar's storm tracking names each cell with two characters ("W0") and
 * keeps the name while it follows the cell. Names are recycled once a cell
 * dies, so the same name later can be a different storm. A cell carries on
 * from the last scan's cell of the same name when the table doesn't call it
 * NEW, it was last seen within `gapMs`, and it hasn't jumped further than a
 * storm can move. Anything else is a new storm, with a new key.
 *
 * Each scan's mesocyclones, vortex signatures, hail and structure are joined
 * to their storm by name, so a storm's history says, scan by scan, what the
 * radar found in it: how its rotation strengthened, when a TVS appeared, how
 * its hail grew. Our own measure of its rotation and debris, when the scan
 * brought one (measure.ts), is joined the same way.
 */
import { haversineMiles } from "../../core/radar/TileMath";
import {
  hailEstimates, mesocyclones, stormCells, stormStructures, vortexSignatures,
  type HailEstimate, type Mesocyclone, type StormCell, type StormStructure, type VortexSignature
} from "./detections";
import type { Level3Scan } from "./feed";
import type { Measured } from "./measure";

export interface StormSnapshot {
  scanTime: Date;
  cell: StormCell;
  /** Strongest first. */
  mesocyclones: Mesocyclone[];
  vortices: VortexSignature[];
  hail: HailEstimate | null;
  structure: StormStructure | null;
  /** Our own measure of its rotation and debris (measure.ts); absent when the scan's velocity wasn't read. */
  measured?: Measured;
  /** The app found the storm itself (Level II): there are none of the radar's detections, mesocyclones among them. */
  own?: boolean;
}

export interface TrackedStorm {
  /** Unique for the life of the storm: radar, name and the scan it was first seen in. */
  key: string;
  site: string;
  /** The radar's name for it, "W0". */
  id: string;
  firstSeen: Date;
  /** Oldest first; the last is the newest scan it was in. */
  history: StormSnapshot[];
}

export interface StormUpdate {
  /** The storms in this scan, in the order the radar listed them. */
  active: TrackedStorm[];
  /** Storms not seen for longer than the gap: gone, or dropped by the tracking. */
  ended: TrackedStorm[];
}

export interface StormTrackerOptions {
  /** Scans kept per storm: 24 is about two hours in severe weather. */
  maxHistory?: number;
  /** How long a storm can go unlisted and still carry on under its name. */
  gapMs?: number;
}

/** Faster than any storm moves, in miles an hour, plus slack for the cell's centre wandering. */
const MAX_STORM_MPH = 120;
const SLACK_MI = 8;

const byName = <T extends { stormId: string }>(items: T[]) => {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.stormId);
    if (list) list.push(item);
    else map.set(item.stormId, [item]);
  }
  return map;
};

export class StormTracker {
  readonly site: string;
  private readonly maxHistory: number;
  private readonly gapMs: number;
  private readonly current = new Map<string, TrackedStorm>();
  private lastScan = 0;

  constructor(site: string, { maxHistory = 24, gapMs = 15 * 60_000 }: StormTrackerOptions = {}) {
    this.site = site.toUpperCase();
    this.maxHistory = maxHistory;
    this.gapMs = gapMs;
  }

  /** Every storm still followed, including those missing from the latest scan but within the gap. */
  get storms(): TrackedStorm[] {
    return [...this.current.values()];
  }

  /**
   * Take in a scan. A scan without storm tracking, or older than one already
   * taken, changes nothing: without positions the detections can't be placed.
   * The app's own storms, from Level II, stand in for the radar's tracking.
   */
  update(scan: Level3Scan): StormUpdate {
    const time = scan.scanTime.getTime();
    const tracking = scan.products.NST;
    const cells = scan.cells ?? (tracking ? stormCells(tracking) : null);
    if (!cells || time <= this.lastScan) return { active: [], ended: [] };
    this.lastScan = time;

    const mesos = byName(scan.products.NMD ? mesocyclones(scan.products.NMD) : []);
    const vortices = byName(scan.products.NTV ? vortexSignatures(scan.products.NTV) : []);
    const hail = byName(scan.products.NHI ? hailEstimates(scan.products.NHI) : []);
    const structure = byName(scan.products.NSS ? stormStructures(scan.products.NSS) : []);

    const active: TrackedStorm[] = [];
    const ended: TrackedStorm[] = [];
    for (const cell of cells) {
      const snapshot: StormSnapshot = {
        scanTime: scan.scanTime,
        cell,
        mesocyclones: (mesos.get(cell.id) ?? []).sort((a, b) => b.strengthRank - a.strengthRank || b.msi - a.msi),
        vortices: vortices.get(cell.id) ?? [],
        hail: hail.get(cell.id)?.[0] ?? null,
        structure: structure.get(cell.id)?.[0] ?? null
      };
      const measured = scan.measured?.get(cell.id);
      if (measured) snapshot.measured = measured;
      if (scan.cells) snapshot.own = true;
      const prev = this.current.get(cell.id);
      let storm: TrackedStorm;
      if (prev && this.continues(prev, snapshot)) {
        storm = prev;
        storm.history.push(snapshot);
        if (storm.history.length > this.maxHistory) storm.history.splice(0, storm.history.length - this.maxHistory);
      } else {
        // The name now belongs to a new storm: the one that had it is over.
        if (prev) ended.push(prev);
        storm = {
          key: `${this.site} ${cell.id} ${scan.scanTime.toISOString()}`,
          site: this.site,
          id: cell.id,
          firstSeen: scan.scanTime,
          history: [snapshot]
        };
        this.current.set(cell.id, storm);
      }
      active.push(storm);
    }

    for (const [id, storm] of this.current) {
      if (time - latest(storm).scanTime.getTime() > this.gapMs) {
        ended.push(storm);
        this.current.delete(id);
      }
    }
    return { active, ended };
  }

  private continues(prev: TrackedStorm, next: StormSnapshot): boolean {
    if (!next.cell.motion) return false;
    const last = latest(prev);
    const elapsedMs = next.scanTime.getTime() - last.scanTime.getTime();
    if (elapsedMs <= 0 || elapsedMs > this.gapMs) return false;
    const moved = haversineMiles(last.cell.position.coord, next.cell.position.coord);
    return moved <= (MAX_STORM_MPH * elapsedMs) / 3_600_000 + SLACK_MI;
  }
}

function latest(storm: TrackedStorm): StormSnapshot {
  return storm.history[storm.history.length - 1];
}
