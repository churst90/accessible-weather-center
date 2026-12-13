/**
 * Lines of storms (a QLCS, quasi-linear convective system) and the bows in
 * them, from one sweep's reflectivity, and the wind behind a bow from its
 * velocity.
 *
 * Lines: the sweep's echo of LINE_DBZ or more is laid on a grid of GRID_KM
 * squares out to LINE_RANGE_KM, gaps of BRIDGE_KM or less bridged, as a
 * line's cells seldom touch all along it. A piece is a line when it's
 * LINE_MIN_MI long or more, along its longest axis, and LINE_ASPECT times as
 * long as it is wide (its area over its length), so a cluster of storms or a
 * broad area of rain isn't one.
 *
 * Bows: a bow is where the line's leading edge bulges ahead of the edge to
 * either side, the line's winds pushing it out. The leading side is the one
 * the storms move toward. Along the line, every STEP_KM, the edge is the
 * furthest echo ahead; a point is bowed out when it's ahead of the straight
 * line between the edge a window's half-width either side by BOW_AHEAD of
 * that half-width, and BOW_MIN_KM or more, at a half-width of BOW_WINDOWS_KM.
 * Its apex is the most bowed point. Pieces that aren't lines can bow too,
 * if they're BOW_PIECE_MI long: a lone bow echo.
 *
 * Behind the apex, the rear-inflow jet: the strongest wind along the beam
 * within REAR_KM behind it, where the beam lies within 60 degrees of the
 * storms' motion, so the wind pushing the bow shows in it. The radar sees
 * only the part along its beam, so the wind is at least that. A bulge is
 * a bow only with REAR_STRONG_KT or more behind it: without, it's a storm
 * ahead of the line bridged onto it as often as not (the Iowa derecho of
 * 10 August 2020 on the Davenport radar had 6 to 23 knots behind those,
 * 88 to 112 behind its bows). Bows within BOW_APART_MI are one, the one
 * with the strongest wind behind it.
 *
 * Motion: a line moves as its leading edge does, which its storms' own
 * motion doesn't show, as they run along the line while it moves across
 * (the derecho's storms said 20 miles an hour; its edge moved 50). The
 * edge's median, at the line's middle, is followed from one scan to the
 * next, ADVANCE_MAX_MIN apart at most; a move faster than ADVANCE_MAX_KT
 * is a different edge, not the same one moved.
 */
import { bearingDeg, destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import { sampleField, type RadialField } from "./radial";

export const LINE_DBZ = 40;
export const GRID_KM = 2;
export const BRIDGE_KM = 4;
export const LINE_RANGE_KM = 230;
export const LINE_MIN_MI = 60;
export const LINE_ASPECT = 3;
export const BOW_PIECE_MI = 30;
export const STEP_KM = 4;
export const BOW_WINDOWS_KM = [24, 36, 48] as const;
export const BOW_AHEAD = 0.3;
export const BOW_MIN_KM = 8;
export const REAR_KM = 30;
export const REAR_STRONG_KT = 50;
export const BOW_APART_MI = 20;
/** A storm whose centre is within this of the line's echo is on it, km. */
export const ON_LINE_KM = 6;
export const ADVANCE_MAX_MIN = 20;
export const ADVANCE_MAX_KT = 90;

const KM_PER_MI = 1.609344;
const RAD = Math.PI / 180;
const MI_PER_NMI = 1.150779;

export interface RearInflow {
  /** The strongest wind along the beam, knots. */
  kt: number;
  at: LatLon;
  /** How far it is from the radar, for the beam's height there. */
  rangeMi: number;
}

export interface Bow {
  apex: LatLon;
  /** How far the apex is ahead of the edge to either side, miles. */
  aheadMi: number;
  rear: RearInflow;
}

export interface StormLine {
  lengthMi: number;
  /** Whether it's a line; a piece that isn't can still be a bow. */
  line: boolean;
  bows: Bow[];
  /** Its middle, along its axis. */
  middle: LatLon;
  /** Which way its long axis runs, as a bearing from 0 to 180 degrees. */
  axisDeg: number;
  /** The middle of its leading edge, to see how fast the line moves; null without the storms' motion to say which side leads. */
  front: LatLon | null;
  /** Whether a point is within ON_LINE_KM of its echo. */
  near(at: LatLon): boolean;
}

/** The storms' motion: toward, degrees, and knots. */
export interface LineMotion {
  towardDeg: number;
  kt: number;
}

/** The lines and lone bows in a reflectivity sweep, longest first. Bows need `motion`; rear inflow, `velocity`. */
export function findLines(reflectivity: RadialField, motion: LineMotion | null, velocity?: RadialField | null): StormLine[] {
  const radar: LatLon = { lat: reflectivity.radar.lat, lon: reflectivity.radar.lon };
  const N = Math.ceil((2 * LINE_RANGE_KM) / GRID_KM);
  const half = N / 2;
  const toKm = (i: number) => ({ east: ((i % N) - half + 0.5) * GRID_KM, north: (Math.floor(i / N) - half + 0.5) * GRID_KM });
  const toPoint = (east: number, north: number): LatLon =>
    destinationPoint(radar, (Math.atan2(east, north) / RAD + 360) % 360, Math.hypot(east, north) / KM_PER_MI);
  const indexOf = (at: LatLon): number => {
    const km = haversineMiles(radar, at) * KM_PER_MI;
    const az = bearingDeg(radar, at) * RAD;
    const x = Math.floor((km * Math.sin(az)) / GRID_KM + half);
    const y = Math.floor((km * Math.cos(az)) / GRID_KM + half);
    return x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x;
  };

  // The echo on the grid: each square's centre read from the sweep.
  const echo = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const { east, north } = toKm(i);
    const km = Math.hypot(east, north);
    if (km > LINE_RANGE_KM) continue;
    const bin = Math.floor(km / reflectivity.binKm);
    if (bin >= reflectivity.bins) continue;
    const r = reflectivity.lookup[Math.floor(((Math.atan2(east, north) / RAD + 360) % 360) * 10) % 3600];
    if (r < 0) continue;
    if (reflectivity.values[reflectivity.levels[r * reflectivity.bins + bin]] >= LINE_DBZ) echo[i] = 1;
  }
  // Bridged: grown by BRIDGE_KM / 2 each way, so gaps up to BRIDGE_KM close.
  const grow = Math.round(BRIDGE_KM / 2 / GRID_KM);
  const grown = dilate(echo, N, grow);

  const pieceOf = new Int32Array(N * N).fill(-1);
  const out: StormLine[] = [];
  for (let start = 0; start < N * N; start++) {
    if (!grown[start] || pieceOf[start] >= 0) continue;
    const id = out.length;
    const squares: number[] = [];
    const stack = [start];
    pieceOf[start] = id;
    while (stack.length) {
      const i = stack.pop()!;
      if (echo[i]) squares.push(i);
      const x = i % N;
      const y = (i - x) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const j = ny * N + nx;
          if (grown[j] && pieceOf[j] < 0) {
            pieceOf[j] = id;
            stack.push(j);
          }
        }
      }
    }
    const piece = measurePiece(squares.map(toKm), motion);
    const near = (at: LatLon) => {
      const i = indexOf(at);
      if (i < 0) return false;
      const reach = Math.ceil(ON_LINE_KM / GRID_KM);
      const x = i % N;
      const y = (i - x) / N;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < N && ny < N && pieceOf[ny * N + nx] === id && echo[ny * N + nx]) return true;
        }
      }
      return false;
    };
    // A placeholder keeps ids matching pieces; the small are dropped after.
    out.push(
      piece
        ? {
            lengthMi: piece.lengthKm / KM_PER_MI,
            line: piece.line,
            bows: strongest(
              piece.bows.flatMap((b) => {
                const apex = toPoint(b.east, b.north);
                const rear = velocity && motion ? rearInflow(velocity, apex, motion) : null;
                return rear && rear.kt >= REAR_STRONG_KT ? [{ apex, aheadMi: b.aheadKm / KM_PER_MI, rear }] : [];
              })
            ),
            middle: toPoint(piece.middle.east, piece.middle.north),
            axisDeg: piece.axisDeg,
            front: piece.front && toPoint(piece.front.east, piece.front.north),
            near
          }
        : { lengthMi: 0, line: false, bows: [], middle: radar, axisDeg: 0, front: null, near }
    );
  }
  return out.filter((l) => l.line || l.bows.length > 0).sort((a, b) => b.lengthMi - a.lengthMi);
}

/**
 * How a line moves forward, from its leading edge a scan apart: across its
 * axis only, as its edge growing or shrinking at the ends isn't the line
 * moving. Null when the scans are too far apart or the move is too far to be
 * the same edge.
 */
export function lineAdvance(before: LatLon, now: LatLon, minutes: number, axisDeg: number): LineMotion | null {
  if (!(minutes >= 1 && minutes <= ADVANCE_MAX_MIN)) return null;
  const across = haversineMiles(before, now) * Math.sin((bearingDeg(before, now) - axisDeg) * RAD);
  const kt = (Math.abs(across) / minutes) * 60 / MI_PER_NMI;
  if (kt > ADVANCE_MAX_KT) return null;
  return { towardDeg: (axisDeg + (across > 0 ? 90 : 270)) % 360, kt };
}

/** Bows within BOW_APART_MI of a stronger one dropped. */
function strongest(bows: Bow[]): Bow[] {
  const out: Bow[] = [];
  for (const b of [...bows].sort((x, y) => y.rear!.kt - x.rear!.kt)) {
    if (out.every((o) => haversineMiles(o.apex, b.apex) > BOW_APART_MI)) out.push(b);
  }
  return out;
}

function dilate(mask: Uint8Array, N: number, by: number): Uint8Array {
  if (by <= 0) return mask;
  const rows = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (!mask[y * N + x]) continue;
      for (let d = -by; d <= by; d++) if (x + d >= 0 && x + d < N) rows[y * N + x + d] = 1;
    }
  }
  const out = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (!rows[y * N + x]) continue;
      for (let d = -by; d <= by; d++) if (y + d >= 0 && y + d < N) out[(y + d) * N + x] = 1;
    }
  }
  return out;
}

interface Piece {
  lengthKm: number;
  line: boolean;
  middle: { east: number; north: number };
  front: { east: number; north: number } | null;
  axisDeg: number;
  bows: Array<{ east: number; north: number; aheadKm: number }>;
}

/** A piece's length and shape along its longest axis, and its bows; null when it's too small to be either. */
function measurePiece(points: ReadonlyArray<{ east: number; north: number }>, motion: LineMotion | null): Piece | null {
  const areaKm2 = points.length * GRID_KM * GRID_KM;
  if (points.length < 3 || areaKm2 < BOW_PIECE_MI * KM_PER_MI * GRID_KM) return null;
  let me = 0;
  let mn = 0;
  for (const p of points) {
    me += p.east;
    mn += p.north;
  }
  me /= points.length;
  mn /= points.length;
  let see = 0;
  let snn = 0;
  let sen = 0;
  for (const p of points) {
    see += (p.east - me) ** 2;
    snn += (p.north - mn) ** 2;
    sen += (p.east - me) * (p.north - mn);
  }
  // The longest axis, as a unit vector east and north, and across it.
  const phi = 0.5 * Math.atan2(2 * sen, see - snn);
  const u = { east: Math.cos(phi), north: Math.sin(phi) };
  const v = { east: -Math.sin(phi), north: Math.cos(phi) };
  let sMin = Infinity;
  let sMax = -Infinity;
  for (const p of points) {
    const s = (p.east - me) * u.east + (p.north - mn) * u.north;
    sMin = Math.min(sMin, s);
    sMax = Math.max(sMax, s);
  }
  const lengthKm = sMax - sMin + GRID_KM;
  if (lengthKm < BOW_PIECE_MI * KM_PER_MI) return null;
  const line = lengthKm >= LINE_MIN_MI * KM_PER_MI && lengthKm / (areaKm2 / lengthKm) >= LINE_ASPECT;
  const sMid = (sMin + sMax) / 2;
  const middle = { east: me + u.east * sMid, north: mn + u.north * sMid };

  const bows: Piece["bows"] = [];
  let front: Piece["front"] = null;
  if (motion && motion.kt > 0) {
    const m = { east: Math.sin(motion.towardDeg * RAD), north: Math.cos(motion.towardDeg * RAD) };
    const across = m.east * v.east + m.north * v.north;
    // A line moving along itself has no leading edge to bow.
    if (Math.abs(across) >= 0.5) {
      const ahead = Math.sign(across);
      const steps = Math.floor((sMax - sMin) / STEP_KM) + 1;
      const edge = new Float64Array(steps).fill(NaN);
      for (const p of points) {
        const s = (p.east - me) * u.east + (p.north - mn) * u.north;
        const t = ahead * ((p.east - me) * v.east + (p.north - mn) * v.north);
        const k = Math.floor((s - sMin) / STEP_KM);
        if (!(edge[k] >= t)) edge[k] = t;
      }
      // The edge's median, at the middle: a bow or a gap moves it little.
      const ts = [...edge].filter((t) => !Number.isNaN(t)).sort((x, y) => x - y);
      const t = ahead * ts[Math.floor(ts.length / 2)];
      front = { east: middle.east + v.east * t, north: middle.north + v.north * t };
      // The edge either side, the furthest ahead within a step, so a gap in the line doesn't read as a notch.
      const at = (k: number) => Math.max(edge[k - 1] ?? NaN, edge[k], edge[k + 1] ?? NaN);
      let best: { k: number; aheadKm: number } | null = null;
      const bowed: Array<{ k: number; aheadKm: number }> = [];
      for (let k = 0; k < steps; k++) {
        if (Number.isNaN(edge[k])) continue;
        let most = 0;
        for (const w of BOW_WINDOWS_KM) {
          const d = Math.round(w / STEP_KM);
          if (k - d < 0 || k + d >= steps) continue;
          const left = at(k - d);
          const right = at(k + d);
          if (Number.isNaN(left) || Number.isNaN(right)) continue;
          const aheadKm = edge[k] - (left + right) / 2;
          if (aheadKm >= Math.max(BOW_MIN_KM, BOW_AHEAD * w)) most = Math.max(most, aheadKm);
        }
        if (most > 0) bowed.push({ k, aheadKm: most });
      }
      // Each run of bowed points is one bow, its apex the furthest ahead.
      for (let i = 0; i < bowed.length; i++) {
        const b = bowed[i];
        if (!best || b.aheadKm > best.aheadKm) best = b;
        const runEnds = i === bowed.length - 1 || bowed[i + 1].k - b.k > 2;
        if (runEnds && best) {
          const s = sMin + (best.k + 0.5) * STEP_KM;
          const t = ahead * edge[best.k];
          bows.push({ east: me + u.east * s + v.east * t, north: mn + u.north * s + v.north * t, aheadKm: best.aheadKm });
          best = null;
        }
      }
    }
  }
  if (!line && bows.length === 0) return null;
  const axisDeg = ((Math.atan2(u.east, u.north) / RAD) % 180 + 180) % 180;
  return { lengthKm, line, middle, front, axisDeg, bows };
}

/** The strongest wind along the beam behind a bow's apex, where the beam lies along the storms' motion. */
export function rearInflow(velocity: RadialField, apex: LatLon, motion: LineMotion): RearInflow | null {
  const radar: LatLon = { lat: velocity.radar.lat, lon: velocity.radar.lon };
  const back = (motion.towardDeg + 180) % 360;
  let best: RearInflow | null = null;
  for (let km = 2; km <= REAR_KM; km += 2) {
    for (const side of [-8, -4, 0, 4, 8]) {
      const behind = destinationPoint(apex, back, km / KM_PER_MI);
      const at = side === 0 ? behind : destinationPoint(behind, (motion.towardDeg + 90) % 360, side / KM_PER_MI);
      const beam = bearingDeg(radar, at);
      const along = Math.cos((beam - motion.towardDeg) * RAD);
      if (Math.abs(along) < 0.5) continue;
      const box = sampleField(velocity, at)?.box;
      if (box?.kind !== "value") continue;
      // Away from the radar is positive; the wind with the storms is away where the beam points their way.
      const kt = box.value * Math.sign(along);
      if (kt > 0 && (!best || kt > best.kt)) best = { kt, at, rangeMi: haversineMiles(radar, at) };
    }
  }
  return best;
}
