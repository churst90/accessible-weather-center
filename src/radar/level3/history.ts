/**
 * A radar's past scans of one picture, for stepping back through time and
 * looping the map.
 *
 * The gateway keeps a ring of each product's past files beside sn.last,
 * sn.0000 to sn.0250, reused in turn, about a day of scans. Its directory
 * listing dates each to the minute in UTC. The newest `PAST_SCANS` from the
 * last `PAST_SPAN_MS` are fetched; a file name is reused as the ring turns,
 * so a held scan is known by its name and listed time together.
 *
 * Each scan is read for its own time; the listing only chooses which.
 */
import { fetchLevel3, type Level3FetchResult, type Level3File, type Level3Name } from "./fetch";
import { readRadial, type RadialField } from "./radial";

/** Scans held per radar and picture: about an hour in storm mode. */
export const PAST_SCANS = 12;
/** None older than this before the newest, as in clear air a scan is every 10 minutes. */
export const PAST_SPAN_MS = 2 * 3_600_000;
/** The listing is asked for again no sooner than this. */
export const LIST_REFRESH_MS = 60_000;
/** A listing that couldn't be had isn't asked for again for this long. */
const RETRY_MS = 60_000;
/** Radar pictures whose past is held at once. */
const KEEP_SERIES = 3;
/** Fetched at once, so a dozen files don't all go out together. */
const AT_ONCE = 4;

export interface ListedScan {
  /** "sn.0037" */
  file: `sn.${string}`;
  /** As listed: to the minute, UTC. */
  time: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The past scans in the gateway's directory listing, newest first: each
 * `sn.NNNN` with its time ("08-Dec-2026 02:50"). sn.last is a copy of the
 * newest, so it's left out.
 */
export function parseListing(text: string): ListedScan[] {
  const out: ListedScan[] = [];
  const re = /(sn\.\d{4})\b[^\n]*?(\d{2})-([A-Z][a-z]{2})-(\d{4}) (\d{2}):(\d{2})/g;
  const seen = new Set<string>();
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const month = MONTHS.indexOf(m[3]);
    if (month < 0 || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ file: m[1] as ListedScan["file"], time: Date.UTC(+m[4], month, +m[2], +m[5], +m[6]) });
  }
  return out.sort((a, b) => b.time - a.time);
}

/** The ones to hold: the newest `PAST_SCANS` within `PAST_SPAN_MS` of the newest. */
export function chooseScans(listed: readonly ListedScan[]): ListedScan[] {
  if (listed.length === 0) return [];
  const newest = listed[0].time;
  return listed.filter((s) => newest - s.time <= PAST_SPAN_MS).slice(0, PAST_SCANS);
}

export type HistoryState =
  | {
      state: "ready";
      /** Oldest first, each its own scan; the last is the newest held. */
      frames: readonly RadialField[];
    }
  | { state: "loading" }
  | { state: "failed"; error: string };

interface Series {
  listed: ListedScan[];
  listedAt: number;
  failedAt: number | null;
  error: string;
  /** By `${file} ${time}`. */
  fields: Map<string, RadialField>;
  frames: readonly RadialField[] | null;
  loading: Promise<void> | null;
}

export interface RadarHistoryOptions {
  fetch?: (site: string, product: Level3Name, file: Level3File) => Promise<Level3FetchResult>;
  /** The scans to choose from, newest first, in place of the gateway's listing: a replay's. */
  list?: (site: string, product: Level3Name) => Promise<ListedScan[] | null>;
  now?: () => number;
}

export class RadarHistory {
  private readonly series = new Map<string, Series>();
  private readonly fetcher: NonNullable<RadarHistoryOptions["fetch"]>;
  private readonly lister: NonNullable<RadarHistoryOptions["list"]>;
  private readonly now: () => number;

  constructor(opts: RadarHistoryOptions = {}) {
    this.fetcher = opts.fetch ?? ((site, product, file) => fetchLevel3(site, product, null, undefined, file));
    this.lister = opts.list ?? ((site, product) => this.gatewayListing(site, product));
    this.now = opts.now ?? Date.now;
  }

  /** What's held, without asking for anything. */
  peek(site: string, product: Level3Name): HistoryState {
    const s = this.series.get(key(site, product));
    if (s?.frames && s.frames.length > 0) return { state: "ready", frames: s.frames };
    if (s && s.failedAt != null && !s.loading) return { state: "failed", error: s.error };
    return { state: "loading" };
  }

  /** Brings the past scans up to date if the listing is due, then says what's held. */
  async load(site: string, product: Level3Name): Promise<HistoryState> {
    await this.refresh(site, product);
    return this.peek(site, product);
  }

  private refresh(site: string, product: Level3Name): Promise<void> {
    const k = key(site, product);
    let s = this.series.get(k);
    if (s) {
      this.series.delete(k);
      this.series.set(k, s);
    } else {
      s = { listed: [], listedAt: 0, failedAt: null, error: "", fields: new Map(), frames: null, loading: null };
      this.series.set(k, s);
      for (const old of this.series.keys()) {
        if (this.series.size <= KEEP_SERIES) break;
        if (!this.series.get(old)!.loading) this.series.delete(old);
      }
    }
    if (s.loading) return s.loading;
    const now = this.now();
    if (s.failedAt != null && now - s.failedAt < RETRY_MS) return Promise.resolve();
    if (s.listedAt > 0 && s.failedAt == null && now - s.listedAt < LIST_REFRESH_MS) return Promise.resolve();
    const series = s;
    series.loading = this.update(site, product, series).finally(() => {
      series.loading = null;
    });
    return series.loading;
  }

  private async gatewayListing(site: string, product: Level3Name): Promise<ListedScan[] | null> {
    const res = await this.fetcher(site, product, "");
    if (!res.ok) throw new Error(res.error);
    return res.changed ? parseListing(new TextDecoder().decode(res.bytes)) : null;
  }

  private async update(site: string, product: Level3Name, s: Series): Promise<void> {
    let listed: ListedScan[] | null;
    let error = "no listing";
    try {
      listed = await this.lister(site, product);
    } catch (err) {
      listed = null;
      error = err instanceof Error ? err.message : String(err);
    }
    s.listedAt = this.now();
    if (!listed) {
      s.failedAt = this.now();
      s.error = error;
      return;
    }
    const chosen = chooseScans(listed);
    const wanted = chosen.filter((c) => !s.fields.has(`${c.file} ${c.time}`));
    for (let i = 0; i < wanted.length; i += AT_ONCE) {
      await Promise.all(
        wanted.slice(i, i + AT_ONCE).map(async (c) => {
          try {
            const r = await this.fetcher(site, product, c.file);
            const field = r.ok && r.changed ? (r.field ?? readRadial(r.bytes)) : null;
            if (field) s.fields.set(`${c.file} ${c.time}`, field);
          } catch {
            // A scan that can't be had or read is left out; the rest still step.
          }
        })
      );
    }
    const keep = new Set(chosen.map((c) => `${c.file} ${c.time}`));
    for (const k of s.fields.keys()) if (!keep.has(k)) s.fields.delete(k);
    // By the scans' own times, and each once, as a file can be copied.
    const byTime = new Map<number, RadialField>();
    for (const f of s.fields.values()) byTime.set(f.scanTime.getTime(), f);
    const frames = [...byTime.values()].sort((a, b) => a.scanTime.getTime() - b.scanTime.getTime());
    // The same frames stay the same array, so nothing redraws for a listing that didn't change.
    const same = s.frames && s.frames.length === frames.length && s.frames.every((f, i) => f === frames[i]);
    if (!same) s.frames = frames;
    if (frames.length === 0) {
      s.failedAt = this.now();
      s.error = "no past scans could be read";
    } else s.failedAt = null;
  }
}

const key = (site: string, product: Level3Name) => `${site.toUpperCase()} ${product}`;
