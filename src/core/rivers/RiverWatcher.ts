import type { Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { haversineMiles } from "../radar/TileMath";
import { levelOf, parseGauge, type FloodLevel, type Gauge, type RiverChange, type RiverNotice } from "./gauge";

/**
 * River and coastal flooding at gauges near the user's places, from the
 * National Water Prediction Service.
 *
 * Home's are told unless the user turns them off; a favorite's only once
 * it's switched on (R in Favorites). A gauge within `RIVER_MI` of a watched
 * place is told when it floods or is forecast to, at minor, moderate or
 * major; again when that worsens; and once when it's neither flooding nor
 * forecast to. A fall from major to minor isn't told: it's still flooding,
 * and the next rise would be. Action stage, "near flood stage", isn't told.
 *
 * Kept by gauge, not by place, so a gauge near home and a favorite is told
 * once, named with the nearer. The flood warnings themselves come as
 * alerts, from the National Weather Service.
 *
 * App calls `poll` after each home alert update; gauges are read at most
 * every `FETCH_EVERY_MS`. A place whose read fails keeps its gauges as last
 * read, so a dropped connection never reads as flooding over.
 */

export interface Box {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface RiverSource {
  /** The gauges in a box. Throws when they can't be read. */
  gauges(box: Box): Promise<Gauge[]>;
  /** Minor flood stage, feet; null when there's none. Throws when it can't be read. */
  floodStage(id: string): Promise<number | null>;
}

export interface RiverPrefs {
  home: boolean;
}

export function riverPrefs(s: Settings): RiverPrefs {
  return { home: s.riversHome };
}

/** How near a gauge must be to a place to be told there. */
export const RIVER_MI = 15;
export const FETCH_EVERY_MS = 15 * 60_000;

export function watchedPlaces(places: readonly Place[], prefs: RiverPrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchRivers === true));
}

/** A box a little wider than `RIVER_MI` around a place. */
export function boxAround(p: Place): Box {
  const dLat = (RIVER_MI + 2) / 69;
  const dLon = dLat / Math.max(0.2, Math.cos((p.coord.lat * Math.PI) / 180));
  return { south: p.coord.lat - dLat, north: p.coord.lat + dLat, west: p.coord.lon - dLon, east: p.coord.lon + dLon };
}

interface Told {
  level: FloodLevel;
  /** Told flooding now, not only forecast. */
  flooded: boolean;
}

export class RiverWatcher {
  /** By place id, the gauges within reach as last read. */
  private near = new Map<string, Gauge[]>();
  private told = new Map<string, Told>();
  private stages = new Map<string, number | null>();
  private lastFetch = -Infinity;
  private polling = false;

  constructor(
    private readonly source: RiverSource,
    private readonly now: () => number = Date.now
  ) {}

  /** The changes since last told. A round still running when the next is
   *  asked for answers the later call with nothing. */
  async poll(places: readonly Place[], prefs: RiverPrefs): Promise<RiverNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const watched = watchedPlaces(places, prefs);
      const ids = new Set(watched.map((p) => p.id));
      for (const id of this.near.keys()) if (!ids.has(id)) this.near.delete(id);
      const unread = watched.filter((p) => !this.near.has(p.id));
      if (this.now() - this.lastFetch >= FETCH_EVERY_MS) {
        this.lastFetch = this.now();
        await this.fetch(watched);
      } else if (unread.length > 0) {
        // A place just switched on is read now, not in up to 15 minutes.
        await this.fetch(unread);
      }
      return await this.notices(watched);
    } finally {
      this.polling = false;
    }
  }

  private async fetch(places: readonly Place[]): Promise<void> {
    await Promise.all(
      places.map(async (p) => {
        try {
          const all = await this.source.gauges(boxAround(p));
          this.near.set(p.id, all.filter((g) => haversineMiles(p.coord, g.coord) <= RIVER_MI));
        } catch {
          // kept as it was
        }
      })
    );
  }

  private async notices(watched: readonly Place[]): Promise<RiverNotice[]> {
    // Each gauge once, with its nearest watched place.
    const gauges = new Map<string, { gauge: Gauge; place: Place; miles: number }>();
    for (const place of watched) {
      for (const gauge of this.near.get(place.id) ?? []) {
        const miles = haversineMiles(place.coord, gauge.coord);
        const had = gauges.get(gauge.id);
        if (!had || miles < had.miles) gauges.set(gauge.id, { gauge, place, miles });
      }
    }
    for (const id of this.told.keys()) if (!gauges.has(id)) this.told.delete(id);

    const out: { gauge: Gauge; place: Place; change: RiverChange }[] = [];
    for (const { gauge, place } of gauges.values()) {
      const level = levelOf(gauge);
      if (level === null) continue; // unknown: as it was
      const was = this.told.get(gauge.id) ?? { level: 0, flooded: false };
      const floodingNow = (gauge.observed?.level ?? 0) > 0;
      if (level > was.level) {
        out.push({ gauge, place, change: { kind: "rise", first: was.level === 0 } });
        this.told.set(gauge.id, { level, flooded: was.flooded || floodingNow });
      } else if (level === 0 && was.level > 0) {
        out.push({ gauge, place, change: { kind: "over", flooded: was.flooded } });
        this.told.delete(gauge.id);
      } else if (level > 0 && floodingNow && !was.flooded) {
        // The forecast flood has come: told, though no worse than forecast.
        out.push({ gauge, place, change: { kind: "rise", first: true } });
        this.told.set(gauge.id, { level: was.level, flooded: true });
      }
    }
    return Promise.all(out.map(async (n) => ({ ...n, floodStage: n.change.kind === "rise" ? await this.floodStage(n.gauge.id) : null })));
  }

  private async floodStage(id: string): Promise<number | null> {
    if (this.stages.has(id)) return this.stages.get(id)!;
    try {
      const stage = await this.source.floodStage(id);
      this.stages.set(id, stage);
      return stage;
    } catch {
      return null; // said without it; asked again next time
    }
  }
}

/** The National Water Prediction Service's API, for the app. It answers
 *  CORS with *, so no proxy. */
export class WebRiverSource implements RiverSource {
  constructor(
    private readonly base = "https://api.water.noaa.gov/nwps/v1",
    private readonly timeoutMs = 20_000
  ) {}

  private async get(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`NWPS ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  async gauges(b: Box): Promise<Gauge[]> {
    const f = (n: number) => n.toFixed(4);
    const json = await this.get(
      `${this.base}/gauges?bbox.xmin=${f(b.west)}&bbox.ymin=${f(b.south)}&bbox.xmax=${f(b.east)}&bbox.ymax=${f(b.north)}&srid=EPSG_4326`
    );
    const list = typeof json === "object" && json !== null ? (json as { gauges?: unknown }).gauges : null;
    if (!Array.isArray(list)) throw new Error("NWPS: no gauge list");
    return list.map(parseGauge).filter((g): g is Gauge => g !== null);
  }

  async floodStage(id: string): Promise<number | null> {
    const json = await this.get(`${this.base}/gauges/${encodeURIComponent(id)}`);
    const flood = typeof json === "object" && json !== null ? (json as { flood?: { stageUnits?: unknown; categories?: { minor?: { stage?: unknown } } } }).flood : null;
    const stage = flood?.categories?.minor?.stage;
    return flood?.stageUnits === "ft" && typeof stage === "number" && stage > -900 ? stage : null;
  }
}
