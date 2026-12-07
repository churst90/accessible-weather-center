/**
 * Which radars to watch for a set of places.
 *
 * A radar's mesocyclone and TVS detections reach 124 nautical miles (about
 * 143 statute miles), so each place is watched by the radars it lies within
 * that range of, nearest first: the nearest sees lowest over the place, and
 * the others see a storm that the nearest one's beam is too high, too
 * blocked or too down to catch. Three per place is enough overlap; more
 * only multiplies the polling. A place with no radar in range still gets
 * its nearest, since a distant view is better than none.
 *
 * Places come in priority order (home first), so when the cap cuts the
 * list, the first places keep their radars.
 */
import type { LatLon } from "../../core/types";
import type { RadarSite } from "../../core/radar/beam";
import { haversineMiles } from "../../core/radar/TileMath";

/** Mesocyclone and TVS detection range: 124 nm. */
export const DETECTION_RANGE_MI = 124 * 1.150779;

export interface RadarChoice {
  site: RadarSite;
  /** How far the radar is from the nearest place it was chosen for. */
  distanceMi: number;
}

export function radarsForPlaces(
  sites: readonly RadarSite[],
  places: readonly LatLon[],
  { perPlace = 3, max = 8 }: { perPlace?: number; max?: number } = {}
): RadarChoice[] {
  const chosen = new Map<string, RadarChoice>();
  // Round-robin by rank, so every place gets its nearest radar before any
  // place gets its second.
  const ranked = places.map((place) =>
    sites
      .map((site) => ({ site, distanceMi: haversineMiles(place, site.coord) }))
      .sort((a, b) => a.distanceMi - b.distanceMi)
      .filter((c, i) => i === 0 || c.distanceMi <= DETECTION_RANGE_MI)
      .slice(0, perPlace)
  );
  for (let rank = 0; rank < perPlace; rank++) {
    for (const list of ranked) {
      const c = list[rank];
      if (!c) continue;
      const had = chosen.get(c.site.id);
      if (had) {
        if (c.distanceMi < had.distanceMi) had.distanceMi = c.distanceMi;
      } else if (chosen.size < max) {
        chosen.set(c.site.id, { ...c });
      }
    }
  }
  return [...chosen.values()];
}
