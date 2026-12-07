/**
 * Reads a NEXRAD Level III product file far enough to get its text.
 *
 * The radar's own detections (storm tracking, mesocyclones, tornado vortex
 * signatures, hail, storm structure) are written by the radar as pages of
 * 80-column text inside the product, alongside the symbols a map would draw.
 * The text has everything we narrate, so this reads the product's header
 * (which radar, where it is, when the scan began) and its text pages, and
 * leaves the drawing symbols alone.
 *
 * Layout, from the NEXRAD ICD 2620001 (all numbers big-endian):
 * - a WMO header ("SDUS63 KPAH 110323\r\r\nNTVPAH\r\r\n"), as the files come
 *   from the NWS gateway and the AWS archive;
 * - the 18-byte message header, then the 102-byte product description block,
 *   whose last three words give the offsets (in 2-byte halfwords from the
 *   message header) of the symbology, graphic and tabular blocks;
 * - the graphic block: pages of text packets, each placed on the map;
 * - the tabular block: a copy of the two headers, then pages of lines.
 *
 * Storm structure (62) is a text product: where other products put their
 * symbology block, it has a divider and its pages, with no block header.
 *
 * Nothing here throws on bad input: a file that can't be read is a null.
 */

export interface Level3Product {
  /** Product code: 58 storm tracking, 59 hail, 61 TVS, 62 structure, 141 mesocyclone. */
  code: number;
  /** The radar's position and antenna height above sea level. */
  radar: { lat: number; lon: number; heightFt: number };
  /** When the volume scan began. Every detection in the product is from this scan. */
  scanTime: Date;
  /** Volume coverage pattern: 12, 212, 215 etc. in precipitation mode, 31 and 35 in clear air. */
  vcp: number;
  /** Operational mode: 1 clear air, 2 precipitation. */
  mode: number;
  /** The tabular pages, each a list of lines with trailing blanks trimmed. */
  tabular: string[][];
  /** The graphic block's pages: each page's text packets, in file order, trimmed. */
  graphic: string[][];
}

const MESSAGE_HEADER = 18;
const DESCRIPTION_BLOCK = 102;
const HEADERS = MESSAGE_HEADER + DESCRIPTION_BLOCK;
const DAY_MS = 86_400_000;
const STORM_STRUCTURE = 62;

/** The offset of the message header: just past the WMO header's two CR CR LF lines. */
export function messageStart(bytes: Uint8Array): number {
  let lines = 0;
  const limit = Math.min(bytes.length - 2, 64);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 13 && bytes[i + 2] === 10) {
      lines++;
      i += 2;
      if (lines === 2) return i + 1;
    }
  }
  // No WMO header: the file starts at the message header.
  return 0;
}

const decoder = new TextDecoder("latin1");

function text(view: DataView, at: number, length: number): string {
  return decoder.decode(new Uint8Array(view.buffer, view.byteOffset + at, length)).replace(/\s+$/, "");
}

/** Pages of length-prefixed lines, each page ended by -1, starting at the page count. */
function readLinePages(view: DataView, at: number): string[][] | null {
  if (at + 2 > view.byteLength) return null;
  const pageCount = view.getInt16(at);
  if (pageCount < 0 || pageCount > 1000) return null;
  let p = at + 2;
  const pages: string[][] = [];
  for (let page = 0; page < pageCount; page++) {
    const lines: string[] = [];
    for (;;) {
      if (p + 2 > view.byteLength) return null;
      const length = view.getInt16(p);
      p += 2;
      if (length === -1) break;
      if (length < 0 || p + length > view.byteLength) return null;
      lines.push(text(view, p, length));
      p += length;
    }
    pages.push(lines);
  }
  return pages;
}

/** The graphic alphanumeric block's text packets (codes 1 and 8), page by page. */
function readGraphicPages(view: DataView, at: number): string[][] | null {
  if (at + 10 > view.byteLength || view.getInt16(at) !== -1 || view.getInt16(at + 2) !== 2) return null;
  const pageCount = view.getInt16(at + 8);
  if (pageCount < 0 || pageCount > 1000) return null;
  let p = at + 10;
  const pages: string[][] = [];
  for (let page = 0; page < pageCount; page++) {
    if (p + 4 > view.byteLength) return null;
    const pageLength = view.getInt16(p + 2);
    p += 4;
    const end = p + pageLength;
    if (pageLength < 0 || end > view.byteLength) return null;
    const lines: string[] = [];
    while (p + 4 <= end) {
      const packet = view.getInt16(p);
      const length = view.getInt16(p + 2);
      const body = p + 4;
      if (length < 0 || body + length > end) return null;
      // Code 8: colour, i, j, then text. Code 1: i, j, then text.
      const skip = packet === 8 ? 6 : packet === 1 ? 4 : -1;
      if (skip >= 0 && length >= skip) lines.push(text(view, body + skip, length - skip));
      p = body + length;
    }
    p = end;
    pages.push(lines);
  }
  return pages;
}

/** Read a Level III product's header and text. Null if it isn't one we can read. */
export function readLevel3(data: ArrayBuffer | Uint8Array): Level3Product | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const start = messageStart(bytes);
  if (bytes.length < start + HEADERS) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.length - start);

  // The description block opens with a -1 divider.
  if (view.getInt16(MESSAGE_HEADER) !== -1) return null;
  const code = view.getInt16(30);
  if (view.getInt16(0) !== code) return null;

  const lat = view.getInt32(20) / 1000;
  const lon = view.getInt32(24) / 1000;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const heightFt = view.getInt16(28);
  const mode = view.getInt16(32);
  const vcp = view.getInt16(34);
  const scanDay = view.getInt16(40);
  const scanSeconds = view.getUint32(42);
  // Days are counted from 1 January 1970 as day 1.
  const scanTime = new Date((scanDay - 1) * DAY_MS + scanSeconds * 1000);
  if (scanDay < 1 || scanSeconds >= 86_400) return null;

  const symbologyOffset = view.getUint32(108) * 2;
  const graphicOffset = view.getUint32(112) * 2;
  const tabularOffset = view.getUint32(116) * 2;

  let tabular: string[][] = [];
  if (tabularOffset > 0) {
    // Block divider, block id 3, block length, then a copy of both headers and a divider.
    const at = tabularOffset;
    if (at + 8 + HEADERS + 2 > view.byteLength || view.getInt16(at) !== -1 || view.getInt16(at + 2) !== 3) return null;
    const pages = readLinePages(view, at + 8 + HEADERS + 2);
    if (!pages) return null;
    tabular = pages;
  } else if (code === STORM_STRUCTURE && symbologyOffset > 0) {
    if (symbologyOffset + 2 > view.byteLength || view.getInt16(symbologyOffset) !== -1) return null;
    const pages = readLinePages(view, symbologyOffset + 2);
    if (!pages) return null;
    tabular = pages;
  }

  let graphic: string[][] = [];
  // Storm structure's graphic offset doesn't point at a graphic block; its text has everything.
  if (graphicOffset > 0 && code !== STORM_STRUCTURE) {
    const pages = readGraphicPages(view, graphicOffset);
    if (!pages) return null;
    graphic = pages;
  }

  return { code, radar: { lat, lon, heightFt }, scanTime, vcp, mode, tabular, graphic };
}
