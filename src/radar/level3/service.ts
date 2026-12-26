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
 * - One sound for the whole batch, the most pressing, and the recorded line
 *   that says what it's for (`radarCue`).
 *
 * What the app does with the batch (speech, notifications, the sound) is
 * up to it; nothing here touches the window.
 *
 * It also keeps the storms in each radar's newest scan for Map Navigation
 * to list (`storms`), and says when they change (`subscribeStorms`).
 *
 * And it says when a radar stops sending: when a scan lands, which shows
 * the radars can be reached, any watched radar whose newest scan is older
 * than QUIET_MS is told once as quiet, with which radar sees home (or the
 * favorite) instead and how high its beam is there; its next fresh scan is
 * told as back. That's what the radar itself shows. The Weather Service's
 * notices about the watched radars (RadarMessageWatcher) are looked for
 * then too, and told as the office's words. Both go out with the batch.
 *
 * Given `mosaic`, it also reads NOAA's multi-radar mosaic around the places
 * every MOSAIC_MS, and what's new there (hail near a place, rotation that
 * passed near one) goes out with the next batch, after tornado signatures.
 *
 * Given `lightning`, and while the settings ask for it, the GOES satellite's
 * lightning near the places is read every LIGHTNING_MS and told the same
 * way, but only while a storm the radars track is within LIGHTNING_STORM_MI
 * of a place, or lightning told at one hasn't yet ended: its files are
 * large. It isn't held to "How much to tell", having its own switch;
 * a lightning jump in one of the storms is, being storm news.
 *
 * Given `probSevere`, and while the settings ask for it, NOAA's storm model
 * is read every PROBSEVERE_MS while a storm is within LIGHTNING_STORM_MI of
 * a place, and its chances told as storm news, held to "How much to tell".
 */
import { radarsForPlaces } from "./sites";
import { haversineMiles } from "../../core/radar/TileMath";
import { beamHeightFt, roundBeamFt } from "../../core/radar/beam";
import { messageAnnouncement, messageToast, type RadarMessage } from "../outages/radarMessages";
import type { Place } from "../../core/types";
import type { StormAt } from "../../core/alerts/stormTown";
import type { RadarSite } from "../../core/radar/beam";
import type { Level3FeedOptions } from "./feed";
import type { Level3Name } from "./fetch";
import { rankWords, type NarrationPlace, type RadarWording, type StormAnnouncement } from "./narrate";
import { vrotWords } from "./couplets";
import { RadarNarrator, type Tier } from "./narrator";
import type { StormUpdate, TrackedStorm } from "./storms";
import { RadarWatch, type FeedLike } from "./watch";
import type { MosaicCheck } from "../mrms/mosaicWatch";
import { isLightning, isProbSevere, type PlaceAnnouncement } from "../mrms/placeNews";
import type { LightningCheck } from "../glm/lightningWatch";
import { STORMS_WITHIN_MI } from "../glm/stormLightning";
import type { ProbSevereCheck } from "../probsevere/chances";
import type { CueLevel } from "../../audio/alertCues";
import { whereLine, type VoiceLine } from "../../audio/voiceLines";
import { shortName } from "../../core/places/placeName";

/** Scans landing within this of the first are told together. */
export const BATCH_MS = 3_000;
/** Routine news is said for this many storms a batch; the rest are counted. */
export const SPOKEN_ROUTINE = 3;
/** A radar whose newest scan is older than this is told as quiet. A scan
 *  takes 4 to 6 minutes in storms and about 10 in clear air. */
export const QUIET_MS = 25 * 60_000;
/** A radar can only be told quiet while another's newest scan is this fresh,
 *  which shows it's the radar, not the connection. */
const FRESH_MS = 15 * 60_000;
/** The mosaic is read around the places this often; it's made every 2 minutes. */
export const MOSAIC_MS = 2 * 60_000;
/** The satellite's lightning is read this often; it sends a file every 20 seconds. */
export const LIGHTNING_MS = 60_000;
/** Lightning is read only while a tracked storm is this near a place. */
export const LIGHTNING_STORM_MI = STORMS_WITHIN_MI;
/** NOAA's storm model is read this often while a storm is near a place: about as often as it's made. */
export const PROBSEVERE_MS = 2 * 60_000;

export interface RadarNotice {
  title: string;
  body: string;
  urgency: "critical" | "normal";
  /** Where the storm is, for the town its notification names (stormTown.ts). */
  at?: StormAt;
}

export interface RadarNews {
  /** The first scans of radars newly watched, in one line; otherwise null. */
  summary: string | null;
  /** What to say, most urgent first. */
  spoken: StormAnnouncement[];
  /** "2 more storms with news in this scan.", for routine news past the cap; otherwise null. */
  more: string | null;
  notices: RadarNotice[];
  /** One sound for the batch, and its line, or null for none. */
  cue: RadarCue | null;
  /** Radars gone quiet or back, and the Weather Service's notices about them. */
  status: string[];
  /** What each of `status` is. */
  statusKinds?: RadarStatusKind[];
  /** What NOAA's mosaic shows near the places: hail, and rotation that passed. */
  places: PlaceAnnouncement[];
}

export type RadarCueLevel = Extract<CueLevel, "radar" | "radarCritical" | "radarUrgent" | "radarEstimate" | "radarUpdate" | "radarOffline">;

/** A batch's sound, and the recorded line after it (voiceLines.ts). */
export interface RadarCue {
  level: RadarCueLevel;
  voice: VoiceLine[];
}

/** A radar gone quiet, one sending again, or its office's notice. */
export type RadarStatusKind = "stopped" | "back" | "message";

/** The Weather Service's notices about the radars (RadarMessageWatcher). */
export interface RadarMessageFeed {
  refresh(): Promise<void>;
  news(sites: readonly string[]): Array<{ site: string; message: RadarMessage }>;
  forget(site: string): void;
}

export interface RadarNarrationOptions {
  /** Each batch, as `subscribe` gives it. */
  onNews?(news: RadarNews): void;
  /** Read at each scan, so a changed setting applies from the next one. */
  settings(): { wording: RadarWording; maxTier: Tier; lightning?: boolean; probSevere?: boolean };
  onError?(site: string, product: Level3Name, error: string): void;
  makeFeed?: (opts: Level3FeedOptions) => FeedLike;
  messages?: RadarMessageFeed;
  /** NOAA's mosaic around the places; none, and it isn't read. */
  mosaic?: MosaicCheck;
  /** The satellite's lightning around the places; none, and it isn't read. */
  lightning?: LightningCheck;
  /** NOAA's storm model's chances for the storms near the places; none, and it isn't read. */
  probSevere?: ProbSevereCheck;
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
  /** Each radar gone quiet: "No new scan from the Paducah radar in 25 minutes." */
  quiet?: Array<{ site: string; text: string }>;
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
  /** The radars that see home. */
  private homeRadars = new Set<string>();
  private pending: Landed[] = [];
  private timer: unknown = null;
  private readonly listeners = new Set<(news: RadarNews) => void>();
  private readonly stormListeners = new Set<() => void>();
  /** Each watched radar's newest scan. */
  private readonly lastScan = new Map<string, number>();
  /** When each radar began to be watched, for one that never sends. */
  private readonly watchedAt = new Map<string, number>();
  /** The radars told as quiet. */
  private readonly quiet = new Set<string>();
  /** When the last scan from any radar landed, and when landing began
   *  again after nothing did for QUIET_MS: after the computer sleeps, the
   *  first radar back isn't proof the others stopped. */
  private heardAt = -Infinity;
  private heardSince = -Infinity;
  private status: Array<{ text: string; notice: RadarNotice; kind: RadarStatusKind }> = [];
  private failed = false;
  private placeNews: PlaceAnnouncement[] = [];
  private mosaicTimer: unknown = null;
  private lightningTimer: unknown = null;
  private probSevereTimer: unknown = null;
  /** Counts restarts, so a mosaic read begun before one is dropped. */
  private generation = 0;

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
    this.homeRadars = new Set(radarsForPlaces(sites, places.filter((p) => p.isHome).map((p) => p.coord)).map((c) => c.site.id.toUpperCase()));
    const now = new Set(this.watcher.watching.map((c) => c.site.id.toUpperCase()));
    const at = (this.opts.clock ?? Date.now)();
    for (const id of before) {
      if (now.has(id)) continue;
      this.narrator.forget(id);
      this.lastScan.delete(id);
      this.watchedAt.delete(id);
      this.quiet.delete(id);
      this.opts.messages?.forget(id);
    }
    for (const id of now) if (!this.watchedAt.has(id)) this.watchedAt.set(id, at);
    this.changed();
    if (this.opts.mosaic && places.length && this.mosaicTimer === null) void this.checkMosaic();
    if (this.opts.lightning && places.length && this.lightningTimer === null) void this.checkLightning();
    if (this.opts.probSevere && places.length && this.probSevereTimer === null) void this.checkProbSevere();
  }

  /** Reads NOAA's storm model while it's on and a storm is near a place, then looks again in PROBSEVERE_MS. */
  private async checkProbSevere(): Promise<void> {
    const model = this.opts.probSevere!;
    const gen = this.generation;
    this.probSevereTimer = true;
    const { wording, probSevere: on } = this.opts.settings();
    if (on && this.stormNearPlaces()) {
      let found: PlaceAnnouncement[] = [];
      try {
        const storms = { list: this.watcher.storms(), radarName: (site: string) => this.names.get(site) ?? site };
        found = await model.check(this.places, wording, (this.opts.clock ?? Date.now)(), storms);
      } catch {
        // Unread says nothing new; the next check tries again.
      }
      if (gen !== this.generation) return;
      this.tellPlaces(found);
    }
    this.probSevereTimer = this.places.length ? (this.opts.setTimer ?? setTimeout)(() => void this.checkProbSevere(), PROBSEVERE_MS) : null;
  }

  /**
   * Reads the lightning around the places when asked for and worth it, then
   * looks again in LIGHTNING_MS while watching.
   */
  private async checkLightning(): Promise<void> {
    const lightning = this.opts.lightning!;
    const gen = this.generation;
    this.lightningTimer = true;
    const { wording, lightning: on } = this.opts.settings();
    if (on && (lightning.busy || this.stormNearPlaces())) {
      let found: PlaceAnnouncement[] = [];
      try {
        const storms = { list: this.watcher.storms(), radarName: (site: string) => this.names.get(site) ?? site };
        found = await lightning.check(this.places, wording, (this.opts.clock ?? Date.now)(), undefined, storms);
      } catch {
        // Unread says nothing new; the next check tries again.
      }
      if (gen !== this.generation) return;
      this.tellPlaces(found);
    }
    this.lightningTimer = this.places.length ? (this.opts.setTimer ?? setTimeout)(() => void this.checkLightning(), LIGHTNING_MS) : null;
  }

  /** A storm in a radar's newest scan within LIGHTNING_STORM_MI of a place. */
  private stormNearPlaces(): boolean {
    return this.storms().storms.some((s) => {
      const at = s.history[s.history.length - 1].cell.position.coord;
      return this.places.some((p) => haversineMiles(p.coord, at) <= LIGHTNING_STORM_MI);
    });
  }

  /** Reads the mosaic around the places, then again in MOSAIC_MS while watching. */
  private async checkMosaic(): Promise<void> {
    const mosaic = this.opts.mosaic!;
    const gen = this.generation;
    // Held while the read is under way, so watch() doesn't start another.
    this.mosaicTimer = true;
    let found: PlaceAnnouncement[] = [];
    try {
      found = await mosaic.check(this.places, this.opts.settings().wording, (this.opts.clock ?? Date.now)());
    } catch {
      // A mosaic that can't be read says nothing new; the next check tries again.
    }
    if (gen !== this.generation) return;
    this.tellPlaces(found);
    this.mosaicTimer = this.places.length ? (this.opts.setTimer ?? setTimeout)(() => void this.checkMosaic(), MOSAIC_MS) : null;
  }

  /**
   * News near the places, told with the next batch, at or under the tier
   * told. The mosaic's own reads, and a replay's, read at its scan's time.
   */
  tellPlaces(found: readonly PlaceAnnouncement[]): void {
    // Lightning near a place is told whatever the tier; a storm's lightning jump is storm news.
    const told = found.filter((a) => (isLightning(a) && a.kind !== "lightning-jump") || a.tier <= this.opts.settings().maxTier);
    if (!told.length) return;
    this.placeNews.push(...told);
    this.arm();
  }

  private stopMosaic(): void {
    for (const t of [this.mosaicTimer, this.lightningTimer, this.probSevereTimer]) {
      if (t !== null && t !== true) (this.opts.clearTimer ?? clearTimeout)(t as ReturnType<typeof setTimeout>);
    }
    this.mosaicTimer = null;
    this.lightningTimer = null;
    this.probSevereTimer = null;
    this.generation++;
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
    const clock = (this.opts.clock ?? Date.now)();
    const quiet = [...this.quiet].map((id) => ({ site: id, text: quietText(this.radarName(id), this.lastScan.get(id), this.lastScan.get(id) ?? this.watchedAt.get(id) ?? clock, clock) }));
    return { state: "ready", storms, radars, newest, quiet };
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
    this.status = [];
    this.placeNews = [];
    this.narrator = new RadarNarrator();
    this.opts.mosaic?.forget();
    this.opts.lightning?.forget();
    this.opts.probSevere?.forget();
    // A read under way is for the narration before; start one afresh.
    if (this.mosaicTimer !== null || this.lightningTimer !== null || this.probSevereTimer !== null) {
      const [mosaic, lightning, model] = [this.mosaicTimer !== null, this.lightningTimer !== null, this.probSevereTimer !== null];
      this.stopMosaic();
      if (this.places.length && this.watcher.watching.length) {
        if (mosaic) void this.checkMosaic();
        if (lightning) void this.checkLightning();
        if (model) void this.checkProbSevere();
      }
    }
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
    this.stopMosaic();
    this.restartNarration();
    this.lastScan.clear();
    this.watchedAt.clear();
    this.quiet.clear();
    this.heardAt = this.heardSince = -Infinity;
    this.failed = false;
    this.changed();
  }

  private landed(site: string, update: StormUpdate, scanTime: Date): void {
    this.lastScan.set(site, scanTime.getTime());
    this.failed = false;
    this.checkRadars();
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
    const empty = update.active.length === 0;
    // "No storms" is worth saying for home; for every favorite's radars it's a list.
    const summary = empty && !this.homeRadars.has(site.toUpperCase()) ? null : n.summary;
    if (!summary && n.announcements.length === 0) return;
    this.pending.push({
      radarName,
      summary,
      empty,
      found: n.announcements.map((a) => ({ a, mi: nearestMi(a, this.places) }))
    });
    this.arm();
  }

  private arm(): void {
    if (this.timer === null) this.timer = (this.opts.setTimer ?? setTimeout)(() => this.flush(), BATCH_MS);
  }

  private tellStatus(text: string, title: string, kind: RadarStatusKind): void {
    this.status.push({ text, notice: { title, body: text, urgency: "normal" }, kind });
    this.arm();
  }

  /** Which radars have gone quiet or come back, and the office's notices about them. */
  private checkRadars(): void {
    const now = (this.opts.clock ?? Date.now)();
    if (now - this.heardAt > QUIET_MS) this.heardSince = now;
    this.heardAt = now;
    const fresh = [...this.lastScan.values()].some((t) => now - t <= FRESH_MS);
    for (const id of this.watchedAt.keys()) {
      const last = this.lastScan.get(id);
      const since = last ?? this.watchedAt.get(id)!;
      const waited = Math.min(now - since, now - this.heardSince);
      const name = this.radarName(id);
      if (this.quiet.has(id)) {
        if (last !== undefined && now - last <= QUIET_MS) {
          this.quiet.delete(id);
          this.tellStatus(`The ${name} radar is sending scans again.`, `${name} radar: scans again`, "back");
        }
      } else if (fresh && waited > QUIET_MS) {
        this.quiet.add(id);
        const instead = this.coverage(id);
        this.tellStatus([`${quietText(name, last, since, now)} It may be down.`, instead].filter(Boolean).join(" "), `${name} radar: no new scans`, "stopped");
      }
    }
    const messages = this.opts.messages;
    if (!messages) return;
    void messages.refresh().then(() => {
      const watched = [...this.watchedAt.keys()];
      if (watched.length === 0) return;
      const at = new Date((this.opts.clock ?? Date.now)());
      const zone = this.places[0]?.timeZone ?? undefined;
      for (const { site, message } of messages.news(watched)) {
        const name = this.radarName(site);
        const toast = messageToast(message, name, zone, at);
        this.status.push({ text: messageAnnouncement(message, name, zone, at), notice: toast, kind: "message" });
        this.arm();
      }
    });
  }

  /**
   * Which radar sees the places this one was nearest, while it's quiet:
   * home first, and a favorite only when home isn't one of them.
   * "Until it's back, home is seen by the Nashville radar, 110 miles away,
   * that radar's lowest beam roughly 9,000 feet up there."
   */
  private coverage(id: string): string {
    const choices = this.watcher.watching;
    const nearest = (p: NarrationPlace, skip: (c: string) => boolean) => choices
      .filter((c) => !skip(c.site.id.toUpperCase()))
      .map((c) => ({ c, mi: haversineMiles(p.coord, c.site.coord) }))
      .sort((a, b) => a.mi - b.mi)[0];
    const affected = this.places.filter((p) => nearest(p, () => false)?.c.site.id.toUpperCase() === id);
    const place = affected[0];
    if (!place) return "";
    const other = nearest(place, (c) => c === id || this.quiet.has(c));
    const where = place.isHome ? "home" : place.name;
    if (!other) return `No other radar the app watches sees ${where}.`;
    const ft = roundBeamFt(beamHeightFt(other.mi)).toLocaleString("en-US");
    return `Until it's back, ${where} is seen by the ${this.radarName(other.c.site.id)} radar, ${Math.round(other.mi)} miles away, that radar's lowest beam roughly ${ft} feet up there.`;
  }

  private flush(): void {
    this.timer = null;
    const batch = this.pending.splice(0);
    const status = this.status.splice(0);
    const places = this.placeNews.splice(0).sort((a, b) => a.tier - b.tier);
    if (batch.length === 0 && status.length === 0 && places.length === 0) return;
    const news = tell(batch);
    news.status = status.map((s) => s.text);
    news.statusKinds = status.map((s) => s.kind);
    news.notices.push(...status.map((s) => s.notice));
    news.places = places;
    news.notices.push(...places.map((a): RadarNotice => ({ title: a.title, body: a.text, urgency: "normal", ...(a.at ? { at: a.at } : {}) })));
    news.cue = radarCue(news);
    this.opts.onNews?.(news);
    for (const fn of this.listeners) fn(news);
  }
}

/** What to say for a batch, in order: tornado signatures, then what the
 *  mosaic shows near the places, then what newly watched radars see, then
 *  the rest, then how many more. */
export function speechOrder(news: RadarNews): string[] {
  const first = news.spoken.filter((a) => a.tier === 1).map((a) => a.text);
  const rest = news.spoken.filter((a) => a.tier > 1).map((a) => a.text);
  const places = news.places.map((a) => a.text);
  return [...first, ...places, ...(news.summary ? [news.summary] : []), ...news.status, ...rest, ...(news.more ? [news.more] : [])];
}

/**
 * The batch as the switches let it be heard: the radars' news only with
 * `detections`, the satellite's lightning only with `lightning`, NOAA's
 * storm model only with `probSevere`. Null when
 * nothing's left.
 */
export function heardNews(news: RadarNews, on: { detections: boolean; lightning: boolean; probSevere?: boolean }): RadarNews | null {
  const drop = news.places.filter((a) => (isLightning(a) ? !on.lightning : isProbSevere(a) ? !on.probSevere : !on.detections));
  const places = news.places.filter((a) => !drop.includes(a));
  const notices = news.notices.filter((n) => !drop.some((a) => a.title === n.title && a.text === n.body));
  const kept: RadarNews = on.detections ? { ...news, places, notices } : { summary: null, spoken: [], more: null, status: [], statusKinds: [], places, notices, cue: null };
  kept.cue = radarCue(kept);
  return speechOrder(kept).length || kept.notices.length ? kept : null;
}

/** Home first, then favorites, as the narration names them. */
export function narrationPlaces(list: readonly Place[]): NarrationPlace[] {
  const home = list.find((p) => p.isHome) ?? list[0];
  if (!home) return [];
  const favorites = list.filter((p) => p !== home);
  return [home, ...favorites].map((p) => ({ name: shortName(p), coord: p.coord, timeZone: p.timeZone, isHome: p === home }));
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
    .map((a): RadarNotice => ({
      title: a.title,
      body: a.body,
      urgency: a.tier === 1 ? "critical" : "normal",
      at: { coord: a.storm.history[a.storm.history.length - 1].cell.position.coord, lead: "The storm is" }
    }));
  const news: RadarNews = { summary, spoken, more, notices, cue: null, status: [], places: [] };
  news.cue = radarCue(news);
  return news;
}

/** The sounds from most to least pressing. */
const PRESSING: readonly RadarCueLevel[] = ["radarCritical", "radarUrgent", "radarEstimate", "radarOffline", "radarUpdate", "radar"];

type Heard = { level: RadarCueLevel; line: VoiceLine };

/** The sound and line a storm's event has, or null for the radar's routine sound or none. */
function eventSound(e: StormAnnouncement["events"][number]): Heard | null {
  switch (e.kind) {
    case "debris": return { level: "radarCritical", line: e.tier === 1 ? "radar-debris" : "radar-debris-possible" };
    case "tvs-appeared": return { level: "radarCritical", line: "radar-tvs" };
    case "rotation-near-ground": return { level: "radarCritical", line: "radar-rotation-ground" };
    case "etvs-appeared": return { level: "radarUrgent", line: "radar-tvs-aloft" };
    case "rotation-appeared": return e.tier === 2 ? { level: "radarUrgent", line: rotationLine(rankWords(e.rank)) } : null;
    case "rotation-measured": return { level: "radarUrgent", line: rotationLine(vrotWords(e.couplet.vrotKt)) };
    case "rotation-strengthened": return { level: "radarUrgent", line: "radar-rotation-stronger" };
    case "bow": return { level: "radarUrgent", line: "radar-bow" };
    case "hail-size": return e.tier === 2 ? { level: "radarUrgent", line: "radar-hail" } : null;
    case "debris-ended": return { level: "radarUpdate", line: "radar-debris-ended" };
    case "tvs-ended": return { level: "radarUpdate", line: "radar-tvs-ended" };
    default: return null;
  }
}

/** The line for rotation, in the strength its words say: "Moderate rotation detected." */
function rotationLine(words: string): VoiceLine {
  if (words === "very strong") return "radar-rotation-very-strong";
  return words === "moderate" ? "radar-rotation-moderate" : "radar-rotation-strong";
}

/** The sound and line news near a place has: NOAA's estimates and the satellite's lightning. */
function placeSound(a: PlaceAnnouncement): Heard | null {
  if (a.quiet || a.tier !== 2) return null;
  switch (a.kind) {
    case "hail-started": case "hail-grew": return { level: "radarEstimate", line: "mosaic-giant-hail" };
    case "rotation-passed": return { level: "radarEstimate", line: a.band === "very strong" ? "mosaic-rotation-track-very-strong" : "mosaic-rotation-track" };
    case "probsevere": return { level: "radarEstimate", line: "model-tornado" };
    case "lightning-close": return { level: "radarEstimate", line: "lightning-close" };
    default: return null;
  }
}

/**
 * One sound for a batch, the most pressing, and the line for what it's
 * for, with where when it's near a place: "Strong rotation detected." "Near
 * home." The count of beeps is how urgent, the waveform which kind
 * (CUE_GUIDE). Routine news has the radar's plain sound and no line, and
 * only when it has a notification. The Weather Service's notices about a
 * radar have none.
 */
export function radarCue(news: RadarNews): RadarCue | null {
  const heard: Array<Heard & { where: VoiceLine[] }> = [];
  for (const a of news.spoken) {
    const where = whereLine(a.near ? { isHome: a.nearHome === true } : null);
    for (const e of a.events) {
      const h = eventSound(e);
      if (h) heard.push({ ...h, where });
    }
  }
  for (const a of news.places) {
    const h = placeSound(a);
    if (h) heard.push({ ...h, where: whereLine(a.place) });
  }
  for (const k of news.statusKinds ?? []) {
    if (k === "stopped") heard.push({ level: "radarOffline", line: "radar-offline", where: [] });
    if (k === "back") heard.push({ level: "radarUpdate", line: "radar-online", where: [] });
  }
  const best = PRESSING.map((l) => heard.find((h) => h.level === l)).find(Boolean);
  if (best) return { level: best.level, voice: [best.line, ...best.where] };
  const notified = news.spoken.some((a) => a.tier <= 2 || a.near) || news.places.some((a) => !a.quiet);
  return notified ? { level: "radar", voice: [] } : null;
}

/** "No new scan from the Paducah radar in 25 minutes." */
export function quietText(name: string, last: number | undefined, since: number, now: number): string {
  const min = Math.round((now - since) / 60_000);
  const span = min < 90 ? `${min} minutes` : `${Math.round(min / 60)} hours`;
  return last === undefined
    ? `No scan has come from the ${name} radar in the ${span} it has been watched.`
    : `No new scan from the ${name} radar in ${span}.`;
}
