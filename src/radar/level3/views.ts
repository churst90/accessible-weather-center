/**
 * One storm seen by several radars, spoken once, from the radar that sees it best.
 *
 * A storm between two radar sites is followed twice, under each radar's own
 * name. The views here pair those sightings up when their positions, brought
 * to the same moment along each storm's motion, are within a few miles. Each
 * view keeps the sighting from the freshest radar with the smallest range as
 * its best and lists the rest, best first, so the narration can say the storm
 * once and name the radar it is seen from. A radar that has gone quiet is
 * kept only as a sighting on someone else's view.
 */
import { beamHeightFt } from "../../core/radar/beam";
import { destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import type { TrackedStorm } from "./storms";

/** Two sightings this close, at the same moment, are the same storm. */
export const SAME_STORM_MI = 6;
/** A radar whose newest scan is this far behind the newest scan is stale. */
export const STALE_MS = 10 * 60_000;

const NM_TO_MI = 1.150779;
const MS_PER_HOUR = 3_600_000;

export interface StormSighting {
  storm: TrackedStorm;
  /** Radar to storm, statute miles: the newest snapshot's rangeNm × 1.150779. */
  rangeMi: number;
  /** beamHeightFt(rangeMi): how high the radar's lowest beam is over the storm. */
  beamFt: number;
  /** The radar's newest snapshot of it is staleMs or more older than the newest scan of any storm. */
  stale: boolean;
}

export interface StormView extends StormSighting {
  /** The same storm on other radars, best first (same order as choosing the best). */
  alsoSeen: StormSighting[];
}

function latest(storm: TrackedStorm) {
  return storm.history[storm.history.length - 1];
}

function bestFirst(a: StormSighting, b: StormSighting): number {
  if (a.stale !== b.stale) return a.stale ? 1 : -1;
  if (a.rangeMi !== b.rangeMi) return a.rangeMi - b.rangeMi;
  return a.storm.key < b.storm.key ? -1 : a.storm.key > b.storm.key ? 1 : 0;
}

/** Where the storm's newest snapshot puts it at `at`, moving it along its own motion. */
function positionAt(storm: TrackedStorm, at: number): LatLon {
  const snapshot = latest(storm);
  const motion = snapshot.cell.motion;
  if (!motion) return snapshot.cell.position.coord;
  const hours = (at - snapshot.scanTime.getTime()) / MS_PER_HOUR;
  return destinationPoint(snapshot.cell.position.coord, motion.towardDeg, motion.speedKt * NM_TO_MI * hours);
}

/** Distance between two storms once their newest snapshots are brought to the newer time. */
function distanceBetween(a: TrackedStorm, b: TrackedStorm): number {
  const at = Math.max(latest(a).scanTime.getTime(), latest(b).scanTime.getTime());
  return haversineMiles(positionAt(a, at), positionAt(b, at));
}

export function stormViews(
  storms: readonly TrackedStorm[],
  opts?: { sameStormMi?: number; staleMs?: number }
): StormView[] {
  if (storms.length === 0) return [];
  const sameStormMi = opts?.sameStormMi ?? SAME_STORM_MI;
  const staleMs = opts?.staleMs ?? STALE_MS;
  const newestScan = Math.max(...storms.map((storm) => latest(storm).scanTime.getTime()));

  const ordered = storms
    .map((storm): StormSighting => {
      const snapshot = latest(storm);
      const rangeMi = snapshot.cell.position.rangeNm * NM_TO_MI;
      return {
        storm,
        rangeMi,
        beamFt: beamHeightFt(rangeMi),
        stale: newestScan - snapshot.scanTime.getTime() >= staleMs
      };
    })
    .sort(bestFirst);

  const used = new Set<TrackedStorm>();
  const views: StormView[] = [];
  for (const best of ordered) {
    if (used.has(best.storm)) continue;
    used.add(best.storm);

    const alsoSeen: StormSighting[] = [];
    const sites = new Set(ordered.filter((s) => !used.has(s.storm)).map((s) => s.storm.site));
    for (const site of sites) {
      if (site === best.storm.site) continue;
      let nearest: StormSighting | null = null;
      let nearestMi = 0;
      for (const other of ordered) {
        if (used.has(other.storm) || other.storm.site !== site) continue;
        const distanceMi = distanceBetween(best.storm, other.storm);
        if (!nearest || distanceMi < nearestMi) {
          nearest = other;
          nearestMi = distanceMi;
        }
      }
      if (nearest && nearestMi <= sameStormMi) {
        used.add(nearest.storm);
        alsoSeen.push(nearest);
      }
    }
    alsoSeen.sort(bestFirst);
    views.push({ ...best, alsoSeen });
  }
  return views;
}
