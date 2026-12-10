/**
 * Storm cells found and followed by the app itself, from the lowest tilt's
 * reflectivity, for Level II, which has no storm tracking of the radar's
 * own. They come out as the radar's do (detections.ts), each named with a
 * letter and a digit and carrying its motion, so the storm tracker and the
 * narration take them unchanged.
 *
 * Finding, as the radar's own SCIT does it in outline: the boxes of 40 dBZ
 * or more within CELL_RANGE_KM, side by side along a radial or across to the
 * next, make a cell if they cover MIN_AREA_KM2. Where one holds cores at the
 * next step up (45, 50, 55, 60 dBZ), each big enough, lying SPLIT_KM or more
 * apart, it's those cores instead, so a line of storms or two storms
 * touching are told apart, but a supercell's core and its hook stay one. A
 * cell's centre weighs each box by its reflectivity as power, so the core
 * counts most.
 *
 * Following: each cell is moved along its motion to the new scan's time and
 * matched to the nearest new cell within reach, nearest pairs first. A
 * match gives the motion, the straight line through its last PATH_SCANS
 * places, so a core growing or raining out moves its centre less than it
 * seems to. Until a cell's been seen SURE_SCANS, its motion leans half on
 * the mean of the storms followed longer, and before it has one it's
 * looked for along that mean. When two cells merge, the bigger keeps its
 * name, as the radar's does.
 *
 * A cell is named and told only once it's been seen a second time (or was
 * there at the first scan), so a blip for one scan never shows; it shows
 * with its motion. A cell not matched is kept for MISSED_SCANS more, moved
 * along its motion, in case it dips under 40 dBZ for a scan. The name goes
 * free once it's gone.
 */
import { bearingDeg, destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import type { StormCell, TableMotion, TablePosition } from "../level3/detections";
import type { RadialField } from "../level3/radial";

/** Where a cell starts, dBZ, and the steps a cell is split at. */
export const CELL_DBZ = [40, 45, 50, 55, 60] as const;
/** The least a cell or a core covers, km². */
export const MIN_AREA_KM2 = 10;
/** Cores closer than this, km, centre to centre, are one storm's: a supercell's core and its hook. */
export const SPLIT_KM = 12;
/** The radar's own looks out this far for cells. */
export const CELL_RANGE_KM = 230;
/** A cell not matched is followed this many scans more. */
export const MISSED_SCANS = 1;
/** Faster than storms move, knots; and, for a cell's first move, before its motion is known, faster than most do. */
const MAX_KT = 80;
const FIRST_KT = 60;
/** How far a cell's centre can wander from where its motion takes it, as it grows or a core rains out: km, and km a minute. */
const WANDER_KM = 3;
const WANDER_KM_PER_MIN = 1;
/** A cell's motion is the straight line through this many of its last places. */
const PATH_SCANS = 5;
/** Until it's been seen this many scans, a cell's motion leans on the storms' mean. */
const SURE_SCANS = 3;
/** When cells merge, the bigger keeps its name: a track under half the biggest in reach has to be this much nearer, km. */
const SMALLER_KM = 4;

const KM_PER_MI = 1.609344;
const KM_PER_NM = 1.852;
const KT_TO_KM_PER_MIN = KM_PER_NM / 60;

/** Km a minute, east and north. */
interface Motion {
  east: number;
  north: number;
}

export interface FoundCell {
  coord: LatLon;
  areaKm2: number;
  maxDbz: number;
}

/** The cells in a reflectivity sweep, the biggest first. */
export function findCells(field: RadialField): FoundCell[] {
  const R = field.starts.length;
  const B = Math.min(field.bins, Math.floor(CELL_RANGE_KM / field.binKm));
  const dbz = new Float32Array(R * B).fill(NaN);
  for (let r = 0; r < R; r++) for (let b = 0; b < B; b++) dbz[r * B + b] = field.values[field.levels[r * field.bins + b]];
  const area = (b: number, r: number) => field.binKm * (b + 0.5) * field.binKm * ((field.widths[r] * Math.PI) / 180);
  const touches = (r: number) => {
    const s = (r + 1) % R;
    const gap = (((field.starts[s] - (field.starts[r] + field.widths[r])) % 360) + 540) % 360 - 180;
    return s !== r && Math.abs(gap) < 0.6 * field.widths[r] ? s : -1;
  };
  const next = Int32Array.from({ length: R }, (_, r) => touches(r));
  const prev = new Int32Array(R).fill(-1);
  for (let r = 0; r < R; r++) if (next[r] >= 0) prev[next[r]] = r;

  /** The pieces of `boxes` at `dbz` or more, each as its boxes. */
  const pieces = (boxes: readonly number[], min: number): number[][] => {
    const inside = new Set<number>();
    for (const i of boxes) if (dbz[i] >= min) inside.add(i);
    const out: number[][] = [];
    const seen = new Set<number>();
    for (const start of inside) {
      if (seen.has(start)) continue;
      const piece: number[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const i = stack.pop()!;
        piece.push(i);
        const r = Math.floor(i / B);
        const b = i - r * B;
        const around = [b > 0 ? i - 1 : -1, b < B - 1 ? i + 1 : -1, next[r] >= 0 ? next[r] * B + b : -1, prev[r] >= 0 ? prev[r] * B + b : -1];
        for (const j of around) {
          if (j >= 0 && inside.has(j) && !seen.has(j)) {
            seen.add(j);
            stack.push(j);
          }
        }
      }
      out.push(piece);
    }
    return out;
  };
  const areaOf = (boxes: readonly number[]) => boxes.reduce((s, i) => s + area(i % B, Math.floor(i / B)), 0);

  /** A piece, or, at the first step up where its cores lie SPLIT_KM apart, those groups of cores, split the same way. */
  const split = (boxes: number[], step: number): number[][] => {
    for (let s = step; s < CELL_DBZ.length; s++) {
      const cores = pieces(boxes, CELL_DBZ[s]).filter((p) => areaOf(p) >= MIN_AREA_KM2);
      if (cores.length === 0) break;
      const groups = grouped(cores);
      if (groups.length >= 2) return groups.flatMap((g) => split(g, s + 1));
    }
    return [boxes];
  };
  /** Cores within SPLIT_KM of each other, joined. */
  const grouped = (cores: number[][]): number[][] => {
    const at = cores.map(centre);
    const group = cores.map((_, i) => i);
    const top = (i: number): number => (group[i] === i ? i : (group[i] = top(group[i])));
    for (let i = 0; i < cores.length; i++) {
      for (let j = i + 1; j < cores.length; j++) if (Math.hypot(at[i].east - at[j].east, at[i].north - at[j].north) < SPLIT_KM) group[top(j)] = top(i);
    }
    const out = new Map<number, number[]>();
    cores.forEach((c, i) => {
      const g = out.get(top(i));
      if (g) g.push(...c);
      else out.set(top(i), [...c]);
    });
    return [...out.values()];
  };
  /** Kilometres east and north of the radar, each box weighed by its reflectivity as power. */
  const centre = (boxes: readonly number[]) => {
    let east = 0;
    let north = 0;
    let weight = 0;
    for (const i of boxes) {
      const r = Math.floor(i / B);
      const b = i - r * B;
      const w = 10 ** (dbz[i] / 10) * area(b, r);
      const az = ((field.starts[r] + field.widths[r] / 2) * Math.PI) / 180;
      const km = (b + 0.5) * field.binKm;
      east += w * km * Math.sin(az);
      north += w * km * Math.cos(az);
      weight += w;
    }
    return { east: east / weight, north: north / weight };
  };

  const all: number[] = [];
  for (let i = 0; i < dbz.length; i++) if (dbz[i] >= CELL_DBZ[0]) all.push(i);
  const radar = { lat: field.radar.lat, lon: field.radar.lon };
  const cells: FoundCell[] = [];
  for (const piece of pieces(all, CELL_DBZ[0])) {
    if (areaOf(piece) < MIN_AREA_KM2) continue;
    for (const core of split(piece, 1)) {
      const { east, north } = centre(core);
      let maxDbz = -Infinity;
      for (const i of core) maxDbz = Math.max(maxDbz, dbz[i]);
      const az = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
      cells.push({ coord: destinationPoint(radar, az, Math.hypot(east, north) / KM_PER_MI), areaKm2: areaOf(core), maxDbz });
    }
  }
  return cells.sort((a, b) => b.areaKm2 - a.areaKm2);
}

interface Track {
  /** Null until it's been seen twice, or was there at the first scan. */
  id: string | null;
  coord: LatLon;
  time: number;
  /** Its own, through its path; null until it's been matched once. */
  motion: Motion | null;
  /** Where it was seen, oldest first, up to PATH_SCANS. */
  path: Array<{ time: number; coord: LatLon }>;
  missed: number;
  areaKm2: number;
}

/** Follows cells from scan to scan, naming them as the radar does. */
export class CellTracker {
  private readonly radar: LatLon;
  private tracks: Track[] = [];
  private nextName = 0;
  private scans = 0;

  constructor(radar: LatLon) {
    this.radar = radar;
  }

  /** This scan's cells, named and with their motion, the biggest first. */
  update(time: number, found: readonly FoundCell[]): StormCell[] {
    const first = this.scans++ === 0;
    const steering = this.steering();
    const pairs: Array<{ track: Track; cell: number; km: number }> = [];
    for (const track of this.tracks) {
      const minutes = (time - track.time) / 60_000;
      if (minutes <= 0) continue;
      const guess = this.moved(track, minutes, steering);
      // A moving cell is looked for near where its motion takes it, or near where it was if it slowed; a new one
      // anywhere a storm could get to.
      const reach = WANDER_KM + (track.motion ? WANDER_KM_PER_MIN : FIRST_KT * KT_TO_KM_PER_MIN) * minutes;
      const farthest = WANDER_KM + (track.motion ? MAX_KT : FIRST_KT) * KT_TO_KM_PER_MIN * minutes;
      found.forEach((f, cell) => {
        const fromLast = haversineMiles(track.coord, f.coord) * KM_PER_MI;
        const km = Math.min(haversineMiles(guess, f.coord) * KM_PER_MI, fromLast);
        if (km <= reach && fromLast <= farthest) pairs.push({ track, cell, km });
      });
    }
    const biggest = new Map<number, number>();
    for (const p of pairs) biggest.set(p.cell, Math.max(biggest.get(p.cell) ?? 0, p.track.areaKm2));
    for (const p of pairs) if (p.track.areaKm2 < biggest.get(p.cell)! / 2) p.km += SMALLER_KM;
    pairs.sort((a, b) => a.km - b.km);
    const taken = new Map<number, Track>();
    const matched = new Set<Track>();
    for (const p of pairs) {
      if (taken.has(p.cell) || matched.has(p.track)) continue;
      taken.set(p.cell, p.track);
      matched.add(p.track);
    }

    const out: StormCell[] = [];
    const next: Track[] = [];
    found.forEach((f, cell) => {
      const old = taken.get(cell);
      let track: Track;
      if (old) {
        const path = [...old.path, { time, coord: f.coord }].slice(-PATH_SCANS);
        track = { id: old.id ?? this.name(next), coord: f.coord, time, motion: fit(path), path, missed: 0, areaKm2: f.areaKm2 };
      } else {
        track = { id: first ? this.name(next) : null, coord: f.coord, time, motion: null, path: [{ time, coord: f.coord }], missed: 0, areaKm2: f.areaKm2 };
      }
      next.push(track);
      if (track.id) out.push(this.cell(track, steering));
    });
    for (const track of this.tracks) {
      // One seen once and then not is let go: a blip.
      if (matched.has(track) || track.missed >= MISSED_SCANS || !track.id) continue;
      const minutes = (time - track.time) / 60_000;
      next.push({ ...track, coord: minutes > 0 ? this.moved(track, minutes, steering) : track.coord, time, missed: track.missed + 1 });
    }
    this.tracks = next;
    return out;
  }

  /** The mean motion of the storms followed SURE_SCANS or more, km a minute; null with none. */
  private steering(): Motion | null {
    const sure = this.tracks.filter((t) => t.motion && t.path.length >= SURE_SCANS);
    if (sure.length === 0) return null;
    return {
      east: sure.reduce((s, t) => s + t.motion!.east, 0) / sure.length,
      north: sure.reduce((s, t) => s + t.motion!.north, 0) / sure.length
    };
  }

  /** A track's motion: its own, leaning half on the storms' mean until it's been followed SURE_SCANS; the mean before it has one. */
  private motionOf(track: Track, steering: Motion | null): Motion | null {
    if (!track.motion) return steering;
    if (!steering || track.path.length >= SURE_SCANS) return track.motion;
    return { east: (track.motion.east + steering.east) / 2, north: (track.motion.north + steering.north) / 2 };
  }

  private moved(track: Track, minutes: number, steering: Motion | null): LatLon {
    const motion = this.motionOf(track, steering);
    if (!motion) return track.coord;
    const km = Math.hypot(motion.east, motion.north) * minutes;
    const toward = (Math.atan2(motion.east, motion.north) * 180) / Math.PI;
    return km > 0 ? destinationPoint(track.coord, (toward + 360) % 360, km / KM_PER_MI) : track.coord;
  }

  /** A0, B0 … Z0, A1 …, skipping names in use. */
  private name(named: readonly Track[]): string {
    const used = new Set([...this.tracks, ...named].map((t) => t.id));
    for (let tries = 0; tries < 260; tries++) {
      const n = this.nextName++ % 260;
      const id = `${String.fromCharCode(65 + (n % 26))}${Math.floor(n / 26)}`;
      if (!used.has(id)) return id;
    }
    return "Z9";
  }

  private position(coord: LatLon): TablePosition {
    return { azDeg: bearingDeg(this.radar, coord), rangeNm: (haversineMiles(this.radar, coord) * KM_PER_MI) / KM_PER_NM, coord };
  }

  private cell(track: Track, steering: Motion | null): StormCell {
    let motion: TableMotion | null = null;
    const forecast: StormCell["forecast"] = [];
    const m = track.motion ? this.motionOf(track, steering) : null;
    if (m) {
      const speedKt = Math.hypot(m.east, m.north) / KT_TO_KM_PER_MIN;
      const towardDeg = ((Math.atan2(m.east, m.north) * 180) / Math.PI + 360) % 360;
      motion = { fromDeg: (towardDeg + 180) % 360, towardDeg, speedKt: Math.round(speedKt) };
      for (const minutes of [15, 30, 45, 60] as const) forecast.push({ minutes, position: this.position(this.moved(track, minutes, steering)) });
    }
    return { id: track.id!, position: this.position(track.coord), motion, forecast, forecastErrorNm: null, meanErrorNm: null };
  }
}

/** The motion of a path, by least squares: km a minute, east and north. */
function fit(path: ReadonlyArray<{ time: number; coord: LatLon }>): Motion {
  const origin = path[0].coord;
  const t0 = path[0].time;
  const points = path.map((p) => {
    const km = haversineMiles(origin, p.coord) * KM_PER_MI;
    const bearing = (bearingDeg(origin, p.coord) * Math.PI) / 180;
    return { t: (p.time - t0) / 60_000, east: km * Math.sin(bearing), north: km * Math.cos(bearing) };
  });
  const mean = (f: (p: (typeof points)[number]) => number) => points.reduce((s, p) => s + f(p), 0) / points.length;
  const t = mean((p) => p.t);
  const spread = points.reduce((s, p) => s + (p.t - t) ** 2, 0);
  const slope = (f: (p: (typeof points)[number]) => number) => {
    const m = mean(f);
    return points.reduce((s, p) => s + (p.t - t) * (f(p) - m), 0) / spread;
  };
  return { east: slope((p) => p.east), north: slope((p) => p.north) };
}
