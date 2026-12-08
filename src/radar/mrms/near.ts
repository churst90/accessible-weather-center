/**
 * What a mosaic field holds near a place: its largest value within a few
 * miles, how far and which way that is, or that there's nothing there, or
 * that no radar covers it.
 *
 * MRMS marks points with numbers below zero. For hail size, -1 is no hail
 * and -3 is no radar coverage; across its fields -99 and below are missing
 * or uncovered. A rotation track's small negatives are spin the other way,
 * which isn't the rotation this reads, so they count as none.
 */
import type { LatLon } from "../../core/types";
import { bearingDeg, boxAround, haversineMiles } from "../../core/radar/TileMath";
import { windowOf, type Grib2Field } from "./grib2";
import type { MrmsKind } from "./source";

export type NearRead =
  | { kind: "value"; value: number; at: LatLon; miles: number; bearingDeg: number }
  /** Covered, and nothing there. */
  | { kind: "none" }
  /** No radar sees any of it. */
  | { kind: "no-coverage" }
  /** The field wasn't read this far. */
  | { kind: "outside" };

/** True for the points no radar covers. */
export function uncovered(kind: MrmsKind, v: number): boolean {
  return v <= -99 || ((kind === "hail" || kind === "hailHour") && v === -3);
}

/** The point's lat and lon, its row and column counted from the field's window. */
function pointOf(f: Grib2Field, r: number, c: number): LatLon {
  const { grid } = f;
  const row = f.row0 + r;
  return {
    lat: grid.northFirst ? grid.lat1 - row * grid.dj : grid.lat1 + row * grid.dj,
    lon: grid.lon1 + (f.col0 + c) * grid.di
  };
}

/**
 * The largest value within `radiusMi` of `place` (the nearest of equals),
 * with its distance and bearing from the place.
 */
export function largestNear(kind: MrmsKind, f: Grib2Field, place: LatLon, radiusMi: number): NearRead {
  const w = windowOf(f.grid, boxAround(place, radiusMi));
  if (!w || w.row0 < f.row0 || w.col0 < f.col0 || w.row0 + w.rows > f.row0 + f.rows || w.col0 + w.cols > f.col0 + f.cols) {
    return { kind: "outside" };
  }
  let best: NearRead = { kind: "none" };
  let seen = 0;
  let blind = 0;
  for (let r = w.row0 - f.row0; r < w.row0 - f.row0 + w.rows; r++) {
    for (let c = w.col0 - f.col0; c < w.col0 - f.col0 + w.cols; c++) {
      const at = pointOf(f, r, c);
      const miles = haversineMiles(place, at);
      if (miles > radiusMi) continue;
      seen++;
      const v = f.values[r * f.cols + c];
      if (uncovered(kind, v)) {
        blind++;
        continue;
      }
      if (v <= 0) continue;
      if (best.kind !== "value" || v > best.value || (v === best.value && miles < best.miles)) {
        best = { kind: "value", value: v, at, miles, bearingDeg: bearingDeg(place, at) };
      }
    }
  }
  if (best.kind === "none" && seen > 0 && blind === seen) return { kind: "no-coverage" };
  return best;
}
