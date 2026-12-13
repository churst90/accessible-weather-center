/**
 * Measures each storm's rotation and debris in one scan, from the scan's
 * velocity, correlation coefficient and reflectivity (couplets.ts), so the
 * storm tracker can keep them with the radar's own detections.
 *
 * A couplet belongs to the nearest storm whose centre is within ATTACH_MI:
 * a supercell's rotation sits in its hook, a few miles from the centre of
 * its rain, and in a big, fast one further (Mayfield's at 03:23 UTC was 8
 * miles behind it). When storms merge, the couplet can be nearer the one
 * feeding in; a couplet within CARRY_MI of where a storm's own was last scan
 * stays that storm's while it's within reach, so the rotation isn't handed
 * back and forth. One couplet per storm, its strongest. Debris is looked for on
 * the lowest tilt first; only when it's there are the higher tilts asked
 * for, to say how high it goes, so a quiet scan costs nothing more.
 *
 * A couplet with no echo of ECHO_DBZ within ECHO_MI isn't a storm's: in
 * clear air near the radar, insects and folds at the Nyquist make shear
 * that can read as a tight, very strong couplet in one place scan after
 * scan (KTLX on 20 May 2013, 9 miles out, 0 dBZ). A tornado's is in its
 * hook or debris, 30 dBZ or more.
 *
 * The same reflectivity is read for lines of storms and their bows
 * (lines.ts). A storm within ON_LINE_KM of a line's echo is on it; the one
 * nearest its middle is the one the line is told by. Its scans are counted
 * from its storms' lines the scan before, so a line isn't new again as its
 * middle passes from storm to storm, and its motion is from the longest
 * seen of those. A bow goes to the storm nearest
 * its apex within BOW_REACH_MI, as the apex is on the line's leading edge,
 * ahead of the storms' centres; or to the one that had it the scan before
 * while that's within BOW_APART_MI, so it isn't handed along the line as
 * the apex moves between storms.
 */
import { destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import { debrisOn, findCouplets, type Couplet, type Debris, type Tilt } from "./couplets";
import type { StormCell } from "./detections";
import type { LatLon } from "../../core/types";
import { BOW_APART_MI, findLines, lineAdvance, type Bow, type LineMotion } from "./lines";
import { meanMotion } from "./pictures";
import { sampleField, type RadialField } from "./radial";

export interface Measured {
  /** The storm's strongest couplet, or null when it has none. */
  couplet: Couplet | null;
  /** Debris on that couplet, or null. */
  debris: Debris | null;
  /** The line of storms it's on, or the bow it leads; absent when neither. */
  line?: OnLine;
}

export interface OnLine {
  /** The line's length, miles; null for a lone bow echo, not on a line. */
  lengthMi: number | null;
  /** The storm nearest the line's middle, which the line is told by. */
  middle: boolean;
  /** How many scans in a row the line has been seen, this one too; 0 for a lone bow echo. */
  scans: number;
  /** The bow this storm leads, or null. */
  bow: Bow | null;
  /** Which way the line runs, a bearing from 0 to 180; null for a lone bow echo. */
  axisDeg: number | null;
  /** How the line moves forward, from its leading edge the scan before; null on its first scan, or when unknown. */
  advance: LineMotion | null;
  /** The middle of its leading edge, and the scan's time, to measure its motion by the next scan. */
  front: LatLon | null;
  at: number;
}

export interface ScanPictures {
  /** The lowest tilt, from the same scan as the detections. */
  lowest: Tilt;
  /** The next tilts up, from the same scan, as many as could be had; asked for only when debris shows. */
  higher?: () => Promise<Tilt[]>;
  /** The scan before's measure, by storm, for keeping a couplet with the storm that had it. */
  before?: ReadonlyMap<string, Measured>;
}

/** A couplet further than this from every storm's centre, in miles, isn't any storm's. */
export const ATTACH_MI = 10;
/** A couplet this near a storm's own from the scan before, in miles, is taken to be the same one. */
export const CARRY_MI = 5;
/** A couplet needs echo this strong, in dBZ, within ECHO_MI to be a storm's. */
export const ECHO_DBZ = 30;
export const ECHO_MI = 1;
/** A bow's apex further than this from every storm's centre on its line, in miles, isn't any storm's. */
export const BOW_REACH_MI = 20;

/** Whether there's echo of ECHO_DBZ within ECHO_MI of a point: its centre, and rings every 20 degrees. */
function inEcho(reflectivity: RadialField, at: Couplet["centre"]): boolean {
  const strong = (p: Couplet["centre"]) => {
    const box = sampleField(reflectivity, p)?.box;
    return box?.kind === "value" && box.value >= ECHO_DBZ;
  };
  if (strong(at)) return true;
  for (const mi of [ECHO_MI / 4, ECHO_MI / 2, ECHO_MI]) {
    for (let deg = 0; deg < 360; deg += 20) if (strong(destinationPoint(at, deg, mi))) return true;
  }
  return false;
}

/** Each storm's measurement, by the radar's name for it ("W0"). Empty when the velocity is missing. */
export async function measureScan(cells: readonly StormCell[], pictures: ScanPictures): Promise<Map<string, Measured>> {
  const out = new Map<string, Measured>();
  const vel = pictures.lowest.velocity;
  if (!vel || cells.length === 0) return out;
  const motion = meanMotion(cells.flatMap((c) => (c.motion ? [{ towardDeg: c.motion.towardDeg, kt: c.motion.speedKt }] : [])));
  const reflectivity = pictures.lowest.reflectivity;
  const couplets = findCouplets(vel, { motion, near: cells.map((c) => c.position.coord), withinMi: ATTACH_MI }).filter(
    (c) => !reflectivity || inEcho(reflectivity, c.centre)
  );
  const owned = new Map<string, Couplet>();
  // Strongest first, so the first a storm is given is its strongest.
  for (const c of couplets) {
    let owner: StormCell | null = null;
    let best = ATTACH_MI;
    for (const cell of cells) {
      const had = pictures.before?.get(cell.id)?.couplet;
      if (!owned.has(cell.id) && had && haversineMiles(had.centre, c.centre) <= CARRY_MI && haversineMiles(cell.position.coord, c.centre) <= ATTACH_MI) {
        owner = cell;
        break;
      }
    }
    for (const cell of owner ? [] : cells) {
      const d = haversineMiles(cell.position.coord, c.centre);
      if (d <= best) {
        best = d;
        owner = cell;
      }
    }
    if (owner && !owned.has(owner.id)) owned.set(owner.id, c);
  }
  let higher: Tilt[] | null = null;
  for (const cell of cells) {
    const couplet = owned.get(cell.id) ?? null;
    let debris = couplet ? debrisOn(couplet, [pictures.lowest]) : null;
    if (couplet && debris && pictures.higher) {
      try {
        higher ??= await pictures.higher();
      } catch {
        higher = [];
      }
      if (higher.length) debris = debrisOn(couplet, [pictures.lowest, ...higher]);
    }
    out.set(cell.id, { couplet, debris });
  }
  if (reflectivity) {
    for (const line of findLines(reflectivity, motion, vel)) {
      const on = cells.filter((c) => line.near(c.position.coord));
      // The line the scan before, the longest seen of its storms' lines.
      let was: OnLine | null = null;
      for (const c of on) {
        const had = pictures.before?.get(c.id)?.line;
        if (had && had.lengthMi != null && had.scans > (was?.scans ?? 0)) was = had;
      }
      const at = reflectivity.scanTime.getTime();
      const advance =
        line.line && line.front && was?.front ? lineAdvance(was.front, line.front, (at - was.at) / 60_000, line.axisDeg) : null;
      const set = (cell: StormCell, change: Partial<OnLine>) => {
        const m = out.get(cell.id)!;
        m.line = {
          ...(m.line ?? {
            lengthMi: line.line ? line.lengthMi : null,
            middle: false,
            scans: line.line ? (was?.scans ?? 0) + 1 : 0,
            bow: null,
            axisDeg: line.line ? line.axisDeg : null,
            advance,
            front: line.line ? line.front : null,
            at
          }),
          ...change
        };
      };
      if (line.line && on.length) {
        for (const c of on) set(c, {});
        set(nearest(on, line.middle)!, { middle: true });
      }
      for (const bow of line.bows) {
        const kept = on.find((c) => {
          const had = pictures.before?.get(c.id)?.line?.bow;
          return had && haversineMiles(had.apex, bow.apex) <= BOW_APART_MI && haversineMiles(c.position.coord, bow.apex) <= BOW_REACH_MI;
        });
        const owner = kept ?? nearest(on.filter((c) => haversineMiles(c.position.coord, bow.apex) <= BOW_REACH_MI), bow.apex);
        if (owner && !out.get(owner.id)!.line?.bow) set(owner, { bow });
      }
    }
  }
  return out;
}

function nearest(cells: readonly StormCell[], at: Couplet["centre"]): StormCell | null {
  let best: StormCell | null = null;
  for (const c of cells) if (!best || haversineMiles(c.position.coord, at) < haversineMiles(best.position.coord, at)) best = c;
  return best;
}
