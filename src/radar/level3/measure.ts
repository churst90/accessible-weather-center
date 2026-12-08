/**
 * Measures each storm's rotation and debris in one scan, from the scan's
 * velocity, correlation coefficient and reflectivity (couplets.ts), so the
 * storm tracker can keep them with the radar's own detections.
 *
 * A couplet belongs to the nearest storm whose centre is within ATTACH_MI:
 * a supercell's rotation sits in its hook, a few miles from the centre of
 * its rain, and in a big, fast one further (Mayfield's at 03:23 UTC was 8
 * miles behind it). One couplet per storm, its strongest. Debris is looked for on
 * the lowest tilt first; only when it's there are the higher tilts asked
 * for, to say how high it goes, so a quiet scan costs nothing more.
 */
import { haversineMiles } from "../../core/radar/TileMath";
import { debrisOn, findCouplets, type Couplet, type Debris, type Tilt } from "./couplets";
import type { StormCell } from "./detections";
import { meanMotion } from "./pictures";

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
}

/** A couplet further than this from every storm's centre, in miles, isn't any storm's. */
export const ATTACH_MI = 10;

/** Each storm's measurement, by the radar's name for it ("W0"). Empty when the velocity is missing. */
export async function measureScan(cells: readonly StormCell[], pictures: ScanPictures): Promise<Map<string, Measured>> {
  const out = new Map<string, Measured>();
  const vel = pictures.lowest.velocity;
  if (!vel || cells.length === 0) return out;
  const motion = meanMotion(cells.flatMap((c) => (c.motion ? [{ towardDeg: c.motion.towardDeg, kt: c.motion.speedKt }] : [])));
  const couplets = findCouplets(vel, { motion, near: cells.map((c) => c.position.coord), withinMi: ATTACH_MI });
  const owned = new Map<string, Couplet>();
  // Strongest first, so the first a storm is given is its strongest.
  for (const c of couplets) {
    let owner: StormCell | null = null;
    let best = ATTACH_MI;
    for (const cell of cells) {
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
