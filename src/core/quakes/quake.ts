import type { LatLon, Place } from "../types";
import { bearingDeg, haversineMiles } from "../radar/TileMath";
import { formatLocalTime, formatLocalDateTime } from "../time";
import * as said from "../said";
import { fullName } from "../places/placeName";

/**
 * Earthquakes, from the USGS's GeoJSON feeds and its event query
 * (earthquake.usgs.gov). The same features either way: `properties` with
 * the magnitude, place, time and reports, `geometry.coordinates` as
 * [lon, lat, depth in km].
 *
 * What is told is after the fact: a quake has happened, here is where and how
 * big. The USGS posts a quake a few minutes after it, which is too late to
 * warn of shaking; ShakeAlert, which can, reaches people through Wireless
 * Emergency Alerts and phones, not through a feed an app can poll in time.
 * The manual says so.
 *
 * The USGS's own "8 km SW of Tiptonville, Tennessee" is measured from the
 * nearest town. Ours is measured from the user's place, so the town is kept
 * only as "near Tiptonville, Tennessee".
 */

/** PAGER's estimate of the damage, for the largest quakes. */
export type PagerLevel = "green" | "yellow" | "orange" | "red";

export interface Quake {
  /** The USGS's preferred id for the event. */
  id: string;
  /** Every network's id for it: the same quake is often reported by two or
   *  three networks, and the preferred id can change from one to another. */
  ids: string[];
  mag: number;
  /** "earthquake", or what else the network says it was: "quarry blast",
   *  "explosion", "ice quake", "other event". */
  type: string;
  /** The USGS's words for where, as sent. */
  place: string;
  /** Where, said after the distance: "near Tiptonville, Tennessee", or for
   *  a quake far from any town, "Fiji region". */
  near: string;
  time: Date;
  coord: LatLon;
  /** Below the surface; null when the network gave none. Slightly negative
   *  for a quake above sea level, as in the mountains. */
  depthKm: number | null;
  /** How many people reported feeling it ("Did You Feel It?"). */
  felt: number | null;
  /** The strongest shaking those reports describe, on the Mercalli scale. */
  cdi: number | null;
  pager: PagerLevel | null;
  /** In the ocean and large enough that the tsunami warning centers may
   *  have said something. Not itself a tsunami warning. */
  tsunami: boolean;
  /** Reviewed by a seismologist, rather than located automatically. */
  reviewed: boolean;
  url: string | null;
}

const PAGER: readonly PagerLevel[] = ["green", "yellow", "orange", "red"];

/** "CA" and "B.C., MX" are the only short names the USGS uses; every other
 *  state and country is spelled out. */
function expandRegion(s: string): string {
  return s
    .replace(/,\s*B\.C\.,\s*MX$/, ", Baja California, Mexico")
    .replace(/,\s*CA$/, ", California")
    .replace(/,\s*MX$/, ", Mexico");
}

/** "8 km SW of Tiptonville, Tennessee" is "near Tiptonville, Tennessee";
 *  "Off the coast of Aisen, Chile" is "off the coast of Aisen, Chile";
 *  "Fiji region" stays as it is. */
export function nearText(place: string): string {
  const s = place.trim();
  const m = /^\d+(?:\.\d+)?\s*km\s+[NSEW]{1,3}\s+of\s+(.+)$/i.exec(s);
  if (m) return `near ${expandRegion(m[1].trim())}`;
  // "Off the coast of", "South of": a direction reads on from the comma
  // before it, so it's lower-cased; a name like "Fiji region" is not.
  if (/^(off|north|south|east|west|northern|southern|eastern|western|central)\b/i.test(s)) {
    return expandRegion(s.charAt(0).toLowerCase() + s.slice(1));
  }
  return expandRegion(s);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One feature, or null for one without a magnitude, a time or a location. */
export function parseQuake(feature: unknown): Quake | null {
  if (typeof feature !== "object" || feature === null) return null;
  const f = feature as { id?: unknown; properties?: Record<string, unknown>; geometry?: { coordinates?: unknown } };
  const p = f.properties ?? {};
  const coords = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates : [];
  const lon = num(coords[0]);
  const lat = num(coords[1]);
  const mag = num(p.mag);
  const time = num(p.time);
  if (typeof f.id !== "string" || lon === null || lat === null || mag === null || time === null) return null;
  const listed = typeof p.ids === "string" ? p.ids.split(",").filter(Boolean) : [];
  const place = typeof p.place === "string" && p.place.trim() ? p.place.trim() : "location not named";
  const alert = typeof p.alert === "string" ? (p.alert as PagerLevel) : null;
  return {
    id: f.id,
    ids: listed.includes(f.id) ? listed : [f.id, ...listed],
    mag,
    type: typeof p.type === "string" && p.type ? p.type : "earthquake",
    place,
    near: nearText(place),
    time: new Date(time),
    coord: { lat, lon },
    depthKm: num(coords[2]),
    felt: num(p.felt),
    cdi: num(p.cdi),
    pager: alert && PAGER.includes(alert) ? alert : null,
    tsunami: p.tsunami === 1,
    reviewed: p.status === "reviewed",
    url: typeof p.url === "string" ? p.url : null
  };
}

/** A feed or query's features, newest first, each event once. */
export function parseQuakes(geojson: unknown): Quake[] {
  const features = (geojson as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: Quake[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const q = parseQuake(f);
    if (!q || q.ids.some((id) => seen.has(id))) continue;
    for (const id of q.ids) seen.add(id);
    out.push(q);
  }
  return out.sort((a, b) => b.time.getTime() - a.time.getTime());
}

/** Whether two reports are the same event, by any network's id. */
export function sameQuake(a: Quake, b: Quake): boolean {
  return a.ids.some((id) => b.ids.includes(id));
}

/** One decimal, as the USGS shows it: 2.34 is "2.3", 4 is "4.0". */
export function magText(q: Quake): string {
  return q.mag.toFixed(1);
}

/** "Magnitude 3.1", or for anything but an earthquake, "Quarry blast,
 *  magnitude 1.4": a blast is listed, but never as a quake. */
export function kindAndMag(q: Quake): string {
  if (q.type === "earthquake") return `Magnitude ${magText(q)}`;
  return `${q.type.charAt(0).toUpperCase()}${q.type.slice(1)}, magnitude ${magText(q)}`;
}

export interface QuakeAt {
  quake: Quake;
  /** The watched place it's nearest. */
  place: Place;
  miles: number;
  bearing: number;
}

export function quakeAt(quake: Quake, place: Place): QuakeAt {
  return {
    quake,
    place,
    miles: haversineMiles(place.coord, quake.coord),
    bearing: bearingDeg(place.coord, quake.coord)
  };
}

/** "home" for home, else the place's name: "40 miles south of home". */
function placeName(p: Place): string {
  return p.isHome ? "home" : fullName(p);
}

/** "22 miles south of home"; under a mile, "under a mile from home". */
export function fromText(a: QuakeAt): string {
  const mi = Math.round(a.miles);
  if (mi < 1) return `under a mile from ${placeName(a.place)}`;
  return `${said.miles(mi).speech} ${said.compass(a.bearing).speech} of ${placeName(a.place)}`;
}

/** "4 miles deep"; "under a mile deep" for a shallow one or one above sea
 *  level; "" when the network gave no depth. */
export function depthText(q: Quake): string {
  if (q.depthKm === null) return "";
  const mi = Math.round(q.depthKm * 0.621371);
  return mi < 1 ? "under a mile deep" : `${said.miles(mi).speech} deep`;
}

/** The day at the place, to tell today from yesterday. */
function dayKey(d: Date, timeZone: string | null | undefined): string {
  return formatLocalDateTime(d, timeZone, { year: "numeric", month: "2-digit", day: "2-digit" });
}

/**
 * When, as it is said: "6 minutes ago" within the hour, then "today at
 * 3:12 AM", "yesterday at 3:12 AM", "Tuesday at 3:12 AM" within the week,
 * and "November 14 at 3:12 AM" before that. In the place's zone.
 */
export function whenText(time: Date, now: number, timeZone: string | null | undefined): string {
  const ago = now - time.getTime();
  if (ago >= 0 && ago < 60 * 60_000) {
    const min = Math.floor(ago / 60_000);
    return min < 1 ? "just now" : min === 1 ? "1 minute ago" : `${min} minutes ago`;
  }
  const at = formatLocalTime(time, timeZone);
  const today = new Date(now);
  if (dayKey(time, timeZone) === dayKey(today, timeZone)) return `today at ${at}`;
  if (dayKey(time, timeZone) === dayKey(new Date(now - 24 * 60 * 60_000), timeZone)) return `yesterday at ${at}`;
  if (ago >= 0 && ago < 6 * 24 * 60 * 60_000) {
    return `${formatLocalDateTime(time, timeZone, { weekday: "long" })} at ${at}`;
  }
  return `${formatLocalDateTime(time, timeZone, { month: "long", day: "numeric" })} at ${at}`;
}

function feltText(q: Quake): string {
  if (!q.felt) return "";
  return q.felt === 1 ? "1 person reported feeling it." : `${q.felt.toLocaleString("en-US")} people reported feeling it.`;
}

/**
 * One in Map Navigation's list: "Magnitude 3.1, 22 miles south of home,
 * 4 miles deep, yesterday at 3:12 AM, near Dyersburg, Tennessee. 75 people
 * reported feeling it."
 */
export function quakeBrief(a: QuakeAt, now: number): string {
  const q = a.quake;
  const parts = [kindAndMag(q), fromText(a), depthText(q), whenText(q.time, now, a.place.timeZone), q.near];
  const felt = feltText(q);
  return `${parts.filter(Boolean).join(", ")}.${felt ? ` ${felt}` : ""}`;
}

/** The Mercalli scale's words, I to X and above. */
const MERCALLI = ["not felt", "weak", "weak", "light", "moderate", "strong", "very strong", "severe", "violent", "extreme"];

function roman(n: number): string {
  return ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"][n - 1] ?? String(n);
}

const PAGER_WORDS: Record<PagerLevel, string> = {
  green: "green, little or no damage expected",
  yellow: "yellow, some damage possible",
  orange: "orange, significant damage likely",
  red: "red, extensive damage likely"
};

/** All of it, for Enter: the brief, then the shaking reported, PAGER's
 *  estimate, the tsunami note, and whether a seismologist has reviewed it. */
export function quakeDetail(a: QuakeAt, now: number): string {
  const q = a.quake;
  const out = [quakeBrief(a, now)];
  if (q.cdi !== null && q.cdi >= 1) {
    const level = Math.min(12, Math.round(q.cdi));
    out.push(`Strongest shaking reported: intensity ${roman(level)}, ${MERCALLI[Math.min(level, 10) - 1]}.`);
  }
  if (q.pager) out.push(`USGS impact estimate: ${PAGER_WORDS[q.pager]}.`);
  if (q.tsunami) {
    out.push("It was large enough, and near enough the ocean, for the tsunami warning centers to assess it. That is not a tsunami warning: tsunami.gov has any that were issued.");
  }
  out.push(q.reviewed
    ? "Reviewed by a seismologist."
    : "Located automatically and not yet reviewed, so its size and place may change.");
  return out.join(" ");
}
