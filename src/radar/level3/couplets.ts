/**
 * Our own reading of the radar's velocity and correlation coefficient:
 * rotation couplets, how strong and how tight, and debris lofted inside them.
 *
 * The radar's own algorithms (detections.ts) say a mesocyclone or TVS is
 * there; this measures it the way a forecaster reads the velocity picture.
 *
 * A couplet is a patch of wind toward the radar beside a patch of wind away
 * from it, across the beam. Cyclonic rotation, the kind tornadoes come from,
 * puts the outbound side clockwise of the inbound side as the radar sees
 * them. Its rotational velocity (Vrot) is half the difference between the
 * strongest outbound and inbound winds; its size is the distance between
 * those two boxes. The two sides are judged with the storm's own motion
 * taken away, so a fast storm's travel doesn't hide one side, but the
 * winds reported are the radar's own, as its velocity picture shows them.
 *
 * Debris: a tornado lifting debris shows as a drop in correlation
 * coefficient (CC) where the reflectivity is still high, right on a strong
 * couplet. Rain and hail hold CC near 1; leaves, insulation and boards don't.
 * A tornadic debris signature (TDS) is boxes with CC at or under 0.80 and
 * reflectivity of 35 dBZ or more within the couplet. It's "possible" rather
 * than seen when only a few boxes show it or the rotation is weaker, as hail
 * at the edge of a core can do the same; "seen" needs enough boxes on a
 * strong couplet. How high it goes is the highest tilt that still shows it.
 *
 * Single boxes are ignored: an inbound or outbound box counts only with
 * neighbours of the same sign, so a speck of noise or a box the radar
 * dealiased wrongly doesn't become a couplet.
 *
 * Nothing here fetches or throws; a field of the wrong kind gives nothing.
 */
import type { LatLon } from "../../core/types";
import { beamHeightFt, roundBeamFt } from "../../core/radar/beam";
import { bearingDeg, destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import { sampleField, type RadialField } from "./radial";

export interface CoupletSide {
  /** The radar's own velocity there, in knots, toward the radar negative. */
  kt: number;
  /** The same less the storm's motion along the beam. */
  relKt: number;
  at: LatLon;
}

export interface Couplet {
  /** Halfway between the strongest inbound and outbound boxes. */
  centre: LatLon;
  /** Half the outbound less the inbound, in knots. */
  vrotKt: number;
  inbound: CoupletSide;
  outbound: CoupletSide;
  /** Between the two boxes, in miles. */
  acrossMi: number;
  /** From the radar, along the ground. */
  rangeMi: number;
  /** How high the beam is over the centre at this sweep's tilt. */
  beamFt: number;
  /** One radial's width here, in miles: a couplet about this size is as tight as the radar can see. */
  radialMi: number;
  scanTime: Date;
  elevationDeg: number;
}

export interface Debris {
  /** "seen" for a clear TDS, "possible" when the signs are fewer or weaker. */
  confidence: "seen" | "possible";
  /** The lowest CC among the boxes that show it. */
  minCc: number;
  /** How many boxes show it on the lowest tilt. */
  boxes: number;
  /** The highest tilt's beam height that still shows it, in feet. */
  topFt: number;
  /** How many tilts were read, and on how many it shows. */
  tiltsRead: number;
  tiltsShowing: number;
}

/** Each side of a couplet must reach this, in knots, with the storm's motion taken away. */
export const SIDE_MIN_KT = 10;
/** Weaker than this isn't a couplet worth telling. */
export const MIN_VROT_KT = 20;
/** Wider than this, in miles, the inbound and outbound winds are separate areas, not one couplet. */
export const MAX_ACROSS_MI = 2.5;
/** Rotational velocity at which a couplet is strong, and very strong, in knots. */
export const STRONG_VROT_KT = 45;
export const VERY_STRONG_VROT_KT = 60;
/** A couplet this size or less, in miles, is tight; over BROAD_MI, broad. */
export const TIGHT_MI = 1;
export const BROAD_MI = 2;
/** Two couplets closer than this, in miles, are one: the stronger is kept. */
export const SEPARATE_MI = 3;
/** Nearer the radar than this, in miles, ground clutter fills the velocity. */
const MIN_RANGE_MI = 3;
/** Further than this, the beam is too high and too wide to resolve a couplet. */
export const MAX_RANGE_MI = 100;
/** How far apart along the beam the two sides can be, in km: a couplet lies across it. */
const ALONG_KM = 1;
/** Of a box's eight neighbours, at least this many must share its sign. */
const NEIGHBOURS = 2;

/** Debris: CC at or under this, where reflectivity is at least DEBRIS_DBZ. */
export const DEBRIS_CC = 0.8;
export const DEBRIS_DBZ = 35;
/** Debris shows this many boxes on a couplet of SEEN_VROT_KT or more to be seen, not possible. */
export const SEEN_BOXES = 6;
export const SEEN_VROT_KT = 35;
/** Fewer boxes than this is nothing. */
const POSSIBLE_BOXES = 3;
/**
 * Debris is looked for this far from a couplet's centre beyond half its
 * size, in miles, and at least DEBRIS_MIN_MI. Debris is flung out and falls
 * behind a moving tornado: at Mayfield the 03:29 scan's TDS lay 1.5 to 3
 * miles southwest of the couplet, over the town it had just crossed.
 */
const DEBRIS_MARGIN_MI = 1;
const DEBRIS_MIN_MI = 1.5;
/** An upper tilt's couplet counts as the same one within this, in miles. */
const STACKED_MI = 2;

const KM_PER_MI = 1.609344;
const RAD = Math.PI / 180;

/** A couplet's strength in words, by its rotational velocity. Where the bands split is our choice. */
export function vrotWords(kt: number): string {
  if (kt >= VERY_STRONG_VROT_KT) return "very strong";
  if (kt >= STRONG_VROT_KT) return "strong";
  if (kt >= 30) return "moderate";
  return "weak";
}

/** Its size in words: "tight", "broad", or "" between. */
export function sizeWords(c: Pick<Couplet, "acrossMi">): string {
  if (c.acrossMi <= TIGHT_MI) return "tight";
  if (c.acrossMi > BROAD_MI) return "broad";
  return "";
}

/**
 * Its winds in radar terms: the radar's own, or storm-relative when the
 * storm's travel leaves both sides going the same way. "inbound 117,
 * outbound 97, Vrot 107 knots, 1.2 miles across, at 1,500 feet".
 */
export function coupletRadarWords(c: Couplet): string {
  const opposed = c.inbound.kt < 0 && c.outbound.kt > 0;
  const [i, o] = opposed ? [c.inbound.kt, c.outbound.kt] : [c.inbound.relKt, c.outbound.relKt];
  const size = gateToGate(c) ? "gate to gate" : `${milesWords(c.acrossMi)} across`;
  return `${opposed ? "" : "storm-relative "}inbound ${Math.round(-i)}, outbound ${Math.round(o)}, Vrot ${Math.round(c.vrotKt)} knots, ${size}, at ${feetWords(c.beamFt)}`;
}

/** Its strength, size and height in plain words: "very strong, tight rotation, about 1,500 feet up". */
export function coupletPlainWords(c: Couplet): string {
  const size = sizeWords(c);
  return `${vrotWords(c.vrotKt)}${size ? `, ${size}` : ""} rotation, about ${feetWords(c.beamFt)} up`;
}

/**
 * A measured couplet as a clause of storm news: "rotation measured very strong, tight, about 1,500 feet up".
 * `strength` false leaves out the strength word when the radar's own rotation has just been given one,
 * unless nothing else would be said; `height` false when debris has already said where.
 */
export function coupletMeasuredWords(c: Couplet, opts: { strength?: boolean; height?: boolean } = {}): string {
  const size = sizeWords(c);
  const words = [...(opts.strength === false && size ? [] : [vrotWords(c.vrotKt)]), ...(size ? [size] : [])];
  return `${opts.strength === false ? "measured" : "rotation measured"} ${words.join(", ")}${opts.height === false ? "" : `, about ${feetWords(c.beamFt)} up`}`;
}

/** How high debris goes: [plain, radar]. One tilt read says where the beam is; all read showing it, "at least". */
export function debrisHeightWords(d: Debris): [string, string] {
  const ft = feetWords(d.topFt);
  if (d.tiltsRead === 1) return [`about ${ft} up`, `debris at ${ft}`];
  if (d.tiltsShowing < d.tiltsRead) return [`up to about ${ft}`, `debris to ${ft}`];
  return [`up to at least ${ft}`, `debris to at least ${ft}`];
}

/** Debris in words: [plain, radar]. */
export function debrisWords(d: Debris): [string, string] {
  const [plainUp, radarUp] = debrisHeightWords(d);
  const cc = `CC ${d.minCc.toFixed(2)}`;
  return d.confidence === "seen"
    ? [`the radar is seeing debris lofted by a likely tornado, ${plainUp}`, `TDS, ${cc}, ${radarUp}`]
    : [`the radar may be seeing debris lofted by a tornado, ${plainUp}`, `possible TDS, ${cc}, ${radarUp}`];
}

const feetWords = (ft: number) => `${roundBeamFt(ft).toLocaleString("en-US")} feet`;
const milesWords = (mi: number) => {
  const n = Math.round(mi * 10) / 10;
  return n === 1 ? "1 mile" : `${n} miles`;
};

/** About one radial apart: as tight as the radar can see at that range. */
export const gateToGate = (c: Pick<Couplet, "acrossMi" | "radialMi">) => c.acrossMi <= 1.5 * c.radialMi;

/** The radials in clockwise order of their centres. */
function clockwise(field: RadialField): Int32Array {
  const order = Array.from({ length: field.starts.length }, (_, i) => i);
  const mid = (r: number) => (field.starts[r] + field.widths[r] / 2 + 360) % 360;
  order.sort((a, b) => mid(a) - mid(b));
  return Int32Array.from(order);
}

function centreAz(field: RadialField, r: number): number {
  return (field.starts[r] + field.widths[r] / 2 + 360) % 360;
}

function boxPoint(field: RadialField, r: number, b: number): LatLon {
  const radar = { lat: field.radar.lat, lon: field.radar.lon };
  return destinationPoint(radar, centreAz(field, r), ((b + 0.5) * field.binKm) / KM_PER_MI);
}

export interface CoupletOptions {
  /** The storm's motion, taken away to judge the two sides. */
  motion?: { towardDeg: number; kt: number } | null;
  /** Only look within `withinMi` of these points. Omitted, the whole sweep to MAX_RANGE_MI. */
  near?: readonly LatLon[];
  withinMi?: number;
  minVrotKt?: number;
}

/**
 * The cyclonic couplets in one velocity sweep, strongest first, none within
 * SEPARATE_MI of a stronger one.
 */
export function findCouplets(vel: RadialField, opts: CoupletOptions = {}): Couplet[] {
  if (vel.kind !== "velocity" && vel.kind !== "srv") return [];
  const { bins } = vel;
  const radials = vel.starts.length;
  const order = clockwise(vel);
  const minVrot = opts.minVrotKt ?? MIN_VROT_KT;

  // Raw knots, and knots less the storm motion, per box in clockwise order; NaN for none.
  const raw = new Float32Array(radials * bins).fill(NaN);
  const rel = new Float32Array(radials * bins).fill(NaN);
  for (let i = 0; i < radials; i++) {
    const r = order[i];
    const less = opts.motion ? opts.motion.kt * Math.cos((opts.motion.towardDeg - centreAz(vel, r)) * RAD) : 0;
    for (let b = 0; b < bins; b++) {
      const v = vel.values[vel.levels[r * bins + b]];
      if (Number.isNaN(v)) continue;
      raw[i * bins + b] = v;
      rel[i * bins + b] = v - less;
    }
  }

  // A box counts when enough of its neighbours share its sign.
  const backed = new Uint8Array(radials * bins);
  for (let i = 0; i < radials; i++) {
    for (let b = 1; b < bins - 1; b++) {
      const v = rel[i * bins + b];
      if (!(Math.abs(v) >= SIDE_MIN_KT)) continue;
      let same = 0;
      for (let di = -1; di <= 1; di++) {
        const j = (i + di + radials) % radials;
        for (let db = -1; db <= 1; db++) {
          if (di === 0 && db === 0) continue;
          const w = rel[j * bins + b + db];
          if (Math.sign(w) === Math.sign(v) && Math.abs(w) >= Math.abs(v) / 2) same++;
        }
      }
      if (same >= NEIGHBOURS) backed[i * bins + b] = 1;
    }
  }

  const radar = { lat: vel.radar.lat, lon: vel.radar.lon };
  const near = opts.near ?? null;
  const withinMi = opts.withinMi ?? 15;
  const minBin = Math.ceil((MIN_RANGE_MI * KM_PER_MI) / vel.binKm);
  const maxBin = Math.min(bins - 2, Math.floor((MAX_RANGE_MI * KM_PER_MI) / vel.binKm));
  const along = Math.max(1, Math.round(ALONG_KM / vel.binKm));
  const spanKm = MAX_ACROSS_MI * KM_PER_MI;

  // Which radials to look along: all, or those passing near a point of interest.
  const looked = new Uint8Array(radials);
  if (!near) looked.fill(1);
  else {
    for (let i = 0; i < radials; i++) {
      const az = centreAz(vel, order[i]);
      for (const p of near) {
        const pr = haversineMiles(radar, p);
        const off = Math.abs(((az - bearingDeg(radar, p) + 540) % 360) - 180);
        if (pr * Math.sin(Math.min(off, 90) * RAD) <= withinMi && Math.cos(off * RAD) > 0) looked[i] = 1;
      }
    }
  }

  const found: Array<{ vrot: number; i: number; b: number; j: number; c: number }> = [];
  for (let i = 0; i < radials; i++) {
    if (!looked[i]) continue;
    const width = vel.widths[order[i]] * RAD;
    for (let b = minBin; b <= maxBin; b++) {
      const k = i * bins + b;
      if (!backed[k] || !(rel[k] <= -SIDE_MIN_KT)) continue;
      const rangeKm = (b + 0.5) * vel.binKm;
      if (near && !near.some((p) => haversineMiles(boxPointOrdered(vel, order, i, b), p) <= withinMi)) continue;
      const steps = Math.min(radials >> 2, Math.max(1, Math.floor(spanKm / (rangeKm * width))));
      let best = -Infinity;
      let bj = -1;
      let bc = -1;
      for (let s = 1; s <= steps; s++) {
        const j = (i + s) % radials;
        for (let c = Math.max(minBin, b - along); c <= Math.min(maxBin, b + along); c++) {
          const m = j * bins + c;
          if (!backed[m] || !(rel[m] >= SIDE_MIN_KT)) continue;
          if (raw[m] > best) { best = raw[m]; bj = j; bc = c; }
        }
      }
      if (bj < 0) continue;
      const vrot = (best - raw[k]) / 2;
      if (vrot >= minVrot) found.push({ vrot, i, b, j: bj, c: bc });
    }
  }

  // Strongest first; of equal strength, the tightest, as the two strongest boxes may repeat.
  const sized = found
    .map((f) => {
      const inAt = boxPointOrdered(vel, order, f.i, f.b);
      const outAt = boxPointOrdered(vel, order, f.j, f.c);
      return { ...f, inAt, outAt, acrossMi: haversineMiles(inAt, outAt) };
    })
    .filter((f) => f.acrossMi <= MAX_ACROSS_MI)
    .sort((x, y) => y.vrot - x.vrot || x.acrossMi - y.acrossMi);
  const out: Couplet[] = [];
  for (const f of sized) {
    const { inAt, outAt, acrossMi } = f;
    const centre = { lat: (inAt.lat + outAt.lat) / 2, lon: (inAt.lon + outAt.lon) / 2 };
    if (out.some((c) => haversineMiles(c.centre, centre) < SEPARATE_MI)) continue;
    const rangeMi = haversineMiles(radar, centre);
    out.push({
      centre,
      vrotKt: f.vrot,
      inbound: { kt: raw[f.i * bins + f.b], relKt: rel[f.i * bins + f.b], at: inAt },
      outbound: { kt: raw[f.j * bins + f.c], relKt: rel[f.j * bins + f.c], at: outAt },
      acrossMi,
      rangeMi,
      beamFt: beamHeightFt(rangeMi, vel.elevationDeg),
      radialMi: rangeMi * vel.widths[order[f.i]] * RAD,
      scanTime: vel.scanTime,
      elevationDeg: vel.elevationDeg
    });
  }
  return out;
}

function boxPointOrdered(field: RadialField, order: Int32Array, i: number, b: number): LatLon {
  return boxPoint(field, order[i], b);
}

/** The boxes on one CC sweep that look like debris around a couplet, and the lowest CC among them. */
function debrisBoxes(cc: RadialField, refl: RadialField | null, couplet: Couplet): { boxes: number; minCc: number } {
  const radius = Math.max(DEBRIS_MIN_MI, couplet.acrossMi / 2 + DEBRIS_MARGIN_MI);
  const radar = { lat: cc.radar.lat, lon: cc.radar.lon };
  const rangeKm = haversineMiles(radar, couplet.centre) * KM_PER_MI;
  const az = bearingDeg(radar, couplet.centre);
  const radiusKm = radius * KM_PER_MI;
  const spanDeg = rangeKm > radiusKm ? Math.asin(radiusKm / rangeKm) / RAD + 1 : 180;
  let boxes = 0;
  let minCc = Infinity;
  for (let r = 0; r < cc.starts.length; r++) {
    if (Math.abs(((centreAz(cc, r) - az + 540) % 360) - 180) > spanDeg) continue;
    const from = Math.max(0, Math.floor((rangeKm - radiusKm) / cc.binKm));
    const to = Math.min(cc.bins - 1, Math.ceil((rangeKm + radiusKm) / cc.binKm));
    for (let b = from; b <= to; b++) {
      const v = cc.values[cc.levels[r * cc.bins + b]];
      if (!(v <= DEBRIS_CC)) continue;
      const at = boxPoint(cc, r, b);
      if (haversineMiles(at, couplet.centre) > radius) continue;
      if (refl) {
        const z = sampleField(refl, at);
        if (!z || z.box.kind !== "value" || z.box.value < DEBRIS_DBZ) continue;
      }
      boxes++;
      minCc = Math.min(minCc, v);
    }
  }
  return { boxes, minCc };
}

export interface Tilt {
  /** The tilt's velocity, to find the couplet again higher up. Its CC and reflectivity, to look for debris. */
  velocity?: RadialField | null;
  cc: RadialField | null;
  reflectivity?: RadialField | null;
}

/**
 * Debris on a couplet, from the lowest tilt up. `tilts[0]` is the couplet's
 * own sweep; each higher one is read where the couplet is found again on its
 * velocity (within STACKED_MI), or straight above when it has none. It stops
 * at the first tilt without debris. Null when the lowest tilt shows none.
 */
export function debrisOn(couplet: Couplet, tilts: readonly Tilt[]): Debris | null {
  const low = tilts[0];
  if (!low?.cc) return null;
  const first = debrisBoxes(low.cc, low.reflectivity ?? null, couplet);
  if (first.boxes < POSSIBLE_BOXES) return null;
  let minCc = first.minCc;
  let topFt = beamHeightFt(couplet.rangeMi, low.cc.elevationDeg);
  let tiltsRead = 1;
  let tiltsShowing = 1;
  for (const t of tilts.slice(1)) {
    if (!t.cc) break;
    tiltsRead++;
    const above = t.velocity
      ? findCouplets(t.velocity, { near: [couplet.centre], withinMi: STACKED_MI, minVrotKt: MIN_VROT_KT })[0] ?? null
      : null;
    const here = debrisBoxes(t.cc, t.reflectivity ?? null, above ?? couplet);
    if (here.boxes < POSSIBLE_BOXES) break;
    tiltsShowing++;
    minCc = Math.min(minCc, here.minCc);
    topFt = beamHeightFt(couplet.rangeMi, t.cc.elevationDeg);
  }
  const seen = first.boxes >= SEEN_BOXES && couplet.vrotKt >= SEEN_VROT_KT;
  return { confidence: seen ? "seen" : "possible", minCc, boxes: first.boxes, topFt, tiltsRead, tiltsShowing };
}
