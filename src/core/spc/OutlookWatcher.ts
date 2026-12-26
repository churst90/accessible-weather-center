import type { Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { DayFiles, type DayRead } from "./dayFiles";
import {
  HAZARD_LAYERS,
  MARGINAL,
  OUTLOOK_DAYS,
  changeText,
  parseOutlookLayer,
  valueAt,
  type OutlookChange,
  type OutlookDay,
  type OutlookLayer
} from "./outlook";

/**
 * Storm Prediction Center convective outlooks at the user's places.
 *
 * Home's are told unless the user turns them off; a favorite's only once
 * it's switched on (O in Favorites). What's told is a severe risk, Marginal
 * or higher, for today, tomorrow or the day after, and each change to one
 * after: raised, lowered, or gone. Day 1 is updated five times a day, and
 * most updates keep the same risk; those aren't news, so a day's risk at a
 * place is told again only when it changes.
 *
 * Kept by the convective day, not the day number: Tuesday's Slight Risk
 * told on Sunday as Day 3 isn't told again on Monday as Day 2. The day is
 * known by its 12Z end, not its start: a later Day 1 update starts when
 * it's issued, but ends with the day. A change in the chances alone isn't
 * told: the risk level is drawn from them, so one that matters moves it. General
 * thunderstorms alone aren't a severe risk and aren't told. Risks in
 * effect when the app starts are told then.
 *
 * App calls `poll` after each home alert update; SPC's files are fetched at
 * most every ten minutes (dayFiles.ts). A file that fails keeps the last one
 * read, so a dropped connection never reads as every risk lowered.
 */

export interface OutlookSource {
  /** One layer's GeoJSON, e.g. `day1otlk_cat`. */
  layer(name: string): Promise<unknown>;
}

export interface OutlookPrefs {
  home: boolean;
}

export function outlookPrefs(s: Settings): OutlookPrefs {
  return { home: s.outlooksHome };
}

export interface OutlookNotice {
  place: Place;
  /** Soonest day first. Never empty. */
  changes: OutlookChange[];
}

/** The places whose outlooks are told: home if on, then favorites switched on. */
export function watchedPlaces(places: readonly Place[], prefs: OutlookPrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchOutlooks === true));
}

const SPOKEN_TITLE = "Severe storm outlook";

/** "Severe storm outlook for Springfield, MO. Today: Slight Risk, level 2 of 5. …" */
export function outlookAnnouncement(n: OutlookNotice, now: Date): string {
  return `${SPOKEN_TITLE} for ${placesText([n.place])}. ${n.changes.map((c) => changeText(c, now, n.place.timeZone)).join(" ")}`;
}

export function outlookToast(n: OutlookNotice, now: Date): { title: string; body: string; urgency: "normal" } {
  return {
    title: `${SPOKEN_TITLE} for ${placesText([n.place])}`,
    body: [...n.changes.map((c) => changeText(c, now, n.place.timeZone)), "From the Storm Prediction Center."].join("\n"),
    urgency: "normal"
  };
}

export interface DayLayers {
  category: OutlookLayer;
  hazards: Array<{ hazard: OutlookChange["chances"][number]["hazard"]; layer: OutlookLayer }>;
}

export class OutlookWatcher {
  private readonly days: DayFiles<OutlookDay, DayLayers>;
  /** By place, then convective day (its 12Z end): the level last told. */
  private told = new Map<string, Map<number, number>>();
  private polling = false;

  constructor(
    private readonly source: OutlookSource,
    private readonly now: () => number = Date.now
  ) {
    this.days = new DayFiles(
      OUTLOOK_DAYS, (d) => this.fetchDay(d), (d, l) => l.hazards.length === HAZARD_LAYERS[d].length, now
    );
  }

  /** The outlooks in effect, for the reader. Tells no change. */
  current(): Promise<DayRead<OutlookDay, DayLayers>[]> {
    return this.days.current();
  }

  /** The outlook changes at watched places since last told. A round still
   *  running when the next is asked for answers the later call with nothing. */
  async poll(places: readonly Place[], prefs: OutlookPrefs): Promise<OutlookNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      await this.days.refresh();
      return this.notices(watchedPlaces(places, prefs));
    } finally {
      this.polling = false;
    }
  }

  private async read(name: string, kind: "category" | "probability"): Promise<OutlookLayer | null> {
    try {
      return parseOutlookLayer(await this.source.layer(name), kind);
    } catch {
      return null;
    }
  }

  private async fetchDay(day: OutlookDay): Promise<DayLayers | null> {
    const [category, ...hazards] = await Promise.all([
      this.read(`day${day}otlk_cat`, "category"),
      ...HAZARD_LAYERS[day].map((h) => this.read(`day${day}otlk_${h.layer}`, "probability"))
    ]);
    if (!category) return null;
    return {
      category,
      // Only chances from the same issuance as the risk, so the two agree.
      hazards: HAZARD_LAYERS[day].flatMap((h, i) => {
        const layer = hazards[i];
        return layer && layer.issued.getTime() === category.issued.getTime() ? [{ hazard: h.hazard, layer }] : [];
      })
    };
  }

  private notices(watched: readonly Place[]): OutlookNotice[] {
    const now = this.now();
    // Forget convective days that are over, and places no longer watched,
    // so a place switched off and on again starts afresh.
    const ids = new Set(watched.map((p) => p.id));
    for (const id of this.told.keys()) if (!ids.has(id)) this.told.delete(id);
    const current = this.days.values().filter((d) => d.category.expires.getTime() > now);
    const daysNow = new Set(current.map((d) => d.category.expires.getTime()));
    for (const byDay of this.told.values()) for (const v of byDay.keys()) if (!daysNow.has(v)) byDay.delete(v);

    const out: OutlookNotice[] = [];
    for (const place of watched) {
      const byDay = this.told.get(place.id) ?? new Map<number, number>();
      this.told.set(place.id, byDay);
      const changes: OutlookChange[] = [];
      for (const day of OUTLOOK_DAYS) {
        const layers = this.days.get(day);
        if (!layers || layers.category.expires.getTime() <= now) continue;
        const expires = layers.category.expires;
        const raw = valueAt(layers.category, place.coord);
        const level = raw >= MARGINAL ? raw : 0;
        const was = byDay.get(expires.getTime()) ?? null;
        if (was === null ? level < MARGINAL : level === was) continue;
        byDay.set(expires.getTime(), level);
        const chances = layers.hazards
          .map((h) => ({ hazard: h.hazard, percent: valueAt(h.layer, place.coord) }))
          .filter((c) => c.percent > 0);
        changes.push({ day, expires, level, was, chances });
      }
      if (changes.length > 0) out.push({ place, changes });
    }
    return out;
  }
}

/** SPC, for the app. It answers CORS with `*`, so no proxy. */
export class WebOutlookSource implements OutlookSource {
  constructor(
    private readonly base = "https://www.spc.noaa.gov/products/outlook",
    private readonly timeoutMs = 15_000
  ) {}

  async layer(name: string): Promise<unknown> {
    const url = `${this.base}/${name}.lyr.geojson`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { headers: { Accept: "application/geo+json" }, signal: controller.signal });
      if (!res.ok) throw new Error(`SPC ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}
