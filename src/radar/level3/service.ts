/**
 * The radar narration as the app hears it: watches the radars covering the
 * user's places, narrates each scan as it lands, and hands over the news a
 * batch at a time.
 *
 * Scans from several radars often land together: at startup, after the
 * computer wakes, or when radars on the same schedule finish at once. Each
 * is narrated the moment it lands, so a storm seen by two radars is said
 * once (`RadarNarrator`), but what's said waits BATCH_MS for the rest, then
 * goes out as one batch:
 *
 * - The radars' first-scan summaries, folded into one line.
 * - Every tornado signature and other urgent news (tiers 1 and 2), always.
 *   Routine news (tiers 3 and 4) up to SPOKEN_ROUTINE storms, the rest
 *   counted in one sentence. Most urgent first, then nearest a place.
 * - A notification for urgent news, and for routine news near a place.
 * - One sound for the whole batch: the tornado-signature cue if any storm
 *   has one, otherwise the radar's ping if anything is notified.
 *
 * What the app does with the batch (speech, notifications, the sound) is
 * up to it; nothing here touches the window.
 *
 * It also keeps the storms in each radar's newest scan for Map Navigation
 * to list (`storms`), and says when they change (`subscribeStorms`).
 */
import { haversineMiles } from "../../core/radar/TileMath";
import type { Place } from "../../core/types";
import type { RadarSite } from "../../core/radar/beam";
import type { Level3FeedOptions } from "./feed";
import type { Level3Name } from "./fetch";
import type { NarrationPlace, RadarWording, StormAnnouncement } from "./narrate";
import { RadarNarrator, type Tier } from "./narrator";
import type { StormUpdate, TrackedStorm } from "./storms";
import { RadarWatch, type FeedLike } from "./watch";

/** Scans landing within this of the first are told together. */
export const BATCH_MS = 3_000;
/** Routine news is said for this many storms a batch; the rest are counted. */
export const SPOKEN_ROUTINE = 3;

export interface RadarNotice {
  title: string;
  body: string;
  urgency: "critical" | "normal";
}

export interface RadarNews {
  /** The first scans of radars newly watched, in one line; otherwise null. */
  summary: string | null;
  /** What to say, most urgent first. */
  spoken: StormAnnouncement[];
  /** "2 more storms with news in this scan.", for routine news past the cap; otherwise null. */
  more: string | null;
  notices: RadarNotice[];
  /** One sound for the batch, or null for none. */
  cue: "radar" | "radarRotation" | null;
}

export interface RadarNarrationOptions {
  /** Each batch, as `subscribe` gives it. */
  onNews?(news: RadarNews): void;
  /** Read at each scan, so a changed setting applies from the next one. */
  settings(): { wording: RadarWording; maxTier: Tier };
  onError?(site: string, product: Level3Name, error: string): void;
  makeFeed?: (opts: Level3FeedOptions) => FeedLike;
  clock?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** What Map Navigation lists, and why it may be empty. */
export interface RadarStormsNow {
  /** "off": not watching; "waiting": no scan in yet; "unreachable": no scan in, and fetching failed. */
  state: "off" | "waiting" | "unreachable" | "ready";
  /** The storms in each radar's newest scan. */
  storms: TrackedStorm[];
  /** The radars watched, as spoken: "Paducah". */
  radars: string[];
  /** The newest scan from any radar, or null before the first. */
  newest: Date | null;
}

interface Landed {
  radarName: string;
  /** Null after the radar's first scan. */
  summary: string | null;
  empty: boolean;
  found: Array<{ a: StormAnnouncement; mi: number }>;
}

export class RadarNarrationService {
  private readonly opts: RadarNarrationOptions;
  private readonly watcher: RadarWatch;
  private narrator = new RadarNarrator();
  private places: readonly NarrationPlace[] = [];
  private readonly names = new Map<string, string>();
  private pending: Landed[] = [];
  private timer: unknown = null;
  private readonly listeners = new Set<(news: RadarNews) => void>();
  private readonly stormListeners = new Set<() => void>();
  /** Each watched radar's newest scan. */
  private readonly lastScan = new Map<string, number>();
  private failed = false;

  constructor(opts: RadarNarrationOptions) {
    this.opts = opts;
    this.watcher = new RadarWatch({
      onStorms: (site, update, scan) => this.landed(site, update, scan.scanTime),
      onError: (site, product, error) => {
        if (this.lastScan.size === 0 && !this.failed) {
          this.failed = true;
          this.changed();
        }
        this.opts.onError?.(site, product, error);
      },
      makeFeed: opts.makeFeed
    });
  }

  /** Watch the radars for these places, home first. Call again when they change. */
  watch(sites: readonly RadarSite[], places: readonly NarrationPlace[]): void {
    this.places = places;
    for (const s of sites) this.names.set(s.id.toUpperCase(), s.name);
    const before = this.watcher.watching.map((c) => c.site.id.toUpperCase());
    this.watcher.watch(sites, places.map((p) => p.coord));
    const now = new Set(this.watcher.watching.map((c) => c.site.id.toUpperCase()));
    for (const id of before) {
      if (now.has(id)) continue;
      this.narrator.forget(id);
      this.lastScan.delete(id);
    }
    this.changed();
  }

  /** The storms in each watched radar's newest scan, and why there may be none. */
  storms(): RadarStormsNow {
    const radars = this.watcher.watching.map((c) => this.names.get(c.site.id.toUpperCase()) ?? c.site.id);
    const newest = this.lastScan.size ? new Date(Math.max(...this.lastScan.values())) : null;
    if (radars.length === 0) return { state: "off", storms: [], radars, newest: null };
    if (!newest) return { state: this.failed ? "unreachable" : "waiting", storms: [], radars, newest };
    const storms = this.watcher.storms().filter((s) => {
      const t = this.lastScan.get(s.site);
      return t !== undefined && s.history[s.history.length - 1].scanTime.getTime() === t;
    });
    return { state: "ready", storms, radars, newest };
  }

  /** How a radar is spoken: "KPAH" → "Paducah". */
  radarName(site: string): string {
    return this.names.get(site.toUpperCase()) ?? site;
  }

  /** Hear when `storms()` may have changed. Returns the way to stop. */
  subscribeStorms(fn: () => void): () => void {
    this.stormListeners.add(fn);
    return () => this.stormListeners.delete(fn);
  }

  /** Start the narration afresh, as if each radar were new: its next scan is
   *  summed up. For announcements turned on while watching for the list. */
  restartNarration(): void {
    if (this.timer !== null) (this.opts.clearTimer ?? clearTimeout)(this.timer as ReturnType<typeof setTimeout>);
    this.timer = null;
    this.pending = [];
    this.narrator = new RadarNarrator();
  }

  private changed(): void {
    for (const fn of this.stormListeners) fn();
  }

  /** Hear each batch. Returns the way to stop. */
  subscribe(fn: (news: RadarNews) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Stop watching and drop anything not yet told. Watching again starts afresh. */
  stop(): void {
    this.watcher.stop();
    this.restartNarration();
    this.lastScan.clear();
    this.failed = false;
    this.changed();
  }

  private landed(site: string, update: StormUpdate, scanTime: Date): void {
    this.lastScan.set(site, scanTime.getTime());
    this.failed = false;
    this.changed();
    const { wording, maxTier } = this.opts.settings();
    const radarName = this.names.get(site) ?? site;
    const n = this.narrator.scan(site, update, {
      radarName,
      places: this.places,
      wording,
      maxTier,
      now: new Date((this.opts.clock ?? Date.now)()),
      allStorms: this.watcher.storms()
    });
    if (!n.summary && n.announcements.length === 0) return;
    this.pending.push({
      radarName,
      summary: n.summary,
      empty: update.active.length === 0,
      found: n.announcements.map((a) => ({ a, mi: nearestMi(a, this.places) }))
    });
    if (this.timer === null) this.timer = (this.opts.setTimer ?? setTimeout)(() => this.flush(), BATCH_MS);
  }

  private flush(): void {
    this.timer = null;
    const batch = this.pending.splice(0);
    if (batch.length === 0) return;
    const news = tell(batch);
    this.opts.onNews?.(news);
    for (const fn of this.listeners) fn(news);
  }
}

/** What to say for a batch, in order: tornado signatures, then what newly
 *  watched radars see, then the rest, then how many more. */
export function speechOrder(news: RadarNews): string[] {
  const first = news.spoken.filter((a) => a.tier === 1).map((a) => a.text);
  const rest = news.spoken.filter((a) => a.tier > 1).map((a) => a.text);
  return [...first, ...(news.summary ? [news.summary] : []), ...rest, ...(news.more ? [news.more] : [])];
}

/** Home first, then favorites, as the narration names them. */
export function narrationPlaces(list: readonly Place[]): NarrationPlace[] {
  const home = list.find((p) => p.isHome) ?? list[0];
  if (!home) return [];
  const favorites = list.filter((p) => p !== home && p.isFavorite);
  return [home, ...favorites].map((p) => ({ name: p.name, coord: p.coord, timeZone: p.timeZone, isHome: p === home }));
}

function nearestMi(a: StormAnnouncement, places: readonly NarrationPlace[]): number {
  const at = a.storm.history[a.storm.history.length - 1].cell.position.coord;
  return Math.min(Infinity, ...places.map((p) => haversineMiles(p.coord, at)));
}

const or = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);

/** One batch of landed scans as what to say, show and sound. */
function tell(batch: readonly Landed[]): RadarNews {
  const withStorms = batch.filter((l) => l.summary && !l.empty).map((l) => l.summary!);
  const quiet = batch.filter((l) => l.summary && l.empty).map((l) => l.radarName);
  if (quiet.length) withStorms.push(`No storms on ${or(quiet)} radar.`);
  const summary = withStorms.length ? withStorms.join(" ") : null;

  const found = batch.flatMap((l) => l.found).sort((x, y) => x.a.tier - y.a.tier || x.mi - y.mi);
  const urgent = found.filter((f) => f.a.tier <= 2).map((f) => f.a);
  const routine = found.filter((f) => f.a.tier > 2).map((f) => f.a);
  const spoken = [...urgent, ...routine.slice(0, SPOKEN_ROUTINE)];
  const left = routine.length - SPOKEN_ROUTINE;
  const more = left > 0 ? `${left} more ${left === 1 ? "storm" : "storms"} with news in this scan.` : null;

  const notices = spoken
    .filter((a) => a.tier <= 2 || a.near)
    .map((a): RadarNotice => ({ title: a.title, body: a.body, urgency: a.tier === 1 ? "critical" : "normal" }));
  const cue = spoken.some((a) => a.tier === 1) ? "radarRotation" : notices.length ? "radar" : null;
  return { summary, spoken, more, notices, cue };
}
