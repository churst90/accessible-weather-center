/**
 * Hurricanes, tropical storms and depressions: the National Hurricane
 * Center's advisory position and five-day forecast track, as NOAA's
 * tropical map service gives them.
 *
 * Each active storm has a "Forecast Points" layer, one point per forecast
 * time: tau 0 is where the center is at the advisory, then 12, 24, 36, 48,
 * 72, 96 and 120 hours on. The fields are the NHC's GIS ones: stormname
 * ("Hurricane Melissa"), stormtype (TD, TS, HU, MH, STS, PTC …), ssnum (the
 * Saffir-Simpson category), maxwind and gust in knots, tcdir and tcspd the
 * motion in degrees and knots (9999 where not forecast), validtime "DD/HHMM"
 * in UTC, advdate the advisory's own local time ("500 PM EDT Tue Oct 28
 * 2025").
 */
import type { LatLon, Place } from "../types";
import { bearingDeg, haversineMiles } from "../radar/TileMath";
import { hourInZone } from "../time";
import { placesText } from "../alerts/FavoriteAlertWatcher";

export interface TrackPoint {
  coord: LatLon;
  time: Date;
  /** The development label at that time: D, S, H, M, or others not named here. */
  dev: string;
}

export interface Storm {
  /** Basin and number, "AL13": the same from depression to post-tropical. */
  id: string;
  /** "Hurricane Melissa", "Tropical Depression Thirteen". */
  name: string;
  /** TD, TS, HU, MH …, with the category: what a change of class compares. */
  type: string;
  /** Saffir-Simpson category, 1 to 5, for a hurricane; else 0. */
  category: number;
  advisory: string;
  /** Knots. */
  maxWind: number;
  /** Degrees toward, and knots, when known. */
  heading: number | null;
  speed: number | null;
  /** From the advisory position on, soonest first. Never empty. */
  track: TrackPoint[];
}

const KNOT_MPH = 1.150779;

/** Knots to miles an hour, to the nearest 5 as the NHC says winds. */
export function windMph(knots: number): number {
  return Math.round((knots * KNOT_MPH) / 5) * 5;
}

/** Knots to miles an hour, whole, as the NHC says motion. */
export function speedMph(knots: number): number {
  return Math.round(knots * KNOT_MPH);
}

const POINTS16 = [
  "north", "north-northeast", "northeast", "east-northeast",
  "east", "east-southeast", "southeast", "south-southeast",
  "south", "south-southwest", "southwest", "west-southwest",
  "west", "west-northwest", "northwest", "north-northwest"
];

/** Sixteen points, as the NHC gives a storm's motion. */
export function compass16(deg: number): string {
  return POINTS16[((Math.round(deg / 22.5) % 16) + 16) % 16];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

interface AdvisoryDate {
  year: number;
  month: number;
  day: number;
}

/** The advisory's local date, from "500 PM EDT Tue Oct 28 2025". */
function advisoryDate(advdate: string): AdvisoryDate | null {
  const m = /\b([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s+(\d{4})\s*$/.exec(advdate.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  return month < 0 ? null : { year: Number(m[3]), month, day: Number(m[2]) };
}

/** "28/1800" in UTC, in whichever month puts it nearest the advisory: a
 *  forecast point five days on can fall in the next month, and an
 *  advisory late on the 31st, local time, is already the 1st in UTC. */
function validTime(s: string, ref: AdvisoryDate): Date | null {
  const m = /^(\d{1,2})\/(\d{2})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const at = (month: number) => Date.UTC(ref.year, month, Number(m[1]), Number(m[2]), Number(m[3]));
  const issued = Date.UTC(ref.year, ref.month, ref.day, 12);
  const best = [ref.month - 1, ref.month, ref.month + 1]
    .map(at)
    .sort((a, b) => Math.abs(a - issued) - Math.abs(b - issued))[0];
  return new Date(best);
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

/** A property by name in any case: the map service's are lower case, the
 *  NHC's own files upper. */
function lowerKeys(props: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(props).map(([k, v]) => [k.toLowerCase(), v]));
}

/** A number, or null for missing and the NHC's 9999. */
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n < 9000 ? n : null;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/**
 * The storm in one Forecast Points layer, or null when there's none: a
 * layer for a slot no storm fills is empty.
 */
export function parseStorm(json: unknown): Storm | null {
  if (!isRecord(json) || !Array.isArray(json.features)) return null;
  const rows = json.features
    .filter((f): f is { properties: Record<string, unknown> } => isRecord(f) && isRecord(f.properties))
    .map((f) => lowerKeys(f.properties));
  if (rows.length === 0) return null;
  const first = rows.reduce((a, b) => ((num(b.tau) ?? Infinity) < (num(a.tau) ?? Infinity) ? b : a));
  const ref = advisoryDate(str(first.advdate));
  const basin = str(first.basin).toUpperCase();
  const number = num(first.stormnum);
  const name = str(first.stormname);
  const maxWind = num(first.maxwind);
  if (!ref || !basin || number === null || !name || maxWind === null) return null;
  const track = rows
    .map((r) => {
      const lat = num(r.lat);
      const lon = num(r.lon);
      const time = validTime(str(r.validtime), ref);
      return lat === null || lon === null || !time ? null : { coord: { lat, lon }, time, dev: str(r.dvlbl).toUpperCase() };
    })
    .filter((p): p is TrackPoint => p !== null)
    .sort((a, b) => a.time.getTime() - b.time.getTime());
  if (track.length === 0) return null;
  const type = str(first.stormtype).toUpperCase();
  const ss = num(first.ssnum) ?? 0;
  return {
    id: `${basin}${String(number).padStart(2, "0")}`,
    name,
    type,
    category: type === "HU" || type === "MH" ? Math.max(0, Math.min(5, Math.round(ss))) : 0,
    advisory: str(first.advisnum),
    maxWind,
    heading: num(first.tcdir),
    speed: num(first.tcspd),
    track
  };
}

/** "Hurricane Melissa, category 4". */
export function stormTitle(s: Storm): string {
  return s.category > 0 ? `${s.name}, category ${s.category}` : s.name;
}

/** The title as a sentence's subject: "Hurricane Melissa, category 4, is …". */
export function stormSubject(s: Storm): string {
  return s.category > 0 ? `${stormTitle(s)},` : s.name;
}

/** Where the center passes nearest a place, and when. */
export interface Nearest {
  miles: number;
  time: Date;
  /** From the place to the center, degrees. */
  bearing: number;
  dev: string;
}

/** Hour steps along the track, straight between forecast points: the
 *  points are 12 to 24 hours apart, a few hundred miles at most. */
export function nearestApproach(s: Storm, at: LatLon): Nearest {
  let best: Nearest | null = null;
  const consider = (coord: LatLon, time: Date, dev: string) => {
    const miles = haversineMiles(at, coord);
    if (!best || miles < best.miles) best = { miles, time, bearing: bearingDeg(at, coord), dev };
  };
  const t = s.track;
  consider(t[0].coord, t[0].time, t[0].dev);
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1];
    const b = t[i];
    const hours = Math.max(1, Math.round((b.time.getTime() - a.time.getTime()) / 3_600_000));
    for (let h = 1; h <= hours; h++) {
      const f = h / hours;
      const coord = { lat: a.coord.lat + (b.coord.lat - a.coord.lat) * f, lon: a.coord.lon + (b.coord.lon - a.coord.lon) * f };
      consider(coord, new Date(a.time.getTime() + (b.time.getTime() - a.time.getTime()) * f), f < 0.5 ? a.dev : b.dev);
    }
  }
  return best as unknown as Nearest;
}

/** The distance bands a storm is told at: first within the widest, again
 *  each time it's forecast nearer one. */
export const BANDS_MI = [500, 250, 100] as const;

/** The narrowest band the miles fall in, as an index into BANDS_MI, or -1
 *  for none. */
export function bandOf(miles: number): number {
  let band = -1;
  BANDS_MI.forEach((limit, i) => {
    if (miles <= limit) band = i;
  });
  return band;
}

/** "about 620 miles": to the nearest 10, or 5 near. */
export function aboutMiles(miles: number): string {
  const step = miles < 50 ? 5 : 10;
  return `about ${Math.max(step, Math.round(miles / step) * step).toLocaleString("en-US")} miles`;
}

const DEV_WORDS: Record<string, string> = {
  D: "a tropical depression",
  S: "a tropical storm",
  H: "a hurricane",
  M: "a major hurricane"
};

function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function zoneOr(timeZone: string | null | undefined): string {
  const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timeZone) return fallback;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return fallback;
  }
}

/** "this afternoon", "tonight", "after midnight tonight", "Thursday
 *  evening": a time ahead, at the place. */
export function whenAhead(time: Date, now: Date, timeZone: string | null | undefined): string {
  const tz = zoneOr(timeZone);
  const days = Math.round((Date.parse(dayKey(time, tz)) - Date.parse(dayKey(now, tz))) / 86_400_000);
  const hour = hourInZone(time, tz);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: tz }).format(time);
  const day = days <= 0 ? "this" : days === 1 ? "tomorrow" : weekday;
  // Before dawn tomorrow is still tonight to a listener.
  if (hour < 5) return days === 1 ? "after midnight tonight" : `early ${day} morning`;
  if (hour < 12) return `${day} morning`;
  if (hour < 17) return `${day} afternoon`;
  if (hour < 21) return `${day} evening`;
  return day === "this" ? "tonight" : `${day} night`;
}

/** What the place is told about a storm. */
export interface StormAt {
  place: Place;
  /** Now, from the place to the center. */
  miles: number;
  bearing: number;
  nearest: Nearest;
}

export function stormAt(s: Storm, place: Place): StormAt {
  const now = s.track[0];
  return {
    place,
    miles: haversineMiles(place.coord, now.coord),
    bearing: bearingDeg(place.coord, now.coord),
    nearest: nearestApproach(s, place.coord)
  };
}

/** "Its center is about 620 miles south-southeast of Miami, FL, moving
 *  north-northeast at 8 miles an hour, with top winds of 145 miles an hour."
 *  The place is named again so the direction can't be taken for its heading. */
export function whereText(s: Storm, a: StormAt): string {
  const where = `Its center is ${aboutMiles(a.miles)} ${compass16(a.bearing)} of ${placesText([a.place])}`;
  let moving = "";
  if (s.speed !== null && speedMph(s.speed) < 2) moving = ", nearly stationary";
  else if (s.speed !== null && s.heading !== null) moving = `, moving ${compass16(s.heading)} at ${speedMph(s.speed)} miles an hour`;
  return `${where}${moving}, with top winds of ${windMph(s.maxWind)} miles an hour.`;
}

/** Hours ahead before the nearest point is a forecast, not the advisory's own. */
const AHEAD_MS = 3 * 3_600_000;
/** Within this, the center is said to pass over or near the place. */
export const OVER_MI = 25;

/** "Forecast to pass nearest Thursday evening, about 60 miles west of
 *  Miami, FL, as a hurricane." Empty when it's nearest now. */
export function nearestText(s: Storm, a: StormAt, now: Date): string {
  const n = a.nearest;
  if (n.time.getTime() - s.track[0].time.getTime() < AHEAD_MS || n.miles >= a.miles - 5) return "";
  const when = whenAhead(n.time, now, a.place.timeZone);
  const as = DEV_WORDS[n.dev] ? `, as ${DEV_WORDS[n.dev]}` : "";
  if (n.miles <= OVER_MI) return `Its center is forecast to pass over or very near ${placesText([a.place])} ${when}${as}.`;
  return `Forecast to pass nearest ${when}, ${aboutMiles(n.miles)} ${compass16(n.bearing)} of ${placesText([a.place])}${as}.`;
}
