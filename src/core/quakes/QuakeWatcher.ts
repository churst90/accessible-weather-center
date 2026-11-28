import type { LatLon, Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { formatLocalTime } from "../time";
import { fromText, parseQuakes, quakeAt, whenText, type Quake, type QuakeAt } from "./quake";

/**
 * Earthquakes near the user's places: a polite notice for a new one, and
 * the recent ones for Map Navigation's Earthquakes mode.
 *
 * Home's are told unless the user turns them off; a favorite's only once
 * the user switches it on (E in Favorites). A quake is told when it is at
 * least the magnitude the user chose and within the distance they chose of
 * a watched place, and only an earthquake: the networks also report quarry
 * blasts and the like, which are listed but never told.
 *
 * Each quake is told once per place, by any of its ids: a quake reported by
 * one network and then another keeps the ids of both, and the USGS's
 * preferred id can move between them. A quake first posted below the
 * threshold and revised above it is told when it crosses. Quakes from the
 * hour before the app started are told then, as discussions are: they are
 * as much news to someone who just opened it.
 *
 * App calls `poll` after each home alert update, as it does the discussion
 * watcher. The feed is fetched at most every `FETCH_EVERY_MS`.
 */

export interface QuakeSource {
  /** The USGS's feed of every quake in the past hour. */
  pastHour(): Promise<unknown>;
  /** Quakes within `radiusKm` of a point since `since`, at least `minMag`. */
  near(at: LatLon, radiusKm: number, since: Date, minMag: number): Promise<unknown>;
}

export interface QuakePrefs {
  /** Quakes near home. */
  home: boolean;
  minMagnitude: number;
  radiusMi: number;
}

/** Map Navigation's list, and the places that couldn't be checked. */
export interface QuakeList {
  quakes: QuakeAt[];
  missed: Place[];
}

export interface QuakeNotice {
  quake: Quake;
  /** The watched places within range that haven't been told it: home
   *  first, then the rest nearest first. Never empty. */
  at: QuakeAt[];
}

export function quakePrefs(s: Settings): QuakePrefs {
  return { home: s.quakesHome, minMagnitude: s.quakesMinMagnitude, radiusMi: s.quakesRadiusMi };
}

export const FETCH_EVERY_MS = 2 * 60_000;
/** Only quakes this recent are told: the past-hour feed's own span. */
const TELL_WITHIN_MS = 60 * 60_000;
/** Map Navigation lists a week, from magnitude 2, this far out at least. */
export const LIST_DAYS = 7;
export const LIST_MIN_MAG = 2;
export const LIST_MIN_RADIUS_MI = 250;
const LIST_FRESH_MS = 2 * 60_000;
const KM_PER_MI = 1.609344;

/** The places whose quakes are told: home if on, then favorites switched on. */
export function watchedPlaces(places: readonly Place[], prefs: QuakePrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchQuakes === true));
}

/** The places Map Navigation lists: home always, since it's read on
 *  request, and favorites switched on. */
export function listedPlaces(places: readonly Place[]): Place[] {
  return places.filter((p) => p.isHome || p.watchQuakes === true);
}

/** "An earthquake, magnitude 3.6, 40 miles south of home, 6 minutes ago,
 *  near Ste. Genevieve, Missouri." Never worded as a warning: it has
 *  already happened. */
export function quakeAnnouncement(n: QuakeNotice, now: number): string {
  return `An earthquake, ${quakeWords(n, now)}.`;
}

/** "magnitude 3.6, 40 miles south of home, 6 minutes ago, near Ste. Genevieve, Missouri" */
function quakeWords(n: QuakeNotice, now: number): string {
  const q = n.quake;
  const where = n.at.map(fromText);
  const whereText = where.length <= 1 ? where[0] : `${where.slice(0, -1).join(", ")} and ${where[where.length - 1]}`;
  const when = whenText(q.time, now, n.at[0].place.timeZone);
  return `magnitude ${q.mag.toFixed(1)}, ${whereText}, ${when}, ${q.near}`;
}

/** More than this in one check are told as one summary: a swarm of
 *  aftershocks would otherwise be a minute of speech. */
export const QUAKE_NOTICES_SPOKEN = 2;

/** The largest of a round, then the newest of equals. */
function largest(round: readonly QuakeNotice[]): QuakeNotice {
  return [...round].sort((a, b) => b.quake.mag - a.quake.mag || b.quake.time.getTime() - a.quake.time.getTime())[0];
}

/** "5 earthquakes near your places. The largest: magnitude 4.1, …. Map
 *  Navigation's Earthquakes mode lists them all." */
export function quakeSummary(round: readonly QuakeNotice[], now: number): string {
  return `${round.length} earthquakes near your places. The largest: ${quakeWords(largest(round), now)}. ` +
    "Map Navigation's Earthquakes mode lists them all.";
}

export function quakeSummaryToast(round: readonly QuakeNotice[]): { title: string; body: string; urgency: "normal" } {
  const big = largest(round);
  const one = quakeToast(big);
  return {
    title: `${round.length} earthquakes, the largest magnitude ${big.quake.mag.toFixed(1)}`,
    body: `${one.body}\nMap Navigation's Earthquakes mode lists them all.`,
    urgency: "normal"
  };
}

export function quakeToast(n: QuakeNotice): { title: string; body: string; urgency: "normal" } {
  const q = n.quake;
  const tz = n.at[0].place.timeZone;
  const at = formatLocalTime(q.time, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const where = n.at.map((a) => `${fromText(a).replace(/^./, (c) => c.toUpperCase())}.`);
  return {
    title: `Earthquake, magnitude ${q.mag.toFixed(1)}`,
    body: [...where, `${q.near.replace(/^./, (c) => c.toUpperCase())}.`, `At ${at}.`].join("\n"),
    urgency: "normal"
  };
}

export class QuakeWatcher {
  /** For each quake, the places it has been told at. One set is filed under
   *  every id the quake has had. */
  private told = new Map<string, Set<string>>();
  private latest: Quake[] = [];
  private lastFetch = -Infinity;
  private polling = false;
  private lists = new Map<string, { at: number; quakes: Quake[] }>();

  constructor(
    private readonly source: QuakeSource,
    private readonly now: () => number = Date.now
  ) {}

  /** The quakes newly within range of a watched place, oldest first. A
   *  round still running when the next is asked for answers it with nothing. */
  async poll(places: readonly Place[], prefs: QuakePrefs): Promise<QuakeNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      if (this.now() - this.lastFetch >= FETCH_EVERY_MS) {
        this.lastFetch = this.now();
        try {
          this.latest = parseQuakes(await this.source.pastHour());
        } catch {
          // tried again at the next fetch; the last feed is kept
        }
      }
      return this.notices(watchedPlaces(places, prefs), prefs);
    } finally {
      this.polling = false;
    }
  }

  private toldAt(q: Quake): Set<string> {
    for (const id of q.ids) {
      const at = this.told.get(id);
      if (at) {
        for (const other of q.ids) this.told.set(other, at);
        return at;
      }
    }
    const at = new Set<string>();
    for (const id of q.ids) this.told.set(id, at);
    return at;
  }

  private notices(watched: readonly Place[], prefs: QuakePrefs): QuakeNotice[] {
    const ids = new Set(watched.map((p) => p.id));
    // A place no longer watched starts afresh if it's switched on again.
    for (const at of new Set(this.told.values())) for (const id of at) if (!ids.has(id)) at.delete(id);

    const since = this.now() - TELL_WITHIN_MS;
    const out: QuakeNotice[] = [];
    for (const q of this.latest) {
      if (q.type !== "earthquake" || q.mag < prefs.minMagnitude || q.time.getTime() < since) continue;
      const inRange = watched.map((p) => quakeAt(q, p)).filter((a) => a.miles <= prefs.radiusMi);
      if (inRange.length === 0) continue;
      const at = this.toldAt(q);
      const fresh = inRange.filter((a) => !at.has(a.place.id))
        .sort((a, b) => Number(!!b.place.isHome) - Number(!!a.place.isHome) || a.miles - b.miles);
      if (fresh.length === 0) continue;
      for (const a of fresh) at.add(a.place.id);
      out.push({ quake: q, at: fresh });
    }
    this.forget();
    return out.sort((a, b) => a.quake.time.getTime() - b.quake.time.getTime());
  }

  /** Forget whom quakes were told to once they've left the feed. */
  private forget(): void {
    const keep = new Set(this.latest.flatMap((q) => q.ids));
    for (const id of this.told.keys()) if (!keep.has(id)) this.told.delete(id);
  }

  /**
   * The past week's quakes near the listed places, newest first, each at the
   * place it's nearest. Tells nothing. A place whose query fails uses its
   * last list; one with none is named in `missed`, so no one is told there
   * were no earthquakes where nobody could look.
   */
  async recent(places: readonly Place[], prefs: QuakePrefs): Promise<QuakeList> {
    const listed = listedPlaces(places);
    const radiusMi = Math.max(LIST_MIN_RADIUS_MI, prefs.radiusMi);
    const lists = await Promise.all(listed.map((p) => this.near(p, radiusMi)));
    const out: QuakeAt[] = [];
    lists.forEach((quakes) => {
      for (const q of quakes ?? []) {
        if (out.some((a) => a.quake.ids.some((id) => q.ids.includes(id)))) continue;
        const nearest = listed
          .map((p) => quakeAt(q, p))
          .filter((a) => a.miles <= radiusMi)
          .sort((a, b) => a.miles - b.miles)[0];
        if (nearest) out.push(nearest);
      }
    });
    return {
      quakes: out.sort((a, b) => b.quake.time.getTime() - a.quake.time.getTime()),
      missed: listed.filter((_, i) => lists[i] === null)
    };
  }

  /** Null when the query failed and there's no earlier list. */
  private async near(p: Place, radiusMi: number): Promise<Quake[] | null> {
    const key = `${p.coord.lat},${p.coord.lon},${radiusMi}`;
    const cached = this.lists.get(key);
    if (cached && this.now() - cached.at < LIST_FRESH_MS) return cached.quakes;
    try {
      const since = new Date(this.now() - LIST_DAYS * 24 * 60 * 60_000);
      const quakes = parseQuakes(await this.source.near(p.coord, radiusMi * KM_PER_MI, since, LIST_MIN_MAG));
      this.lists.set(key, { at: this.now(), quakes });
      return quakes;
    } catch {
      return cached?.quakes ?? null;
    }
  }
}

/** The USGS, for the app. Both answer CORS with `*`, so no proxy. */
export class UsgsQuakeSource implements QuakeSource {
  constructor(
    private readonly base = "https://earthquake.usgs.gov",
    private readonly timeoutMs = 15_000
  ) {}

  pastHour(): Promise<unknown> {
    return this.get(`${this.base}/earthquakes/feed/v1.0/summary/all_hour.geojson`);
  }

  near(at: LatLon, radiusKm: number, since: Date, minMag: number): Promise<unknown> {
    const q = new URLSearchParams({
      format: "geojson",
      latitude: at.lat.toFixed(3),
      longitude: at.lon.toFixed(3),
      // The service allows up to 20001.6 km; ours never asks for that much.
      maxradiuskm: String(Math.min(20000, Math.round(radiusKm))),
      starttime: since.toISOString(),
      minmagnitude: String(minMag),
      orderby: "time",
      limit: "100"
    });
    return this.get(`${this.base}/fdsnws/event/1/query?${q}`);
  }

  private async get(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { headers: { Accept: "application/geo+json" }, signal: controller.signal });
      if (!res.ok) throw new Error(`USGS ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}
