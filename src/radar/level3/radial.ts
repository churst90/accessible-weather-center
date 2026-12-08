/**
 * Reads the radar's pictures: what it measured in each little box of its
 * lowest sweep, as real numbers, and what that is at any point on the map.
 *
 * The products are the NWS gateway's digital ones for the lowest tilt:
 * - 94, reflectivity (N0Q): 1 km boxes to 460 km, dBZ in half steps from -32;
 * - 99, velocity (N0U): 0.25 km boxes to 300 km, metres a second in half
 *   steps from -63.5, toward the radar negative;
 * - 161, correlation coefficient (N0C): 0.25 km boxes to 300 km, each level
 *   a ratio by the scale and offset in the description block;
 * - 153 and 154, the super-resolution reflectivity (N0B) and velocity (N0G):
 *   0.25 km boxes and half-degree radials, levels as 94's and 99's. The
 *   archive keeps these instead of 94 and 99 from 2022, so replays of
 *   later storms read them.
 *
 * Storm-relative velocity isn't read: the radar's own (56) has only 16
 * coarse levels. It's made here from the velocity, less the storm motion
 * along each radial (`stormRelative`).
 *
 * Layout, from the NEXRAD ICD 2620001 (big-endian): the WMO header, the
 * message header and description block as in product.ts; halfword 51 says
 * the rest is one bzip2 stream; then the symbology block, holding one
 * digital radial packet (16): per radial its start angle and width in
 * tenths of a degree and one byte per box. Byte 0 is below the threshold
 * (nothing there), 1 is range folded (the radar can't tell where it is).
 *
 * Nothing here throws on bad input: a file that can't be read is a null.
 */
import type { LatLon } from "../../core/types";
import { bearingDeg, haversineMiles } from "../../core/radar/TileMath";
import { bunzip2 } from "./bzip2";
import { messageStart } from "./product";

export type FieldKind = "reflectivity" | "velocity" | "srv" | "cc";

export interface RadialField {
  kind: FieldKind;
  /** Product code: 94, 99, 153, 154 or 161. */
  code: number;
  /** The radar's position and antenna height above sea level. */
  radar: { lat: number; lon: number; heightFt: number };
  /** When the volume scan began. */
  scanTime: Date;
  /** The sweep's angle above the horizon, in degrees. */
  elevationDeg: number;
  /** Boxes along each radial, and each one's length. */
  bins: number;
  binKm: number;
  /** Each radial's start azimuth and width, in degrees clockwise from north. */
  starts: Float32Array;
  widths: Float32Array;
  /** One level per box, radial after radial. */
  levels: Uint8Array;
  /** Each level's value: dBZ, knots (toward the radar negative) or a ratio. NaN for levels 0 and 1. */
  values: Float32Array;
  /** Storm-relative only: knots taken from each radial's values, the storm motion along it. */
  less?: Float32Array;
  /** Storm-relative only: the motion taken away, as the direction it moves toward and knots. */
  motion?: { towardDeg: number; kt: number };
  /** The radial under each tenth of a degree, -1 where none is. */
  lookup: Int16Array;
}

export const REFLECTIVITY = 94;
export const VELOCITY = 99;
export const CORRELATION = 161;
export const SR_REFLECTIVITY = 153;
export const SR_VELOCITY = 154;

const MESSAGE_HEADER = 18;
const HEADERS = 120;
const DAY_MS = 86_400_000;
const KT_PER_MS = 1.943844;
const KM_PER_MI = 1.609344;
const DIGITAL_RADIAL = 16;

/** Box length by product; the packet's own scale factor doesn't carry it. */
const BIN_KM: Record<number, number> = {
  [REFLECTIVITY]: 1,
  [VELOCITY]: 0.25,
  [CORRELATION]: 0.25,
  [SR_REFLECTIVITY]: 0.25,
  [SR_VELOCITY]: 0.25
};
const KIND: Record<number, FieldKind> = {
  [REFLECTIVITY]: "reflectivity",
  [VELOCITY]: "velocity",
  [CORRELATION]: "cc",
  [SR_REFLECTIVITY]: "reflectivity",
  [SR_VELOCITY]: "velocity"
};

/** Description block halfword `n`, counted from 1 at the message header as the ICD does. */
const halfword = (view: DataView, n: number) => view.getInt16((n - 1) * 2);

function levelValues(code: number, view: DataView): Float32Array | null {
  const values = new Float32Array(256).fill(NaN);
  if (code === REFLECTIVITY || code === VELOCITY || code === SR_REFLECTIVITY || code === SR_VELOCITY) {
    const min = halfword(view, 31) / 10;
    const step = halfword(view, 32) / 10;
    const count = halfword(view, 33);
    if (step <= 0 || count < 1 || count > 254) return null;
    const scale = code === VELOCITY || code === SR_VELOCITY ? KT_PER_MS : 1;
    for (let l = 2; l < 2 + count; l++) values[l] = (min + (l - 2) * step) * scale;
    return values;
  }
  if (code === CORRELATION) {
    const scale = view.getFloat32(60);
    const offset = view.getFloat32(64);
    const top = halfword(view, 36);
    const flags = halfword(view, 37);
    if (!(scale > 0) || top < 2 || top > 255 || flags < 0 || flags > top) return null;
    for (let l = flags; l <= top; l++) values[l] = (l - offset) / scale;
    return values;
  }
  return null;
}

/** Read a picture product. Null if it isn't one, or can't be read. */
export function readRadial(data: ArrayBuffer | Uint8Array): RadialField | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const start = messageStart(bytes);
  if (bytes.length < start + HEADERS) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.length - start);
  if (view.getInt16(MESSAGE_HEADER) !== -1) return null;
  const code = view.getInt16(30);
  if (view.getInt16(0) !== code || !(code in KIND)) return null;

  const lat = view.getInt32(20) / 1000;
  const lon = view.getInt32(24) / 1000;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const scanDay = view.getInt16(40);
  const scanSeconds = view.getUint32(42);
  if (scanDay < 1 || scanSeconds >= 86_400) return null;
  const values = levelValues(code, view);
  if (!values) return null;

  let body: DataView;
  if (halfword(view, 51) === 1) {
    const raw = bunzip2(new Uint8Array(view.buffer, view.byteOffset + HEADERS, view.byteLength - HEADERS));
    if (!raw) return null;
    body = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  } else {
    body = new DataView(view.buffer, view.byteOffset + HEADERS, view.byteLength - HEADERS);
  }

  // Symbology block: divider, id 1, length, one layer: divider, its length, the packet.
  if (body.byteLength < 30 || body.getInt16(0) !== -1 || body.getInt16(2) !== 1 || body.getInt16(10) !== -1) return null;
  if (body.getUint16(16) !== DIGITAL_RADIAL) return null;
  const firstBin = body.getInt16(18);
  const bins = body.getInt16(20);
  const radials = body.getInt16(28);
  if (firstBin !== 0 || bins < 1 || bins > 2000 || radials < 1 || radials > 800) return null;

  const levels = new Uint8Array(radials * bins);
  const starts = new Float32Array(radials);
  const widths = new Float32Array(radials);
  let p = 30;
  for (let r = 0; r < radials; r++) {
    if (p + 6 > body.byteLength) return null;
    const count = body.getInt16(p);
    starts[r] = body.getInt16(p + 2) / 10;
    widths[r] = body.getInt16(p + 4) / 10;
    p += 6;
    if (count < bins || p + count > body.byteLength || !(widths[r] > 0)) return null;
    levels.set(new Uint8Array(body.buffer, body.byteOffset + p, bins), r * bins);
    p += count;
  }

  return {
    kind: KIND[code],
    code,
    radar: { lat, lon, heightFt: view.getInt16(28) },
    scanTime: new Date((scanDay - 1) * DAY_MS + scanSeconds * 1000),
    elevationDeg: halfword(view, 30) / 10,
    bins,
    binKm: BIN_KM[code],
    starts,
    widths,
    levels,
    values,
    lookup: radialLookup(starts, widths)
  };
}

/** The radial under each tenth of a degree. */
export function radialLookup(starts: Float32Array, widths: Float32Array): Int16Array {
  const lookup = new Int16Array(3600).fill(-1);
  for (let r = 0; r < starts.length; r++) {
    const from = Math.round(starts[r] * 10);
    const to = from + Math.round(widths[r] * 10);
    for (let t = from; t < to; t++) lookup[((t % 3600) + 3600) % 3600] = r;
  }
  return lookup;
}

/**
 * Velocity as the storm sees it: each radial less the storm motion along it,
 * so rotation stands out from the storm's own travel. The motion is the
 * direction the storm moves toward and its speed in knots.
 */
export function stormRelative(field: RadialField, motion: { towardDeg: number; kt: number }): RadialField {
  const less = new Float32Array(field.starts.length);
  for (let r = 0; r < less.length; r++) {
    const az = field.starts[r] + field.widths[r] / 2;
    // Away from the radar is positive: a storm moving along the radial adds to it.
    less[r] = motion.kt * Math.cos(((motion.towardDeg - az) * Math.PI) / 180);
  }
  return { ...field, kind: "srv", less, motion };
}

/** What the radar measured in one box: a value, range folded, or nothing over the threshold. */
export type BoxValue = { kind: "value"; value: number } | { kind: "folded" } | { kind: "none" };

export function boxValue(field: RadialField, radial: number, bin: number): BoxValue {
  const level = field.levels[radial * field.bins + bin];
  if (level === 1) return { kind: "folded" };
  const v = field.values[level];
  if (Number.isNaN(v)) return { kind: "none" };
  return { kind: "value", value: field.less ? v - field.less[radial] : v };
}

export interface FieldSample {
  box: BoxValue;
  /** From the radar, along the ground. */
  rangeMi: number;
  /** From the radar, degrees clockwise from north. */
  azimuthDeg: number;
  radial: number;
  bin: number;
}

/** What the field holds at a point, or null past its range or between radials. */
export function sampleField(field: RadialField, at: LatLon): FieldSample | null {
  const radar = { lat: field.radar.lat, lon: field.radar.lon };
  const rangeMi = haversineMiles(radar, at);
  // Ground range for slant range: under a box's length apart at this tilt.
  const bin = Math.floor((rangeMi * KM_PER_MI) / field.binKm);
  if (bin >= field.bins) return null;
  const azimuthDeg = bearingDeg(radar, at);
  const radial = field.lookup[Math.floor(azimuthDeg * 10) % 3600];
  if (radial < 0) return null;
  return { box: boxValue(field, radial, bin), rangeMi, azimuthDeg, radial, bin };
}
