import type { LatLon, Place, WeatherAlert } from "../types";
import { bearingDeg, compassLong, destinationPoint, haversineMiles } from "../radar/TileMath";
import { compass16 } from "../tropical/storm";
import { formatLocalTime } from "../time";
import type { StormAt } from "./stormTown";
import { fullName } from "../places/placeName";

/**
 * Where a warned storm is, and when it gets where you are.
 *
 * Tornado, severe thunderstorm and some special weather warnings carry a
 * "TIME...MOT...LOC" line. NWS hands it to the app as the alert parameter
 * `eventMotionDescription`: the time of the fix, the direction the storm is
 * coming FROM (the meteorological convention, like wind), its speed in
 * knots, and one or more points along the storm or squall line.
 *
 * From that this module works out where the storm has got to since the fix,
 * whether its track passes near the place, and a short spoken sentence. The
 * sentence keeps the NWS position and time as the "was" clause; only the
 * arrival or passing time is extrapolated.
 *
 * Everything here is pure, and a malformed parameter is a null, never a
 * throw: the warning itself is what matters, and it can still be spoken
 * without a motion line.
 */

export interface StormMotion {
  /** When the storm was at `points`. */
  at: Date;
  /** "storm", "storms", "line", ... as NWS wrote it, lower case. */
  kind: string;
  /** Degrees the storm is moving TOWARD, 0 = north, clockwise. (NWS sends FROM; convert.) */
  headingDeg: number;
  speedKt: number;
  speedMph: number;
  /** One point for a cell, several along a line. */
  points: LatLon[];
}

export interface StormFix {
  /** Where the storm is estimated to be at `now`, moved along its heading from `at`. */
  points: LatLon[];
  /** Nearest point of the storm (or line) to the place, at `now`. */
  distanceMi: number;
  /** Bearing from the PLACE to that nearest point, degrees. */
  bearingDeg: number;
  /** Minutes since the NWS position; the estimate gets worse as this grows. */
  ageMinutes: number;
  /** Closest the storm's track passes to the place, in miles (for a line: the closest any
   *  point's track passes). */
  closestApproachMi: number;
  /** Minutes from `now` until that closest approach; null if it is already past or the storm
   *  is stationary. */
  minutesToClosest: number | null;
  /** True when the closest approach is ahead AND within `HITS_MI` — the storm is heading at
   *  the place, not past it. */
  headingForPlace: boolean;
}

/** Within this many miles of the nearest approach, the storm is said to reach the place. */
export const HITS_MI = 5;

const EARTH_RADIUS_MI = 3958.7613;
const MILES_PER_DEG = (EARTH_RADIUS_MI * Math.PI) / 180;
const KNOTS_TO_MPH = 1.150779;
const CURRENT_FIX_MINUTES = 30;

const DEG = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*deg$/i;
const KT = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*kt$/i;
const POINT = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/;

/** Parse one `eventMotionDescription` string; null on anything malformed. */
export function parseEventMotion(raw: string | null | undefined): StormMotion | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const fields = raw.split("...").map((field) => field.trim());
  if (fields.length < 5) return null;

  const at = new Date(fields[0]);
  if (Number.isNaN(at.getTime())) return null;

  const kind = fields[1].toLowerCase();
  if (!kind) return null;

  const dir = DEG.exec(fields[2]);
  const speed = KT.exec(fields[3]);
  if (!dir || !speed) return null;
  const fromDeg = Number(dir[1]);
  const speedKt = Number(speed[1]);
  if (!Number.isFinite(fromDeg) || !Number.isFinite(speedKt) || speedKt < 0) return null;

  const tokens = fields.slice(4).join(" ").split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const points: LatLon[] = [];
  for (const token of tokens) {
    const match = POINT.exec(token);
    if (!match) return null;
    const lat = Number(match[1]);
    const lon = Number(match[2]);
    if (
      !Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < -90 || lat > 90 || lon < -180 || lon > 180
    ) return null;
    points.push({ lat, lon });
  }

  const headingDeg = (((fromDeg + 180) % 360) + 360) % 360;
  return {
    at,
    kind,
    headingDeg,
    speedKt,
    speedMph: Math.round(speedKt * KNOTS_TO_MPH),
    points
  };
}

interface Track {
  /** The point at `now`. */
  current: LatLon;
  distanceMi: number;
  currentBearingDeg: number;
  /** Closest approach along the point's straight track from now on, in miles. */
  approachMi: number;
  /** Minutes from now to that approach; negative when it is already past. */
  approachMinutes: number;
  approachBearingDeg: number;
}

/** Where a line's segment sweeps straight over the place, as a pass at 0 miles. */
interface Crossing {
  approachMi: 0;
  approachMinutes: number;
}

/**
 * Each point's track, measured from where it is at `now`, and every segment
 * of a line that sweeps over the place. The local flat x/y plane in miles
 * around the place is plenty at storm-warning ranges: over a few tens of
 * miles the curvature error is smaller than the NWS fix itself.
 *
 * The segments matter because a squall line's points can be 20 miles apart:
 * a place between two of them is hit by the line although neither point's own
 * track comes within 10 miles.
 */
function buildTracks(m: StormMotion, place: LatLon, now: Date): { tracks: Track[]; crossings: Crossing[] } {
  const ageMinutes = Math.max(0, (now.getTime() - m.at.getTime()) / 60_000);
  const movedMi = m.speedKt * KNOTS_TO_MPH * (ageMinutes / 60);
  const speedMph = m.speedKt * KNOTS_TO_MPH;
  const heading = (m.headingDeg * Math.PI) / 180;
  const ux = Math.sin(heading);
  const uy = Math.cos(heading);
  const cosLat = Math.cos((place.lat * Math.PI) / 180);
  /** Each point's distance along the heading and across it, from the place. */
  const along: number[] = [];
  const across: number[] = [];

  const tracks = m.points.map((point) => {
    const current = destinationPoint(point, m.headingDeg, movedMi);
    const distanceMi = haversineMiles(place, current);
    const currentBearingDeg = bearingDeg(place, current);

    let dLon = current.lon - place.lon;
    if (dLon > 180) dLon -= 360;
    else if (dLon < -180) dLon += 360;
    const x = dLon * cosLat * MILES_PER_DEG;
    const y = (current.lat - place.lat) * MILES_PER_DEG;
    along.push(x * ux + y * uy);
    across.push(x * uy - y * ux);

    if (speedMph <= 0) {
      return {
        current,
        distanceMi,
        currentBearingDeg,
        approachMi: distanceMi,
        approachMinutes: 0,
        approachBearingDeg: currentBearingDeg
      };
    }
    const approachMinutes = (-along[along.length - 1] / speedMph) * 60;
    const approach = destinationPoint(current, m.headingDeg, (approachMinutes / 60) * speedMph);
    return {
      current,
      distanceMi,
      currentBearingDeg,
      approachMi: Math.abs(across[across.length - 1]),
      approachMinutes,
      approachBearingDeg: bearingDeg(place, approach)
    };
  });

  const crossings: Crossing[] = [];
  if (speedMph > 0) {
    for (let i = 0; i + 1 < m.points.length; i++) {
      const [c1, c2] = [across[i], across[i + 1]];
      // Both ends on one side of the place's track: the segment misses it.
      if (c1 * c2 > 0 || c1 === c2) continue;
      const t = c1 / (c1 - c2);
      const meet = along[i] + t * (along[i + 1] - along[i]);
      crossings.push({ approachMi: 0, approachMinutes: (-meet / speedMph) * 60 });
    }
  }
  return { tracks, crossings };
}

function nearest(tracks: Track[], field: "distanceMi" | "approachMi"): Track {
  let best = tracks[0];
  for (const track of tracks) if (track[field] < best[field]) best = track;
  return best;
}

/** The soonest crossing still ahead, if a segment of the line sweeps over the place. */
function nextCrossing(crossings: Crossing[]): Crossing | null {
  const ahead = crossings.filter((c) => c.approachMinutes > 0);
  if (ahead.length === 0) return null;
  return ahead.reduce((a, b) => (b.approachMinutes < a.approachMinutes ? b : a));
}

/** Where the storm is now, its nearest point, and how close its track comes. */
export function stormFix(m: StormMotion, place: LatLon, now: Date): StormFix {
  const ageMinutes = Math.max(0, (now.getTime() - m.at.getTime()) / 60_000);
  const { tracks, crossings } = buildTracks(m, place, now);
  const here = nearest(tracks, "distanceMi");
  const crossing = m.speedKt > 0 ? nextCrossing(crossings) : null;
  const approach = crossing ?? nearest(tracks, "approachMi");
  const ahead = m.speedKt > 0 && approach.approachMinutes > 0;
  return {
    points: tracks.map((track) => track.current),
    distanceMi: here.distanceMi,
    bearingDeg: here.currentBearingDeg,
    ageMinutes,
    closestApproachMi: approach.approachMi,
    minutesToClosest: ahead ? approach.approachMinutes : null,
    headingForPlace: ahead && approach.approachMi <= HITS_MI
  };
}

/** "1 mile", "9 miles". */
const miles = (n: number): string => (n === 1 ? "1 mile" : `${n} miles`);

/** Of the storm's points, the one nearest `coord`: where motionSentence measures from. */
export function nearestMotionPoint(m: StormMotion, coord: LatLon): LatLon {
  let nearestPoint = m.points[0];
  let nearestMi = haversineMiles(coord, nearestPoint);
  for (const point of m.points) {
    const miles = haversineMiles(coord, point);
    if (miles < nearestMi) {
      nearestMi = miles;
      nearestPoint = point;
    }
  }
  return nearestPoint;
}

/** Where motionSentence's storm was, said as it says it, for the town its notification names. */
export function motionAt(m: StormMotion, coord: LatLon): StormAt {
  return { coord: nearestMotionPoint(m, coord), lead: m.points.length > 1 ? "The line of storms was" : "The storm was" };
}

/** One sentence, for speech. Said to "you" at home; a favorite, which the
 *  user isn't at, is named instead: "of Paducah", "reaches Paducah". */
export function motionSentence(
  m: StormMotion,
  place: { coord: LatLon; timeZone?: string | null; name?: string | null },
  now: Date
): string {
  const coord = place.coord;
  const timeZone = place.timeZone;
  const who = place.name?.trim() || "you";
  const whose = who === "you" ? "your" : `the`;
  const ofWho = who === "you" ? "" : ` of ${who}`;
  const subject = m.points.length > 1 ? "The line of storms" : "The storm";

  const nearestPoint = nearestMotionPoint(m, coord);
  const nearestMi = haversineMiles(coord, nearestPoint);

  const where =
    nearestMi < 1
      ? `over ${who}`
      : `${miles(Math.round(nearestMi))} ${compassLong(bearingDeg(coord, nearestPoint))} of ${who}`;
  const atTime = formatLocalTime(m.at, timeZone);
  const ageMinutes = Math.max(0, (now.getTime() - m.at.getTime()) / 60_000);

  const stale = ageMinutes > CURRENT_FIX_MINUTES;
  let sentence: string;
  if (m.speedKt < 5) {
    sentence = `${subject} was ${where} at ${atTime}, nearly stationary.`;
  } else if (stale) {
    // Carried forward that far, a time of arrival would be a guess told as
    // a fact: the position, its motion and its age, and no more.
    sentence = `${subject} was ${where} at ${atTime}, moving ${compass16(m.headingDeg)} at ${Math.round(m.speedMph)} miles an hour.`;
  } else {
    const moving = `moving ${compass16(m.headingDeg)} at ${Math.round(m.speedMph)} miles an hour`;
    const fix = stormFix(m, coord, now);
    if (fix.minutesToClosest === null) {
      sentence = `${subject} was ${where} at ${atTime}, ${moving}, away from ${who}.`;
    } else {
      const when = formatLocalTime(
        new Date(now.getTime() + fix.minutesToClosest * 60_000),
        timeZone
      );
      if (fix.headingForPlace) {
        sentence = `${subject} was ${where} at ${atTime}, ${moving}. At that pace it reaches ${who} about ${when}.`;
      } else {
        const approach = nearest(buildTracks(m, coord, now).tracks, "approachMi");
        sentence =
          `${subject} was ${where} at ${atTime}, ${moving}. At that pace it passes about ` +
          `${miles(Math.round(fix.closestApproachMi))} to ${whose} ` +
          `${compassLong(approach.approachBearingDeg)}${ofWho} around ${when}.`;
      }
    }
  }

  if (stale) {
    sentence += ` That position is ${Math.round(ageMinutes)} minutes old.`;
  }
  return sentence;
}

/** How close counts as the storm coming for a place, for a toast. */
export const APPROACH_MI = 10;

/**
 * True when the storm, on its current position and motion, reaches the place
 * or passes within `APPROACH_MI` of it, still ahead. Not for a stationary
 * storm, one moving away, or a position too old to carry forward.
 */
export function stormApproaches(m: StormMotion, coord: LatLon, now: Date): boolean {
  if (m.speedKt < 5) return false;
  if ((now.getTime() - m.at.getTime()) / 60_000 > CURRENT_FIX_MINUTES) return false;
  const fix = stormFix(m, coord, now);
  return fix.minutesToClosest !== null && (fix.headingForPlace || fix.closestApproachMi <= APPROACH_MI);
}

/** A place a warning's motion is told at; a name for anywhere but home. */
export interface MotionPlace {
  coord: LatLon;
  timeZone?: string | null;
  name?: string | null;
}

/** Home is "you"; anywhere else is told by name. */
export function motionPlace(p: Pick<Place, "coord" | "name" | "state" | "label" | "isHome"> & { timeZone?: string | null }): MotionPlace {
  return {
    coord: p.coord,
    timeZone: p.timeZone,
    name: p.isHome ? null : fullName(p)
  };
}

/**
 * The motion sentence for a warning, or null: NWS sent no motion, or the
 * message is a cancellation, when where the storm was no longer matters.
 */
export function alertMotionText(
  a: Pick<WeatherAlert, "motion" | "messageType">,
  place: MotionPlace | null | undefined,
  now: Date
): string | null {
  if (!a.motion || !place || a.messageType === "Cancel") return null;
  return motionSentence(a.motion, place, now);
}

/** One position, whichever message carries it, so it is told once. */
export function motionKey(m: StormMotion): string {
  const p = m.points[0];
  return `${m.at.getTime()}|${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
}

/** Of several places one warning covers, the one the storm is nearest. */
export function nearestPlace<P extends { coord: LatLon }>(m: StormMotion, places: readonly P[]): P | undefined {
  let best: P | undefined;
  let bestMi = Infinity;
  for (const place of places) {
    for (const point of m.points) {
      const mi = haversineMiles(place.coord, point);
      if (mi < bestMi) { bestMi = mi; best = place; }
    }
  }
  return best;
}

/** NWS's headline, or anything before the motion sentence, closed with a
 *  period so a screen reader pauses before "The storm was". */
export function withMotion(text: string, motion: string | null | undefined): string {
  if (!motion) return text;
  const t = text.trim();
  if (!t) return motion;
  return `${/[.!?]$/.test(t) ? t : `${t}.`} ${motion}`;
}
