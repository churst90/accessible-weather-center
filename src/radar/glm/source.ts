/**
 * The GOES satellites' lightning files, from NOAA's public buckets on AWS.
 *
 * Each satellite has its own bucket, `noaa-goes19` and so on, and in it a
 * file every 20 seconds, named for the 20 seconds it covers:
 * `GLM-L2-LCFA/2026/342/10/OR_GLM-L2-LCFA_G19_s20263421000000_e…_c….nc`,
 * the year, the day of the year and the hour in UTC, then the start to the
 * tenth of a second. Listing a prefix one hour long gives that hour's files,
 * 180 of them. The buckets send `Access-Control-Allow-Origin: *`.
 *
 * Which satellite: the eastern one for most of the country, the western one
 * west of `WEST_OF`, each as it was then, so replays read the one that was
 * up. The archive starts with GOES-16's in February 2018.
 *
 * Only the flashes near the places asked about are kept from each file.
 */
import { parseKeys, type ArchiveIO } from "../level3/archive";
import type { LatLonBox } from "../mrms/grib2";
import { readGlm, type Flash } from "./glmFile";

/** Each file covers this long. */
export const GLM_FILE_MS = 20_000;
/** West of this longitude the western satellite looks down more nearly straight. */
export const WEST_OF = -105;
const MAX_BYTES = 3_000_000;
const HOUR_MS = 3_600_000;

/** When each satellite's lightning began to be kept for where it looks; the newest first. */
const EAST: ReadonlyArray<{ from: number; bucket: string }> = [
  { from: Date.UTC(2025, 3, 7, 15), bucket: "noaa-goes19" },
  { from: Date.UTC(2018, 1, 13), bucket: "noaa-goes16" }
];
const WEST: ReadonlyArray<{ from: number; bucket: string }> = [
  { from: Date.UTC(2023, 0, 4, 18), bucket: "noaa-goes18" },
  { from: Date.UTC(2019, 1, 12), bucket: "noaa-goes17" }
];

/** The bucket with the lightning over `lon` at `t`, or null before there was any. */
export function glmBucket(lon: number, t: number): string | null {
  const pick = (list: typeof EAST) => list.find((s) => t >= s.from)?.bucket ?? null;
  return (lon < WEST_OF ? pick(WEST) : null) ?? pick(EAST);
}

export const bucketUrl = (bucket: string) => `https://${bucket}.s3.amazonaws.com`;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** The start time in a file's name, or NaN. */
export function glmKeyTime(key: string): number {
  const m = /_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_/.exec(key);
  return m ? Date.UTC(+m[1], 0, +m[2], +m[3], +m[4], +m[5], +m[6] * 100) : NaN;
}

function hourPrefix(t: number): string {
  const d = new Date(t);
  const day = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return `GLM-L2-LCFA/${d.getUTCFullYear()}/${pad(day, 3)}/${pad(d.getUTCHours())}/`;
}

const defaultIO: ArchiveIO = {
  async text(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the satellite's bucket answered ${res.status}`);
    return res.text();
  },
  async bytes(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the satellite's bucket answered ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("the lightning file is too large");
    return buf;
  }
};

export interface GlmRead {
  /** Good flashes within the boxes, oldest first. */
  flashes: Flash[];
  /** The time from which the files read run on without a gap, through `through`; null when none were. */
  from: number | null;
  /** The end of the newest file read. */
  through: number | null;
  /** True when a file was missing between two read. */
  gap: boolean;
}

interface Listing {
  keys: string[];
  /** Set once the hour is over and listed after it: nothing more will come. */
  done: boolean;
}

/** Hours of listing kept per bucket. */
const KEEP_HOURS = 4;
/** Files' flashes kept: two hours of one satellite's. */
const KEEP_FILES = 360;

const inBox = (x: Flash, b: LatLonBox) => x.lat <= b.north && x.lat >= b.south && x.lon >= b.west && x.lon <= b.east;

export class GlmSource {
  private readonly io: ArchiveIO;
  private readonly listings = new Map<string, Listing>();
  /** Each file's flashes within the boxes it was read for, so a replay going back reads none again. */
  private readonly files = new Map<string, { start: number; end: number; flashes: Flash[] } | null>();

  constructor(io: ArchiveIO = defaultIO) {
    this.io = io;
  }

  /** The files starting from `from` up to `to`, oldest first. */
  async list(bucket: string, from: number, to: number): Promise<Array<{ key: string; time: number }>> {
    const out: Array<{ key: string; time: number }> = [];
    for (let h = Math.floor(from / HOUR_MS) * HOUR_MS; h <= to; h += HOUR_MS) {
      const keys = await this.hour(bucket, h, to);
      for (const key of keys) {
        const time = glmKeyTime(key);
        if (time >= from && time <= to) out.push({ key, time });
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  /** An hour's keys, listing only what's after those already had. */
  private async hour(bucket: string, h: number, now: number): Promise<string[]> {
    const id = `${bucket}/${h}`;
    let held = this.listings.get(id);
    if (held?.done) return held.keys;
    if (!held) {
      held = { keys: [], done: false };
      this.listings.set(id, held);
      for (const k of this.listings.keys()) if (this.listings.size > KEEP_HOURS * 2 && k !== id) this.listings.delete(k);
    }
    const prefix = hourPrefix(h);
    const done = now >= h + HOUR_MS + 2 * 60_000;
    let token: string | null = null;
    do {
      const after = held.keys[held.keys.length - 1];
      const q = `list-type=2&prefix=${encodeURIComponent(prefix)}` +
        (token ? `&continuation-token=${encodeURIComponent(token)}` : after ? `&start-after=${encodeURIComponent(after)}` : "");
      const page = parseKeys(await this.io.text(`${bucketUrl(bucket)}/?${q}`));
      held.keys.push(...page.keys.filter((k) => k.endsWith(".nc")));
      token = page.next;
    } while (token);
    held.keys.sort();
    held.done = done;
    return held.keys;
  }

  /** The good flashes within `boxes` in the files starting from `from` up to `to`. */
  async read(bucket: string, from: number, to: number, boxes: readonly LatLonBox[]): Promise<GlmRead> {
    const files = await this.list(bucket, from, to);
    const flashes: Flash[] = [];
    let start: number | null = null;
    let through: number | null = null;
    let gap = false;
    const sig = boxes.map((b) => [b.north, b.south, b.west, b.east].map((n) => n.toFixed(3)).join(",")).join(";");
    for (const f of files) {
      const id = `${bucket}/${f.key}|${sig}`;
      let g = this.files.get(id);
      if (g === undefined) {
        const read = readGlm(await this.io.bytes(`${bucketUrl(bucket)}/${f.key}`));
        g = read && { start: read.start, end: read.end, flashes: read.flashes.filter((x) => boxes.some((b) => inBox(x, b))) };
        this.files.set(id, g);
        if (this.files.size > KEEP_FILES) this.files.delete(this.files.keys().next().value!);
      }
      if (!g) continue;
      if (through !== null && g.start > through + GLM_FILE_MS / 2) {
        gap = true;
        start = g.start;
      }
      start ??= g.start;
      through = Math.max(through ?? g.end, g.end);
      flashes.push(...g.flashes);
    }
    return { flashes: flashes.sort((a, b) => a.time - b.time), from: start, through, gap };
  }
}
