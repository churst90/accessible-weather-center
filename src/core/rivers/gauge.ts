import type { LatLon, Place } from "../types";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { whenAhead } from "../tropical/storm";

/**
 * A river or tide gauge from the National Water Prediction Service, and
 * what's said of its flooding.
 */

/** None, minor, moderate, major. Action stage is not flooding. */
export type FloodLevel = 0 | 1 | 2 | 3;

export interface Reading {
  /** Feet; null when the gauge reads in something else. */
  stage: number | null;
  level: FloodLevel;
  time: Date;
}

export interface Gauge {
  /** The NWS location id, "TARN7". */
  id: string;
  /** Spoken: "Tar River at Tarboro". */
  name: string;
  coord: LatLon;
  /** Null when not current, out of service, or no flood stages are set. */
  observed: Reading | null;
  /** The forecast crest; null when there's no current forecast. */
  crest: Reading | null;
}

const LEVELS: Record<string, FloodLevel> = { no_flooding: 0, action: 0, low_threshold: 0, minor: 1, moderate: 2, major: 3 };

export const LEVEL_WORDS = ["no flooding", "minor flooding", "moderate flooding", "major flooding"] as const;
const LEVEL_NAMES = ["none", "minor", "moderate", "major"] as const;

/** "Limestone Creek (AL) near Athens (Capshaw)" → "Limestone Creek near
 *  Athens (Capshaw)"; "Georgetown (in NAVD88)" → "Georgetown": the state
 *  tag and the datum say nothing to a listener. */
export function gaugeName(raw: string): string {
  return raw
    .replace(/\s*\((?:[A-Z]{2}|in [^)]*|[A-Z]{3,5} datum)\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function reading(v: unknown): Reading | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as { primary?: unknown; primaryUnit?: unknown; floodCategory?: unknown; validTime?: unknown };
  const level = typeof r.floodCategory === "string" ? LEVELS[r.floodCategory] : undefined;
  if (level === undefined) return null;
  const time = typeof r.validTime === "string" ? new Date(r.validTime) : null;
  if (!time || Number.isNaN(time.getTime()) || time.getUTCFullYear() < 2000) return null;
  const stage = typeof r.primary === "number" && r.primary > -900 && r.primaryUnit === "ft" ? r.primary : null;
  return { stage, level, time };
}

/** One entry of the NWPS gauge list; null when it can't be placed. */
export function parseGauge(v: unknown): Gauge | null {
  if (typeof v !== "object" || v === null) return null;
  const g = v as { lid?: unknown; name?: unknown; latitude?: unknown; longitude?: unknown; status?: { observed?: unknown; forecast?: unknown } };
  if (typeof g.lid !== "string" || typeof g.name !== "string") return null;
  if (typeof g.latitude !== "number" || typeof g.longitude !== "number") return null;
  return {
    id: g.lid,
    name: gaugeName(g.name),
    coord: { lat: g.latitude, lon: g.longitude },
    observed: reading(g.status?.observed),
    crest: reading(g.status?.forecast)
  };
}

/** The worse of now and the crest; null when neither is known. */
export function levelOf(g: Gauge): FloodLevel | null {
  if (!g.observed && !g.crest) return null;
  return Math.max(g.observed?.level ?? 0, g.crest?.level ?? 0) as FloodLevel;
}

/** "19.5 feet", "14 feet", "minus 0.6 feet": a tide gauge can read below
 *  its datum, and a hyphen may be read as "dash", or not at all. */
export function feet(stage: number): string {
  const n = Math.round(stage * 10) / 10;
  const abs = Math.abs(n);
  return `${n < 0 ? "minus " : ""}${abs.toLocaleString("en-US")} ${abs === 1 ? "foot" : "feet"}`;
}

export type RiverChange =
  /** Flooding, or forecast to, for the first time or worse than told. */
  | { kind: "rise"; first: boolean }
  /** Neither flooding nor forecast to; `flooded` when it had been told flooding. */
  | { kind: "over"; flooded: boolean };

export interface RiverNotice {
  gauge: Gauge;
  /** The nearest watched place. */
  place: Place;
  change: RiverChange;
  /** Minor flood stage, feet, when known. */
  floodStage: number | null;
}

/** The gauge, and the place when the gauge's name doesn't already say it:
 *  "Indian Creek at Madison, near Huntsville, AL", but "Limestone Creek
 *  near Athens, close to Huntsville, AL", never "near" twice. */
function where(n: RiverNotice): string {
  const name = n.gauge.name;
  if (!n.place.label && name.toLowerCase().includes(n.place.name.toLowerCase())) return name;
  return `${name}, ${/ near /i.test(name) ? "close to" : "near"} ${placesText([n.place])}`;
}

/** The crest, when it's ahead and above the gauge now. */
function crestAhead(g: Gauge, now: Date): Reading | null {
  const c = g.crest;
  if (!c || c.stage === null || c.time.getTime() <= now.getTime()) return null;
  if (g.observed?.stage != null && c.stage <= g.observed.stage) return null;
  return c;
}

/** Led with flooding now, or with the forecast: now, unless it's a
 *  forecast raised above flooding already told. */
function ledByNow(n: RiverNotice): boolean {
  const obs = n.gauge.observed;
  if (!obs || obs.level === 0 || n.change.kind !== "rise") return false;
  return n.change.first || obs.level === levelOf(n.gauge);
}

/** "Flood forecast for Tar River at Tarboro: minor flooding, cresting at
 *  19.5 feet Monday morning." The first sentence, and the toast's title. */
function leadText(n: RiverNotice, now: Date): string {
  const g = n.gauge;
  const w = where(n);
  if (n.change.kind === "over") {
    return n.change.flooded
      ? `Flooding over for ${w}: below flood stage, and not forecast to flood again.`
      : `Flood no longer forecast for ${w}.`;
  }
  if (ledByNow(n)) {
    const obs = g.observed!;
    const at = obs.stage !== null ? `, at ${feet(obs.stage)}` : "";
    // "Flooding now for X: major", not "major flooding" twice over.
    const words = LEVEL_NAMES[obs.level];
    return n.change.first ? `Flooding now for ${w}: ${words}${at}.` : `Flooding worse for ${w}: now ${words}${at}.`;
  }
  const words = LEVEL_WORDS[g.crest?.level ?? levelOf(g) ?? 0];
  // A crest passed, or below the water now, is no forecast to give.
  const c = crestAhead(g, now);
  const cresting = c ? `, cresting at ${feet(c.stage!)} ${whenAhead(c.time, now, n.place.timeZone)}` : "";
  return n.change.first ? `Flood forecast for ${w}: ${words}${cresting}.` : `Flood forecast raised for ${w}: ${words}${cresting}.`;
}

/** The sentences after the lead: flood stage, then the crest ahead or the
 *  stage now. */
function detailText(n: RiverNotice, now: Date): string {
  if (n.change.kind === "over") return "";
  const g = n.gauge;
  const out: string[] = [];
  if (n.floodStage !== null) out.push(`Flood stage is ${feet(n.floodStage)}.`);
  const obs = g.observed;
  if (ledByNow(n)) {
    const c = crestAhead(g, now);
    if (c) out.push(`Forecast to crest at ${feet(c.stage!)} ${whenAhead(c.time, now, n.place.timeZone)}${c.level > obs!.level ? `, ${LEVEL_WORDS[c.level]}` : ""}.`);
  } else if (obs && obs.level > 0) {
    out.push(`Now ${LEVEL_WORDS[obs.level]}${obs.stage !== null ? `, at ${feet(obs.stage)}` : ""}.`);
  } else if (obs?.stage != null) {
    out.push(`It's at ${feet(obs.stage)} now.`);
  }
  return out.join(" ");
}

export function riverAnnouncement(n: RiverNotice, now: Date): string {
  return [leadText(n, now), detailText(n, now)].filter(Boolean).join(" ");
}

export function riverToast(n: RiverNotice, now: Date): { title: string; body: string; urgency: "normal" } {
  const body = [detailText(n, now), "From the National Water Prediction Service."].filter(Boolean).join("\n");
  return { title: leadText(n, now), body, urgency: "normal" };
}

/** More than this in one round are said as one summary. */
export const RIVER_NOTICES_SPOKEN = 3;

/** Worst first: flooding now, then forecast, by level; flooding over last. */
function worstFirst(round: readonly RiverNotice[]): RiverNotice[] {
  const rank = (n: RiverNotice) =>
    n.change.kind === "over" ? -1 : (levelOf(n.gauge) ?? 0) * 2 + ((n.gauge.observed?.level ?? 0) > 0 ? 1 : 0);
  return [...round].sort((a, b) => rank(b) - rank(a));
}

/** "Tar River at Tarboro, minor flooding forecast": a notice in a few words. */
function brief(n: RiverNotice): string {
  const w = where(n);
  if (n.change.kind === "over") return `${w}, ${n.change.flooded ? "flooding over" : "flood no longer forecast"}`;
  const obs = n.gauge.observed;
  if (obs && obs.level > 0 && ledByNow(n)) return `${w}, ${LEVEL_WORDS[obs.level]} now`;
  return `${w}, ${LEVEL_WORDS[n.gauge.crest?.level ?? levelOf(n.gauge) ?? 0]} forecast`;
}

/** "5 flood changes at gauges near your places, worst first: St. Johns
 *  River near Sanford, major flooding now; Tar River at Tarboro, …." */
export function riverSummary(round: readonly RiverNotice[]): string {
  return `${round.length} flood changes at gauges near your places, worst first: ${worstFirst(round).map(brief).join("; ")}.`;
}

export function riverSummaryToast(round: readonly RiverNotice[]): { title: string; body: string; urgency: "normal" } {
  const list = worstFirst(round);
  return {
    title: `${round.length} flood changes at gauges near your places`,
    body: [...list.map(brief), "From the National Water Prediction Service."].join("\n"),
    urgency: "normal"
  };
}
