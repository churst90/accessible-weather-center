/**
 * How high the radar can see over a point.
 *
 * The radar picture is NEXRAD's lowest tilt, 0.5 degrees above the horizon.
 * The earth curves away beneath it, so 100 miles out the beam is nearly two
 * miles up. Light rain and snow from low clouds fall entirely beneath it.
 * At that range a clear spot on the map means the radar sees nothing at
 * that height, not that nothing is falling.
 */
import type { LatLon } from "../types";
import { haversineMiles } from "./TileMath";

export interface RadarSite {
  /** "KLSX". */
  id: string;
  /** NWS's name for it: "St. Louis", "Western Arkansas". */
  name: string;
  coord: LatLon;
}

/** NEXRAD's lowest routine tilt, in degrees. */
const LOWEST_TILT_DEG = 0.5;
/** Standard refraction: the beam bends as if the earth were 4/3 its size. */
const EFFECTIVE_EARTH_KM = (4 / 3) * 6371;
const KM_PER_MI = 1.609344;
const FT_PER_KM = 3280.84;

/** Above this, shallow rain and snow can pass beneath the beam unseen. */
export const BEAM_OVERSHOOT_FT = 6000;

/** Height of the beam's centre above the radar, in feet, `rangeMi` out: the lowest tilt's, or `tiltDeg`'s. */
export function beamHeightFt(rangeMi: number, tiltDeg = LOWEST_TILT_DEG): number {
  const r = rangeMi * KM_PER_MI;
  const R = EFFECTIVE_EARTH_KM;
  const h = Math.sqrt(r * r + R * R + 2 * r * R * Math.sin((tiltDeg * Math.PI) / 180)) - R;
  return h * FT_PER_KM;
}

export function nearestRadar(sites: readonly RadarSite[], point: LatLon): { site: RadarSite; distanceMi: number } | null {
  let best: { site: RadarSite; distanceMi: number } | null = null;
  for (const site of sites) {
    const d = haversineMiles(point, site.coord);
    if (!best || d < best.distanceMi) best = { site, distanceMi: d };
  }
  return best;
}

/** To the nearest 500 feet, or 1,000 past 10,000: the model is no finer. */
export function roundBeamFt(ft: number): number {
  const step = ft < 10_000 ? 500 : 1000;
  return Math.max(step, Math.round(ft / step) * step);
}

/**
 * What the readout adds about the radar over a point: only when nothing is
 * on the radar there and the beam is high, that the radar can't see low
 * enough to tell, instead of letting "clear" stand for "dry". Near a radar
 * it says nothing: the reassuring case isn't worth fifteen words on every
 * press. "Roughly": the height is from the radar's own, and the ground
 * under the point may be higher or lower.
 */
export function radarCoverage(sites: readonly RadarSite[], point: LatLon, echo: boolean): string | null {
  if (echo) return null;
  const near = nearestRadar(sites, point);
  if (!near) return null;
  const ft = roundBeamFt(beamHeightFt(near.distanceMi));
  if (ft < BEAM_OVERSHOOT_FT) return null;
  const miles = Math.round(near.distanceMi);
  return `The nearest radar is the ${near.site.name} site, ${miles} miles away. Its lowest beam passes roughly ${ft.toLocaleString("en-US")} feet up here, so light rain or snow below it would not show.`;
}
