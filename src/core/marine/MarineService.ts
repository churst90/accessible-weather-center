import type { LatLon, Place, WeatherAlert } from "../types";
import {
  COASTAL_OFFICES,
  PROBE_RINGS_MI,
  likeliestZone,
  marineText,
  nearestStation,
  periodName,
  ringPoints,
  type MarinePeriod,
  type MarineReport,
  type MarineZone,
  type Tide,
  type TideStation
} from "./marine";

/**
 * Finds a place's coastal waters and reads their forecast, alerts and tides.
 *
 * No land point is in a marine zone, so the waters are found by asking
 * which zone a few points around the place are in, a ring at a time,
 * nearest first. Only places under an office with coastal waters are asked
 * about at all, and the answer is kept, so most places cost nothing.
 *
 * A read that fails keeps what was read before; nothing read yet throws.
 */

/** The parts of NwsClient this uses. */
export interface MarineNws {
  getCoastalZoneAt(coord: LatLon): Promise<MarineZone | null>;
  getCoastalForecast(zoneId: string): Promise<MarinePeriod[]>;
  getZoneAlerts(zoneId: string): Promise<WeatherAlert[]>;
}

export interface TideSource {
  stations(): Promise<TideStation[]>;
  /** High and low tides from `from`, for `hours`. */
  predictions(stationId: string, from: Date, hours: number): Promise<Tide[]>;
}

/** Where found waters are kept between runs. */
export interface ZoneStore {
  get(key: string): MarineZone | null | undefined;
  set(key: string, zone: MarineZone | null): void;
}

const FORECAST_TTL_MS = 30 * 60_000;
const ALERTS_TTL_MS = 5 * 60_000;
const TIDES_TTL_MS = 6 * 60 * 60_000;
/** A read that failed, with nothing kept, is tried again after this. */
const RETRY_MS = 10 * 60_000;
/** Tides told: the next four, about a day. */
const TIDES_TOLD = 4;

function coordKey(c: LatLon): string {
  return `${c.lat.toFixed(3)},${c.lon.toFixed(3)}`;
}

export class MarineService {
  private readonly zones = new Map<string, MarineZone | null>();
  private stationList: Promise<TideStation[]> | null = null;
  private readonly kept = new Map<string, { at: number; value: unknown }>();
  private readonly failed = new Map<string, number>();

  constructor(
    private readonly nws: MarineNws,
    private readonly tideSource: TideSource,
    private readonly store: ZoneStore | null = null,
    private readonly now: () => number = Date.now
  ) {}

  /** The waters found for a place: undefined when not looked for yet,
   *  null when there are none near. */
  knownZone(place: Place): MarineZone | null | undefined {
    const key = coordKey(place.coord);
    return this.zones.has(key) ? this.zones.get(key) : this.store?.get(key);
  }

  /** The place's waters; null inland. `office` is the place's forecast
   *  office, when known. Throws when it can't be told. */
  async zoneFor(place: Place, office: string | null): Promise<MarineZone | null> {
    const key = coordKey(place.coord);
    const known = this.knownZone(place);
    if (known !== undefined) {
      this.zones.set(key, known);
      return known;
    }
    const zone = office !== null && !COASTAL_OFFICES.has(office) ? null : await this.probe(place.coord);
    this.zones.set(key, zone);
    this.store?.set(key, zone);
    return zone;
  }

  private async probe(at: LatLon): Promise<MarineZone | null> {
    let failed = false;
    for (const miles of PROBE_RINGS_MI) {
      const found = await Promise.all(
        ringPoints(at, miles).map((p) =>
          this.nws.getCoastalZoneAt(p).catch(() => {
            failed = true;
            return null;
          })
        )
      );
      const zone = likeliestZone(found);
      if (zone) return zone;
    }
    // A ring not fully read might have had water: not known to be inland.
    if (failed) throw new Error("Marine zones could not be read");
    return null;
  }

  /** Read fresh, or kept when fresh enough; kept, however old, when the
   *  read fails; and throws only with nothing kept. */
  private async keep<T>(key: string, ttlMs: number, read: () => Promise<T>): Promise<T> {
    const hit = this.kept.get(key);
    if (hit && this.now() - hit.at < ttlMs) return hit.value as T;
    // Great Lakes, Alaska and Marianas waters have no forecast here: a
    // failed read is not asked again at every turn of the loop.
    const failed = this.failed.get(key);
    if (!hit && failed !== undefined && this.now() - failed < RETRY_MS) throw new Error(`${key}: not read`);
    try {
      const value = await read();
      this.kept.set(key, { at: this.now(), value });
      this.failed.delete(key);
      return value;
    } catch (err) {
      this.failed.set(key, this.now());
      if (hit) return hit.value as T;
      throw err;
    }
  }

  private async stations(): Promise<TideStation[]> {
    if (!this.stationList) {
      this.stationList = this.tideSource.stations();
      this.stationList.catch(() => {
        this.stationList = null;
      });
    }
    return this.stationList;
  }

  private async tides(place: Place): Promise<{ station: TideStation | null; tides: Tide[] }> {
    const station = nearestStation(await this.stations(), place.coord);
    if (!station) return { station: null, tides: [] };
    const all = await this.keep(`tides:${station.id}`, TIDES_TTL_MS, () =>
      this.tideSource.predictions(station.id, new Date(this.now() - 3_600_000), 36)
    );
    const now = this.now();
    return { station, tides: all.filter((t) => t.time.getTime() > now).slice(0, TIDES_TOLD) };
  }

  /** The waters' report; null inland. Throws when the forecast can't be
   *  read; alerts and tides that can't are left out. */
  async report(place: Place, office: string | null): Promise<MarineReport | null> {
    const zone = await this.zoneFor(place, office);
    if (!zone) return null;
    const [periods, alerts, tides] = await Promise.all([
      this.keep(`forecast:${zone.id}`, FORECAST_TTL_MS, async () =>
        (await this.nws.getCoastalForecast(zone.id)).map((p) => ({ name: periodName(p.name), text: marineText(p.text) }))
      ),
      this.keep(`alerts:${zone.id}`, ALERTS_TTL_MS, () => this.nws.getZoneAlerts(zone.id)).catch(() => []),
      this.tides(place).catch(() => ({ station: null, tides: [] as Tide[] }))
    ]);
    return { zone, periods, alerts, station: tides.station, tides: tides.tides };
  }
}

/** Found waters kept in the browser's storage for a month, so a place
 *  isn't probed at every start. */
export class LocalZoneStore implements ZoneStore {
  private static readonly KEY = "awc.marineZones.v1";
  private static readonly MAX_AGE_MS = 30 * 86_400_000;

  private read(): Record<string, { zone: MarineZone | null; at: number }> {
    try {
      const raw = localStorage.getItem(LocalZoneStore.KEY);
      const v: unknown = raw ? JSON.parse(raw) : {};
      return typeof v === "object" && v !== null ? (v as Record<string, { zone: MarineZone | null; at: number }>) : {};
    } catch {
      return {};
    }
  }

  get(key: string): MarineZone | null | undefined {
    const hit = this.read()[key];
    if (!hit || typeof hit.at !== "number" || Date.now() - hit.at > LocalZoneStore.MAX_AGE_MS) return undefined;
    const z = hit.zone;
    if (z === null) return null;
    return typeof z?.id === "string" && typeof z.name === "string" ? { id: z.id, name: z.name } : undefined;
  }

  set(key: string, zone: MarineZone | null): void {
    try {
      const all = this.read();
      all[key] = { zone, at: Date.now() };
      localStorage.setItem(LocalZoneStore.KEY, JSON.stringify(all));
    } catch {
      // kept for this run only
    }
  }
}

/** NOAA's tide predictions (CO-OPS). It answers CORS with *. */
export class WebTideSource implements TideSource {
  constructor(
    private readonly base = "https://api.tidesandcurrents.noaa.gov",
    private readonly timeoutMs = 20_000
  ) {}

  private async get(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`CO-OPS ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  async stations(): Promise<TideStation[]> {
    const json = await this.get(`${this.base}/mdapi/prod/webapi/stations.json?type=tidepredictions`);
    const list = typeof json === "object" && json !== null ? (json as { stations?: unknown }).stations : null;
    if (!Array.isArray(list)) throw new Error("CO-OPS: no station list");
    return list.flatMap((v: unknown) => {
      const s = v as { id?: unknown; name?: unknown; lat?: unknown; lng?: unknown };
      return typeof s.id === "string" && typeof s.name === "string" && typeof s.lat === "number" && typeof s.lng === "number"
        ? [{ id: s.id, name: s.name.trim(), coord: { lat: s.lat, lon: s.lng } }]
        : [];
    });
  }

  async predictions(stationId: string, from: Date, hours: number): Promise<Tide[]> {
    return parsePredictions(
      await this.get(
        `${this.base}/api/prod/datagetter?product=predictions&datum=MLLW&station=${encodeURIComponent(stationId)}` +
          `&time_zone=gmt&units=english&interval=hilo&format=json&begin_date=${encodeURIComponent(gmt(from))}&range=${hours}` +
          "&application=AccessibleWeatherCenter"
      )
    );
  }
}

/** "20261129 16:30", as CO-OPS takes a time. */
function gmt(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** CO-OPS high/low predictions, in GMT: {"t":"2026-11-29 09:04","v":"2.399","type":"H"}. */
export function parsePredictions(json: unknown): Tide[] {
  const list = typeof json === "object" && json !== null ? (json as { predictions?: unknown }).predictions : null;
  if (!Array.isArray(list)) throw new Error("CO-OPS: no predictions");
  return list.flatMap((v: unknown) => {
    const p = v as { t?: unknown; v?: unknown; type?: unknown };
    if (typeof p.t !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(p.t) || typeof p.v !== "string" || (p.type !== "H" && p.type !== "L")) return [];
    const time = new Date(`${p.t.replace(" ", "T")}:00Z`);
    const feet = Number(p.v);
    return Number.isNaN(time.getTime()) || !Number.isFinite(feet) ? [] : [{ kind: p.type === "H" ? "high" as const : "low" as const, time, feet }];
  });
}
