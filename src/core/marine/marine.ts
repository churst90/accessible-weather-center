import type { LatLon, Place, WeatherAlert } from "../types";
import { formatLocalDateTime, formatLocalTime } from "../time";
import { untilText } from "../alerts/alertToast";
import { haversineMiles } from "../radar/TileMath";
import { feet } from "../rivers/gauge";

/**
 * The coastal waters next to a place: the National Weather Service's
 * marine forecast for them, what's in effect there, and the tides at the
 * nearest NOAA tide station. What the scene says, and how it's found.
 */

/** A coastal or Great Lakes nearshore waters zone, "GMZ830". */
export interface MarineZone {
  id: string;
  name: string;
}

export interface MarinePeriod {
  /** "Rest Of Today", "Tonight", "Monday". */
  name: string;
  text: string;
}

export interface TideStation {
  id: string;
  name: string;
  coord: LatLon;
}

export interface Tide {
  kind: "high" | "low";
  time: Date;
  /** Above mean lower low water; can be below it. */
  feet: number;
}

export interface MarineReport {
  zone: MarineZone;
  periods: MarinePeriod[];
  /** Marine warnings and advisories in effect for the zone. */
  alerts: WeatherAlert[];
  station: TideStation | null;
  /** The next few, soonest first. */
  tides: Tide[];
}

/** How far out from a place its waters are looked for. */
export const MARINE_MI = 15;
/** How far a tide station may be and still be the place's tides. */
export const TIDE_MI = 10;

/**
 * The forecast offices with coastal or Great Lakes waters, from the NWS
 * zone list (569 zones, 2026-11). Alaska's are AER and ALU in a
 * point's grid, AFC in older answers. A place under any other office has no
 * waters near enough, and is never probed for them.
 */
export const COASTAL_OFFICES: ReadonlySet<string> = new Set(
  ("AER AFC AFG AJK ALU AKQ APX BOX BRO BUF CAR CHS CLE CRP DLH DTX EKA GRB GRR GUM GYX HFO HGX ILM IWX JAX KEY " +
    "LCH LIX LOT LOX LWX MFL MFR MHX MKX MLB MOB MQT MTR OKX PHI PQE PQR PQW SEW SGX SJU STU TAE TBW").split(" ")
);

/** Out from a place, nearest first: water is looked for at each ring in
 *  turn, eight ways round, and the first ring that finds any wins. */
export const PROBE_RINGS_MI = [3, 9, MARINE_MI] as const;

/** A point `miles` out from `from` on `bearing` degrees; near enough at
 *  these distances. */
export function pointOut(from: LatLon, bearing: number, miles: number): LatLon {
  const b = (bearing * Math.PI) / 180;
  const lat = from.lat + (miles / 69) * Math.cos(b);
  const lon = from.lon + (miles / (69 * Math.max(0.2, Math.cos((from.lat * Math.PI) / 180)))) * Math.sin(b);
  return { lat, lon };
}

export function ringPoints(from: LatLon, miles: number): LatLon[] {
  return [0, 45, 90, 135, 180, 225, 270, 315].map((b) => pointOut(from, b, miles));
}

/** Of the zones one ring found, the one found most, then the first. */
export function likeliestZone(found: ReadonlyArray<MarineZone | null>): MarineZone | null {
  const count = new Map<string, { zone: MarineZone; n: number }>();
  for (const z of found) {
    if (!z) continue;
    const had = count.get(z.id);
    count.set(z.id, { zone: z, n: (had?.n ?? 0) + 1 });
  }
  let best: { zone: MarineZone; n: number } | null = null;
  for (const c of count.values()) if (!best || c.n > best.n) best = c;
  return best?.zone ?? null;
}

export function nearestStation(stations: readonly TideStation[], at: LatLon): TideStation | null {
  let best: TideStation | null = null;
  let bestMi = TIDE_MI;
  for (const s of stations) {
    const mi = haversineMiles(at, s.coord);
    if (mi <= bestMi) {
      best = s;
      bestMi = mi;
    }
  }
  return best;
}

const COMPASS: Record<string, string> = {
  N: "north", NNE: "north-northeast", NE: "northeast", ENE: "east-northeast",
  E: "east", ESE: "east-southeast", SE: "southeast", SSE: "south-southeast",
  S: "south", SSW: "south-southwest", SW: "southwest", WSW: "west-southwest",
  W: "west", WNW: "west-northwest", NW: "northwest", NNW: "north-northwest"
};

const DAYS: Record<string, string> = {
  Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday"
};

/** Distances, in nautical miles, as said (in marine text NM is never New
 *  Mexico): "5NM" and "20-60 nm"
 *  would be read "5 N M" and "20 minus 60 N M", or "New Mexico". */
function nauticalMiles(t: string): string {
  return t
    .replace(/\b(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*nm\b/gi, "$1 to $2 nautical miles")
    .replace(/\b(\d+(?:\.\d+)?)\s*nm\b/gi, (_m, n: string) => `${n} nautical ${Number(n) === 1 ? "mile" : "miles"}`)
    .replace(/\bnm\b/gi, "nautical miles");
}

/** "St. Petersburg" as "Saint Petersburg", not "Street"; "Ft." as "Fort". */
export function placeWords(t: string): string {
  return t.replace(/\bSt\.\s*(?=[A-Z])/g, "Saint ").replace(/\bFt\.\s*(?=[A-Z])/g, "Fort ");
}

/** "Coastal waters from Surf City to Cape Fear NC out 20 nautical miles",
 *  "South of Cape Lookout NC to Surf City NC out to 20 nautical miles". */
export function zoneName(raw: string): string {
  return placeWords(nauticalMiles(raw))
    .replace(/^S of\b/, "South of")
    .replace(/^N of\b/, "North of")
    .replace(/\bPt\.\s*/g, "Point ")
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "")
    .trim();
}

/** A forecast as said, not as typed for a teletype: "W winds 5 to 10 kt.
 *  Seas 2 ft." becomes "west winds 5 to 10 knots. Seas 2 feet." */
export function marineText(raw: string): string {
  return nauticalMiles(raw)
    .replace(/\b(\d+(?:\.\d+)?)\s*ft\b\.?/gi, (m, n: string) => `${n} ${Number(n) === 1 ? "foot" : "feet"}${m.endsWith(".") ? "." : ""}`)
    .replace(/\bft\b/gi, "feet")
    .replace(/\b(\d+(?:\.\d+)?)\s*kts?\b/gi, (_m, n: string) => `${n} ${Number(n) === 1 ? "knot" : "knots"}`)
    .replace(/\bkts?\b/gi, "knots")
    .replace(/\b[NSEW]{1,3}\b/g, (d, at: number, all: string) => {
      const word = COMPASS[d];
      // "U.S.": a letter of an abbreviation, not a direction.
      if (!word || all[at - 1] === "." || all[at + d.length] === ".") return d;
      // A sentence that starts with a direction still starts with a capital.
      const start = at === 0 || /[.:]\s*$/.test(all.slice(0, at));
      return start ? word[0].toUpperCase() + word.slice(1) : word;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** "Mon Night" → "Monday Night", "Wed through Thu Night". */
export function periodName(raw: string): string {
  return raw.replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/g, (d: string) => DAYS[d]).trim();
}

function dayKey(d: Date, timeZone: string | null | undefined): string {
  return formatLocalDateTime(d, timeZone, { year: "numeric", month: "numeric", day: "numeric" });
}

/** "9:04 AM", "3:10 AM tomorrow", "1:15 PM Tuesday". */
function tideTime(t: Date, now: Date, timeZone: string | null | undefined): string {
  const time = formatLocalTime(t, timeZone, { hour: "numeric", minute: "2-digit" });
  if (dayKey(t, timeZone) === dayKey(now, timeZone)) return time;
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000), timeZone);
  if (dayKey(t, timeZone) === tomorrow) return `${time} tomorrow`;
  return `${time} ${formatLocalDateTime(t, timeZone, { weekday: "long" })}`;
}

/** "High at 9:04 AM, 2.4 feet; low at 5:25 PM, minus 0.2 feet." */
export function tidesText(tides: readonly Tide[], now: Date, timeZone: string | null | undefined): string {
  const parts = tides.map((t, i) => `${i === 0 ? (t.kind === "high" ? "High" : "Low") : t.kind} at ${tideTime(t.time, now, timeZone)}, ${feet(t.feet)}`);
  return `${parts.join("; ")}.`;
}

/** "Small Craft Advisory until 7:00 PM EST; Gale Watch until 6:00 AM
 *  Tuesday EST." */
export function inEffectText(alerts: readonly WeatherAlert[], now: Date, timeZone: string | null | undefined): string {
  const rank = (a: WeatherAlert) => (/warning/i.test(a.event) ? 0 : /watch/i.test(a.event) ? 1 : /advisory/i.test(a.event) ? 2 : 3);
  return `${[...alerts].sort((a, b) => rank(a) - rank(b)).map((a) => `${a.event} ${untilText(a, timeZone, now).replace(/^Until/, "until")}`).join("; ")}.`;
}

/** One stop of the scene's arrow walk. */
export interface MarineItem {
  label: string;
  text: string;
}

/** In effect, then the forecast periods, then the tides. */
export function marineItems(r: MarineReport, place: Place, now: Date): MarineItem[] {
  const tz = place.timeZone;
  const out: MarineItem[] = [];
  if (r.alerts.length > 0) out.push({ label: "In effect", text: inEffectText(r.alerts, now, tz) });
  for (const p of r.periods) out.push({ label: p.name, text: p.text });
  if (r.station && r.tides.length > 0) out.push({ label: `Tides at ${placeWords(r.station.name)}`, text: tidesText(r.tides, now, tz) });
  return out;
}

/** What's said on arrival: the waters, what's in effect, two periods,
 *  and the tides. */
export function marineSpeech(r: MarineReport, place: Place, now: Date): string {
  const tz = place.timeZone;
  const out = [`Marine forecast for ${zoneName(r.zone.name).replace(/^(Coastal|Waters)\b/, (w) => w.toLowerCase())}.`];
  if (r.alerts.length > 0) out.push(`In effect: ${inEffectText(r.alerts, now, tz)}`);
  // Two periods, today and tonight: the rest are a key away, and marine
  // periods run long with their wave detail.
  for (const p of r.periods.slice(0, 2)) out.push(`${p.name}: ${p.text}`);
  if (r.station && r.tides.length > 0) out.push(`Tides at ${placeWords(r.station.name)}: ${tidesText(r.tides, now, tz)}`);
  return out.join(" ");
}
