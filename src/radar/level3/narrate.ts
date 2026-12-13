/**
 * The words for what the radar found in a storm, in radar terms, plain
 * language, or both.
 *
 * One announcement per storm per scan: what changed (strongest first), then
 * which radar and scan it's from, then where the storm is and goes relative
 * to the nearest of the user's places. What was found leads, so a tornado
 * signature is heard before the bookkeeping. Radar terms say what the algorithms measured
 * ("TVS, delta-V 166 knots"); plain words say what that means to someone
 * listening ("possible tornado, very tight rotation"); "both"
 * gives the plain words with the radar terms after them in brackets.
 *
 * This is the radar's own data only. Warnings and forecaster discussions are
 * spoken elsewhere, and nothing here borrows their words.
 */
import type { LatLon } from "../../core/types";
import { bearingDeg, destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import { beamHeightFt, roundBeamFt } from "../../core/radar/beam";
import { compass16 } from "../../core/tropical/storm";
import { stormFix, type StormMotion } from "../../core/alerts/warningMotion";
import { formatLocalTime } from "../../core/time";
import type { StormEvent } from "./stormEvents";
import { coupletMeasuredWords, coupletRadarWords, debrisWords } from "./couplets";
import type { Bow, LineMotion } from "./lines";
import type { StormSnapshot, TrackedStorm } from "./storms";

export type RadarWording = "plain" | "radar" | "both";

export interface NarrationPlace {
  name: string;
  coord: LatLon;
  timeZone?: string | null;
  /** Home is "you"; other places go by name. */
  isHome?: boolean;
}

export interface StormAnnouncement {
  storm: TrackedStorm;
  /** The most urgent of the events: 1 is a tornado signature, 4 is routine. */
  tier: 1 | 2 | 3 | 4;
  events: StormEvent[];
  /** The whole announcement, for speech: what was found first, then whose scan, then where. */
  text: string;
  /** Plain words whatever the wording, short enough for a notification title. */
  title: string;
  /** The text cut at a sentence to fit a notification. */
  body: string;
  /** Within NEAR_MI of a place, or passing within it in the next NEAR_MINUTES. */
  near: boolean;
  /** Near home by the same rule, rather than only a favorite. */
  nearHome?: boolean;
}

const KT_TO_MPH = 1.150779;
const NM_TO_MI = 1.150779;
/** Events about rotation, which say how low the radar can see. */
const ROTATION = new Set<StormEvent["kind"]>([
  "tvs-appeared", "etvs-appeared", "rotation-appeared", "rotation-strengthened",
  "rotation-near-ground", "tvs-ended", "rotation-weakened", "rotation-ended", "rotation-measured"
]);
/** Closer than this to a place, routine news about a storm is worth a notification. */
export const NEAR_MI = 30;
/** How far ahead a storm passing within NEAR_MI counts as near. */
export const NEAR_MINUTES = 60;
/** Notifications show about this much before they cut off. */
const BODY_CHARS = 200;
/** Over this, rotation and tornado signatures say how high the radar sees. */
const BEAM_CAVEAT_FT = 4000;

/** Hail sizes as people know them, smallest first. */
const HAIL_NAMES: Array<[number, string]> = [
  [0.75, "penny"],
  [1, "quarter"],
  [1.25, "half dollar"],
  [1.5, "ping pong ball"],
  [1.75, "golf ball"],
  [2, "hen egg"],
  [2.5, "tennis ball"],
  [2.75, "baseball"],
  [3, "teacup"],
  [4, "softball"],
  [4.5, "grapefruit"]
];

/** "golf ball" for 1.75, the largest named size it reaches; null under a penny. */
export function hailName(inches: number): string | null {
  let name: string | null = null;
  for (const [size, n] of HAIL_NAMES) if (inches >= size) name = n;
  return name;
}

/**
 * The mesocyclone algorithm's strength rank in words. The ranks are the
 * algorithm's own scale; where its bands split is our choice, kept here so
 * it can be tuned.
 */
export function rankWords(rank: number): string {
  if (rank >= 12) return "very strong";
  if (rank >= 8) return "strong";
  if (rank >= 5) return "moderate";
  return "weak";
}

const inches = (n: number) => (n === 1 ? "1 inch" : `${n} inches`);
const thousandsFt = (kft: number) => `${Math.round(kft * 1000).toLocaleString("en-US")} feet`;
const height = (kft: number, below: boolean) => (below ? `below ${thousandsFt(kft)}` : `at ${thousandsFt(kft)}`);
const reaching = (kft: number, below: boolean) =>
  below ? `reaching down below ${thousandsFt(kft)}` : `its base at ${thousandsFt(kft)}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One event: [plain, radar]. Neither ends with a full stop. */
function eventWords(e: StormEvent): [string, string] {
  switch (e.kind) {
    case "tvs-appeared":
      return [
        "possible tornado, very tight rotation",
        e.maxDeltaKt === null ? "TVS" : `TVS, delta-V ${e.maxDeltaKt} knots`
      ];
    case "etvs-appeared":
      return [
        "very tight rotation up in the storm, not yet near the ground",
        `elevated TVS, delta-V ${e.maxDeltaKt} knots`
      ];
    case "rotation-appeared":
      return [
        `${rankWords(e.rank)}${e.lowTopped ? ", shallow" : ""} rotation has formed, ${reaching(e.baseKft, e.baseBelow)}`,
        `mesocyclone, strength rank ${e.rank}${e.lowTopped ? " low-topped" : ""}, base ${height(e.baseKft, e.baseBelow)}`
      ];
    case "rotation-strengthened":
      return [
        `rotation getting stronger, now ${rankWords(e.toRank)}`,
        `meso strength rank up from ${e.fromRank} to ${e.toRank}`
      ];
    case "rotation-near-ground":
      return [
        `the rotation is near the ground, ${height(e.baseKft, e.baseBelow)}`,
        `meso base ${height(e.baseKft, e.baseBelow)}`
      ];
    case "debris":
      return debrisWords(e.debris);
    case "rotation-measured":
      return [coupletMeasuredWords(e.couplet), coupletRadarWords(e.couplet)];
    case "line":
      return lineWords(e.lengthMi, e.axisDeg, e.advance);
    case "bow":
      return bowWords(e.bow, e.lengthMi != null);
    case "debris-ended":
      // Debris leaves the beam's height or reach while a tornado goes on, so its end isn't the tornado's.
      return ["the radar no longer sees debris, though a tornado can go on without it", "TDS no longer detected"];
    case "hail-size": {
      const name = hailName(e.maxSizeIn);
      return [
        `hail up to ${inches(e.maxSizeIn)}${name ? `, ${name} size` : ""}`,
        `max expected hail ${inches(e.maxSizeIn)}`
      ];
    }
    case "rapid-growth":
    case "collapsing": {
      const growing = e.kind === "rapid-growth";
      const vil = `VIL ${e.vilFrom} to ${e.vilTo}`;
      const tops = `tops ${thousandsFt(e.topFrom)} to ${thousandsFt(e.topTo)}`;
      return [
        growing
          ? `growing fast, taller and heavier than ${e.minutes} minutes ago`
          : `weakening fast, shorter and lighter than ${e.minutes} minutes ago`,
        `${vil}, ${tops}, in ${e.minutes} minutes`
      ];
    }
    case "turned": {
      const turn = Math.round(Math.abs(((e.toTowardDeg - e.fromTowardDeg + 540) % 360) - 180));
      return [
        `turned to the ${e.side}, now heading ${compass16(e.toTowardDeg)}`,
        `motion toward ${Math.round(e.toTowardDeg)} degrees, ${turn} degrees ${e.side}`
      ];
    }
    case "tvs-ended":
      return ["the very tight rotation is no longer seen", "TVS no longer detected"];
    case "rotation-weakened":
      return [
        `rotation weakening, now ${rankWords(e.toRank)}`,
        `meso strength rank down from ${e.fromRank} to ${e.toRank}`
      ];
    case "rotation-ended":
      return ["the rotation is no longer seen", "mesocyclone no longer detected"];
    case "new-storm":
      return ["a new storm", "new cell"];
  }
}

/** A line's length said to the nearest 10 miles. */
const lineMiles = (mi: number) => Math.round(mi / 10) * 10;

/** A line's axis to the nearest of four, spelled out, as a screen reader may say "NE" as letters. */
const AXES = ["north to south", "northeast to southwest", "east to west", "northwest to southeast"] as const;

/**
 * A line of storms, [plain, radar]: "part of a line of storms about 120
 * miles long, running north to south, moving east at 35 miles an hour".
 * Only its shape: a line of supercells is one as much as a squall line is,
 * so the radar words don't call it a QLCS. The motion is the line's own,
 * across it, which its storms' motion along it doesn't show; left out when
 * they move along it more than across.
 */
export function lineWords(lengthMi: number, axisDeg: number | null = null, advance: LineMotion | null = null): [string, string] {
  const axis = axisDeg === null ? null : AXES[Math.round(axisDeg / 45) % 4];
  const mph = advance ? Math.round((advance.kt * KT_TO_MPH) / 5) * 5 : 0;
  const moving = advance && mph >= 5 ? advance : null;
  return [
    `part of a line of storms about ${lineMiles(lengthMi)} miles long` +
      (axis ? `, running ${axis}` : "") +
      (moving ? `, moving ${compass16(moving.towardDeg)} at ${mph} miles an hour` : ""),
    `line of 40 dBZ echo, ${lineMiles(lengthMi)} miles long` +
      (axis ? `, oriented ${axis}` : "") +
      (moving ? `, motion toward ${Math.round(moving.towardDeg)} degrees at ${Math.round(moving.kt)} knots` : "")
  ];
}

/**
 * Rotation news that, on a storm in a line, says so with its name: a line's
 * rotation can form and touch down quickly. Not when the line or its bow is
 * news too, as that says it.
 */
const ON_LINE_KINDS = new Set<StormEvent["kind"]>([
  "tvs-appeared", "etvs-appeared", "rotation-appeared", "rotation-strengthened", "rotation-near-ground", "rotation-measured", "debris"
]);

/**
 * A bow, [plain, radar]. The wind is what the radar's beam measured behind
 * it, so at the beam's height there, and at least that, as only the part
 * along the beam shows. No "here": in a notification it would be the
 * listener's own place, so the words lead with the bow, the storm after.
 */
export function bowWords(bow: Bow, onLine: boolean): [string, string] {
  const ahead = miles(Math.max(1, Math.round(bow.aheadMi)));
  const ft = `${roundBeamFt(beamHeightFt(bow.rear.rangeMi)).toLocaleString("en-US")} feet`;
  const mph = Math.round((bow.rear.kt * KT_TO_MPH) / 5) * 5;
  return [
    `${onLine ? `the leading edge of a bow in the line of storms, ${ahead} ahead of the line on either side` : `bowing out ${ahead} ahead of its sides`}, ` +
      `with winds of at least ${mph} miles an hour behind it, about ${ft} up`,
    `bow echo, apex ${ahead} ahead, rear inflow ${Math.round(bow.rear.kt)} knots at ${ft}`
  ];
}

/** One event in the chosen wording, without a full stop. */
export function eventText(e: StormEvent, wording: RadarWording): string {
  return worded(eventWords(e), wording);
}

function worded([plain, radar]: [string, string], wording: RadarWording): string {
  if (wording === "plain") return plain;
  if (wording === "radar") return radar;
  return `${plain} (${radar})`;
}

/**
 * Each event's words, our measured rotation joined to the radar's own rotation news, so plain words
 * don't give two strengths or the debris's height twice: "rotation getting stronger, now very strong,
 * and measured tight". The radar's numbers stay whole.
 */
function clauses(events: readonly StormEvent[]): Array<[string, string]> {
  const measured = events.find((e): e is Extract<StormEvent, { kind: "rotation-measured" }> => e.kind === "rotation-measured");
  if (!measured) return events.map(eventWords);
  const meso = events.find((e) => e.kind === "rotation-appeared" || e.kind === "rotation-strengthened");
  const height = !events.some((e) => e.kind === "debris");
  const out: Array<[string, string]> = [];
  for (const e of events) {
    if (e === measured) {
      if (!meso) out.push([coupletMeasuredWords(measured.couplet, { height }), coupletRadarWords(measured.couplet)]);
    } else if (e === meso) {
      const [plain, radar] = eventWords(e);
      out.push([`${plain}, and ${coupletMeasuredWords(measured.couplet, { strength: false, height })}`, `${radar}; ${coupletRadarWords(measured.couplet)}`]);
    } else {
      out.push(eventWords(e));
    }
  }
  return out;
}

/** The storm's cell as a warning-style motion, so warningMotion can place it. */
function motionOf(snapshot: StormSnapshot): StormMotion {
  const m = snapshot.cell.motion;
  return {
    at: snapshot.scanTime,
    kind: "storm",
    headingDeg: m ? m.towardDeg : 0,
    speedKt: m ? m.speedKt : 0,
    speedMph: m ? m.speedKt * KT_TO_MPH : 0,
    points: [snapshot.cell.position.coord]
  };
}

const miles = (n: number) => (n === 1 ? "1 mile" : `${n} miles`);

/** The place nearest the storm, and how the storm stands to it. */
export function placing(snapshot: StormSnapshot, places: readonly NarrationPlace[], now: Date) {
  const at = snapshot.cell.position.coord;
  let place = places[0];
  if (!place) return null;
  for (const p of places) if (haversineMiles(p.coord, at) < haversineMiles(place.coord, at)) place = p;
  const motion = motionOf(snapshot);
  return { place, of: place.isHome ? "you" : place.name, motion, fix: stormFix(motion, place.coord, now) };
}

/** Measured rotation this far, in miles, from its storm's centre is placed on its own. */
export const ROTATION_APART_MI = 2;

/**
 * Where the storm's measured rotation is, from the place nearest it, when
 * it's ROTATION_APART_MI or more from the storm's centre: a supercell's
 * tornado is in its hook, miles from the centre of its rain, and on the
 * other side of a town from it. Empty otherwise.
 */
export function rotationWhere(snapshot: StormSnapshot, places: readonly NarrationPlace[]): string {
  const at = snapshot.measured?.couplet?.centre;
  if (!at || haversineMiles(at, snapshot.cell.position.coord) < ROTATION_APART_MI) return "";
  let place = places[0];
  if (!place) return "";
  for (const p of places) if (haversineMiles(p.coord, at) < haversineMiles(place.coord, at)) place = p;
  const mi = haversineMiles(place.coord, at);
  if (mi < 1) return `The strongest rotation is over ${place.isHome ? "your location" : place.name}, away from the storm's centre.`;
  const of = place.isHome ? "you" : place.name;
  return `The strongest rotation is ${miles(Math.round(mi))} ${compass16(bearingDeg(place.coord, at))} of ${of}, away from the storm's centre.`;
}

/**
 * Where the storm is and where it's going, from the place nearest it, as of
 * `now`. Positions are the scan's, moved along the storm's motion.
 */
export function whereText(snapshot: StormSnapshot, places: readonly NarrationPlace[], now: Date): string {
  const p = placing(snapshot, places, now);
  if (!p) return "";
  const { place, of, motion, fix } = p;
  const where = fix.distanceMi < 1 ? `over ${of}` : `${miles(Math.round(fix.distanceMi))} ${compass16(fix.bearingDeg)} of ${of}`;
  if (!snapshot.cell.motion) return `It is ${where}; its motion isn't known yet.`;
  if (motion.speedKt < 5) return `It is ${where}, nearly stationary.`;
  const moving = `moving ${compass16(motion.headingDeg)} at ${Math.round(motion.speedMph)} miles an hour`;
  if (fix.minutesToClosest === null) return `It is ${where}, ${moving}, away from ${of}.`;
  const when = formatLocalTime(new Date(now.getTime() + fix.minutesToClosest * 60_000), place.timeZone);
  if (fix.headingForPlace) return `It is ${where}, ${moving}, reaching ${of} about ${when}.`;
  const side = compass16(bearingDeg(place.coord, nearestOnTrack(motion, fix.minutesToClosest, now)));
  return `It is ${where}, ${moving}, passing about ${miles(Math.round(fix.closestApproachMi))} ${side} of ${of} around ${when}.`;
}

/** "5 miles north-northeast of you", for a title: spelled out, since a
 *  notification is read aloud and "NNE" and "mi" aren't words. */
function shortWhere(snapshot: StormSnapshot, places: readonly NarrationPlace[], now: Date): string {
  const p = placing(snapshot, places, now);
  if (!p) return "";
  if (p.fix.distanceMi < 1) return `over ${p.of}`;
  return `${miles(Math.round(p.fix.distanceMi))} ${compass16(p.fix.bearingDeg)} of ${p.of}`;
}

/** Within NEAR_MI of any place, or passing within it in the next NEAR_MINUTES. */
/** The places the storm is near, by NEAR_MI and NEAR_MINUTES. */
function nearPlaces(snapshot: StormSnapshot, places: readonly NarrationPlace[], now: Date): NarrationPlace[] {
  const motion = motionOf(snapshot);
  const moving = snapshot.cell.motion !== null && motion.speedKt >= 5;
  return places.filter((p) => {
    const fix = stormFix(motion, p.coord, now);
    if (fix.distanceMi <= NEAR_MI) return true;
    return moving && fix.minutesToClosest !== null && fix.minutesToClosest <= NEAR_MINUTES && fix.closestApproachMi <= NEAR_MI;
  });
}

/** The longest run of whole sentences that fits `max`, or the first sentence cut short. */
export function fitSentences(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = "";
  for (const sentence of text.match(/[^.]+\.(\s|$)/g) ?? [text]) {
    if ((out + sentence).trimEnd().length > max) break;
    out += sentence;
  }
  return out ? out.trimEnd() : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Where the storm will be at its closest, `minutes` from now. */
function nearestOnTrack(m: StormMotion, minutes: number, now: Date): LatLon {
  const sinceScan = (now.getTime() - m.at.getTime()) / 60_000;
  return destinationPoint(m.points[0], m.headingDeg, (m.speedMph * (sinceScan + minutes)) / 60);
}

/**
 * The announcement for one storm's events this scan. `radarName` is how the
 * radar is spoken ("Paducah"). Null when there are no events.
 */
export function announce(
  storm: TrackedStorm,
  events: readonly StormEvent[],
  opts: { radarName: string; places: readonly NarrationPlace[]; wording: RadarWording; now: Date }
): StormAnnouncement | null {
  if (events.length === 0) return null;
  const snapshot = storm.history[storm.history.length - 1];
  const sorted = [...events].sort((a, b) => a.tier - b.tier);
  const tier = sorted[0].tier;
  const scan = formatLocalTime(snapshot.scanTime, opts.places[0]?.timeZone);
  const name = `${opts.wording === "plain" ? "storm" : "cell"} ${storm.id}`;
  // Rotation that formed already low says its base; near-ground would repeat it.
  const formed = sorted.some((e) => e.kind === "rotation-appeared");
  const said = sorted.filter((e) => !(formed && e.kind === "rotation-near-ground"));
  const onLine =
    snapshot.measured?.line?.lengthMi != null && sorted.some((e) => ON_LINE_KINDS.has(e.kind)) && !sorted.some((e) => e.kind === "line" || e.kind === "bow");
  // What was found leads: a tornado signature mustn't wait behind which radar saw it.
  const parts = [
    capital(clauses(said).map((w) => worded(w, opts.wording)).join("; ")) + ".",
    `${capital(name)}, ${onLine ? `${worded(["on a line of storms", "line-embedded"], opts.wording)}, ` : ""}${opts.radarName} radar, ${scan} scan.`,
    whereText(snapshot, opts.places, opts.now),
    sorted.some((e) => e.kind === "rotation-measured" || e.kind === "debris") ? rotationWhere(snapshot, opts.places) : ""
  ];
  const beamFt = beamHeightFt(snapshot.cell.position.rangeNm * NM_TO_MI);
  if (sorted.some((e) => ROTATION.has(e.kind)) && beamFt > BEAM_CAVEAT_FT) {
    parts.push(`The radar's lowest beam is about ${roundBeamFt(beamFt).toLocaleString("en-US")} feet up here, so it can't see lower than that.`);
  }
  const text = parts.filter(Boolean).join(" ");
  const lead = eventWords(sorted[0])[0].split(",")[0];
  const where = shortWhere(snapshot, opts.places, opts.now);
  const title = capital(where ? `${lead}, ${where}` : lead);
  const near = nearPlaces(snapshot, opts.places, opts.now);
  return { storm, tier, events: sorted, text, title, body: fitSentences(text, BODY_CHARS), near: near.length > 0, nearHome: near.some((p) => p.isHome) };
}
