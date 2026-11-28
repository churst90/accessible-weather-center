import type { LatLon } from "../types";
import { formatLocalDateTime, formatLocalTime } from "../time";
import type { Night } from "./astro";

/**
 * The northern lights, from NOAA's Space Weather Prediction Center: its
 * planetary K index, observed for the past week and forecast three days
 * ahead in three-hour blocks (services.swpc.noaa.gov, CORS `*`).
 *
 * Kp runs 0 to 9. How far from the pole the aurora reaches goes by the
 * magnetic latitude, not the map's: the magnetic pole sits over northern
 * Canada, so Seattle and Minneapolis are nearer it than Rome is at the same
 * latitude. `kpNeeded` is a rule of thumb fitted to SWPC's chart of where
 * the aurora's edge lies at each Kp, moved four degrees south for an aurora
 * seen low on the horizon rather than overhead. It is said as "usually".
 */

export type KpKind = "observed" | "estimated" | "predicted";

export interface KpBlock {
  /** The start of the three hours. */
  start: Date;
  kp: number;
  kind: KpKind;
}

const BLOCK_MS = 3 * 60 * 60_000;

/** SWPC's noaa-planetary-k-index-forecast.json: rows of time_tag (UTC, no
 *  zone), kp and observed. Anything else is skipped. */
export function parseKp(json: unknown): KpBlock[] {
  if (!Array.isArray(json)) return [];
  const out: KpBlock[] = [];
  for (const r of json) {
    if (typeof r !== "object" || r === null) continue;
    const row = r as { time_tag?: unknown; kp?: unknown; observed?: unknown };
    if (typeof row.time_tag !== "string" || typeof row.kp !== "number" || !Number.isFinite(row.kp)) continue;
    const start = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(row.time_tag) ? row.time_tag : `${row.time_tag}Z`);
    if (Number.isNaN(start.getTime())) continue;
    const kind: KpKind = row.observed === "observed" || row.observed === "estimated" ? row.observed : "predicted";
    out.push({ start, kp: row.kp, kind });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** The geomagnetic north pole, IGRF-14 for 2025. */
const POLE = { lat: 80.85, lon: -72.68 };
const rad = (d: number) => (d * Math.PI) / 180;

/** Degrees from the magnetic equator, by the dipole. */
export function magneticLatitude(c: LatLon): number {
  const s = Math.sin(rad(c.lat)) * Math.sin(rad(POLE.lat)) +
    Math.cos(rad(c.lat)) * Math.cos(rad(POLE.lat)) * Math.cos(rad(c.lon - POLE.lon));
  return (Math.asin(Math.max(-1, Math.min(1, s))) * 180) / Math.PI;
}

/** The Kp at which the aurora is usually seen low on the horizon from here.
 *  Above 9, it is seen only in the rarest storms. */
export function kpNeeded(c: LatLon): number {
  return Math.max(0, (62.5 - Math.abs(magneticLatitude(c))) / 2.05);
}

/** The Kp said for here, to the whole number; null where the aurora is
 *  seen only in the rarest storms. */
export function kpThreshold(c: LatLon): number | null {
  const need = kpNeeded(c);
  return need > 9 ? null : Math.round(need);
}

/** The Kp reaches what it takes here. SWPC's 4.67 is "5 minus", so it
 *  counts as 5. */
export function kpReaches(kp: number, c: LatLon): boolean {
  const t = kpThreshold(c);
  return t !== null && kp >= t - 0.34;
}

/** "Kp 4.7", "Kp 5": thirds as SWPC gives them, to one decimal. */
export function kpText(kp: number): string {
  const r = Math.round(kp * 10) / 10;
  return `Kp ${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}`;
}

/** NOAA's G scale, from Kp 5; SWPC counts 4.67, "5 minus", as G1. */
export function stormWords(kp: number): string {
  kp += 0.34;
  if (kp >= 9) return "an extreme geomagnetic storm, G5";
  if (kp >= 8) return "a severe geomagnetic storm, G4";
  if (kp >= 7) return "a strong geomagnetic storm, G3";
  if (kp >= 6) return "a moderate geomagnetic storm, G2";
  if (kp >= 5) return "a minor geomagnetic storm, G1";
  if (kp >= 4) return "active";
  return "quiet";
}

/** The blocks that overlap a span. */
function within(blocks: readonly KpBlock[], from: Date, to: Date): KpBlock[] {
  return blocks.filter((b) => b.start.getTime() < to.getTime() && b.start.getTime() + BLOCK_MS > from.getTime());
}

/** The block now, if the feed has it. */
export function kpNow(blocks: readonly KpBlock[], now: Date): KpBlock | null {
  return blocks.find((b) => b.start.getTime() <= now.getTime() && now.getTime() < b.start.getTime() + BLOCK_MS) ?? null;
}

/** "northern" or "southern", by hemisphere. */
const lights = (c: LatLon) => (c.lat >= 0 ? "northern" : "southern");

/**
 * Tonight's forecast, what it takes here, and what that means; then the
 * days ahead.
 */
export function auroraParagraphs(blocks: readonly KpBlock[], c: LatLon, n: Night, placeName: string, tz: string | null | undefined): string[] {
  const from = n.dark ?? n.start;
  const to = n.dawn ?? n.end;
  const tonight = within(blocks, from, to);
  const out: string[] = [];
  const need = kpThreshold(c);
  const side = lights(c);
  if (tonight.length === 0) {
    out.push("The geomagnetic forecast doesn't reach tonight yet.");
  } else {
    const top = Math.max(...tonight.map((b) => b.kp));
    const peak = tonight.filter((b) => b.kp >= top - 0.01);
    const start = peak[0].start.getTime() < from.getTime() ? from : peak[0].start;
    const endBlock = peak[peak.length - 1].start.getTime() + BLOCK_MS;
    const end = endBlock > to.getTime() ? to : new Date(endBlock);
    const hour = (d: Date) => formatLocalTime(d, tz, { hour: "numeric", minute: "2-digit" });
    out.push(`Tonight's geomagnetic activity peaks at ${kpText(top)}, ${stormWords(top)}, from ${hour(start)} to ${hour(end)}.`);
    const dir = side === "northern" ? "north" : "south";
    if (need === null) {
      out.push(`From ${placeName} the ${side} lights are seen only in the rarest, strongest storms, so they're unlikely tonight.`);
    } else if (need <= 1) {
      out.push(`${placeName} is under the auroral oval: the ${side} lights can show on any clear, dark night, brighter the higher the Kp.`);
    } else if (kpReaches(top, c)) {
      out.push(`From ${placeName} the ${side} lights usually take about ${kpText(need)}, so they may be seen low in the ${dir}ern sky, away from city lights. A phone camera often shows more than the eye.`);
    } else if (top >= need - 1.34) {
      const needText = `From ${placeName} the ${side} lights usually take about ${kpText(need)}`;
      out.push(`${needText}. That's close: look low to the ${dir} from somewhere dark, though they may not show.`);
    } else {
      out.push(`From ${placeName} the ${side} lights usually take about ${kpText(need)}, so they're unlikely tonight.`);
    }
  }
  const ahead = blocks.filter((b) => b.kind === "predicted" && b.start.getTime() >= to.getTime());
  if (ahead.length > 0) {
    const top = ahead.reduce((a, b) => (b.kp > a.kp ? b : a));
    const day = formatLocalDateTime(top.start, tz, { weekday: "long" });
    const words = stormWords(top.kp);
    out.push(`The next three days peak at ${kpText(top.kp)}${words === "quiet" || words === "active" ? "" : `, ${words}`}, on ${day}.`);
  }
  return out;
}
