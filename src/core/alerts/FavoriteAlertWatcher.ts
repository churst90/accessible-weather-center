import type { Place, WeatherAlert } from "../types";
import type { WeatherService } from "../weather/WeatherService";
import { AlertWatcher, type AlertUpdate, type FreshChange } from "./AlertWatcher";
import { alertLevel, cueFor, interrupts, loudest } from "./alertLevel";
import type { CueLevel } from "../../audio/alertCues";
import { fullName } from "../places/placeName";

/**
 * Warnings at favorite places, for the favorites the user has switched on.
 *
 * Off by default, per place: a favorite is often somewhere the user only
 * looks at, and a warning sound for a town they have no one in is noise
 * that teaches them to ignore the sound. Home is always watched, by the
 * main AlertWatcher; this never watches home.
 *
 * Warnings only (Prepare and above), and only what changes what someone
 * there should do: a new, upgraded or replacing warning, or one cancelled or
 * ended. Watches, advisories, extensions and reissues stay with home, where
 * the Alerts scene and the ticker give them a place to be read.
 *
 * Each favorite has its own AlertWatcher, so the same rules for what is
 * fresh apply, but none of them polls on its own. App calls `poll()` after
 * each home update, so a warning covering home and a favorite is seen at
 * home first and left out here, rather than told twice by whichever poll
 * happened to land first.
 */

export type FavoriteChange = FreshChange | { kind: "ended" };

export interface FavoriteAlert {
  alert: WeatherAlert;
  change: FavoriteChange;
  /** Every watched favorite it covers, in list order. */
  places: Place[];
}

export function isWatchedFavorite(p: Place): boolean {
  return !p.isHome && p.watchAlerts === true;
}

const LEVEL_ORDER: Record<string, number> = { prepare: 0, actNow: 1, emergency: 2 };

/**
 * The warnings worth telling from one round of favorite polls, each once
 * however many favorites it covers, most urgent first.
 *
 * `homeSeen` is every alert id home has reported. The same message at home
 * was already said there, with the takeover, and must not be said again.
 * Only the exact id: a later message about the same warning that reaches a
 * favorite but no longer home (the storm moved on) is the favorite's news.
 */
export function favoriteAlerts(
  polls: ReadonlyArray<{ place: Place; update: AlertUpdate }>,
  homeSeen: ReadonlySet<string>
): FavoriteAlert[] {
  const byId = new Map<string, FavoriteAlert>();
  const add = (a: WeatherAlert, change: FavoriteChange, place: Place) => {
    if (homeSeen.has(a.id)) return;
    if (!interrupts(alertLevel(a))) return;
    const had = byId.get(a.id);
    if (had) {
      if (!had.places.some((p) => p.id === place.id)) had.places.push(place);
    } else {
      byId.set(a.id, { alert: a, change, places: [place] });
    }
  };
  for (const { place, update } of polls) {
    for (const a of update.fresh) {
      const change = update.changes.get(a.id) ?? { kind: "new" as const };
      if (change.kind === "extended") continue;
      add(a, change, place);
    }
    for (const a of update.ended) add(a, { kind: "ended" }, place);
  }
  return [...byId.values()].sort(
    (x, y) => (LEVEL_ORDER[alertLevel(y.alert)] ?? 0) - (LEVEL_ORDER[alertLevel(x.alert)] ?? 0)
  );
}

/** "Moore, OK", or "Moore, OK and Norman, OK", or "Moore, OK, Norman, OK and Edmond, OK". */
export function placesText(places: readonly Place[]): string {
  const names = places.map((p) => fullName(p));
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** One alert's words, with where it is. */
export function favoriteAlertText(f: FavoriteAlert): string {
  const where = placesText(f.places);
  switch (f.change.kind) {
    // Not ", cancelled": after "Moore, OK" a comma reads as one more place.
    case "cancelled": return `${f.alert.event} for ${where} has been cancelled`;
    case "ended": return `${f.alert.event} for ${where} has ended`;
    default: return `${f.alert.event} for ${where}`;
  }
}

/**
 * The one assertive utterance for a round: what and where, nothing more, so
 * it is over before anything else speaks. Ended warnings are not in it; they
 * are said politely, as at home. Null when there is nothing fresh.
 */
export function favoriteAnnouncement(round: readonly FavoriteAlert[]): string | null {
  const fresh = round.filter((f) => f.change.kind !== "ended");
  if (fresh.length === 0) return null;
  if (fresh.length === 1) return `${favoriteAlertText(fresh[0])}.`;
  // Sentences, not "; ": some synthesizers run straight through a semicolon.
  return `${fresh.length} warnings at your favorites. ${fresh.map((f) => `${favoriteAlertText(f)}.`).join(" ")}`;
}

/** The one sound for a round: the most urgent, or the all-clear. */
export function favoriteCue(round: readonly FavoriteAlert[]): CueLevel | null {
  return loudest(round.map((f) => (f.change.kind === "ended" ? "allClear" : cueFor(f.alert, f.change))));
}

export class FavoriteAlertWatcher {
  private watchers = new Map<string, { place: Place; watcher: AlertWatcher }>();
  private polling = false;

  constructor(private readonly weather: WeatherService) {}

  /** Watch exactly the switched-on favorites in `places`. A place switched
   *  on again starts afresh, so warnings already in effect there are told. */
  sync(places: readonly Place[]): void {
    const want = new Map(places.filter(isWatchedFavorite).map((p) => [p.id, p]));
    for (const id of [...this.watchers.keys()]) if (!want.has(id)) this.watchers.delete(id);
    for (const [id, place] of want) {
      const had = this.watchers.get(id);
      if (had) {
        had.place = place;
        continue;
      }
      const watcher = new AlertWatcher(this.weather);
      watcher.setPlace(place, false);
      this.watchers.set(id, { place, watcher });
    }
  }

  /** The favorites being watched, in list order. */
  watching(): Place[] {
    return [...this.watchers.values()].map((e) => e.place);
  }

  /** Poll every watched favorite once. A round still running when the next
   *  is asked for answers the later call with nothing, rather than polling
   *  twice and reporting the same warnings twice. */
  async poll(homeSeen: ReadonlySet<string>): Promise<FavoriteAlert[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const entries = [...this.watchers.values()];
      const results = await Promise.all(entries.map(async (e) => ({ e, update: await e.watcher.check() })));
      const polls: { place: Place; update: AlertUpdate }[] = [];
      for (const { e, update } of results) {
        // Switched off, or removed, while the round was out.
        if (!update || this.watchers.get(e.place.id) !== e) continue;
        polls.push({ place: e.place, update });
      }
      return favoriteAlerts(polls, homeSeen);
    } finally {
      this.polling = false;
    }
  }
}
