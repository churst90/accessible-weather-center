import type { Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { BANDS_MI, bandOf, nearestText, parseStorm, stormAt, stormSubject, stormTitle, whereText, type Storm, type StormAt } from "./storm";
import type { VoiceLine } from "../../audio/voiceLines";

/**
 * Hurricanes, tropical storms and depressions near the user's places.
 *
 * Home's are told unless the user turns them off; a favorite's only once
 * it's switched on (H in Favorites). A storm is told at a place when its
 * center is first within 500 miles, or forecast to come within it in the
 * NHC's five-day track; again each time it's forecast nearer, within 250
 * and then 100 miles; again when it's upgraded or downgraded, a new name
 * or a new category; and once more when it's no longer forecast within 500
 * miles, told only past 550, so a track wobbling on the line isn't told
 * coming and going with each advisory. Nor is one wobbling back out past
 * 250 or 100.
 *
 * Kept by storm, from its basin and number, so a depression that's named
 * is the same storm. The hurricane watches and warnings themselves come as
 * alerts, from the National Weather Service.
 *
 * App calls `poll` after each home alert update; the map service is read
 * at most every `FETCH_EVERY_MS`. A layer that fails keeps the storm last
 * read from it, so a dropped connection never reads as a storm gone.
 */

export interface TropicalRead {
  storms: Storm[];
  /** False when a layer failed: any storm may have been in it. */
  complete: boolean;
}

export interface TropicalSource {
  /** Every storm the NHC is advising on. */
  storms(): Promise<TropicalRead>;
}

export interface TropicalPrefs {
  home: boolean;
}

export function tropicalPrefs(s: Settings): TropicalPrefs {
  return { home: s.tropicalHome };
}

export type TropicalChange =
  /** `was` when it also changed class, so the upgrade isn't lost. */
  | { kind: "near"; band: number; first: boolean; was?: Storm }
  | { kind: "class"; was: Storm }
  | { kind: "away" }
  /** No longer advised on: dissipated, or no longer tropical. */
  | { kind: "ended" };

export interface TropicalNotice {
  storm: Storm;
  at: StormAt;
  change: TropicalChange;
}

export const FETCH_EVERY_MS = 15 * 60_000;

/** Past this a storm told is no longer near: a little past the widest band. */
export const AWAY_MI = 550;

/** The places whose storms are told: home if on, then favorites switched on. */
export function watchedPlaces(places: readonly Place[], prefs: TropicalPrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchTropical === true));
}

function leadText(n: TropicalNotice): string {
  const s = n.storm;
  const place = placesText([n.at.place]);
  const c = n.change;
  if (c.kind === "away") return `${s.name} is no longer forecast to come within ${BANDS_MI[0]} miles of ${place}.`;
  if (c.kind === "ended") return `The National Hurricane Center is no longer advising on ${s.name}, which was near ${place}.`;
  if (c.kind === "class") return classText(s, c.was);
  const limit = BANDS_MI[c.band];
  const now = c.first ? "" : "now ";
  const near = n.at.miles <= limit ? `within ${limit} miles of ${place}` : `forecast to come within ${limit} miles of ${place}`;
  if (c.was) return `${classText(s, c.was)} It is ${now}${near}.`;
  return `${stormSubject(s)} is ${now}${near}.`;
}

function classText(s: Storm, was: Storm): string {
  if (was.name !== s.name) return `${stormSubject(was)} is now ${stormTitle(s)}.`;
  return `${s.name} is now category ${s.category}, ${s.category > was.category ? "up" : "down"} from ${was.category}.`;
}

/** "Hurricane Melissa, category 4, is forecast to come within 250 miles of
 *  Miami, FL. Its center is about 620 miles to the south-southeast, … " */
export function tropicalAnnouncement(n: TropicalNotice, now: Date): string {
  if (n.change.kind === "away" || n.change.kind === "ended") return leadText(n);
  return [leadText(n), whereText(n.storm, n.at), nearestText(n.storm, n.at, now)].filter(Boolean).join(" ");
}

export function tropicalToast(n: TropicalNotice, now: Date): { title: string; body: string; urgency: "normal" } {
  const credit = `From the National Hurricane Center${n.storm.advisory ? `, advisory ${n.storm.advisory}` : ""}.`;
  const body = n.change.kind === "away" || n.change.kind === "ended" ? [credit] : [whereText(n.storm, n.at), nearestText(n.storm, n.at, now), credit];
  return { title: leadText(n), body: body.filter(Boolean).join("\n"), urgency: "normal" };
}

interface Told {
  /** The narrowest band told, an index into BANDS_MI. */
  band: number;
  storm: Storm;
}

function classOf(s: Storm): string {
  return `${s.name}|${s.category}`;
}

export class TropicalWatcher {
  private storms: Storm[] = [];
  /** By place, then storm id. */
  private told = new Map<string, Map<string, Told>>();
  private lastFetch = -Infinity;
  private polling = false;

  constructor(
    private readonly source: TropicalSource,
    private readonly now: () => number = Date.now
  ) {}

  /** The changes at watched places since last told. A round still running
   *  when the next is asked for answers the later call with nothing. */
  async poll(places: readonly Place[], prefs: TropicalPrefs): Promise<TropicalNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      if (this.now() - this.lastFetch >= FETCH_EVERY_MS) {
        this.lastFetch = this.now();
        await this.fetch();
      }
      return this.notices(watchedPlaces(places, prefs));
    } finally {
      this.polling = false;
    }
  }

  private async fetch(): Promise<void> {
    let read: TropicalRead;
    try {
      read = await this.source.storms();
    } catch {
      return; // kept as it was
    }
    // A failed layer may have held any storm, so none is taken as gone
    // unless every layer was read.
    const fresh = [...read.storms];
    if (!read.complete) {
      const ids = new Set(fresh.map((s) => s.id));
      fresh.push(...this.storms.filter((s) => !ids.has(s.id)));
    }
    this.storms = fresh;
  }

  private notices(watched: readonly Place[]): TropicalNotice[] {
    const ids = new Set(watched.map((p) => p.id));
    for (const id of this.told.keys()) if (!ids.has(id)) this.told.delete(id);
    const active = new Set(this.storms.map((s) => s.id));
    const out: TropicalNotice[] = [];
    // A storm the NHC no longer advises on is told once where it was near,
    // so a place told of it hears it end; then forgotten.
    for (const place of watched) {
      const byStorm = this.told.get(place.id);
      if (!byStorm) continue;
      for (const [id, t] of byStorm) {
        if (active.has(id)) continue;
        byStorm.delete(id);
        out.push({ storm: t.storm, at: stormAt(t.storm, place), change: { kind: "ended" } });
      }
    }

    for (const place of watched) {
      const byStorm = this.told.get(place.id) ?? new Map<string, Told>();
      this.told.set(place.id, byStorm);
      for (const storm of this.storms) {
        const at = stormAt(storm, place);
        const reach = Math.min(at.miles, at.nearest.miles);
        const band = bandOf(reach);
        const was = byStorm.get(storm.id);
        let change: TropicalChange | null = null;
        if (!was) {
          if (band < 0) continue;
          change = { kind: "near", band, first: true };
        } else if (reach > AWAY_MI) {
          byStorm.delete(storm.id);
          out.push({ storm, at, change: { kind: "away" } });
          continue;
        } else if (band > was.band) {
          const reclassed = classOf(storm) !== classOf(was.storm);
          change = { kind: "near", band, first: false, ...(reclassed ? { was: was.storm } : {}) };
        } else if (classOf(storm) !== classOf(was.storm)) {
          change = { kind: "class", was: was.storm };
        }
        byStorm.set(storm.id, { band: Math.max(band, was?.band ?? 0), storm });
        if (change) out.push({ storm, at, change });
      }
    }
    return out;
  }
}

/**
 * NOAA's tropical map service, for the app. It answers CORS with the asking
 * origin, so no proxy. Each storm has its own set of layers, five slots a
 * basin; the Forecast Points layers are found by name, once.
 */
export class WebTropicalSource implements TropicalSource {
  private layers: number[] | null = null;

  constructor(
    private readonly base = "https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather/MapServer",
    private readonly timeoutMs = 15_000
  ) {}

  private async get(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`NHC map service ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  private async pointLayers(): Promise<number[]> {
    if (this.layers) return this.layers;
    const root = await this.get(`${this.base}?f=json`);
    const list = typeof root === "object" && root !== null ? (root as { layers?: unknown }).layers : null;
    if (!Array.isArray(list)) throw new Error("NHC map service: no layer list");
    const ids = list
      .filter((l): l is { id: number; name: string } => typeof l?.id === "number" && typeof l?.name === "string")
      .filter((l) => /^(AT|EP|CP)\d Forecast Points$/.test(l.name))
      .map((l) => l.id);
    if (ids.length === 0) throw new Error("NHC map service: no Forecast Points layers");
    this.layers = ids;
    return ids;
  }

  async storms(): Promise<TropicalRead> {
    const ids = await this.pointLayers();
    const read = await Promise.all(
      ids.map(async (id): Promise<Storm | "none" | "failed"> => {
        try {
          const json = await this.get(`${this.base}/${id}/query?where=1%3D1&outFields=*&returnGeometry=false&f=geojson`);
          const features = typeof json === "object" && json !== null ? (json as { features?: unknown }).features : null;
          if (!Array.isArray(features)) return "failed";
          // An empty slot is no storm; one that can't be read is a failure.
          if (features.length === 0) return "none";
          return parseStorm(json) ?? "failed";
        } catch {
          return "failed";
        }
      })
    );
    return {
      storms: read.filter((s): s is Storm => typeof s === "object"),
      complete: !read.includes("failed")
    };
  }
}

/** The line after a round's sound: "Hurricane update." or "Tropical storm update.", or none for a depression or a storm no longer tropical. */
export function tropicalVoice(round: readonly TropicalNotice[]): VoiceLine[] {
  if (round.some((n) => n.storm.category > 0 || /^(HU|MH)/.test(n.storm.type))) return ["tropical-hurricane"];
  if (round.some((n) => /^TS/.test(n.storm.type))) return ["tropical-storm"];
  return [];
}
