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
 */
import { destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import { debrisOn, findCouplets, type Couplet, type Debris, type Tilt } from "./couplets";
import type { StormCell } from "./detections";
import { meanMotion } from "./pictures";
import { sampleField, type RadialField } from "./radial";

export interface Measured {
  /** The storm's strongest couplet, or null when it has none. */
  couplet: Couplet | null;
  /** Debris on that couplet, or null. */
  debris: Debris | null;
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
  return out;
}
