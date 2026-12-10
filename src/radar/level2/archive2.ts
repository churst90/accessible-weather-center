/**
 * Reads a radar's full-detail data, Level II, as the NEXRAD archive keeps
 * it: one file a volume scan, holding every tilt's reflectivity, velocity
 * and, from 2012, correlation coefficient, at a quarter kilometre and half
 * a degree. Each tilt comes out as the same fields the Level III pictures
 * give (radial.ts), so what measures rotation and debris there measures it
 * here too.
 *
 * Layout, from the NEXRAD ICD 2620010 (Archive II) and 2620002 (big-endian):
 * a 24-byte volume header, "AR2V00nn", the day from 1970 and the
 * milliseconds; then messages, each after a 12-byte padding, with a 16-byte
 * header whose halfword size and type (byte 3) say what follows. Message 31
 * is one radial, as long as its size says; every other kind fills a fixed
 * 2432-byte frame. Files from about 2016 put the messages in bzip2 records,
 * each after its length as a 4-byte integer (negative on the last); the
 * archive's older files, Joplin's and Moore's among them, are gzip around
 * the plain messages, which `readLevel2File` takes off first.
 *
 * A message 31 radial: the radar's code, its time, the azimuth (its centre),
 * the half or whole degree it spans, the elevation number and angle, and
 * pointers to its blocks. A data block, "D" and the moment ("REF", "VEL",
 * "RHO"), gives its gates, the first gate's range and their spacing in
 * metres, the word size, and a scale and offset: value = (code - offset) /
 * scale, code 0 nothing over the threshold and 1 range folded, as Level III.
 * The volume block, "RVOL", gives the radar's place and height.
 *
 * At the lowest tilts the radar sweeps twice at one angle, once for
 * reflectivity (and dual-pol) at long range, once for velocity; and with
 * SAILS it sweeps the lowest again mid-volume. Sweeps are grouped by angle,
 * and each moment taken from the first sweep at that angle that has it.
 *
 * Level II's velocity folds at the sweep's Nyquist velocity, read from the
 * radial block ("RRAD"), where Level III's comes already unfolded; each
 * tilt's is unfolded here (dealias.ts).
 *
 * Nothing here throws on bad input: a file that can't be read is a null.
 */
import { bunzip2 } from "../level3/bzip2";
import { dealias } from "./dealias";
import { CORRELATION, SR_REFLECTIVITY, SR_VELOCITY, radialLookup, type FieldKind, type RadialField } from "../level3/radial";

export interface Level2Tilt {
  elevationDeg: number;
  reflectivity: RadialField | null;
  /** Unfolded (dealias.ts), so it reads as Level III's does. */
  velocity: RadialField | null;
  cc: RadialField | null;
  /** The velocity sweep's Nyquist velocity, the most it could tell before folding; null without velocity. */
  nyquistKt: number | null;
}

export interface Level2Volume {
  /** The radar's code: "KSGF". */
  site: string;
  /** When the volume scan began. */
  scanTime: Date;
  radar: { lat: number; lon: number; heightFt: number };
  /** Lowest first. */
  tilts: Level2Tilt[];
}

const VOLUME_HEADER = 24;
const CTM = 12;
const FRAME = 2432;
const RADIAL = 31;
const DAY_MS = 86_400_000;
const KT_PER_MS = 1.943844;
const FT_PER_M = 3.28084;
/** Sweeps whose angles are this close are one tilt. */
const SAME_TILT_DEG = 0.25;

const MOMENTS: Record<string, { kind: FieldKind; code: number; kt: boolean }> = {
  REF: { kind: "reflectivity", code: SR_REFLECTIVITY, kt: false },
  VEL: { kind: "velocity", code: SR_VELOCITY, kt: true },
  RHO: { kind: "cc", code: CORRELATION, kt: false }
};

interface Moment {
  gates: number;
  firstM: number;
  spacingM: number;
  scale: number;
  offset: number;
  data: Uint8Array;
}

interface Radial {
  azimuth: number;
  width: number;
  moments: Map<string, Moment>;
  /** From the radial block, m/s; 0 when it has none. */
  nyquist: number;
}

interface Sweep {
  number: number;
  angles: number[];
  radials: Radial[];
}

/** Read a Level II file, taking off the archive's gzip first when it has one. */
export async function readLevel2File(bytes: Uint8Array): Promise<Level2Volume | null> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      const stream = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      return null;
    }
  }
  return readLevel2(bytes);
}

/** Read an uncompressed Level II file, or one in bzip2 records. Null if it isn't one, or can't be read. */
export function readLevel2(bytes: Uint8Array): Level2Volume | null {
  if (bytes.length < VOLUME_HEADER + CTM + 16) return null;
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "AR2V") return null;
  const head = new DataView(bytes.buffer, bytes.byteOffset, VOLUME_HEADER);
  const day = head.getUint32(12);
  const ms = head.getUint32(16);
  if (day < 1 || ms >= DAY_MS) return null;
  const scanTime = new Date((day - 1) * DAY_MS + ms);
  let site = String.fromCharCode(...bytes.subarray(20, 24)).replace(/\0/g, "");

  const messages = bytes[VOLUME_HEADER + 4] === 0x42 && bytes[VOLUME_HEADER + 5] === 0x5a && bytes[VOLUME_HEADER + 6] === 0x68
    ? unbzipRecords(bytes)
    : bytes.subarray(VOLUME_HEADER);
  if (!messages) return null;

  const sweeps = new Map<number, Sweep>();
  let radar: Level2Volume["radar"] | null = null;
  const view = new DataView(messages.buffer, messages.byteOffset, messages.byteLength);
  let o = 0;
  while (o + CTM + 16 <= messages.length) {
    const size = view.getUint16(o + CTM) * 2;
    const type = view.getUint8(o + CTM + 3);
    if (type !== RADIAL) {
      o += FRAME;
      continue;
    }
    if (size < 16 + 32 || o + CTM + size > messages.length) break;
    const radial = readRadialMessage(view, o + CTM + 16, size - 16);
    o += CTM + size;
    if (!radial) continue;
    radar ??= radial.radar;
    if (!site && radial.site) site = radial.site;
    const sweep = sweeps.get(radial.number) ?? { number: radial.number, angles: [], radials: [] };
    sweep.angles.push(radial.elevationDeg);
    sweep.radials.push(radial.radial);
    sweeps.set(radial.number, sweep);
  }
  if (!radar || sweeps.size === 0) return null;
  const tilts = toTilts([...sweeps.values()].sort((a, b) => a.number - b.number), radar, scanTime);
  return tilts.length ? { site, scanTime, radar, tilts } : null;
}

/** The bzip2 records after the volume header, each after its length, joined. */
function unbzipRecords(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  let o = VOLUME_HEADER;
  while (o + 4 <= bytes.length) {
    const length = Math.abs(view.getInt32(o));
    o += 4;
    if (length === 0 || o + length > bytes.length) break;
    const raw = bunzip2(bytes.subarray(o, o + length));
    if (!raw) return null;
    parts.push(raw);
    o += length;
  }
  if (!parts.length) return null;
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function readRadialMessage(view: DataView, h: number, length: number) {
  const name = (p: number) => String.fromCharCode(view.getUint8(p), view.getUint8(p + 1), view.getUint8(p + 2), view.getUint8(p + 3));
  const site = name(h).replace(/\0/g, "");
  const azimuth = view.getFloat32(h + 12);
  const width = view.getUint8(h + 20) === 1 ? 0.5 : 1;
  const number = view.getUint8(h + 22);
  const elevationDeg = view.getFloat32(h + 24);
  const blocks = view.getUint16(h + 30);
  if (!(azimuth >= 0 && azimuth < 360) || !(elevationDeg > -2 && elevationDeg < 90) || blocks < 1 || blocks > 12) return null;

  const moments = new Map<string, Moment>();
  let radar: Level2Volume["radar"] | null = null;
  let nyquist = 0;
  for (let i = 0; i < blocks; i++) {
    const at = view.getUint32(h + 32 + 4 * i);
    if (at < 32 || at + 28 > length) continue;
    const p = h + at;
    const id = name(p);
    if (id === "RVOL") {
      radar = { lat: view.getFloat32(p + 8), lon: view.getFloat32(p + 12), heightFt: Math.round((view.getInt16(p + 16) + view.getUint16(p + 18)) * FT_PER_M) };
      continue;
    }
    if (id === "RRAD") {
      nyquist = view.getUint16(p + 16) / 100;
      continue;
    }
    const moment = id.slice(1);
    if (id[0] !== "D" || !(moment in MOMENTS)) continue;
    const gates = view.getUint16(p + 8);
    const wordBits = view.getUint8(p + 19);
    const scale = view.getFloat32(p + 20);
    // 16-bit words are only the differential moments here; the three read are 8-bit.
    if (wordBits !== 8 || !(scale > 0) || gates < 1 || at + 28 + gates > length) continue;
    moments.set(moment, {
      gates,
      firstM: view.getUint16(p + 10),
      spacingM: view.getUint16(p + 12),
      scale,
      offset: view.getFloat32(p + 24),
      data: new Uint8Array(view.buffer, view.byteOffset + p + 28, gates)
    });
  }
  if (radar && !(Math.abs(radar.lat) <= 90 && Math.abs(radar.lon) <= 180)) radar = null;
  return { site, number, elevationDeg, radar, radial: { azimuth, width, moments, nyquist } };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function toTilts(sweeps: Sweep[], radar: Level2Volume["radar"], scanTime: Date): Level2Tilt[] {
  const tilts: Array<{ elevationDeg: number; sweeps: Sweep[] }> = [];
  for (const sweep of sweeps) {
    const angle = median(sweep.angles);
    const same = tilts.find((t) => Math.abs(t.elevationDeg - angle) < SAME_TILT_DEG);
    if (same) same.sweeps.push(sweep);
    else tilts.push({ elevationDeg: angle, sweeps: [sweep] });
  }
  return tilts
    .sort((a, b) => a.elevationDeg - b.elevationDeg)
    .map((t) => {
      const field = (moment: string) => {
        const sweep = t.sweeps.find((s) => s.radials.some((r) => r.moments.has(moment)));
        return sweep ? toField(sweep, moment, t.elevationDeg, radar, scanTime) : null;
      };
      const velocity = field("VEL");
      const sweep = t.sweeps.find((s) => s.radials.some((r) => r.moments.has("VEL")));
      const nyquist = sweep ? median(sweep.radials.map((r) => r.nyquist)) * KT_PER_MS : 0;
      return {
        elevationDeg: Math.round(t.elevationDeg * 10) / 10,
        reflectivity: field("REF"),
        velocity: velocity && nyquist > 0 ? dealias(velocity, nyquist) : velocity,
        cc: field("RHO"),
        nyquistKt: velocity && nyquist > 0 ? nyquist : null
      };
    });
}

/** One sweep's moment as a radial field, from the radar out, in azimuth order. */
function toField(sweep: Sweep, moment: string, elevationDeg: number, radar: Level2Volume["radar"], scanTime: Date): RadialField | null {
  const radials = sweep.radials.filter((r) => r.moments.has(moment)).sort((a, b) => a.azimuth - b.azimuth);
  const first = radials[0]?.moments.get(moment);
  if (!first || first.spacingM <= 0) return null;
  const { scale, offset, spacingM } = first;
  // Level III's boxes start at the radar; Level II's first is centred a little out.
  const pad = Math.max(0, Math.round((first.firstM - spacingM / 2) / spacingM));
  const bins = pad + Math.max(...radials.map((r) => r.moments.get(moment)!.gates));
  const levels = new Uint8Array(radials.length * bins);
  const starts = new Float32Array(radials.length);
  const widths = new Float32Array(radials.length);
  radials.forEach((r, i) => {
    const m = r.moments.get(moment)!;
    starts[i] = r.azimuth - r.width / 2;
    widths[i] = r.width;
    levels.set(m.data.subarray(0, bins - pad), i * bins + pad);
  });
  const values = new Float32Array(256).fill(NaN);
  const toUnit = MOMENTS[moment].kt ? KT_PER_MS : 1;
  for (let l = 2; l < 256; l++) values[l] = ((l - offset) / scale) * toUnit;
  return {
    kind: MOMENTS[moment].kind,
    code: MOMENTS[moment].code,
    radar,
    scanTime,
    elevationDeg: Math.round(elevationDeg * 10) / 10,
    bins,
    binKm: spacingM / 1000,
    starts,
    widths,
    levels,
    values,
    lookup: radialLookup(starts, widths)
  };
}
