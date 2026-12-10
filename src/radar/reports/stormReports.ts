import type { LatLon } from "../../core/types";
import { bearingDeg, haversineMiles } from "../../core/radar/TileMath";
import { compass16 } from "../../core/tropical/storm";
import { formatLocalTime } from "../../core/time";
import { isStateCode, stateName } from "../../core/states";
import { whenText } from "../../core/quakes/quake";
import { hailName } from "../level3/narrate";
import type { NarrationPlace } from "../level3/narrate";
import type { VoiceLine } from "../../audio/voiceLines";

/**
 * Local Storm Reports: what people on the ground told the Weather Service
 * they saw, as the Iowa Environmental Mesonet collects them from every
 * office. Ground truth for what the radar shows, never worded as a warning:
 * it has already happened.
 *
 * Only the kinds a thunderstorm brings are told. Snow, rain, river floods
 * and wind without a storm are in the feed too and left out.
 */

export type ReportKind = "tornado" | "funnel" | "waterspout" | "hail" | "gust" | "damage" | "flashFlood" | "debrisFlow";

export interface StormReport {
  kind: ReportKind;
  /** When it happened, by the report: not when it was sent. */
  at: Date;
  coord: LatLon;
  /** Inches of hail, or the wind in miles an hour. */
  magnitude: number | null;
  qualifier: "measured" | "estimated" | null;
  /** The source as the office gave it: "TRAINED SPOTTER", "Emergency Mngr". */
  source: string;
  /** The town the office measured from: "Stewartville" of "2 NW Stewartville". */
  town: string;
  /** Postal code: "AL". */
  state: string;
  county: string;
  /** The office's remark, as written. */
  remark: string;
}

/** IEM's one-letter type codes. */
const KINDS: Record<string, ReportKind> = {
  T: "tornado", C: "funnel", W: "waterspout", H: "hail", G: "gust", D: "damage", F: "flashFlood", x: "debrisFlow"
};

const KT_TO_MPH = 1.150779;

/** The thunderstorm reports in IEM's GeoJSON; anything malformed is skipped. */
export function parseStormReports(json: unknown): StormReport[] {
  const features = (json as { features?: unknown })?.features;
  if (!Array.isArray(features)) return [];
  const out: StormReport[] = [];
  for (const f of features) {
    const p = (f as { properties?: Record<string, unknown> })?.properties;
    if (!p) continue;
    const kind = KINDS[String(p.type ?? "")];
    const at = new Date(String(p.valid ?? ""));
    const lat = Number(p.lat);
    const lon = Number(p.lon);
    if (!kind || Number.isNaN(at.getTime()) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const unit = String(p.unit ?? "").toUpperCase();
    let magnitude = typeof p.magf === "number" && p.magf > 0 ? p.magf : null;
    if (magnitude !== null && unit.startsWith("KT")) magnitude = Math.round(magnitude * KT_TO_MPH);
    out.push({
      kind,
      at,
      coord: { lat, lon },
      magnitude,
      qualifier: p.qualifier === "M" ? "measured" : p.qualifier === "E" ? "estimated" : null,
      source: String(p.source ?? ""),
      town: townOf(String(p.city ?? "")),
      state: String(p.st ?? p.state ?? ""),
      county: String(p.county ?? ""),
      remark: String(p.remark ?? "")
    });
  }
  return out;
}

const SMALL_WORDS = new Set(["of", "the", "and", "in", "on", "at"]);

/** "Stewartville" of "2 NW Stewartville"; an all-caps name in title case:
 *  "Falls of Rough" of "4 WSW FALLS OF ROUGH". */
export function townOf(city: string): string {
  const town = city.trim().replace(/^\d+(\.\d+)?\s+[NSEW]{1,3}\s+/i, "");
  if (town !== town.toUpperCase()) return town;
  return town.toLowerCase().replace(/[a-z]+/g, (w, i: number) =>
    i > 0 && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1));
}

/** Tornadoes and their kin are told from farther out. */
export const FUNNEL_MI = 50;
/** Hail, wind and flooding are told this close to a place. */
export const REPORT_MI = 30;

const TORNADIC = new Set<ReportKind>(["tornado", "funnel", "waterspout"]);

export function reach(kind: ReportKind): number {
  return TORNADIC.has(kind) ? FUNNEL_MI : REPORT_MI;
}

/** A report from the place nearest it. */
export interface ReportAt {
  report: StormReport;
  place: NarrationPlace;
  miles: number;
  /** From the place to the report, degrees. */
  bearing: number;
}

/** The report from the place nearest it; null with no places. */
export function reportAt(report: StormReport, places: readonly NarrationPlace[]): ReportAt | null {
  let best: ReportAt | null = null;
  for (const place of places) {
    const miles = haversineMiles(place.coord, report.coord);
    if (!best || miles < best.miles) best = { report, place, miles, bearing: bearingDeg(place.coord, report.coord) };
  }
  return best;
}

const of = (p: NarrationPlace) => (p.isHome ? "you" : p.name);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Hail 1.75 inches, golf ball size"; "Thunderstorm wind gust of 56 miles
 *  an hour, measured". The event first: it decides whether to listen on. */
export function eventWords(r: StormReport, withQualifier = true): string {
  const q = withQualifier && r.qualifier ? `, ${r.qualifier}` : "";
  switch (r.kind) {
    case "tornado": return "Tornado";
    case "funnel": return "Funnel cloud";
    case "waterspout": return "Waterspout";
    case "flashFlood": return "Flash flooding";
    case "debrisFlow": return "Debris flow";
    case "hail": {
      if (r.magnitude === null) return "Hail";
      const size = r.magnitude === 1 ? "1 inch" : `${r.magnitude} inches`;
      const name = hailName(r.magnitude);
      return `Hail ${size}${name ? `, ${name} size` : ""}`;
    }
    case "gust":
      return r.magnitude === null ? "Thunderstorm wind gust" : `Thunderstorm wind gust of ${plural(Math.round(r.magnitude), "mile", "miles")} an hour${q}`;
    case "damage":
      return r.magnitude === null ? "Thunderstorm wind damage"
        : `Thunderstorm wind damage, wind ${r.qualifier ?? "about"} ${plural(Math.round(r.magnitude), "mile", "miles")} an hour`;
  }
}

/** The event before "reported", with a comma if it has a clause of its own:
 *  "Hail 1 inch, quarter size, reported". */
function eventLead(r: StormReport): string {
  const e = eventWords(r);
  return e.includes(",") ? `${e},` : e;
}

/** Smaller hail and slower gusts are reported too, and are no news. */
export const MIN_HAIL_IN = 0.75;
export const MIN_GUST_MPH = 50;

/** Worth telling: hail from a penny up, a gust from MIN_GUST_MPH; the rest
 *  whatever their size, and these two when the size isn't given. */
export function worthTelling(r: StormReport): boolean {
  if (r.magnitude === null) return true;
  if (r.kind === "hail") return r.magnitude >= MIN_HAIL_IN;
  if (r.kind === "gust") return r.magnitude >= MIN_GUST_MPH;
  return true;
}

/** "8 miles west of you"; "under a mile from Paducah". */
export function whereWords(a: ReportAt): string {
  const mi = Math.round(a.miles);
  if (mi < 1) return `under a mile from ${of(a.place)}`;
  return `${plural(mi, "mile", "miles")} ${compass16(a.bearing)} of ${of(a.place)}`;
}

/** "near Trio, Alabama"; "" when the town is the place itself. */
export function nearWords(a: ReportAt): string {
  const town = a.report.town;
  if (!town || a.place.name.toLowerCase().startsWith(town.toLowerCase())) return "";
  return a.report.state ? `near ${town}, ${stateName(a.report.state)}` : `near ${town}`;
}

/** Who sent it, as people say it. Kept to what the offices use. */
const SOURCES: Record<string, string> = {
  "TRAINED SPOTTER": "a trained spotter",
  "STORM CHASER": "a storm chaser",
  "EMERGENCY MNGR": "an emergency manager",
  "PUBLIC": "the public",
  "LAW ENFORCEMENT": "law enforcement",
  "911 CALL CENTER": "a 911 call center",
  "AMATEUR RADIO": "an amateur radio operator",
  "FIRE DEPT/RESCUE": "fire and rescue",
  "NWS EMPLOYEE": "a Weather Service employee",
  "OFFICIAL NWS OBS": "the Weather Service",
  "NWS STORM SURVEY": "a Weather Service storm survey",
  "BROADCAST MEDIA": "the media",
  "SOCIAL MEDIA": "social media",
  "NEWSPAPER": "a newspaper",
  "MESONET": "a weather station",
  "ASOS": "an airport weather station",
  "AWOS": "an airport weather station",
  "CO-OP OBSERVER": "a cooperative weather observer",
  "COOP OBSERVER": "a cooperative weather observer",
  "COCORAHS": "a volunteer weather observer",
  "DEPT OF HIGHWAYS": "the highway department",
  "PARK/FOREST SRVC": "park or forest rangers",
  "OTHER FEDERAL": "a federal agency",
  "UTILITY COMPANY": "a utility company",
  "INSURANCE COMPANY": "an insurance company",
  "BUOY": "a buoy",
  "C-MAN STATION": "a coastal weather station"
};

/** "by a trained spotter"; "" for a source we have no words for, rather
 *  than the office's shorthand. */
export function sourceWords(r: StormReport): string {
  const who = SOURCES[r.source.trim().toUpperCase()];
  return who ? `by ${who}` : "";
}

/** A road abbreviation in either case, with its period when the sentence
 *  goes on after it ("Rd. near"); a period that ends the sentence stays. */
function abbr(a: string): RegExp {
  const letters = [...a].map((c) => `[${c}${c.toLowerCase()}]`).join("");
  return new RegExp(`\\b${letters}\\b(\\.(?=\\s+[a-z]))?`, "g");
}

/** Shorthand the offices use in remarks, in words. */
const SHORTHAND: Array<[RegExp, string]> = [
  [/\bTDS\b/gi, "tornado debris signature"],
  [/\bCR\s+(?=\d)/gi, "County Road "],
  [/\bSR\s+(?=\d)/gi, "State Road "],
  [abbr("HWY"), "Highway"],
  [abbr("RD"), "Road"],
  [abbr("DR"), "Drive"],
  [abbr("AVE"), "Avenue"],
  [abbr("BLVD"), "Boulevard"],
  [abbr("PKWY"), "Parkway"],
  [abbr("LN"), "Lane"],
  [/(\d)\s*MPH\b/gi, "$1 miles an hour"],
  [/\bMPH\b/gi, "miles an hour"],
  [/\bDMG\b/gi, "damage"],
  [/\bTSTM\b/gi, "thunderstorm"],
  [/\bWND\b/gi, "wind"],
  [/\bGST\b/gi, "gust"],
  [/(?<![\d.])1(?:\.0)?"/g, "1 inch"],
  [/(\d+(?:\.\d+)?)"/g, "$1 inches"]
];
const POINTS = "N|NNE|NE|ENE|E|ESE|SE|SSE|S|SSW|SW|WSW|W|WNW|NW|NNW";
const WORDS16: Record<string, string> = {
  N: "north", NNE: "north-northeast", NE: "northeast", ENE: "east-northeast", E: "east", ESE: "east-southeast",
  SE: "southeast", SSE: "south-southeast", S: "south", SSW: "south-southwest", SW: "southwest",
  WSW: "west-southwest", W: "west", WNW: "west-northwest", NW: "northwest", NNW: "north-northwest"
};
/** A remark that tells people what to do would sound like a warning, which a report isn't. */
const INSTRUCTION = /\b(take cover|take shelter|seek shelter|shelter in place|get indoors)\b/i;
/** An airport's coded observation pasted in: no one can listen to that. */
const CODED = /\bRMK\b|\b\d{5}G\d{2}KT\b|\b\d{6}Z\b/i;
/** "ASOS station KPOF Poplar Bluff MO.": the source already says a station measured it. */
const STATION = /^(ASOS|AWOS|MESONET) STATION\b/i;
/** Remarks longer than this are cut at a sentence. */
export const REMARK_CHARS = 250;

/**
 * The remark as it's said: a correction's preamble dropped, "*** 20 FATAL
 * ***" as "20 deaths.", shorthand in words, capitals in sentence case. The
 * sentences that fit REMARK_CHARS; null when none do, when there's nothing
 * to say, or when it reads as an instruction or is coded.
 */
export function remarkWords(r: StormReport): string | null {
  let s = r.remark.replace(/\s+/g, " ").trim();
  if (!/[A-Za-z]{2}/.test(s) || INSTRUCTION.test(s) || CODED.test(s)) return null;
  const letters = s.replace(/[^A-Za-z]/g, "");
  const shouted = letters.length > 0 && letters === letters.toUpperCase();
  // "St. Louis" isn't the end of a sentence.
  s = s.replace(/\b(st|mt|ft)\.\s/gi, "$1\u00a7 ");
  s = s.replace(/^CORRECTS\b[^.]*\.\s*/i, "");
  s = s.replace(/\*{2,}\s*([^*]+?)\s*\*{2,}/g, (_, toll: string) => `${tollWords(toll)}. `);
  s = s.replace(/\*+/g, " ").replace(/\.{2,}/g, ". ").replace(/\s+/g, " ").trim();
  if (shouted) s = sentenceCase(s, r.town);
  for (const [re, words] of SHORTHAND) s = s.replace(re, words);
  s = s.replace(new RegExp(`\\b(\\d+(?:\\.\\d+)?) (${POINTS}) (?!of\\b)(?=[A-Za-z])`, "gi"),
    (_, n: string, dir: string) => `${n} ${n === "1" ? "mile" : "miles"} ${WORDS16[dir.toUpperCase()]} of `);
  s = s.replace(/(\d) ?mi\b\.?/gi, "$1 miles");
  s = s.replace(new RegExp(`\\b(${POINTS}) of\\b`, "gi"), (_, dir: string) => `${WORDS16[dir.toUpperCase()]} of`);
  s = s.replace(/([A-Za-z]+), ?([A-Za-z]{2})\b(?=[.,;)]|$)/g,
    (whole, town: string, st: string) => (isStateCode(st) ? `${town}, ${stateName(st)}` : whole));
  if (s && !/[.!?]$/.test(s)) s += ".";
  const sentences = s.split(/(?<=[.!?])\s+/)
    .map((x) => x.replace(/\u00a7/g, ".").replace(/^[a-z]/, (c) => c.toUpperCase()))
    .filter((x) => x && !STATION.test(x));
  let out = "";
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > REMARK_CHARS) break;
    out = next;
  }
  return out || null;
}

/** "1 FATAL, 2 INJ" as "1 death, 2 injuries". */
function tollWords(toll: string): string {
  return toll.split(/\s*,\s*/).map((part) => {
    const m = /^(\d+)\s+(FATAL|INJ)/i.exec(part);
    if (!m) return part.toLowerCase();
    const n = Number(m[1]);
    return /^F/i.test(m[2]) ? plural(n, "death", "deaths") : plural(n, "injury", "injuries");
  }).join(", ");
}

/** All capitals in sentence case, keeping the town and the ratings capitalized. */
function sentenceCase(s: string, town: string): string {
  let out = s.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase());
  out = out.replace(/\b(ef|f)-?(\d)\b/g, (_, scale: string, n: string) => `${scale.toUpperCase()}${n}`);
  out = out.replace(/\b(us|i)(-|\s)(?=\d)/g, (_, w: string, sep: string) => w.toUpperCase() + sep);
  out = out.replace(/\bnws\b/g, "NWS");
  if (town) out = out.replace(new RegExp(`\\b${town.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), town);
  return out;
}

/** ", " between the clauses that have something to say. */
const clauses = (...parts: string[]) => parts.filter(Boolean).join(", ");

/** The lead, the radar's word on it (radarLink) if any, then the remark:
 *  the facts together, what the office wrote last. */
function told(lead: string, r: StormReport, radar: string): string {
  const remark = remarkWords(r);
  return [lead, radar, remark ? `The report says: ${remark}` : ""].filter(Boolean).join(" ");
}

/**
 * "Tornado reported 8 miles west of you, near Trio, Alabama, 3 minutes
 * ago, by a trained spotter. The report says: Tornado debris signature
 * observed at County Road 29 and Highway 82." `radar` is radarLinkText's.
 */
export function reportAnnouncement(a: ReportAt, now: number, radar = ""): string {
  const r = a.report;
  return told(`${eventLead(r)} reported ${clauses(whereWords(a), nearWords(a), whenText(r.at, now, a.place.timeZone), sourceWords(r))}.`, r, radar);
}

/** A report's identity across fetches, for keeping the selection on it. */
export function reportId(r: StormReport): string {
  return `${r.kind}-${r.at.getTime()}-${r.coord.lat.toFixed(3)}-${r.coord.lon.toFixed(3)}`;
}

/** The town and state as the eye wants them: "near Trio, AL"; "" as nearWords. */
export function nearShort(a: ReportAt): string {
  return nearWords(a) ? `near ${[a.report.town, a.report.state].filter(Boolean).join(", ")}` : "";
}

/** "in Bibb County"; a parish in Louisiana; "" when the office gave none. */
function countyWords(r: StormReport): string {
  const name = townOf(r.county);
  if (!name) return "";
  const st = r.state.trim().toUpperCase();
  if (st === "LA") return `in ${name} Parish`;
  if (st === "AK") return `in ${name}`;
  return `in ${name} County`;
}

/** Map Navigation's line for a report: "Tornado, 8 miles west of you, near
 *  Trio, Alabama, 3 minutes ago, by the Weather Service." */
export function reportBrief(a: ReportAt, now: number): string {
  const r = a.report;
  return `${clauses(eventWords(r), whereWords(a), nearWords(a), whenText(r.at, now, a.place.timeZone), sourceWords(r))}.`;
}

/** Enter in Map Navigation: the announcement with the county and the clock
 *  time as well. */
export function reportDetail(a: ReportAt, now: number, radar = ""): string {
  const r = a.report;
  const when = whenText(r.at, now, a.place.timeZone);
  const clock = when.endsWith(" ago") || when === "just now"
    ? `${when} at ${formatLocalTime(r.at, a.place.timeZone)}`
    : when;
  return told(`${eventLead(r)} reported ${clauses(whereWords(a), nearWords(a), countyWords(r), clock, sourceWords(r))}.`, r, radar);
}

export interface ReportToast {
  title: string;
  body: string;
  urgency: "critical" | "normal";
}

/** The title is short and plain; the body says it all again, since a
 *  notification may be all that's read. */
export function reportToast(a: ReportAt): ReportToast {
  const r = a.report;
  const at = formatLocalTime(r.at, a.place.timeZone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const remark = remarkWords(r);
  return {
    title: `${eventWords(r, false)} reported, ${whereWords(a)}`,
    body: `${eventLead(r)} reported ${clauses(whereWords(a), nearWords(a), `at ${at}`, sourceWords(r))}.` +
      (remark ? `\nThe report says: ${remark}` : ""),
    urgency: r.kind === "tornado" ? "critical" : "normal"
  };
}

/** Beyond tornado reports, this many are spoken in one round; the rest are counted. */
export const OTHERS_SPOKEN = 3;

/** A round as what to say one by one, tornadoes first then nearest, and how many more. */
export function reportRound(round: readonly ReportAt[]): { spoken: ReportAt[]; more: ReportAt[] } {
  const sorted = [...round].sort((a, b) =>
    Number(b.report.kind === "tornado") - Number(a.report.kind === "tornado") || a.miles - b.miles);
  const tornadoes = sorted.filter((a) => a.report.kind === "tornado");
  const others = sorted.filter((a) => a.report.kind !== "tornado");
  return { spoken: [...tornadoes, ...others.slice(0, OTHERS_SPOKEN)], more: others.slice(OTHERS_SPOKEN) };
}

/** "And 4 more storm reports near your places. Map Navigation's Storm
 *  reports mode lists them." */
export function moreReportsText(more: readonly ReportAt[]): string {
  return `And ${plural(more.length, "more storm report", "more storm reports")} near your places. ` +
    "Map Navigation's Storm reports mode lists them.";
}

/** The rest of a round in one notification, a line each. */
export function moreReportsToast(more: readonly ReportAt[]): ReportToast {
  return {
    title: `${plural(more.length, "more storm report", "more storm reports")} near your places`,
    body: more.map((a) => `${eventWords(a.report, false)}, ${whereWords(a)}.`).join("\n") +
      "\nMap Navigation's Storm reports mode lists them.",
    urgency: "normal"
  };
}

/** The sound for a round: a tornado report's if there is one. */
export function reportCue(round: readonly ReportAt[]): "tornadoReport" | "stormReport" | null {
  if (round.length === 0) return null;
  return round.some((a) => a.report.kind === "tornado") ? "tornadoReport" : "stormReport";
}

const REPORT_LINE: Record<ReportKind, VoiceLine> = {
  tornado: "report-tornado", funnel: "report-funnel", waterspout: "report-waterspout", hail: "report-hail",
  gust: "report-gust", damage: "report-damage", flashFlood: "report-flash-flood", debrisFlow: "report-debris-flow"
};

/** The line after a round's sound: a tornado's if there is one, else the one report's, or "Several storm reports nearby." */
export function reportVoice(round: readonly ReportAt[]): VoiceLine[] {
  if (round.length === 0) return [];
  if (round.some((a) => a.report.kind === "tornado")) return ["report-tornado"];
  return [round.length > 1 ? "report-several" : REPORT_LINE[round[0].report.kind]];
}
