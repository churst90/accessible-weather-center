/**
 * The radars' storms as a list to walk, and what each storm is asked for.
 *
 * One entry per real storm: a storm seen by two radars is listed once, from
 * the radar that sees it best (`stormViews`). The list is ordered most urgent
 * first (a tornado signature, then strong rotation or large hail, then any
 * rotation or hail, then the rest) or nearest first, by distance to the
 * nearest of the user's places.
 *
 * While someone is in the list its order holds (`keepOrder`): new scans
 * update each storm in place, new storms go at the end, and storms no longer
 * tracked stay, marked gone, until the list is sorted again. A position that
 * changed under an arrow press would sound like a bug.
 *
 * Storm reports near a storm's track at their time are kept with it
 * (`stormLink`): a tornado reported in the last half hour makes it most
 * urgent and is said in its brief, and Enter says them all.
 *
 * The words follow the narration's wording setting: plain, radar terms, or
 * plain with the radar terms after them in brackets. This is the radar's
 * own data and what people on the ground reported; warnings are told
 * elsewhere.
 */
import { haversineMiles } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import type { NearRead } from "../mrms/near";
import { hailInches, inchWords } from "../mrms/placeNews";
import { roundBeamFt } from "../../core/radar/beam";
import { compass16 } from "../../core/tropical/storm";
import { formatLocalTime } from "../../core/time";
import { bowWords, hailName, lineWords, placing, rankWords, type NarrationPlace, type RadarWording } from "./narrate";
import { TIER_TWO_HAIL_IN, TIER_TWO_RANK } from "./stormEvents";
import { coupletPlainWords, coupletRadarWords, debrisWords } from "./couplets";
import { reportsByStorm } from "../reports/stormLink";
import { eventWords, sourceWords, type StormReport } from "../reports/stormReports";
import type { RadarStormsNow } from "./service";
import type { StormSnapshot, TrackedStorm } from "./storms";
import { stormViews, type StormView } from "./views";

export type StormOrder = "urgent" | "nearest";
export type Urgency = 1 | 2 | 3 | 4;

export interface ListedStorm {
  /** This storm's key on every radar that sees it, the best first. */
  keys: string[];
  view: StormView;
  /** 1 a tornado signature, 2 strong rotation or large hail, 3 any rotation or hail, 4 neither. */
  urgency: Urgency;
  /** Miles to the nearest place, as of the scan. */
  mi: number;
  /** No longer tracked: kept in a held list until it's sorted again. */
  gone: boolean;
  /** Storm reports near its track at their time, newest first. */
  reports: StormReport[];
}

export interface StormListContext {
  wording: RadarWording;
  /** Home first, then favorites. */
  places: readonly NarrationPlace[];
  now: Date;
  /** How a radar is spoken: "KPAH" → "Paducah". */
  radarName(site: string): string;
  /**
   * NOAA's mosaic hail size near a storm, from what's held: the largest
   * within `MOSAIC_HAIL_MI`, and its file's time. Null when it isn't held.
   */
  mosaicHail?(at: LatLon): { read: NearRead; time: number } | null;
}

/**
 * How near a storm's center NOAA's mosaic hail size is looked for: a hail
 * swath runs miles from the center the radar gives (the Mayfield storm's
 * inch of hail was 9 miles from it).
 */
export const MOSAIC_HAIL_MI = 10;
/** Under this, neither estimate is worth another sentence: a penny. */
const MOSAIC_HAIL_WORTH_IN = 0.75;
/** A mosaic file this near the scan is said as the scan's, with no time of its own. */
const SAME_TIME_MS = 2 * 60_000;
/** A mosaic file further than this from the storm's scan isn't compared with it. */
const MOSAIC_SKEW_MS = 6 * 60_000;

const KT_TO_MPH = 1.150779;
/** Over this, rotation readouts say how high the radar sees. */
const BEAM_CAVEAT_FT = 4000;
/** The trend looks back this far. */
const TREND_MINUTES = 20;
/** P says this many scans a press. */
export const PAST_PAGE = 3;
/** A tornado reported this recently makes its storm most urgent, and funnels and the like are said in the brief. */
export const RECENT_REPORT_MS = 30 * 60_000;
/** Enter says this many of a storm's reports, then counts the rest. */
const REPORTS_SAID = 3;
const TORNADIC = new Set(["tornado", "funnel", "waterspout"]);

const latest = (storm: TrackedStorm): StormSnapshot => storm.history[storm.history.length - 1];
const hasTvs = (s: StormSnapshot) => s.vortices.some((v) => v.type === "TVS") || s.mesocyclones.some((m) => m.tvs);
const hasEtvs = (s: StormSnapshot) => !hasTvs(s) && s.vortices.some((v) => v.type === "ETVS");
const hailIn = (s: StormSnapshot) => (!s.hail || s.hail.sizeBelow || s.hail.maxSizeIn === null ? 0 : s.hail.maxSizeIn);

/** How urgent a storm is by what the radar sees in it now. */
export function urgencyOf(s: StormSnapshot): Urgency {
  if (hasTvs(s)) return 1;
  const rank = s.mesocyclones[0]?.strengthRank ?? 0;
  if (hasEtvs(s) || rank >= TIER_TWO_RANK || hailIn(s) >= TIER_TWO_HAIL_IN) return 2;
  if (rank > 0 || hailIn(s) >= 1) return 3;
  return 4;
}

function sortList(list: ListedStorm[], order: StormOrder): ListedStorm[] {
  return list.sort((a, b) => (order === "urgent" ? a.urgency - b.urgency : 0) || a.mi - b.mi);
}

/** The newest tornado within RECENT_REPORT_MS of `now`, else the newest of its kin, so the brief
 *  names what sorted the storm; null for none. */
function recentTornadic(reports: readonly StormReport[], now: Date): StormReport | null {
  const recent = reports.filter((r) => TORNADIC.has(r.kind) && now.getTime() - r.at.getTime() <= RECENT_REPORT_MS);
  return recent.find((r) => r.kind === "tornado") ?? recent[0] ?? null;
}

/** The storms, one per real storm, in this order, each with the reports near its track. */
export function listStorms(
  storms: readonly TrackedStorm[],
  places: readonly NarrationPlace[],
  order: StormOrder,
  opts: { reports?: readonly StormReport[]; now?: Date } = {}
): ListedStorm[] {
  const views = stormViews(storms);
  const linked = reportsByStorm(opts.reports ?? [], views);
  const now = opts.now ?? new Date();
  const list = views.map((view): ListedStorm => {
    const s = latest(view.storm);
    const at = s.cell.position.coord;
    const reports = linked.get(view.storm.key) ?? [];
    const tornado = reports.some((r) => r.kind === "tornado" && now.getTime() - r.at.getTime() <= RECENT_REPORT_MS);
    return {
      keys: [view.storm.key, ...view.alsoSeen.map((o) => o.storm.key)],
      view,
      urgency: tornado ? 1 : urgencyOf(s),
      mi: Math.min(Infinity, ...places.map((p) => haversineMiles(p.coord, at))),
      gone: false,
      reports
    };
  });
  return sortList(list, order);
}

/** The same storm, by any radar's key for it. */
export function sameStorm(a: ListedStorm, b: ListedStorm): boolean {
  return a.keys.some((k) => b.keys.includes(k));
}

/**
 * `fresh` in `held`'s order: each storm still tracked takes its fresh entry,
 * storms no longer tracked stay, marked gone, and new storms go at the end
 * in `fresh`'s order.
 */
export function keepOrder(held: readonly ListedStorm[], fresh: readonly ListedStorm[]): ListedStorm[] {
  const used = new Set<ListedStorm>();
  const out = held.map((h) => {
    const now = fresh.find((f) => !used.has(f) && sameStorm(h, f));
    if (!now) return h.gone ? h : { ...h, gone: true };
    used.add(now);
    // Keys the storm had on a radar that no longer sees it still name it.
    return { ...now, keys: [...now.keys, ...h.keys.filter((k) => !now.keys.includes(k))] };
  });
  return [...out, ...fresh.filter((f) => !used.has(f))];
}

/** Sort a held list again, dropping the storms gone since unless told to keep them. */
export function resort(list: readonly ListedStorm[], order: StormOrder, keepGone = false): ListedStorm[] {
  return sortList(list.filter((s) => keepGone || !s.gone), order);
}

// ─── Words ───

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const miles = (n: number) => (n === 1 ? "1 mile" : `${n} miles`);
const inches = (n: number) => (n === 1 ? "1 inch" : `${n} inches`);
const feet = (kft: number) => `${Math.round(kft * 1000).toLocaleString("en-US")} feet`;
const below = (kft: number, isBelow: boolean) => (isBelow ? `below ${feet(kft)}` : `to ${feet(kft)}`);
const at = (kft: number, isBelow: boolean) => (isBelow ? `below ${feet(kft)}` : `at ${feet(kft)}`);

/** Plain, radar or both, as the setting says; no full stop. */
function worded(ctx: Pick<StormListContext, "wording">, plain: string, radar: string): string {
  if (ctx.wording === "plain") return plain;
  if (ctx.wording === "radar") return radar;
  return plain === radar ? plain : `${plain} (${radar})`;
}

const sentence = (t: string) => `${capital(t)}.`;

/** "Storm W0" in plain words, "Cell W0" in radar terms, as the narration says it. */
export function stormName(storm: TrackedStorm, ctx: Pick<StormListContext, "wording">): string {
  return `${ctx.wording === "plain" ? "Storm" : "Cell"} ${storm.id}`;
}

/** What the radar sees in it, shortest: at most rotation and hail. */
function findings(s: StormSnapshot, ctx: Pick<StormListContext, "wording">): string {
  const out: string[] = [];
  const meso = s.mesocyclones[0];
  if (hasTvs(s)) out.push(worded(ctx, "possible tornado", "TVS"));
  else if (hasEtvs(s)) out.push(worded(ctx, "tight rotation aloft", "elevated TVS"));
  else if (meso) out.push(worded(ctx, `${rankWords(meso.strengthRank)} rotation`, `meso rank ${meso.strengthRank}`));
  const hail = hailIn(s);
  if (hail >= 0.75) out.push(`hail ${inches(hail)}`);
  if (out.length === 0) out.push(worded(ctx, "no rotation or large hail", "no meso or TVS"));
  return out.join(", ");
}

/** "5 miles north-northeast", or "41 miles west of Murray": home goes without saying. */
function shortPlace(s: StormSnapshot, ctx: StormListContext): string {
  // Moved along its motion to now, but no further than an old scan can
  // vouch for: a list left from a radar gone quiet isn't hours down the track.
  const until = Math.min(ctx.now.getTime(), s.scanTime.getTime() + OLD_SCAN_MS);
  const p = placing(s, ctx.places, new Date(until));
  if (!p) return "";
  const of = p.place.isHome ? "" : ` of ${p.of}`;
  if (p.fix.distanceMi < 1) return `over ${p.of}`;
  return `${miles(Math.round(p.fix.distanceMi))} ${compass16(p.fix.bearingDeg)}${of}`;
}

function shortMotion(s: StormSnapshot): string {
  const m = s.cell.motion;
  if (!m) return "motion not known yet";
  if (m.speedKt < 5) return "nearly stationary";
  return `moving ${compass16(m.towardDeg)} ${Math.round(m.speedKt * KT_TO_MPH)} miles an hour`;
}

/** The arrow-key readout and the option's label: name, findings, where, motion. */
export function stormBrief(item: ListedStorm, ctx: StormListContext): string {
  const s = latest(item.view.storm);
  const name = stormName(item.view.storm, ctx);
  if (item.gone) {
    return `${name}, no longer tracked. Last seen ${formatLocalTime(s.scanTime, ctx.places[0]?.timeZone)}, ${shortPlace(s, ctx)}.`;
  }
  // The report last: the radar's own readout keeps its place in every brief.
  const reported = recentTornadic(item.reports, ctx.now);
  const told = reported ? `${lower(eventWords(reported, false))} reported ${ageText(reported.at, ctx.now)}` : "";
  return `${name}: ${[findings(s, ctx), shortPlace(s, ctx), shortMotion(s), told].filter(Boolean).join(", ")}.`;
}

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** Enter's word on the storm reports near its track: "Storm reports near its
 *  track: tornado at 3:30 PM near Trio, by a trained spotter; …"; "" for none. */
export function reportsText(item: ListedStorm, ctx: StormListContext): string {
  if (item.reports.length === 0) return "";
  const tz = ctx.places[0]?.timeZone;
  const one = (r: StormReport) => {
    const event = lower(eventWords(r));
    const town = r.town ? ` near ${r.town}` : "";
    const by = sourceWords(r);
    return `${event}${event.includes(",") ? "," : ""} at ${formatLocalTime(r.at, tz)}${town}${by ? `, ${by}` : ""}`;
  };
  const said = item.reports.slice(0, REPORTS_SAID).map(one).join("; ");
  const left = item.reports.length - REPORTS_SAID;
  const more = left > 0 ? `; and ${left} more` : "";
  return `Storm ${item.reports.length === 1 ? "report" : "reports"} near its track: ${said}${more}.`;
}

function beamCaveat(item: ListedStorm): string | null {
  const ft = item.view.beamFt;
  if (ft <= BEAM_CAVEAT_FT) return null;
  return `The radar's lowest beam is about ${roundBeamFt(ft).toLocaleString("en-US")} feet up here, so it can't see lower than that.`;
}

/** R: the rotation the radar finds, or that it finds none. */
export function rotationText(item: ListedStorm, ctx: StormListContext): string {
  const s = latest(item.view.storm);
  const parts: string[] = [];
  for (const v of s.vortices) {
    if (v.type === "TVS") {
      parts.push(sentence(worded(ctx,
        `possible tornado: very tight rotation reaching down ${below(v.baseKft, v.baseBelow)}`,
        `TVS, max delta-V ${v.maxDeltaKt} knots at ${feet(v.maxDeltaHeightKft)}, low-level delta-V ${v.lowLevelDeltaKt} knots, base ${at(v.baseKft, v.baseBelow)}`)));
    } else {
      parts.push(sentence(worded(ctx,
        `very tight rotation up in the storm, ${at(v.baseKft, v.baseBelow)} and up, not yet near the ground`,
        `elevated TVS, max delta-V ${v.maxDeltaKt} knots, base ${at(v.baseKft, v.baseBelow)}`)));
    }
  }
  s.mesocyclones.slice(0, 3).forEach((m, i) => {
    const which = i === 0 ? "" : i === 1 ? "another area of " : "a third area of ";
    parts.push(sentence(worded(ctx,
      `${which}${rankWords(m.strengthRank)}${m.lowTopped ? ", shallow" : ""} rotation, reaching down ${below(m.baseKft, m.baseBelow)}, strongest ${at(m.maxRotationHeightKft, false)}`,
      `${i === 0 ? "mesocyclone" : "another mesocyclone"}, strength rank ${m.strengthRank}${m.lowTopped ? " low-topped" : ""}, base ${at(m.baseKft, m.baseBelow)}, depth ${m.depthAtLeast ? "at least " : ""}${feet(m.depthKft)}, max rotational velocity ${m.maxRotationKt} knots at ${feet(m.maxRotationHeightKft)}, low-level delta-V ${m.lowLevelDeltaKt} knots`)));
  });
  // Our own measure, after the radar's: what its velocity and correlation show on the lowest scan.
  const m = s.measured;
  if (m?.couplet) parts.push(sentence(worded(ctx, `measured on the lowest scan: ${coupletPlainWords(m.couplet)}`, `lowest tilt: ${coupletRadarWords(m.couplet)}`)));
  if (m?.debris) parts.push(sentence(worded(ctx, ...debrisWords(m.debris))));
  if (parts.length === 0) parts.push(sentence(worded(ctx, "no rotation seen", "no mesocyclone or TVS")));
  const caveat = beamCaveat(item);
  if (caveat) parts.push(caveat);
  return parts.join(" ");
}

/** H: how big the hail may be, and how likely. */
export function hailText(item: ListedStorm, ctx: StormListContext): string {
  const snap = latest(item.view.storm);
  const h = snap.hail;
  const size = hailIn(snap);
  const noaa = mosaicHailText(snap, ctx);
  if (!h) return noaa ? `No hail estimate from the radar for this storm. ${noaa}` : "No hail estimate for this storm.";
  const name = size > 0 ? hailName(size) : null;
  const parts = [
    size > 0
      ? sentence(worded(ctx, `hail up to ${inches(size)}${name ? `, ${name} size` : ""}`, `max expected hail size ${inches(size)}`))
      : sentence(worded(ctx, "no large hail expected", h.maxSizeIn === null || h.maxSizeIn <= 0 ? "no max expected hail size" : `max expected hail size under ${inches(h.maxSizeIn)}`))
  ];
  if (h.severeHailPct !== null && h.hailPct !== null) {
    parts.push(sentence(worded(ctx,
      `a ${h.severeHailPct} percent chance of severe hail, ${h.hailPct} percent of any hail`,
      `POSH ${h.severeHailPct} percent, POH ${h.hailPct} percent`)));
  }
  if (noaa) parts.push(noaa);
  return parts.join(" ");
}

/**
 * NOAA's mosaic hail size near the storm, when it differs from the radar's
 * by a quarter inch or more and either is a penny or larger: both said, as
 * neither is the truth. The radar's "under half an inch" agrees with any
 * size under three quarters. The file is within a few minutes of the scan,
 * or it isn't compared.
 */
function mosaicHailText(snap: StormSnapshot, ctx: StormListContext): string | null {
  const m = ctx.mosaicHail?.(snap.cell.position.coord);
  if (!m || (m.read.kind !== "value" && m.read.kind !== "none")) return null;
  if (Math.abs(m.time - snap.scanTime.getTime()) > MOSAIC_SKEW_MS) return null;
  const raw = m.read.kind === "value" ? hailInches(m.read.value) : 0;
  const est = raw < 0.25 ? 0 : raw;
  const h = snap.hail;
  const under = h?.sizeBelow && h.maxSizeIn !== null && h.maxSizeIn > 0 ? h.maxSizeIn : null;
  const radarIn = hailIn(snap);
  const differs = under !== null ? est >= under + 0.25 : Math.abs(est - radarIn) >= 0.25;
  if (!differs || Math.max(est, radarIn) < MOSAIC_HAIL_WORTH_IN) return null;
  // The file's time only when it isn't the scan's: two times that differ by a minute only confuse.
  const when = Math.abs(m.time - snap.scanTime.getTime()) > SAME_TIME_MS ? formatLocalTime(new Date(m.time), ctx.places[0]?.timeZone) : null;
  const at = when ? `, at ${when}` : "";
  const within = `within ${miles(MOSAIC_HAIL_MI)} of the storm`;
  const name = est ? hailName(est) : null;
  return sentence(worded(ctx,
    est
      ? `NOAA's mosaic of all radars combined estimates hail up to ${inchWords(est)}${name ? `, ${name} size,` : ""} ${within}${at}`
      : `NOAA's mosaic of all radars combined estimates no hail of a quarter inch or more ${within}${at}`,
    `MRMS MESH ${est ? inchWords(est) : "under 0.25 inches"} within ${miles(MOSAIC_HAIL_MI)}${when ? `, ${when}` : ""}`));
}

const vilWords = (vil: number) => (vil >= 50 ? "very heavy" : vil >= 35 ? "heavy" : vil >= 20 ? "moderate" : "light");
const coreWords = (dbz: number) => (dbz >= 65 ? "very intense" : dbz >= 55 ? "intense" : dbz >= 45 ? "strong" : "moderate");

/** S: how tall and how heavy. */
export function structureText(item: ListedStorm, ctx: StormListContext): string {
  const snap = latest(item.view.storm);
  const st = snap.structure;
  // The line it's on and the bow it leads, from our own measure of the lowest scan.
  const line = snap.measured?.line;
  const shape = [
    ...(line?.lengthMi != null ? [sentence(worded(ctx, ...lineWords(line.lengthMi, line.axisDeg, line.advance)))] : []),
    ...(line?.bow ? [sentence(worded(ctx, ...bowWords(line.bow, line.lengthMi != null))), sentence(worded(ctx, "measured aloft; gusts at the ground are usually lower", "velocity aloft, not surface gusts"))] : [])
  ].join(" ");
  if (!st) return shape || "No structure reading for this storm.";
  const reading = sentence(worded(ctx,
    `tops ${st.topAbove ? "above" : "near"} ${feet(st.topKft)}; its core is ${coreWords(st.maxDbz)}, strongest about ${feet(st.maxDbzHeightKft)} up, with a ${vilWords(st.vil)} load of rain and hail`,
    `top ${st.topAbove ? "above " : ""}${feet(st.topKft)}, base ${at(st.baseKft, st.baseBelow)}, VIL ${st.vil}, max reflectivity ${st.maxDbz} dBZ at ${feet(st.maxDbzHeightKft)}`));
  return shape ? `${reading} ${shape}` : reading;
}

/** The oldest snapshot within the trend's reach, other than the newest. */
function trendFrom(history: readonly StormSnapshot[]): StormSnapshot | null {
  const newest = history[history.length - 1].scanTime.getTime();
  for (let i = 0; i < history.length - 1; i++) {
    if (newest - history[i].scanTime.getTime() <= TREND_MINUTES * 60_000) return history[i];
  }
  return null;
}

/** T: what changed over the last 20 minutes or so. */
export function trendText(item: ListedStorm, ctx: StormListContext): string {
  const history = item.view.storm.history;
  const now = history[history.length - 1];
  const then = trendFrom(history);
  const tz = ctx.places[0]?.timeZone;
  if (!then) return `First seen ${formatLocalTime(item.view.storm.firstSeen, tz)}; no trend yet.`;
  const minutes = Math.round((now.scanTime.getTime() - then.scanTime.getTime()) / 60_000);
  const changes: string[] = [];

  if (hasTvs(now) && !hasTvs(then)) changes.push(worded(ctx, "a possible tornado signature has appeared", "TVS appeared"));
  if (!hasTvs(now) && hasTvs(then)) changes.push(worded(ctx, "the possible tornado signature is gone", "TVS no longer detected"));

  const r0 = then.mesocyclones[0]?.strengthRank ?? 0;
  const r1 = now.mesocyclones[0]?.strengthRank ?? 0;
  if (!r0 && r1) changes.push(worded(ctx, `${rankWords(r1)} rotation has formed`, `meso formed, rank ${r1}`));
  else if (r0 && !r1) changes.push(worded(ctx, "the rotation is gone", "meso no longer detected"));
  else if (Math.abs(r1 - r0) >= 2) {
    const up = r1 > r0;
    const words = rankWords(r0) === rankWords(r1) ? `rotation ${up ? "stronger" : "weaker"}` : `rotation ${up ? "up" : "down"} from ${rankWords(r0)} to ${rankWords(r1)}`;
    changes.push(worded(ctx, words, `meso rank ${r0} to ${r1}`));
  }

  const h0 = hailIn(then);
  const h1 = hailIn(now);
  if (Math.abs(h1 - h0) >= 0.25) {
    const words = h0 === 0 ? `hail up to ${inches(h1)} now` : h1 === 0 ? "no large hail now" : `hail ${h1 > h0 ? "up" : "down"} from ${inches(h0)} to ${inches(h1)}`;
    changes.push(words);
  }

  if (now.structure && then.structure) {
    const dTop = now.structure.topKft - then.structure.topKft;
    if (Math.abs(dTop) >= 5) {
      changes.push(worded(ctx, `tops ${dTop > 0 ? "up" : "down"} ${feet(Math.abs(dTop))}`, `tops ${feet(then.structure.topKft)} to ${feet(now.structure.topKft)}`));
    }
    const dVil = now.structure.vil - then.structure.vil;
    if (Math.abs(dVil) >= 10) changes.push(worded(ctx, dVil > 0 ? "carrying more rain and hail" : "carrying less rain and hail", `VIL ${then.structure.vil} to ${now.structure.vil}`));
  }

  const m0 = then.cell.motion;
  const m1 = now.cell.motion;
  if (m0 && m1 && m0.speedKt >= 10 && m1.speedKt >= 10) {
    const turn = ((m1.towardDeg - m0.towardDeg + 540) % 360) - 180;
    if (Math.abs(turn) >= 20) changes.push(`turned ${turn > 0 ? "right" : "left"}, now heading ${compass16(m1.towardDeg)}`);
    const dMph = Math.round((m1.speedKt - m0.speedKt) * KT_TO_MPH);
    if (Math.abs(dMph) >= 10) changes.push(`${dMph > 0 ? "faster" : "slower"}, now ${Math.round(m1.speedKt * KT_TO_MPH)} miles an hour`);
  }

  const over = `the last ${minutes === 1 ? "minute" : `${minutes} minutes`}`;
  if (changes.length === 0) return `Little change over ${over}.`;
  return `Over ${over}: ${changes.join("; ")}.`;
}

/** P: the scans, newest first, PAST_PAGE at a time from `from`. `more` is
 *  whether older scans are left. */
export function pastText(item: ListedStorm, ctx: StormListContext, from = 0): { text: string; more: boolean } {
  const newestFirst = [...item.view.storm.history].reverse();
  const tz = ctx.places[0]?.timeZone;
  const page = newestFirst.slice(from, from + PAST_PAGE);
  const more = from + PAST_PAGE < newestFirst.length;
  if (page.length === 0) return { text: `No earlier scans. First seen ${formatLocalTime(item.view.storm.firstSeen, tz)}.`, more: false };
  const lines = page.map((s) => {
    const tops = s.structure ? `, tops ${feet(s.structure.topKft)}` : "";
    return `${formatLocalTime(s.scanTime, tz)}: ${findings(s, ctx)}${tops}.`;
  });
  const first = `First seen ${formatLocalTime(item.view.storm.firstSeen, tz)}.`;
  // The last of several pages says P begins again; one page has nothing to begin again.
  const tail = more ? "P for earlier scans." : from > 0 ? `${first} P to start over.` : first;
  return { text: [...lines, tail].join(" "), more };
}

/** "just now", "1 minute ago", "12 minutes ago". */
export function ageText(scanTime: Date, now: Date): string {
  const m = Math.floor((now.getTime() - scanTime.getTime()) / 60_000);
  return m < 1 ? "just now" : m === 1 ? "1 minute ago" : `${m} minutes ago`;
}

/** V: which radar it's seen from, how old the scan is, how low the radar sees, and who else sees it. */
export function viewText(item: ListedStorm, ctx: StormListContext): string {
  const v = item.view;
  const s = latest(v.storm);
  const tz = ctx.places[0]?.timeZone;
  const beam = (ft: number) => `${roundBeamFt(ft).toLocaleString("en-US")} feet`;
  const parts = [
    `Seen from ${ctx.radarName(v.storm.site)} radar, ${formatLocalTime(s.scanTime, tz)} scan, ${ageText(s.scanTime, ctx.now)}.`,
    `${miles(Math.round(v.rangeMi))} from the radar; its lowest beam is about ${beam(v.beamFt)} up there.`
  ];
  for (const o of v.alsoSeen) {
    parts.push(`Also seen from ${ctx.radarName(o.storm.site)} radar as ${o.storm.id}, ${miles(Math.round(o.rangeMi))} away, lowest beam about ${beam(o.beamFt)}.`);
  }
  return parts.join(" ");
}

/** Enter: all of it. */
export function stormDetail(item: ListedStorm, ctx: StormListContext): string {
  if (item.gone) return stormBrief(item, ctx);
  return [
    stormBrief(item, ctx),
    rotationText(item, ctx),
    hailText(item, ctx),
    structureText(item, ctx),
    trendText(item, ctx),
    reportsText(item, ctx),
    viewText(item, ctx)
  ].filter(Boolean).join(" ");
}

/** The newest scan among the storms, for saying how old the list is. */
export function newestScan(storms: readonly TrackedStorm[]): Date | null {
  let best: Date | null = null;
  for (const s of storms) {
    const t = latest(s).scanTime;
    if (!best || t > best) best = t;
  }
  return best;
}


/** The visible shorthand beside a storm in the list: its strongest finding. */
export function stormTag(item: ListedStorm): string {
  if (item.gone) return "Gone";
  const s = latest(item.view.storm);
  if (hasTvs(s)) return "TVS";
  if (hasEtvs(s)) return "ETVS";
  if (s.mesocyclones.length) return "Meso";
  if (hailIn(s) >= 1) return "Hail";
  return "Cell";
}

/** Newest scans this old are said to be old, wherever the storms are counted. */
export const OLD_SCAN_MS = 15 * 60_000;

/** "Newest radar scan is 22 minutes old.", or null while it's fresh. */
export function oldScanText(newest: Date | null, now: Date): string | null {
  if (!newest) return null;
  const ms = now.getTime() - newest.getTime();
  if (Math.round(ms / 60_000) * 60_000 < OLD_SCAN_MS) return null;
  return `Newest radar scan is ${ageWords(ms)} old.`;
}

/** A scan's age as said: minutes, then hours from two hours, then days from two days. */
export function ageWords(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (minutes < 120) return unit(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? unit(hours, "hour") : unit(Math.round(hours / 24), "day");
}

const or = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);

/**
 * How many storms the list holds, or why it holds none: still getting the
 * scans, the radars out of reach, or nothing on them. Says when the newest
 * scan is old, so old storms aren't heard as now.
 */
export function stormCountText(status: Pick<RadarStormsNow, "state" | "radars" | "newest" | "quiet">, count: number, now: Date): string {
  if (status.state === "off" || status.state === "waiting") return "Getting the storms from the radars.";
  if (status.state === "unreachable") return "The radars can't be reached right now; trying again automatically.";
  const counted = count > 0
    ? `${count} storm${count === 1 ? "" : "s"} on radar.`
    : status.radars.length > 0 ? `No storms on ${or(status.radars)} radar.` : "No storms on the radars.";
  return [counted, oldScanText(status.newest, now), ...(status.quiet ?? []).map((q) => q.text)].filter(Boolean).join(" ");
}
