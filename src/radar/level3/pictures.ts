/**
 * The radar's pictures, fetched as they're asked for: the newest
 * reflectivity, velocity or correlation scan from one radar, kept so the
 * next question about the same radar is answered at once.
 *
 * Nothing polls. A scan is asked for again when it was last checked over a
 * minute ago, with the Last-Modified we have, so between scans (4 to 10
 * minutes) the answer is a bodiless 304. A failure isn't tried again for a
 * minute, so a radar that's down isn't asked on every arrow press.
 *
 * Storm-relative velocity is the velocity less the storms' motion, which is
 * the mean of the motions in the same radar's storm tracking product (NST).
 * With no moving storm in it, there is nothing to take off, and the
 * velocity is handed back as it is, with no motion.
 */
import { fetchLevel3, type Level3FetchResult, type Level3Name } from "./fetch";
import { readLevel3 } from "./product";
import { stormCells } from "./detections";
import { readRadial, stormRelative, type RadialField } from "./radial";

export type PictureKind = "reflectivity" | "velocity" | "srv" | "cc";

export const PRODUCT: Record<PictureKind, Level3Name> = { reflectivity: "N0Q", velocity: "N0U", srv: "N0U", cc: "N0C" };

/** A scan is asked for again no sooner than this. */
export const REFRESH_MS = 60_000;
/** A product that couldn't be fetched isn't tried again for this long. */
export const RETRY_MS = 60_000;
/** Scans kept, across radars and products; each is up to half a megabyte. */
const KEEP = 12;

export interface StormMotion {
  /** The direction the storms move toward, degrees clockwise from north. */
  towardDeg: number;
  kt: number;
}

export type PictureState =
  | {
      state: "ready";
      field: RadialField;
      /** Storm-relative only: the motion taken off; "none" with no storm
       *  moving, "unknown" when the storm tracking couldn't be had. Then
       *  the field is the velocity as measured. */
      motion?: StormMotion | "none" | "unknown";
    }
  | { state: "loading" }
  | { state: "failed"; error: string };

interface Entry {
  field: RadialField | null;
  /** NST only: the storms' mean motion, once read. */
  motion: StormMotion | null;
  motionRead: boolean;
  /** Storm-relative, made once per scan and motion. */
  srv: { from: RadialField; motion: StormMotion; field: RadialField } | null;
  since: string | null;
  checkedAt: number;
  failedAt: number | null;
  error: string;
  loading: Promise<void> | null;
}

/** The mean of the storms' motions, as vectors; null with none moving. */
export function meanMotion(motions: readonly StormMotion[]): StormMotion | null {
  if (motions.length === 0) return null;
  let east = 0;
  let north = 0;
  for (const m of motions) {
    east += m.kt * Math.sin((m.towardDeg * Math.PI) / 180);
    north += m.kt * Math.cos((m.towardDeg * Math.PI) / 180);
  }
  const kt = Math.hypot(east, north) / motions.length;
  if (kt < 1) return null;
  return { towardDeg: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, kt };
}

export interface RadarPicturesOptions {
  fetch?: (site: string, product: Level3Name, since: string | null) => Promise<Level3FetchResult>;
  now?: () => number;
}

export class RadarPictures {
  private readonly entries = new Map<string, Entry>();
  private readonly fetcher: NonNullable<RadarPicturesOptions["fetch"]>;
  private readonly now: () => number;

  constructor(opts: RadarPicturesOptions = {}) {
    this.fetcher = opts.fetch ?? ((site, product, since) => fetchLevel3(site, product, since));
    this.now = opts.now ?? Date.now;
  }

  /** What's held now for a radar's picture, without asking for anything. */
  peek(site: string, kind: PictureKind): PictureState {
    const v = this.entries.get(key(site, PRODUCT[kind]));
    if (!v?.field) return v && v.failedAt != null && !v.loading ? { state: "failed", error: v.error } : { state: "loading" };
    if (kind !== "srv") return { state: "ready", field: v.field };
    const nst = this.entries.get(key(site, "NST"));
    // Storm-relative waits for the storms' motion, unless that failed.
    if (!nst || (nst.loading && !nst.motionRead && nst.failedAt == null)) return { state: "loading" };
    if (!nst.motionRead) return { state: "ready", field: v.field, motion: "unknown" };
    const motion = nst.motion;
    if (!motion) return { state: "ready", field: v.field, motion: "none" };
    if (v.srv?.from !== v.field || v.srv.motion !== motion) v.srv = { from: v.field, motion, field: stormRelative(v.field, motion) };
    return { state: "ready", field: v.srv.field, motion };
  }

  /** Brings the picture up to date if it's due, then says what's held. */
  async load(site: string, kind: PictureKind): Promise<PictureState> {
    const jobs = [this.refresh(site, PRODUCT[kind])];
    if (kind === "srv") jobs.push(this.refresh(site, "NST"));
    await Promise.all(jobs);
    return this.peek(site, kind);
  }

  private refresh(site: string, product: Level3Name): Promise<void> {
    const k = key(site, product);
    let v = this.entries.get(k);
    if (v) {
      // Most recently used last, so the oldest is the first one out.
      this.entries.delete(k);
      this.entries.set(k, v);
    } else {
      v = { field: null, motion: null, motionRead: false, srv: null, since: null, checkedAt: 0, failedAt: null, error: "", loading: null };
      this.entries.set(k, v);
      for (const old of this.entries.keys()) {
        if (this.entries.size <= KEEP) break;
        if (!this.entries.get(old)!.loading) this.entries.delete(old);
      }
    }
    if (v.loading) return v.loading;
    const now = this.now();
    if (v.failedAt != null && now - v.failedAt < RETRY_MS) return Promise.resolve();
    if (v.checkedAt > 0 && v.failedAt == null && now - v.checkedAt < REFRESH_MS) return Promise.resolve();
    const entry = v;
    entry.loading = (async () => {
      let res: Level3FetchResult;
      try {
        res = await this.fetcher(site, product, entry.since);
      } catch (err) {
        entry.checkedAt = this.now();
        return this.fail(entry, err instanceof Error ? err.message : String(err));
      }
      entry.checkedAt = this.now();
      if (!res.ok) return this.fail(entry, res.error);
      if (!res.changed) {
        entry.failedAt = null;
        return;
      }
      // A reader that throws on a damaged file is a failure said once, not a wait forever.
      try {
        if (product === "NST") {
          const p = res.cells ? null : readLevel3(res.bytes);
          if (!res.cells && !p) return this.fail(entry, "the storm tracking couldn't be read");
          const cells = res.cells ?? stormCells(p!);
          entry.motion = meanMotion(cells.flatMap((c) => (c.motion ? [{ towardDeg: c.motion.towardDeg, kt: c.motion.speedKt }] : [])));
          entry.motionRead = true;
        } else {
          const field = res.field ?? readRadial(res.bytes);
          if (!field) return this.fail(entry, "the scan couldn't be read");
          entry.field = field;
        }
      } catch {
        return this.fail(entry, "the scan couldn't be read");
      }
      entry.since = res.lastModified;
      entry.failedAt = null;
    })().finally(() => {
      entry.loading = null;
    });
    return entry.loading;
  }

  private fail(entry: Entry, error: string): void {
    entry.failedAt = this.now();
    entry.error = error;
  }
}

const key = (site: string, product: Level3Name) => `${site.toUpperCase()} ${product}`;
