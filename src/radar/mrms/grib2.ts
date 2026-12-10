/**
 * Reads the MRMS mosaic's GRIB2 files: one field on a latitude-longitude
 * grid (template 3.0), its values packed as a PNG (template 5.41).
 *
 * Our own, as the files are simple and the whole of CONUS is 7000 by 3500
 * points: rows are inflated and unfiltered one at a time and only the window
 * asked for is kept, so a 49 MB field never sits in memory. The steps, from
 * the GRIB2 and PNG specifications: section 1's reference time, section 3's
 * grid, section 4's parameter, section 5's packing (value = (R + X × 2^E) /
 * 10^D), then section 7's PNG, whose IDAT chunks are one zlib stream of rows,
 * each led by a filter byte.
 *
 * Nothing here throws on bad input: a file that can't be read is a null.
 */

export interface Grib2Grid {
  /** Columns, west to east, and rows. */
  ni: number;
  nj: number;
  /** The first point's latitude and longitude (-180 to 180), in degrees. */
  lat1: number;
  lon1: number;
  /** Degrees between columns and between rows, both positive. */
  di: number;
  dj: number;
  /** True when the first row is the northernmost. */
  northFirst: boolean;
}

export interface Grib2Header {
  /** The field's reference time, ms since the epoch. */
  time: number;
  /** Product discipline, category and number (MRMS's own tables). */
  discipline: number;
  category: number;
  parameter: number;
  grid: Grib2Grid;
}

/** The part of the grid asked for, in degrees. */
export interface LatLonBox {
  north: number;
  south: number;
  west: number;
  east: number;
}

export interface Grib2Field extends Grib2Header {
  /** The window kept: its first row and column in the full grid, and its size. */
  row0: number;
  col0: number;
  rows: number;
  cols: number;
  /** Row by row, as the grid runs; MRMS's own sentinels (below zero) kept as they are. */
  values: Float32Array;
}

interface Packing {
  ref: number;
  binScale: number;
  decScale: number;
  bits: number;
}

interface Sections {
  header: Grib2Header;
  packing: Packing;
  png: Uint8Array;
}

class Bad extends Error {}

const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
/** GRIB2's signed numbers keep their sign in the top bit, not as two's complement. */
const s16 = (b: Uint8Array, at: number) => (b[at] & 0x80 ? -1 : 1) * (u16(b, at) & 0x7fff);
const s32 = (b: Uint8Array, at: number) => (b[at] & 0x80 ? -1 : 1) * (u32(b, at) & 0x7fffffff);

function need(cond: unknown): asserts cond {
  if (!cond) throw new Bad();
}

function sections(b: Uint8Array): Sections {
  need(b.length > 16 && b[0] === 0x47 && b[1] === 0x52 && b[2] === 0x49 && b[3] === 0x42 && b[7] === 2);
  let at = 16;
  let time: number | null = null;
  let grid: Grib2Grid | null = null;
  let category = -1;
  let parameter = -1;
  let packing: Packing | null = null;
  let png: Uint8Array | null = null;
  while (at + 4 <= b.length) {
    if (b[at] === 0x37 && b[at + 1] === 0x37 && b[at + 2] === 0x37 && b[at + 3] === 0x37) break;
    need(at + 5 <= b.length);
    const len = u32(b, at);
    const num = b[at + 4];
    need(len >= 5 && at + len <= b.length);
    const s = b.subarray(at, at + len);
    if (num === 1) {
      need(len >= 19);
      time = Date.UTC(u16(s, 12), s[14] - 1, s[15], s[16], s[17], s[18]);
    } else if (num === 3) {
      need(len >= 72 && u16(s, 12) === 0);
      const nj = u32(s, 34);
      grid = {
        ni: u32(s, 30),
        nj,
        lat1: s32(s, 46) / 1e6,
        lon1: normLon(s32(s, 50) / 1e6),
        di: u32(s, 63) / 1e6,
        dj: u32(s, 67) / 1e6,
        // Scanning mode bit 2 (0x40) clear: rows run north to south.
        northFirst: (s[71] & 0x40) === 0
      };
      need(grid.ni > 0 && grid.nj > 0 && grid.di > 0 && grid.dj > 0);
    } else if (num === 4) {
      need(len >= 11);
      category = s[9];
      parameter = s[10];
    } else if (num === 5) {
      need(len >= 21 && u16(s, 9) === 41);
      const view = new DataView(s.buffer, s.byteOffset + 11, 4);
      packing = { ref: view.getFloat32(0), binScale: s16(s, 15), decScale: s16(s, 17), bits: s[19] };
    } else if (num === 6) {
      // A bitmap would mark points with no value; MRMS writes its own sentinels instead.
      need(s[5] === 255);
    } else if (num === 7) {
      png = s.subarray(5);
    }
    at += len;
  }
  need(time !== null && grid && packing && png);
  return { header: { time, discipline: b[6], category, parameter, grid }, packing, png };
}

const normLon = (lon: number) => (lon > 180 ? lon - 360 : lon);

/** The file's time, grid and parameter, without reading its values. */
export function readGrib2Header(file: Uint8Array): Grib2Header | null {
  try {
    return sections(file).header;
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}

/** The rows and columns of `grid` inside `box`, or null when they don't meet. */
export function windowOf(grid: Grib2Grid, box: LatLonBox): { row0: number; col0: number; rows: number; cols: number } | null {
  const col = (lon: number) => (normLon(lon) - grid.lon1) / grid.di;
  const row = (lat: number) => (grid.northFirst ? grid.lat1 - lat : lat - grid.lat1) / grid.dj;
  const [ra, rb] = [row(box.north), row(box.south)];
  const [cw, ce] = [Math.floor(col(box.west)), Math.ceil(col(box.east))];
  const [rn, rs] = [Math.floor(Math.min(ra, rb)), Math.ceil(Math.max(ra, rb))];
  // A box wholly off the grid is nothing, not its nearest edge.
  if (ce < 0 || cw > grid.ni - 1 || rs < 0 || rn > grid.nj - 1 || ce < cw) return null;
  const [c0, c1] = [Math.max(0, cw), Math.min(grid.ni - 1, ce)];
  const [r0, r1] = [Math.max(0, rn), Math.min(grid.nj - 1, rs)];
  return { row0: r0, col0: c0, rows: r1 - r0 + 1, cols: c1 - c0 + 1 };
}

/** One value of a field read, or null outside its window. */
export function valueAt(f: Grib2Field, lat: number, lon: number): number | null {
  const { grid } = f;
  const c = Math.round((normLon(lon) - grid.lon1) / grid.di) - f.col0;
  const r = Math.round((grid.northFirst ? grid.lat1 - lat : lat - grid.lat1) / grid.dj) - f.row0;
  if (r < 0 || c < 0 || r >= f.rows || c >= f.cols) return null;
  return f.values[r * f.cols + c];
}

/**
 * Reads the field inside `box` (all of it with none). `gzipped` for the
 * archive's .grib2.gz as fetched.
 */
export async function readGrib2(file: Uint8Array, box?: LatLonBox, gzipped = false): Promise<Grib2Field | null> {
  try {
    const raw = gzipped ? await inflate(file, "gzip") : file;
    const { header, packing, png } = sections(raw);
    const { grid } = header;
    const win = box ? windowOf(grid, box) : { row0: 0, col0: 0, rows: grid.nj, cols: grid.ni };
    if (!win) return null;
    const values = await readPng(png, grid, packing, win);
    return { ...header, ...win, values };
  } catch (e) {
    if (e instanceof Bad || e instanceof TypeError) return null;
    throw e;
  }
}

/** A stream that won't inflate is a bad file. Chromium says so with a
 *  TypeError, Node 20 with zlib's own Error. */
async function inflate(data: Uint8Array, format: "gzip" | "deflate"): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  try {
    return new Uint8Array(await new Response(out).arrayBuffer());
  } catch {
    throw new Bad();
  }
}

/** The chunks of the PNG, its header checked against the grid and packing. */
function pngParts(png: Uint8Array, grid: Grib2Grid, packing: Packing): { idat: Uint8Array[]; channels: number; depth: number } {
  need(png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47);
  let at = 8;
  let header: { w: number; h: number; depth: number; color: number } | null = null;
  const idat: Uint8Array[] = [];
  while (at + 8 <= png.length) {
    const len = u32(png, at);
    const type = String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]);
    need(at + 12 + len <= png.length);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      need(len >= 13 && data[10] === 0 && data[11] === 0 && data[12] === 0);
      header = { w: u32(data, 0), h: u32(data, 4), depth: data[8], color: data[9] };
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    at += 12 + len;
  }
  need(header && header.w === grid.ni && header.h === grid.nj && idat.length > 0);
  // Grey, grey with alpha, RGB or RGBA: the packing's bits are the pixel's, big-endian.
  const channels = ({ 0: 1, 4: 2, 2: 3, 6: 4 } as Record<number, number | undefined>)[header.color];
  need(channels && header.depth * channels === packing.bits);
  return { idat, channels, depth: header.depth };
}

async function readPng(
  png: Uint8Array,
  grid: Grib2Grid,
  packing: Packing,
  win: { row0: number; col0: number; rows: number; cols: number }
): Promise<Float32Array> {
  const { idat, channels, depth } = pngParts(png, grid, packing);
  const bitsPerPixel = depth * channels;
  const stride = Math.ceil((grid.ni * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const scale = 2 ** packing.binScale;
  const div = 10 ** packing.decScale;
  const values = new Float32Array(win.rows * win.cols);

  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  let filled = -1; // -1: waiting for the filter byte
  let filter = 0;
  let row = 0;
  const lastRow = win.row0 + win.rows - 1;

  const finishRow = () => {
    unfilter(filter, cur, prev, bpp);
    if (row >= win.row0) {
      const base = (row - win.row0) * win.cols;
      for (let c = 0; c < win.cols; c++) {
        const x = pixel(cur, win.col0 + c, bitsPerPixel);
        values[base + c] = (packing.ref + x * scale) / div;
      }
    }
    [prev, cur] = [cur, prev];
    row++;
  };

  const reader = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  try {
    while (row <= lastRow) {
      const { done, value } = await reader.read().catch(() => {
        throw new Bad();
      });
      if (done) break;
      let i = 0;
      while (i < value.length && row <= lastRow) {
        if (filled < 0) {
          filter = value[i++];
          need(filter <= 4);
          filled = 0;
          continue;
        }
        const n = Math.min(stride - filled, value.length - i);
        cur.set(value.subarray(i, i + n), filled);
        filled += n;
        i += n;
        if (filled === stride) {
          finishRow();
          filled = -1;
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  need(row > lastRow);
  return values;
}

/** Undoes a PNG row filter in place: None, Sub, Up, Average or Paeth. */
function unfilter(filter: number, cur: Uint8Array, prev: Uint8Array, bpp: number): void {
  const n = cur.length;
  if (filter === 1) for (let i = bpp; i < n; i++) cur[i] = (cur[i] + cur[i - bpp]) & 0xff;
  else if (filter === 2) for (let i = 0; i < n; i++) cur[i] = (cur[i] + prev[i]) & 0xff;
  else if (filter === 3)
    for (let i = 0; i < n; i++) cur[i] = (cur[i] + (((i >= bpp ? cur[i - bpp] : 0) + prev[i]) >> 1)) & 0xff;
  else if (filter === 4)
    for (let i = 0; i < n; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      cur[i] = (cur[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
    }
}

/** The packed number of pixel `i` in an unfiltered row. */
function pixel(row: Uint8Array, i: number, bits: number): number {
  if (bits === 8) return row[i];
  if (bits === 16) return (row[i * 2] << 8) | row[i * 2 + 1];
  if (bits % 8 === 0) {
    let x = 0;
    for (let k = 0, at = i * (bits >> 3); k < bits >> 3; k++) x = x * 256 + row[at + k];
    return x;
  }
  // 1, 2 or 4 bits, high bits first.
  const bit = i * bits;
  return (row[bit >> 3] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1);
}
