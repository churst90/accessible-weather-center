/**
 * The Storm Prediction Center's convective outlooks: the 1-to-5 severe
 * risk for today, tomorrow and the day after, and the chance of each
 * hazard within 25 miles.
 *
 * SPC publishes each layer as GeoJSON beside the outlook page, answering
 * CORS with `*`. Categorical features are MultiPolygons, labeled TSTM,
 * MRGL, SLGT, ENH, MDT and HIGH, with DN 2 to 7; they nest, so a point's
 * risk is the highest that covers it. Probability features are labeled
 * with the chance as a fraction ("0.15"); the "significant" hatching is
 * labeled SIGN, and isn't read here.
 */
import type { LatLon } from "../types";

export type OutlookDay = 1 | 2 | 3;
export const OUTLOOK_DAYS: readonly OutlookDay[] = [1, 2, 3];

export type Hazard = "tornado" | "wind" | "hail" | "any";

/** The layers read for each day: Days 1 and 2 by hazard, Day 3 as any severe. */
export const HAZARD_LAYERS: Record<OutlookDay, ReadonlyArray<{ hazard: Hazard; layer: string }>> = {
  1: [{ hazard: "tornado", layer: "torn" }, { hazard: "wind", layer: "wind" }, { hazard: "hail", layer: "hail" }],
  2: [{ hazard: "tornado", layer: "torn" }, { hazard: "wind", layer: "wind" }, { hazard: "hail", layer: "hail" }],
  3: [{ hazard: "any", layer: "prob" }]
};

/** The lowest category that's a severe risk. TSTM, general thunderstorms, is 2. */
export const MARGINAL = 3;

const RISK_NAMES: Record<number, string> = {
  3: "Marginal Risk",
  4: "Slight Risk",
  5: "Enhanced Risk",
  6: "Moderate Risk",
  7: "High Risk"
};

/** "Slight Risk, level 2 of 5". Below Marginal there's no severe risk. */
export function riskText(level: number): string {
  return level >= MARGINAL ? `${RISK_NAMES[level]}, level ${level - 2} of 5` : "no severe risk";
}

/** "Slight Risk", for "from Slight Risk". */
function riskName(level: number): string {
  return level >= MARGINAL ? RISK_NAMES[level] : "no severe risk";
}

type Ring = ReadonlyArray<readonly [number, number]>;
/** One polygon: its outer ring, then any holes. GeoJSON order, [lon, lat]. */
type Polygon = readonly Ring[];

export interface OutlookArea {
  /** Category DN (2 to 7), or the chance in percent. */
  value: number;
  polygons: Polygon[];
}

export interface OutlookLayer {
  issued: Date;
  /** When it starts: the issuance itself, for Day 1's later updates. */
  valid: Date;
  /** The 12Z end of the convective day it's for: the same for every update
   *  of that day, so the day is known by it. */
  expires: Date;
  areas: OutlookArea[];
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

function date(x: unknown): Date | null {
  if (typeof x !== "string") return null;
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? null : d;
}

function polygonsOf(geometry: unknown): Polygon[] {
  if (!isRecord(geometry) || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates as Polygon];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Polygon[];
  return [];
}

/** A categorical feature's DN, or a probability feature's percent. */
function valueOf(props: Record<string, unknown>, kind: "category" | "probability"): number | null {
  if (kind === "category") {
    const dn = Number(props.DN);
    return Number.isInteger(dn) && dn >= 2 && dn <= 7 ? dn : null;
  }
  const p = Number(props.LABEL);
  return Number.isFinite(p) && p > 0 && p < 1 ? Math.round(p * 100) : null;
}

/**
 * One layer from its GeoJSON, each area valued by `kind`, or by the given
 * reading of a feature's properties (fire.ts). Null when it can't be dated: a day with
 * nothing outlooked anywhere has no features to carry the dates, and the
 * watcher keeps what it had rather than read that as every risk dropped.
 */
export function parseOutlookLayer(
  json: unknown,
  kind: "category" | "probability" | ((props: Record<string, unknown>) => number | null)
): OutlookLayer | null {
  if (!isRecord(json) || !Array.isArray(json.features)) return null;
  let dates: { issued: Date; valid: Date; expires: Date } | null = null;
  const areas: OutlookArea[] = [];
  for (const f of json.features) {
    if (!isRecord(f) || !isRecord(f.properties)) continue;
    const props = f.properties;
    const issued = date(props.ISSUE_ISO);
    const valid = date(props.VALID_ISO);
    const expires = date(props.EXPIRE_ISO);
    if (!dates && issued && valid && expires) dates = { issued, valid, expires };
    const value = typeof kind === "function" ? kind(props) : valueOf(props, kind);
    const polygons = polygonsOf(f.geometry);
    if (value !== null && polygons.length > 0) areas.push({ value, polygons });
  }
  return dates ? { ...dates, areas } : null;
}

/** Even-odd across every ring of a polygon, so a hole is outside it. */
function inPolygon(polygon: Polygon, p: LatLon): boolean {
  let inside = false;
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [aLon, aLat] = ring[i];
      const [bLon, bLat] = ring[j];
      if (aLat > p.lat !== bLat > p.lat && p.lon < ((bLon - aLon) * (p.lat - aLat)) / (bLat - aLat) + aLon) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** The highest value of the areas covering a point, or 0 when none does. */
export function valueAt(layer: OutlookLayer, p: LatLon): number {
  let best = 0;
  for (const a of layer.areas) {
    if (a.value > best && a.polygons.some((poly) => inPolygon(poly, p))) best = a.value;
  }
  return best;
}

export interface HazardChance {
  hazard: Hazard;
  percent: number;
}

const HAZARD_NAMES: Record<Hazard, string> = {
  tornado: "tornado",
  wind: "damaging wind",
  hail: "large hail",
  any: "severe storm of any kind"
};

/** "Chance within 25 miles: tornado 5 percent, damaging wind 15 percent." Empty with none. */
export function chancesText(chances: readonly HazardChance[]): string {
  if (chances.length === 0) return "";
  return `Chance within 25 miles: ${chances.map((c) => `${HAZARD_NAMES[c.hazard]} ${c.percent} percent`).join(", ")}.`;
}

/** What a day's outlook is at a place now, and what it was last told as. */
export interface OutlookChange {
  day: OutlookDay;
  /** The convective day's 12Z end. */
  expires: Date;
  level: number;
  /** The level told before for this convective day, or null if never told. */
  was: number | null;
  chances: HazardChance[];
}

function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/**
 * "Today", "Tomorrow", or the weekday. A convective day runs 12Z to 12Z,
 * early morning to early morning across the US, and is named by the UTC
 * date it starts, a day before its end. Compared with today at the place.
 * After local midnight the day before's outlook runs on until 12Z, beside
 * the new day's, so that one is "Tonight": never two called "Today".
 */
export function dayName(expires: Date, now: Date, timeZone: string | null | undefined): string {
  const start = new Date(expires.getTime() - 86_400_000);
  const outlook = dayKey(start, "UTC");
  let today: string;
  try {
    today = dayKey(now, timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    today = dayKey(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  }
  const days = Math.round((Date.parse(outlook) - Date.parse(today)) / 86_400_000);
  if (days < 0) return "Tonight";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(start);
}

/** "Tomorrow: Slight Risk, level 2 of 5.", "Today: raised to Enhanced
 *  Risk, level 3 of 5, from Slight Risk.", "Today: no severe risk now; it
 *  was Marginal Risk." Then the chances, when there's a risk. */
export function changeText(c: OutlookChange, now: Date, timeZone: string | null | undefined): string {
  const day = dayName(c.expires, now, timeZone);
  let what: string;
  if (c.was === null) what = riskText(c.level);
  else if (c.level < MARGINAL) what = `no severe risk now; it was ${riskName(c.was)}`;
  else if (c.was < MARGINAL) what = riskText(c.level);
  else what = `${c.level > c.was ? "raised" : "lowered"} to ${riskText(c.level)}, from ${riskName(c.was)}`;
  const chances = c.level >= MARGINAL ? chancesText(c.chances) : "";
  return `${day}: ${what}.${chances ? ` ${chances}` : ""}`;
}
