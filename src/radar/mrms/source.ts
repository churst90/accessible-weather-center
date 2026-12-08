/**
 * The MRMS mosaic's fields, from NOAA's public bucket on AWS: hail size and
 * the hour's rotation tracks, made every 2 minutes from every radar at once.
 *
 * Each file is named `MRMS_MESH_00.50_20211211-032436.grib2.gz`, the field
 * and its time in UTC, under `CONUS/<field>/<day>/`, so listing a prefix one
 * hour long gives that hour's files. The bucket sends
 * `Access-Control-Allow-Origin: *`, so the web build fetches it directly,
 * as the app does. It holds October 2020 onward, so replays read it too.
 *
 * A whole file is fetched (a rotation track is about a megabyte in a big
 * outbreak), kept, and read for the window asked for; a wider window later
 * is read again from what's kept rather than fetched again.
 *
 * Nothing polls. The newest file is looked for again when it was last
 * looked for over `REFRESH_MS` ago; a failure isn't tried again for
 * `RETRY_MS`.
 */
import { parseKeys, type ArchiveIO, type ArchivedFile } from "../level3/archive";
import { readGrib2, windowOf, type Grib2Field, type LatLonBox } from "./grib2";

export const MRMS_BASE = "https://noaa-mrms-pds.s3.amazonaws.com";

/** The fields read, by what they are. */
export const MRMS_PRODUCTS = {
  /** Maximum expected hail size now, millimetres. */
  hail: "MESH_00.50",
  /** The largest of the last hour's, millimetres: the hail swath. */
  hailHour: "MESH_Max_60min_00.50",
  /** The strongest rotation of the last hour near the ground (0 to 2 km), thousandths of a second⁻¹. */
  rotationLow: "RotationTrack60min_00.50",
  /** The same 3 to 6 km up. */
  rotationMid: "RotationTrackML60min_00.50"
} as const;

export type MrmsKind = keyof typeof MRMS_PRODUCTS;

/** The newest file is looked for no sooner than this; the mosaic is made every 2 minutes. */
export const REFRESH_MS = 2 * 60_000;
export const RETRY_MS = 60_000;
/** A file older than this isn't the field now, or at a replay's time. */
export const STALE_MS = 15 * 60_000;
/** Files kept, across fields. */
const KEEP = 6;
const MAX_BYTES = 30_000_000;
const HOUR_MS = 3_600_000;

export type MrmsState =
  | { state: "ready"; field: Grib2Field }
  | { state: "loading" }
  /** No file within `STALE_MS`: the mosaic is behind, or the time is before the archive. */
  | { state: "none" }
  | { state: "failed"; error: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** The time in a file's name, or NaN. */
export function mrmsKeyTime(key: string): number {
  const m = /_(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.grib2(?:\.gz)?$/.exec(key);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

function hourPrefix(kind: MrmsKind, t: number): string {
  const d = new Date(t);
  const day = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  const p = MRMS_PRODUCTS[kind];
  return `CONUS/${p}/${day}/MRMS_${p}_${day}-${pad(d.getUTCHours())}`;
}

const defaultIO: ArchiveIO = {
  async text(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the mosaic answered ${res.status}`);
    return res.text();
  },
  async bytes(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the mosaic answered ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("the mosaic's file is too large");
    return buf;
  }
};

/** A field's files between two times, oldest first. */
export async function listMrms(kind: MrmsKind, from: number, to: number, io: ArchiveIO = defaultIO): Promise<ArchivedFile[]> {
  const out: ArchivedFile[] = [];
  for (let h = Math.floor(from / HOUR_MS) * HOUR_MS; h <= to; h += HOUR_MS) {
    let token: string | null = null;
    do {
      const q = `list-type=2&prefix=${encodeURIComponent(hourPrefix(kind, h))}` + (token ? `&continuation-token=${encodeURIComponent(token)}` : "");
      const page = parseKeys(await io.text(`${MRMS_BASE}/?${q}`));
      for (const key of page.keys) {
        const time = mrmsKeyTime(key);
        if (time >= from && time <= to) out.push({ key, time });
      }
      token = page.next;
    } while (token);
  }
  return out.sort((a, b) => a.time - b.time);
}

/** True when `field` was read for a window holding all of `box`. */
export function covers(field: Grib2Field, box: LatLonBox): boolean {
  const w = windowOf(field.grid, box);
  if (!w) return true;
  return w.row0 >= field.row0 && w.col0 >= field.col0 &&
    w.row0 + w.rows <= field.row0 + field.rows && w.col0 + w.cols <= field.col0 + field.cols;
}

interface Held {
  file: ArchivedFile;
  raw: Uint8Array;
  field: Grib2Field | null;
  reading: Promise<Grib2Field | null> | null;
}

interface Newest {
  file: ArchivedFile | null;
  checkedAt: number;
  failedAt: number | null;
  error: string;
  loading: Promise<void> | null;
}

export interface MrmsFieldsOptions {
  io?: ArchiveIO;
  now?: () => number;
}

export class MrmsFields {
  private readonly io: ArchiveIO;
  private readonly now: () => number;
  private readonly held = new Map<string, Held>();
  private readonly fetching = new Map<string, Promise<Held>>();
  private readonly newest = new Map<MrmsKind, Newest>();
  /** Past hours' listings don't change; kept for replays. */
  private readonly hours = new Map<string, ArchivedFile[]>();

  constructor(opts: MrmsFieldsOptions = {}) {
    this.io = opts.io ?? defaultIO;
    this.now = opts.now ?? Date.now;
  }

  /** The newest field, brought up to date if due, read for `box`. */
  async load(kind: MrmsKind, box: LatLonBox): Promise<MrmsState> {
    await this.refreshNewest(kind);
    const n = this.newest.get(kind)!;
    if (!n.file) return n.failedAt != null ? { state: "failed", error: n.error } : { state: "none" };
    if (this.now() - n.file.time > STALE_MS) return { state: "none" };
    return this.read(n.file, box);
  }

  /** The field at or before `time`, within `STALE_MS`, read for `box`: for replays. */
  async loadAt(kind: MrmsKind, box: LatLonBox, time: number): Promise<MrmsState> {
    let files: ArchivedFile[];
    try {
      files = [...(await this.hour(kind, time - HOUR_MS)), ...(await this.hour(kind, time))];
    } catch (err) {
      return { state: "failed", error: err instanceof Error ? err.message : String(err) };
    }
    const file = files.filter((f) => f.time <= time && time - f.time <= STALE_MS).at(-1);
    return file ? this.read(file, box) : { state: "none" };
  }

  private async hour(kind: MrmsKind, t: number): Promise<ArchivedFile[]> {
    const start = Math.floor(t / HOUR_MS) * HOUR_MS;
    const k = `${kind} ${start}`;
    const done = this.hours.get(k);
    if (done) return done;
    const files = await listMrms(kind, start, start + HOUR_MS - 1, this.io);
    // Only an hour that's over is complete.
    if (start + HOUR_MS + STALE_MS < this.now()) this.hours.set(k, files);
    return files;
  }

  private refreshNewest(kind: MrmsKind): Promise<void> {
    let n = this.newest.get(kind);
    if (!n) {
      n = { file: null, checkedAt: 0, failedAt: null, error: "", loading: null };
      this.newest.set(kind, n);
    }
    if (n.loading) return n.loading;
    const now = this.now();
    if (n.failedAt != null && now - n.failedAt < RETRY_MS) return Promise.resolve();
    if (n.checkedAt > 0 && n.failedAt == null && now - n.checkedAt < REFRESH_MS) return Promise.resolve();
    const entry = n;
    entry.loading = (async () => {
      try {
        const files = await listMrms(kind, now - STALE_MS, now, this.io);
        entry.file = files.at(-1) ?? null;
        entry.failedAt = null;
      } catch (err) {
        entry.failedAt = this.now();
        entry.error = err instanceof Error ? err.message : String(err);
      }
      entry.checkedAt = this.now();
    })().finally(() => {
      entry.loading = null;
    });
    return entry.loading;
  }

  private async read(file: ArchivedFile, box: LatLonBox): Promise<MrmsState> {
    let held: Held;
    try {
      held = await this.fetch(file);
    } catch (err) {
      return { state: "failed", error: err instanceof Error ? err.message : String(err) };
    }
    if (held.field && covers(held.field, box)) return { state: "ready", field: held.field };
    // Reads overlapping for the same file share one, then widen if it fell short.
    if (!held.reading) {
      const wider = held.field ? union(boxOf(held.field), box) : box;
      held.reading = readGrib2(held.raw, wider, true).finally(() => {
        held.reading = null;
      });
    }
    const field = await held.reading;
    if (!field) return { state: "failed", error: "the mosaic's file couldn't be read" };
    held.field = field;
    return covers(field, box) ? { state: "ready", field } : this.read(file, box);
  }

  private fetch(file: ArchivedFile): Promise<Held> {
    const have = this.held.get(file.key);
    if (have) {
      // Most recently used last, so the oldest is the first one out.
      this.held.delete(file.key);
      this.held.set(file.key, have);
      return Promise.resolve(have);
    }
    let p = this.fetching.get(file.key);
    if (!p) {
      p = this.io.bytes(`${MRMS_BASE}/${file.key}`).then((raw) => {
        const h: Held = { file, raw, field: null, reading: null };
        this.held.set(file.key, h);
        for (const old of this.held.keys()) {
          if (this.held.size <= KEEP) break;
          this.held.delete(old);
        }
        return h;
      }).finally(() => this.fetching.delete(file.key));
      this.fetching.set(file.key, p);
    }
    return p;
  }
}

/** The latitudes and longitudes a field's window covers. */
export function boxOf(f: Grib2Field): LatLonBox {
  const { grid } = f;
  const latOf = (row: number) => (grid.northFirst ? grid.lat1 - row * grid.dj : grid.lat1 + row * grid.dj);
  const [a, b] = [latOf(f.row0), latOf(f.row0 + f.rows - 1)];
  return {
    north: Math.max(a, b),
    south: Math.min(a, b),
    west: grid.lon1 + f.col0 * grid.di,
    east: grid.lon1 + (f.col0 + f.cols - 1) * grid.di
  };
}

export function union(a: LatLonBox, b: LatLonBox): LatLonBox {
  return { north: Math.max(a.north, b.north), south: Math.min(a.south, b.south), west: Math.min(a.west, b.west), east: Math.max(a.east, b.east) };
}

/** A box `mi` miles each way around a point. */
export function boxAround(lat: number, lon: number, mi: number): LatLonBox {
  const dLat = mi / 69;
  const dLon = mi / (69 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return { north: lat + dLat, south: lat - dLat, west: lon - dLon, east: lon + dLon };
}
