import { degreesToRadians, ecfToLookAngles, eciToEcf, gstime, jday, json2satrec, propagate, shadowFraction, sunPos, type SatRec } from "satellite.js";
import { Body } from "astronomy-engine";
import type { LatLon } from "../types";
import { formatLocalTime } from "../time";
import * as said from "../said";
import { altAz, dayText, observer } from "./astro";

/**
 * The International Space Station's passes, from its orbit as CelesTrak
 * publishes it (celestrak.org, CORS `*`) and satellite.js's SGP4.
 *
 * The station is seen only when it's lit by the sun and the sky below it is
 * dark: in the hour or two after dusk and before dawn. A pass is the part
 * that is both, at least 10 degrees up. One that fades out partway is
 * going into Earth's shadow, and is told as that.
 *
 * Orbit data a few days old still places the station within a few seconds
 * along its path. CelesTrak asks for each set to be fetched no more than
 * every couple of hours; SkyService keeps it half a day.
 */

/** CelesTrak's gp.php?CATNR=25544&FORMAT=json: an array of one OMM. */
export function parseOrbit(json: unknown): SatRec | null {
  const omm = Array.isArray(json) ? json[0] : null;
  if (!omm || typeof omm !== "object") return null;
  try {
    const rec = json2satrec(omm as Parameters<typeof json2satrec>[0]);
    return rec.error ? null : rec;
  } catch {
    return null;
  }
}

/** Days since the orbit's epoch. */
export function orbitAgeDays(rec: SatRec, now: Date): number {
  return jday(now) - rec.jdsatepoch;
}

export interface Pass {
  start: Date;
  startAz: number;
  top: Date;
  topAz: number;
  topAlt: number;
  end: Date;
  endAz: number;
  /** It went into Earth's shadow while still up, rather than setting. */
  intoShadow: boolean;
}

const MIN_ALT = 10;
const STEP_MS = 10_000;

/** Visible passes over `days` from `from`, at least `minTop` degrees up. */
export function passes(rec: SatRec, c: LatLon, from: Date, days = 5, minTop = 15): Pass[] {
  const gd = { latitude: degreesToRadians(c.lat), longitude: degreesToRadians(c.lon), height: 0 };
  const obs = observer(c);
  const out: Pass[] = [];
  let cur: Pass | null = null;
  const until = from.getTime() + days * 24 * 60 * 60_000;
  // The sun's height changes slowly; worked out once a minute, not per step.
  let sunAt = -Infinity;
  let sunDark = false;
  for (let t = from.getTime(); t <= until; t += STEP_MS) {
    const d = new Date(t);
    const pv = propagate(rec, d);
    const pos = pv?.position;
    if (!pos || typeof pos === "boolean") { cur = close(cur, out, false); continue; }
    const look = ecfToLookAngles(gd, eciToEcf(pos, gstime(d)));
    const alt = (look.elevation * 180) / Math.PI;
    if (alt < MIN_ALT) { cur = close(cur, out, false); continue; }
    if (t - sunAt >= 60_000) {
      sunAt = t;
      sunDark = altAz(Body.Sun, obs, d).alt <= -6;
    }
    const lit = shadowFraction(sunPos(jday(d)).rsun, pos) < 1;
    if (!sunDark || !lit) { cur = close(cur, out, sunDark && !lit); continue; }
    const az = (((look.azimuth * 180) / Math.PI) % 360 + 360) % 360;
    if (!cur) cur = { start: d, startAz: az, top: d, topAz: az, topAlt: alt, end: d, endAz: az, intoShadow: false };
    if (alt > cur.topAlt) { cur.top = d; cur.topAz = az; cur.topAlt = alt; }
    cur.end = d;
    cur.endAz = az;
  }
  close(cur, out, false);
  return out.filter((p) => p.topAlt >= minTop && p.end.getTime() - p.start.getTime() >= 60_000);
}

function close(cur: Pass | null, out: Pass[], intoShadow: boolean): null {
  if (cur) {
    cur.intoShadow = intoShadow;
    out.push(cur);
  }
  return null;
}

/**
 * "Thursday, December 3, at 6:12 PM: appears in the west-northwest, climbs
 * to 58 degrees up in the southwest at 6:15 PM, and is gone in the southeast
 * at 6:18 PM." Today and tomorrow are said as that.
 */
export function passText(p: Pass, now: Date, tz: string | null | undefined): string {
  const t = (d: Date) => formatLocalTime(d, tz);
  const dir = (az: number) => said.compass(az).speech;
  const today = dayText(now, now, tz);
  const tomorrow = dayText(new Date(now.getTime() + 24 * 60 * 60_000), now, tz);
  const day = dayText(p.start, now, tz);
  const when = day === today ? "Today at" : day === tomorrow ? "Tomorrow at" : `${day}, at`;
  const peak = Math.round(p.topAlt);
  const gone = p.intoShadow
    ? `fades out in the ${dir(p.endAz)} at ${t(p.end)}, going into Earth's shadow`
    : `is gone in the ${dir(p.endAz)} at ${t(p.end)}`;
  let path: string;
  if (p.top.getTime() === p.start.getTime()) {
    path = `appears ${peak} degrees up in the ${dir(p.startAz)}, its highest, and ${gone}`;
  } else if (p.top.getTime() === p.end.getTime()) {
    path = `appears in the ${dir(p.startAz)}, climbs to ${peak} degrees up, and ${gone}`;
  } else {
    path = `appears in the ${dir(p.startAz)}, climbs to ${peak} degrees up in the ${dir(p.topAz)} at ${t(p.top)}, and ${gone}`;
  }
  return `${when} ${t(p.start)}: ${path}.`;
}
