/**
 * The Storm Prediction Center's fire weather outlooks: where wind and dry
 * air make fires spread, today and tomorrow, and where thunderstorms may
 * start fires with lightning and little rain.
 *
 * Published beside the outlook page as GeoJSON, CORS `*`, for Days 1 and 2
 * only. Two layers a day: `windrh`, labeled ELEV, CRIT and EXTM (Elevated,
 * Critical, Extremely Critical; DN 5, 8, 10), and `dryt`, labeled IDRT and
 * SDRT (isolated and scattered dry thunderstorms). A day with nothing is
 * one feature labeled "No Areas" with an empty geometry, still dated, so
 * it reads as a real nothing, not a failed read. Read from the 2026 archive:
 * ELEV, CRIT, EXTM and IDRT all seen.
 */
import type { LatLon } from "../types";
import { dayName, parseOutlookLayer, valueAt, type OutlookLayer } from "./outlook";

export type FireDay = 1 | 2;
export const FIRE_DAYS: readonly FireDay[] = [1, 2];

/** 1 Elevated, 2 Critical, 3 Extremely Critical. */
const FIRE_LEVELS: Record<string, number> = { ELEV: 1, CRIT: 2, EXTM: 3 };
/** 1 isolated, 2 scattered. */
const DRY_LEVELS: Record<string, number> = { IDRT: 1, SDRT: 2 };
/** By DN, for a feature whose label isn't one of the above. */
const FIRE_DN: Record<number, number> = { 5: 1, 8: 2, 10: 3 };
const DRY_DN: Record<number, number> = { 5: 1, 8: 2 };

const FIRE_NAMES = ["", "Elevated", "Critical", "Extremely Critical"];
const DRY_NAMES = ["", "isolated", "scattered"];

/** One layer, its areas valued 1 to 3 (fire) or 1 to 2 (dry thunderstorms). */
export function parseFireLayer(json: unknown, kind: "fire" | "dry"): OutlookLayer | null {
  const levels = kind === "fire" ? FIRE_LEVELS : DRY_LEVELS;
  const byDn = kind === "fire" ? FIRE_DN : DRY_DN;
  return parseOutlookLayer(json, (props) => {
    const label = typeof props.LABEL === "string" ? props.LABEL.trim().toUpperCase() : "";
    return levels[label] ?? byDn[Number(props.DN)] ?? null;
  });
}

export interface FireLayers {
  fire: OutlookLayer;
  /** Null when the dry thunderstorm layer couldn't be read, or is from
   *  another issuance. */
  dry: OutlookLayer | null;
}

export interface FireLevels {
  fire: number;
  dry: number;
}

export function fireLevelsAt(day: FireLayers, p: LatLon): FireLevels {
  return { fire: valueAt(day.fire, p), dry: day.dry ? valueAt(day.dry, p) : 0 };
}

/** "Critical fire weather, level 2 of 3". */
export function fireRiskText(level: number): string {
  return `${FIRE_NAMES[level]} fire weather, level ${level} of 3`;
}

/** "Isolated dry thunderstorms". */
export function dryText(level: number): string {
  const n = DRY_NAMES[level];
  return `${n[0].toUpperCase()}${n.slice(1)} dry thunderstorms, which can start fires with lightning and little rain`;
}

/** A day's fire outlook at a place now, and what it was last told as. */
export interface FireChange {
  day: FireDay;
  /** The fire day's 12Z end. */
  expires: Date;
  now: FireLevels;
  /** Null if never told. */
  was: FireLevels | null;
}

function fireMoved(now: number, was: number): string {
  if (now === 0) return `No fire weather risk now. It was ${FIRE_NAMES[was]}.`;
  if (was === 0) return `${fireRiskText(now)}.`;
  return `Fire weather ${now > was ? "raised" : "lowered"} from ${FIRE_NAMES[was]} to ${FIRE_NAMES[now]}, level ${now} of 3.`;
}

function dryMoved(now: number, was: number): string {
  if (now === 0) return "No dry thunderstorms now.";
  if (was === 0) return `${dryText(now)}.`;
  return `Dry thunderstorms now ${DRY_NAMES[now]}, ${now > was ? "up" : "down"} from ${DRY_NAMES[was]}.`;
}

/** "Tomorrow: Critical fire weather, level 2 of 3.", "Today: Fire
 *  weather raised from Critical to Extremely Critical, level 3 of 3.",
 *  "Today: No fire weather risk now. It was Elevated." Each part told only
 *  when it's new or changed. */
export function fireChangeText(c: FireChange, now: Date, timeZone: string | null | undefined): string {
  const was = c.was ?? { fire: 0, dry: 0 };
  const parts: string[] = [];
  if (c.now.fire !== was.fire) parts.push(fireMoved(c.now.fire, was.fire));
  if (c.now.dry !== was.dry) parts.push(dryMoved(c.now.dry, was.dry));
  return `${dayName(c.expires, now, timeZone)}: ${parts.join(" ")}`;
}
