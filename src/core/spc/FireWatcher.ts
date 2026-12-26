import type { Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { DayFiles, type DayRead } from "./dayFiles";
import type { OutlookSource } from "./OutlookWatcher";
import { FIRE_DAYS, fireChangeText, fireLevelsAt, parseFireLayer, type FireChange, type FireDay, type FireLayers, type FireLevels } from "./fire";

/**
 * Storm Prediction Center fire weather outlooks at the user's places.
 *
 * Home's are told unless the user turns them off in Settings; a favorite's
 * follow its storm outlook switch (O in Favorites), since both are the
 * Storm Prediction Center's outlooks for days ahead. Told as storm outlooks
 * are (OutlookWatcher.ts): when a place first has a fire weather risk or
 * dry thunderstorms today or tomorrow, and again only when that day's
 * changes, kept by the day's 12Z end so tomorrow's told today isn't told
 * again as today's. A file that fails keeps the last read.
 */

export interface FirePrefs {
  home: boolean;
}

export function firePrefs(s: Settings): FirePrefs {
  return { home: s.fireHome };
}

export function fireWatchedPlaces(places: readonly Place[], prefs: FirePrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchOutlooks === true));
}

export interface FireNotice {
  place: Place;
  /** Soonest day first. Never empty. */
  changes: FireChange[];
}

const SPOKEN_TITLE = "Fire weather outlook";

/** "Fire weather outlook for Amarillo, TX. Today: Critical fire weather, level 2 of 3." */
export function fireAnnouncement(n: FireNotice, now: Date): string {
  return `${SPOKEN_TITLE} for ${placesText([n.place])}. ${n.changes.map((c) => fireChangeText(c, now, n.place.timeZone)).join(" ")}`;
}

export function fireToast(n: FireNotice, now: Date): { title: string; body: string; urgency: "normal" } {
  return {
    title: `${SPOKEN_TITLE} for ${placesText([n.place])}`,
    body: [...n.changes.map((c) => fireChangeText(c, now, n.place.timeZone)), "From the Storm Prediction Center."].join("\n"),
    urgency: "normal"
  };
}

const same = (a: FireLevels, b: FireLevels) => a.fire === b.fire && a.dry === b.dry;
const none = (l: FireLevels) => l.fire === 0 && l.dry === 0;

export class FireWatcher {
  private readonly days: DayFiles<FireDay, FireLayers>;
  /** By place, then fire day (its 12Z end): the levels last told. */
  private told = new Map<string, Map<number, FireLevels>>();
  private polling = false;

  constructor(
    private readonly source: OutlookSource,
    private readonly now: () => number = Date.now
  ) {
    this.days = new DayFiles(FIRE_DAYS, (d) => this.fetchDay(d), (_, l) => l.dry !== null, now);
  }

  /** The outlooks in effect, for the reader. Tells no change. */
  current(): Promise<DayRead<FireDay, FireLayers>[]> {
    return this.days.current();
  }

  async poll(places: readonly Place[], prefs: FirePrefs): Promise<FireNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      await this.days.refresh();
      return this.notices(fireWatchedPlaces(places, prefs));
    } finally {
      this.polling = false;
    }
  }

  private async read(name: string, kind: "fire" | "dry") {
    try {
      return parseFireLayer(await this.source.layer(name), kind);
    } catch {
      return null;
    }
  }

  private async fetchDay(day: FireDay): Promise<FireLayers | null> {
    const [fire, dry] = await Promise.all([this.read(`day${day}fw_windrh`, "fire"), this.read(`day${day}fw_dryt`, "dry")]);
    if (!fire) return null;
    // Dry thunderstorms only from the same issuance, so the two agree.
    return { fire, dry: dry && dry.issued.getTime() === fire.issued.getTime() ? dry : null };
  }

  private notices(watched: readonly Place[]): FireNotice[] {
    const now = this.now();
    const ids = new Set(watched.map((p) => p.id));
    for (const id of this.told.keys()) if (!ids.has(id)) this.told.delete(id);
    const daysNow = new Set(this.days.values().filter((d) => d.fire.expires.getTime() > now).map((d) => d.fire.expires.getTime()));
    for (const byDay of this.told.values()) for (const v of byDay.keys()) if (!daysNow.has(v)) byDay.delete(v);

    const out: FireNotice[] = [];
    for (const place of watched) {
      const byDay = this.told.get(place.id) ?? new Map<number, FireLevels>();
      this.told.set(place.id, byDay);
      const changes: FireChange[] = [];
      for (const day of FIRE_DAYS) {
        const layers = this.days.get(day);
        if (!layers || layers.fire.expires.getTime() <= now) continue;
        const expires = layers.fire.expires;
        const level = fireLevelsAt(layers, place.coord);
        // An unread dry thunderstorm layer is not news that they're gone.
        const was = byDay.get(expires.getTime()) ?? null;
        if (was && !layers.dry) level.dry = was.dry;
        if (was === null ? none(level) : same(level, was)) continue;
        byDay.set(expires.getTime(), level);
        changes.push({ day, expires, now: level, was });
      }
      if (changes.length > 0) out.push({ place, changes });
    }
    return out;
  }
}
