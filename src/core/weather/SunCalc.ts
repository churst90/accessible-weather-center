import type { LatLon } from "../types";

export interface SunTimes {
  sunrise: Date;
  sunset: Date;
  /** Day length in minutes */
  dayLengthMin: number;
  /** Solar noon */
  solarNoon: Date;
}

export interface MoonInfo {
  /** 0 = new moon, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter */
  phase: number;
  phaseName: string;
  illuminationPct: number;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Convert a JS Date to Julian Day Number. */
function toJulianDay(d: Date): number {
  return d.getTime() / 86_400_000 + 2_440_587.5;
}

/** Julian century from J2000.0. */
function julianCentury(jd: number): number {
  return (jd - 2_451_545) / 36_525;
}

/** Geometric mean longitude of the sun (degrees). */
function sunGeomMeanLon(t: number): number {
  let l0 = 280.46646 + t * (36_000.76983 + 0.0003032 * t);
  l0 = l0 % 360;
  if (l0 < 0) l0 += 360;
  return l0;
}

/** Geometric mean anomaly of the sun (degrees). */
function sunGeomMeanAnomaly(t: number): number {
  return 357.52911 + t * (35_999.05029 - 0.0001537 * t);
}

/** Eccentricity of Earth's orbit. */
function eccentricity(t: number): number {
  return 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
}

/** Sun equation of center (degrees). */
function sunEqOfCenter(t: number): number {
  const m = sunGeomMeanAnomaly(t) * RAD;
  return (
    Math.sin(m) * (1.9146 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.00029
  );
}

/** Sun true longitude (degrees). */
function sunTrueLon(t: number): number {
  return sunGeomMeanLon(t) + sunEqOfCenter(t);
}

/** Sun apparent longitude (degrees). */
function sunApparentLon(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return sunTrueLon(t) - 0.00569 - 0.00478 * Math.sin(omega * RAD);
}

/** Mean obliquity of the ecliptic (degrees). */
function meanObliquity(t: number): number {
  const seconds =
    21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
  return 23 + (26 + seconds / 60) / 60;
}

/** Corrected obliquity of the ecliptic (degrees). */
function obliquityCorr(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return meanObliquity(t) + 0.00256 * Math.cos(omega * RAD);
}

/** Solar declination (degrees). */
function sunDeclination(t: number): number {
  const e = obliquityCorr(t) * RAD;
  const lambda = sunApparentLon(t) * RAD;
  return Math.asin(Math.sin(e) * Math.sin(lambda)) * DEG;
}

/** Equation of time (minutes). */
function equationOfTime(t: number): number {
  const e = eccentricity(t);
  const l0 = sunGeomMeanLon(t) * RAD;
  const m = sunGeomMeanAnomaly(t) * RAD;
  let y = Math.tan((obliquityCorr(t) * RAD) / 2);
  y *= y;

  const eot =
    y * Math.sin(2 * l0) -
    2 * e * Math.sin(m) +
    4 * e * y * Math.sin(m) * Math.cos(2 * l0) -
    0.5 * y * y * Math.sin(4 * l0) -
    1.25 * e * e * Math.sin(2 * m);

  return eot * 4 * DEG; // radians -> minutes
}

/**
 * Hour angle for sunrise / sunset (degrees).
 * Zenith = 90.833 accounts for atmospheric refraction and solar disc radius.
 */
function hourAngleSunrise(lat: number, decl: number): number {
  const zenith = 90.833;
  const latRad = lat * RAD;
  const declRad = decl * RAD;
  const cosHA =
    (Math.cos(zenith * RAD) - Math.sin(latRad) * Math.sin(declRad)) /
    (Math.cos(latRad) * Math.cos(declRad));

  // Clamp for polar day / polar night
  if (cosHA > 1) return 0; // sun never rises
  if (cosHA < -1) return 180; // sun never sets
  return Math.acos(cosHA) * DEG;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Calculate sunrise, sunset, day length, and solar noon for a given
 * coordinate and date using the NOAA simplified solar position equations.
 */
export function getSunTimes(coord: LatLon, date: Date): SunTimes {
  // Work with the calendar date in UTC
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  // Julian day at noon UTC for the calendar date
  const jd = toJulianDay(new Date(Date.UTC(year, month, day, 12, 0, 0)));
  const t = julianCentury(jd);

  const eot = equationOfTime(t);
  const decl = sunDeclination(t);
  const ha = hourAngleSunrise(coord.lat, decl);

  // Solar noon in minutes from midnight UTC
  const solarNoonMinUTC = 720 - 4 * coord.lon - eot;

  // Sunrise / sunset in minutes from midnight UTC
  const sunriseMinUTC = solarNoonMinUTC - ha * 4;
  const sunsetMinUTC = solarNoonMinUTC + ha * 4;

  // Convert minutes-from-midnight-UTC to Date objects in local time
  const baseMs = Date.UTC(year, month, day);

  const sunrise = new Date(baseMs + sunriseMinUTC * 60_000);
  const sunset = new Date(baseMs + sunsetMinUTC * 60_000);
  const solarNoon = new Date(baseMs + solarNoonMinUTC * 60_000);

  const dayLengthMin = sunsetMinUTC - sunriseMinUTC;

  return { sunrise, sunset, dayLengthMin, solarNoon };
}

/**
 * Calculate moon phase information for a given date using the
 * synodic month method.
 */
export function getMoonInfo(date: Date): MoonInfo {
  // Known new moon reference: January 6, 2000 at 18:14 UTC
  const knownNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const synodicMonth = 29.53058770576; // days

  const daysSinceRef = (date.getTime() - knownNewMoonMs) / 86_400_000;
  let phase = (daysSinceRef % synodicMonth) / synodicMonth;
  if (phase < 0) phase += 1; // handle dates before reference

  // Phase names based on 8 segments
  const phaseNames: string[] = [
    "New Moon",
    "Waxing Crescent",
    "First Quarter",
    "Waxing Gibbous",
    "Full Moon",
    "Waning Gibbous",
    "Last Quarter",
    "Waning Crescent",
  ];

  const segment = Math.floor(phase * 8) % 8;
  const phaseName = phaseNames[segment];

  // Illumination: 0 at new moon, 1 at full moon
  const illuminationPct =
    Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 1000) / 10;

  return { phase: Math.round(phase * 10000) / 10000, phaseName, illuminationPct };
}

export type PrimaryPhase = "new" | "first" | "full" | "last";

export interface MoonPhaseEvent {
  phase: PrimaryPhase;
  /** The instant of the phase, to within about a minute. */
  date: Date;
}

const PHASE_ORDER: PrimaryPhase[] = ["new", "first", "full", "last"];

/**
 * The next `count` primary phases after `from`, in order: what a real
 * almanac printed (the WS4000's "Moon Data" row was New, First, Full and Last
 * with a date under each).
 *
 * getMoonInfo's mean synodic month is fine for "how lit is it tonight", but a
 * mean phase is up to fourteen hours from the true one, which is a wrong date
 * about half the time. These are the true phases, from Meeus, Astronomical
 * Algorithms, chapter 49, without the fourteen planetary terms (each under
 * half a minute): close enough that only a phase within a minute of midnight
 * could land on the wrong date.
 */
export function nextMoonPhases(from: Date, count = 4): MoonPhaseEvent[] {
  const year = 2000 + (from.getTime() - Date.UTC(2000, 0, 1)) / (365.25 * 86_400_000);
  // Start one lunation early, so the first true phase after `from` is never skipped.
  let k = Math.floor((year - 2000) * 12.3685) - 1;
  const out: MoonPhaseEvent[] = [];
  while (out.length < count) {
    for (let q = 0; q < 4 && out.length < count; q++) {
      const date = truePhase(k + q / 4, PHASE_ORDER[q]);
      if (date.getTime() > from.getTime()) out.push({ phase: PHASE_ORDER[q], date });
    }
    k += 1;
  }
  return out;
}

function truePhase(k: number, phase: PrimaryPhase): Date {
  const T = k / 1236.85;
  const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * RAD;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * RAD;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * RAD;
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * RAD;
  const s = Math.sin;

  if (phase === "new" || phase === "full") {
    const n = phase === "new";
    jde +=
      (n ? -0.4072 : -0.40614) * s(Mp) +
      (n ? 0.17241 : 0.17302) * E * s(M) +
      (n ? 0.01608 : 0.01614) * s(2 * Mp) +
      (n ? 0.01039 : 0.01043) * s(2 * F) +
      (n ? 0.00739 : 0.00734) * E * s(Mp - M) -
      (n ? 0.00514 : 0.00515) * E * s(Mp + M) +
      (n ? 0.00208 : 0.00209) * E * E * s(2 * M) -
      0.00111 * s(Mp - 2 * F) -
      0.00057 * s(Mp + 2 * F) +
      0.00056 * E * s(2 * Mp + M) -
      0.00042 * s(3 * Mp) +
      0.00042 * E * s(M + 2 * F) +
      0.00038 * E * s(M - 2 * F) -
      0.00024 * E * s(2 * Mp - M) -
      0.00017 * s(Om) -
      0.00007 * s(Mp + 2 * M) +
      0.00004 * s(2 * Mp - 2 * F) +
      0.00004 * s(3 * M) +
      0.00003 * s(Mp + M - 2 * F) +
      0.00003 * s(2 * Mp + 2 * F) -
      0.00003 * s(Mp + M + 2 * F) +
      0.00003 * s(Mp - M + 2 * F) -
      0.00002 * s(Mp - M - 2 * F) -
      0.00002 * s(3 * Mp + M) +
      0.00002 * s(4 * Mp);
  } else {
    const c = Math.cos;
    jde +=
      -0.62801 * s(Mp) +
      0.17172 * E * s(M) -
      0.01183 * E * s(Mp + M) +
      0.00862 * s(2 * Mp) +
      0.00804 * s(2 * F) +
      0.00454 * E * s(Mp - M) +
      0.00204 * E * E * s(2 * M) -
      0.0018 * s(Mp - 2 * F) -
      0.0007 * s(Mp + 2 * F) -
      0.0004 * s(3 * Mp) -
      0.00034 * E * s(2 * Mp - M) +
      0.00032 * E * s(M + 2 * F) +
      0.00032 * E * s(M - 2 * F) -
      0.00028 * E * E * s(Mp + 2 * M) +
      0.00027 * E * s(2 * Mp + M) -
      0.00017 * s(Om) -
      0.00005 * s(Mp - M - 2 * F) +
      0.00004 * s(2 * Mp + 2 * F) -
      0.00004 * s(Mp + M + 2 * F) +
      0.00004 * s(Mp - 2 * M) +
      0.00003 * s(Mp + M - 2 * F) +
      0.00003 * s(3 * M) +
      0.00002 * s(2 * Mp - 2 * F) +
      0.00002 * s(Mp - M + 2 * F) -
      0.00002 * s(3 * Mp + M);
    const W = 0.00306 - 0.00038 * E * c(M) + 0.00026 * c(Mp) - 0.00002 * c(Mp - M) + 0.00002 * c(Mp + M) + 0.00002 * c(2 * F);
    jde += phase === "first" ? W : -W;
  }
  // JDE is Terrestrial Time, which runs about 69 seconds ahead of UTC this
  // century (ΔT); this is near enough for dates either side of 2000.
  return new Date((jde - 2_440_587.5) * 86_400_000 - DELTA_T_MS);
}

const DELTA_T_MS = 69_000;
