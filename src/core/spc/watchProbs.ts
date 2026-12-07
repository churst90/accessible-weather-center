import { compassLong } from "../radar/TileMath";
import { hailName } from "../../radar/level3/narrate";

/**
 * The Storm Prediction Center's probabilities for a tornado or severe
 * thunderstorm watch (the WWP product, one per watch): the chance of a
 * few tornadoes, of a strong one, of many wind and hail reports, and of
 * the worst of each, with the largest hail and gusts expected and how the
 * storms will move. A watch says storms could turn severe; these say how
 * likely, and what kind.
 *
 * A watch alert names its watch in its VTEC code (`TO.A.0724`); the table
 * names it as `WT 0724` or `WS 0722`, so the two are matched by number.
 */

export type WatchKind = "tornado" | "severe";

/** A chance as SPC writes it: "<05%" is under 5, ">95%" over 95. */
export interface WatchChance {
  pct: number;
  bound: "under" | "over" | null;
}

export interface WatchProbs {
  kind: WatchKind;
  number: number;
  /** Particularly dangerous situation. */
  pds: boolean;
  tornadoes2: WatchChance | null;
  strongTornado: WatchChance | null;
  wind10: WatchChance | null;
  /** A gust of 65 knots, 75 miles an hour, or more. */
  wind65kt: WatchChance | null;
  hail10: WatchChance | null;
  hail2in: WatchChance | null;
  combined6: WatchChance | null;
  maxHailIn: number | null;
  maxGustMph: number | null;
  topsFt: number | null;
  /** The mean storm motion, toward. */
  motion: { towardDeg: number; mph: number } | null;
}

const KT_TO_MPH = 1.150779;

/** The watch a Tornado or Severe Thunderstorm Watch alert is, from its VTEC; null for any other alert. */
export function watchNumberOf(parameters: Record<string, string[] | undefined> | null | undefined): number | null {
  for (const v of parameters?.VTEC ?? []) {
    const m = /\.(?:TO|SV)\.A\.(\d{4})\./.exec(v);
    if (m) return Number(m[1]);
  }
  return null;
}

function chance(text: string, label: RegExp): WatchChance | null {
  const m = new RegExp(`${label.source}[^:\\n]*:\\s*([<>]?)\\s*(\\d+)%`).exec(text);
  if (!m) return null;
  return { pct: Number(m[2]), bound: m[1] === "<" ? "under" : m[1] === ">" ? "over" : null };
}

function attribute(text: string, label: RegExp): string | null {
  return new RegExp(`${label.source}[^:\\n]*:\\s*(\\S+)`).exec(text)?.[1] ?? null;
}

function num(s: string | null): number | null {
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** The table from a WWP product's text; null if it isn't one. */
export function parseWatchProbs(text: string): WatchProbs | null {
  const head = /^\s*(WT|WS)\s+(\d{4})\b/m.exec(text);
  if (!head) return null;
  const t = text.toUpperCase();
  const hail = num(attribute(t, /MAX HAIL \/INCHES\//));
  const gust = num(attribute(t, /MAX WIND GUSTS SURFACE \/KNOTS\//));
  const tops = num(attribute(t, /MAX TOPS \/X 100 FEET\//));
  const vector = /MEAN STORM MOTION VECTOR[^:\n]*:\s*(\d{3})(\d{2,3})\b/.exec(t);
  // SPC gives the direction the storms come from, as winds are given.
  const motion = vector && Number(vector[2]) > 0
    ? { towardDeg: (Number(vector[1]) + 180) % 360, mph: Math.round(Number(vector[2]) * KT_TO_MPH) }
    : null;
  return {
    kind: head[1] === "WT" ? "tornado" : "severe",
    number: Number(head[2]),
    pds: /\bWT\s+\d{4}\s+PDS\b|\bWS\s+\d{4}\s+PDS\b|PARTICULARLY DANGEROUS SITUATION\s*:\s*YES/.test(t),
    tornadoes2: chance(t, /PROB OF 2 OR MORE TORNADOES/),
    strongTornado: chance(t, /PROB OF 1 OR MORE STRONG/),
    wind10: chance(t, /PROB OF 10 OR MORE SEVERE WIND/),
    wind65kt: chance(t, /PROB OF 1 OR MORE WIND EVENTS/),
    hail10: chance(t, /PROB OF 10 OR MORE SEVERE HAIL/),
    hail2in: chance(t, /PROB OF 1 OR MORE HAIL EVENTS/),
    combined6: chance(t, /PROB OF 6 OR MORE COMBINED/),
    maxHailIn: hail !== null && hail > 0 ? hail : null,
    maxGustMph: gust !== null && gust > 0 ? Math.round((gust * KT_TO_MPH) / 5) * 5 : null,
    topsFt: tops !== null && tops > 0 ? tops * 100 : null,
    motion
  };
}

/** "30 percent"; "under 5 percent". */
export function chanceWords(c: WatchChance): string {
  return `${c.bound ? `${c.bound} ` : ""}${c.pct} percent`;
}

/** "a 30 percent chance", "an 80 percent chance", "a less than 5 percent chance". */
export function aChance(c: WatchChance): string {
  if (c.bound) return `a ${c.bound === "under" ? "less" : "more"} than ${c.pct} percent chance`;
  const an = /^(8|11|18|8\d)$/.test(String(c.pct));
  return `${an ? "an" : "a"} ${c.pct} percent chance`;
}

function hailWords(inches: number): string {
  const size = inches === 0.5 ? "half an inch" : inches === 1 ? "1 inch" : `${inches} inches`;
  const name = hailName(inches);
  return `${size}${name ? ` (${name} size)` : ""}`;
}

type Item = [string, WatchChance | null];

/** "a 30 percent chance of 2 or more tornadoes, and a 20 percent chance of a strong tornado". */
function chancesOf(items: Item[]): string {
  const said = items.flatMap(([what, c]) => (c ? [`${aChance(c)} of ${what}`] : []));
  return said.length > 1 ? `${said.slice(0, -1).join(", ")}, and ${said[said.length - 1]}` : said.join("");
}

/** The two chances that fit the kind of watch. */
function headline(p: WatchProbs): Item[] {
  return p.kind === "tornado"
    ? [["2 or more tornadoes", p.tornadoes2], ["a strong tornado", p.strongTornado]]
    : [["10 or more damaging wind reports", p.wind10], ["10 or more severe hail reports", p.hail10]];
}

/** Its name as the alert gives it: "Tornado Watch 724". */
export function watchName(p: WatchProbs): string {
  return `${p.kind === "tornado" ? "Tornado" : "Severe Thunderstorm"} Watch ${p.number}`;
}

/**
 * Said once when the watch is new: which watch, by the place it was told
 * for, so the number has something to hang on; that it's a particularly
 * dangerous situation; then the two chances that fit the kind of watch,
 * each said as a chance so a figure is never heard as a count.
 */
export function watchProbsBrief(p: WatchProbs, over?: string): string {
  const name = `${watchName(p)}${over ? `, over ${over},` : ""}`;
  const said = chancesOf(headline(p));
  if (p.pds) {
    const lead = `${name} is a particularly dangerous situation.`;
    return said ? `${lead} The Storm Prediction Center gives ${said}.` : lead;
  }
  return said ? `${name.replace(/,$/, "")}: the Storm Prediction Center gives ${said}.` : "";
}

/** The whole table, for the alert's details, a sentence for each kind of storm. */
export function watchProbsDetail(p: WatchProbs): string {
  const groups: Array<[string, Item[]]> = [
    ["Tornadoes", [["2 or more", p.tornadoes2], ["a strong one (EF2 or stronger)", p.strongTornado]]],
    ["Wind", [["10 or more damaging wind reports", p.wind10], ["a gust of 75 miles an hour or more", p.wind65kt]]],
    ["Hail", [["10 or more severe hail reports", p.hail10], ["hail 2 inches or larger", p.hail2in]]],
    ["In all", [["6 or more hail or wind reports", p.combined6]]]
  ];
  const chances = groups.flatMap(([group, items]) => {
    const said = chancesOf(items);
    return said ? [`${group}: ${said}.`] : [];
  });
  const expected = [
    p.maxHailIn !== null ? `hail up to ${hailWords(p.maxHailIn)}` : "",
    p.maxGustMph !== null ? `gusts up to ${p.maxGustMph} miles an hour` : "",
    p.topsFt !== null ? `storm tops to ${p.topsFt.toLocaleString("en-US")} feet` : "",
    p.motion ? `storms moving ${compassLong(p.motion.towardDeg)} at ${p.motion.mph} miles an hour` : ""
  ].filter(Boolean);
  return [
    p.pds ? "A particularly dangerous situation." : "",
    chances.length ? `The Storm Prediction Center's chances for this watch. ${chances.join(" ")}` : "",
    expected.length ? `Expected: ${expected.join("; ")}.` : ""
  ].filter(Boolean).join(" ");
}

/** The tray's notice: which watch and where, then the brief's chances, a line each. */
export function watchProbsToast(p: WatchProbs, over?: string): { title: string; body: string; urgency: "normal" } {
  const lines = [
    p.pds ? "Particularly dangerous situation." : "",
    over ? `Over ${over}.` : "",
    ...headline(p).flatMap(([what, c]) => (c ? [`Chance of ${what}: ${chanceWords(c)}`] : []))
  ].filter(Boolean);
  return { title: `${watchName(p)} chances`, body: lines.join("\n"), urgency: "normal" };
}
