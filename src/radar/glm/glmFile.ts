/**
 * One file from the GOES Geostationary Lightning Mapper (GLM L2 LCFA): the
 * lightning flashes the satellite saw in 20 seconds, in cloud and to the
 * ground alike, over the whole of its view.
 *
 * The file is netCDF4, which is HDF5, read with jsfive. Each flash has the
 * centre of its light, `flash_lat` and `flash_lon`, good to about 5 miles,
 * and a quality flag, 0 for good; only good flashes are kept. Its time is
 * the first light's, an offset from the file's start packed as an unsigned
 * short. jsfive can't read that variable's attributes (it keeps them in
 * HDF5's dense store), but its last light's has the same packing and can be
 * read, so that one's scale and offset are used; without them each flash
 * is given the file's start.
 */
import { File as H5File, type Dataset } from "jsfive";
import type { LatLonBox } from "../mrms/grib2";

/** The epoch GOES counts its seconds from: noon UTC, 1 January 2000. */
const J2000 = Date.UTC(2000, 0, 1, 12);

export interface Flash {
  lat: number;
  lon: number;
  /** The flash's first light, ms since the epoch. */
  time: number;
}

export interface GlmFile {
  /** The 20 seconds the file covers, ms since the epoch. */
  start: number;
  end: number;
  /** Good flashes within the box asked for, or all of them. */
  flashes: Flash[];
}

const num = (v: unknown): number | null => {
  const x = Array.isArray(v) || ArrayBuffer.isView(v) ? (v as ArrayLike<number>)[0] : v;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};

function need(f: H5File, name: string): Dataset {
  const d = f.get(name);
  if (!d) throw new Error(`the lightning file has no ${name}`);
  return d;
}

/** The flashes in a GLM file, kept to `box` when given; null when it isn't one. */
export function readGlm(bytes: Uint8Array, box?: LatLonBox): GlmFile | null {
  let f: H5File;
  try {
    f = new H5File(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return null;
  }
  if (!f.keys.includes("flash_lat")) return null;
  const bounds = Array.from(need(f, "product_time_bounds").value);
  const start = J2000 + (num(Array.from(need(f, "product_time").value)) ?? bounds[0]) * 1000;
  const end = bounds.length > 1 && Number.isFinite(bounds[1]) ? J2000 + bounds[1] * 1000 : start + 20_000;
  const lat = need(f, "flash_lat").value;
  const lon = need(f, "flash_lon").value;
  const quality = f.get("flash_quality_flag")?.value;
  const offsets = f.get("flash_time_offset_of_first_event")?.value;
  const packing = f.get("flash_time_offset_of_last_event")?.attrs ?? {};
  const scale = num(packing.scale_factor);
  const add = num(packing.add_offset) ?? 0;
  const flashes: Flash[] = [];
  for (let i = 0; i < lat.length; i++) {
    if (quality && quality[i] !== 0) continue;
    const la = lat[i];
    const lo = lon[i];
    if (box && (la > box.north || la < box.south || lo < box.west || lo > box.east)) continue;
    let time = start;
    if (offsets && scale !== null) {
      const raw = offsets[i] < 0 ? offsets[i] + 65536 : offsets[i];
      const t = start + (raw * scale + add) * 1000;
      if (t >= start - 1000 && t <= end + 1000) time = t;
    }
    flashes.push({ lat: la, lon: lo, time });
  }
  return { start, end, flashes };
}
