import type { LatLon } from "../types";

/**
 * Mesoscale discussions: the Storm Prediction Center's (SPC, severe and
 * winter) and the Weather Prediction Center's (WPC, heavy rain and snow).
 *
 * A discussion is the forecaster saying "we're watching this area for the
 * next few hours", often before any watch exists. That's why it's worth
 * hearing: it is the earliest official word that a watch may be coming,
 * and it carries the chance of one.
 *
 * Read from the product text as NWS sends it (api.weather.gov products
 * SWO/MCD and FFG/MPD) and as SPC's archive shows it, which is the same
 * text indented three spaces. Every field is matched without regard to
 * case: SPC writes "SUMMARY...", WPC "Summary...".
 */

export type DiscussionCenter = "SPC" | "WPC";

/** What a discussion is about, for the kinds the user can choose. */
export type DiscussionKind = "severe" | "winter" | "rain" | "other";

export interface Discussion {
  center: DiscussionCenter;
  number: number;
  kind: DiscussionKind;
  /** The "Concerning" line, as it reads aloud: "Severe potential, Tornado Watch likely". */
  concerning: string;
  /** The "Areas affected" line, one line. */
  areas: string;
  /** The chance of a watch, 0-100, when SPC gives one. */
  watchChance: number | null;
  issued: Date;
  validFrom: Date | null;
  validUntil: Date | null;
  /** The summary, one paragraph. With no summary, the discussion's first
   *  sentences, up to `SUMMARY_MAX` characters: it is spoken unasked. */
  summary: string;
  /** The forecaster's discussion, paragraphs apart by a blank line, each on
   *  one line. Read in full only when asked for. */
  discussion: string;
  /** The area it covers. Empty when the text has none. */
  polygon: LatLon[];
}

/** Fold the text's line wrapping into single spaces. */
function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** A "Name...value" field, which runs to the next blank line. Not to `$`:
 *  with the m flag that's the end of the line, and fields wrap. Three dots
 *  or more: WPC sometimes types four, "DISCUSSION....A band". */
function field(text: string, name: string): string | null {
  const m = new RegExp(`^${name}\\.{3,}([\\s\\S]*?)(?:\\n[ \\t]*\\n|(?![\\s\\S]))`, "im").exec(text);
  return m ? oneLine(m[1]) : null;
}

/**
 * "Severe potential...Tornado Watch likely" reads "Severe potential, Tornado
 * Watch likely". A run of watch numbers, "Tornado Watch 701...702...703...",
 * reads "Tornado Watch 701, 702 and 703".
 */
export function concerningText(raw: string): string {
  const parts = raw.split(/\.{3,}/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (/^\d+$/.test(p) && prev && /\d$/.test(prev)) out[out.length - 1] = `${prev}, ${p}`;
    else out.push(p);
  }
  // The last number in a run is joined with "and".
  return out.map((p) => p.replace(/, (\d+)$/, " and $1")).join(", ");
}

/** The kind, from the Concerning line. Freezing rain is winter, not rain. */
export function kindOf(concerning: string): DiscussionKind {
  if (/severe|tornado|thunderstorm|\bwatch/i.test(concerning)) return "severe";
  if (/snow|freezing|sleet|\bice\b|winter|blizzard/i.test(concerning)) return "winter";
  if (/rain|flood/i.test(concerning)) return "rain";
  return "other";
}

/**
 * The polygon from "LAT...LON 34149793 33619861 ...". Each point is four
 * digits of latitude and four of west longitude, in hundredths, with the
 * hundreds digit of longitude dropped: 9793 is 97.93 W, 0123 is 101.23 W.
 * The points run until something that isn't digits or space: "$$", or the
 * end. A damaged token, not eight digits, is skipped.
 */
export function parsePolygon(text: string): LatLon[] {
  const m = /LAT\.\.\.LON([\d\s]*)/.exec(text);
  if (!m) return [];
  const out: LatLon[] = [];
  for (const tok of m[1].match(/\b\d{8}\b/g) ?? []) {
    const lat = Number(tok.slice(0, 4)) / 100;
    let lon = Number(tok.slice(4)) / 100;
    if (lon < 50) lon += 100;
    out.push({ lat, lon: -lon });
  }
  return out;
}

/**
 * Whether `p` is inside the polygon. Open polygons (WPC's) are closed. On
 * an edge, the south and west edges are inside and the north and east are
 * not, so two discussions sharing an edge don't both claim a place on it.
 * Fewer than three points cover nothing: each edge is crossed both ways.
 */
export function covers(polygon: readonly LatLon[], p: LatLon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) {
      inside = !inside;
    }
  }
  return inside;
}

const ZONE_OFFSET: Record<string, number> = {
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7,
  AKST: -9, AKDT: -8, HST: -10, UTC: 0, GMT: 0
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** The issue time from the header line, "0239 PM CDT Tue Apr 14 2026". */
export function issuedFromHeader(text: string): Date | null {
  const m = /^(\d{3,4}) (AM|PM) ([A-Z]{3,4}) \w{3} (\w{3}) (\d{1,2}) (\d{4})/m.exec(text);
  if (!m) return null;
  const offset = ZONE_OFFSET[m[3]];
  const month = MONTHS.indexOf(m[4].toUpperCase());
  if (offset === undefined || month < 0) return null;
  const hhmm = m[1].padStart(4, "0");
  let hour = Number(hhmm.slice(0, 2)) % 12;
  if (m[2] === "PM") hour += 12;
  return new Date(Date.UTC(Number(m[6]), month, Number(m[5]), hour - offset, Number(hhmm.slice(2))));
}

/**
 * A "DDHHMMZ" time, in the month of `near` or the one either side of it,
 * whichever is closest: a discussion issued the evening of the 31st can be
 * valid until the 1st.
 */
export function zTime(ddhhmm: string, near: Date): Date | null {
  const m = /(\d{2})(\d{2})(\d{2})Z/.exec(ddhhmm);
  if (!m) return null;
  const [day, hour, min] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let best: Date | null = null;
  for (const dm of [-1, 0, 1]) {
    const t = new Date(Date.UTC(near.getUTCFullYear(), near.getUTCMonth() + dm, day, hour, min));
    // Day 31 in a 30-day month rolls over; that isn't the day it said.
    if (t.getUTCDate() !== day) continue;
    if (!best || Math.abs(t.getTime() - near.getTime()) < Math.abs(best.getTime() - near.getTime())) best = t;
  }
  return best;
}

/** The longest a summary taken from the discussion runs. */
export const SUMMARY_MAX = 300;

/** "Ft.", "St." and the like don't end a sentence: "north of Ft. Lauderdale". */
const ABBREVIATION = /\b(?:Ft|St|Mt|Pt|vs|approx)\.$/;

/** Split after a full stop and before a capital or a digit: forecasters
 *  start sentences with times, "12Z observed and forecast soundings...". */
function sentences(text: string): string[] {
  const [first, ...rest] = text.split(/(?<=\.)\s+(?=[A-Z\d])/);
  const out = [first];
  for (const piece of rest) {
    const prev = out[out.length - 1];
    if (ABBREVIATION.test(prev)) out[out.length - 1] = `${prev} ${piece}`;
    else out.push(piece);
  }
  return out;
}

/** The summary, or failing that the discussion's first sentences. */
function summaryOf(text: string, discussion: string): string {
  const s = field(text, "SUMMARY");
  if (s) return s;
  const first = discussion.split("\n\n")[0];
  let out = "";
  for (const sentence of sentences(first)) {
    if (out && out.length + 1 + sentence.length > SUMMARY_MAX) break;
    out = out ? `${out} ${sentence}` : sentence;
  }
  return out;
}

/**
 * The paragraphs after "DISCUSSION...", up to the forecaster's name: SPC
 * signs "..Chalmers/Gleason.. 04/14/2026", WPC a bare "Cook", and the ATTN
 * and LAT...LON lines follow.
 */
function discussionOf(text: string): string {
  const m = /^Discussion\.{3,}([\s\S]*)/im.exec(text);
  if (!m) return "";
  const out: string[] = [];
  for (const para of m[1].split(/\n[ \t]*\n/)) {
    const p = oneLine(para);
    if (!p) continue;
    if (/^(?:\.\.|ATTN\b|LAT\.\.\.LON)/i.test(p)) break;
    if (out.length > 0 && !/[.!?]$/.test(p) && p.split(" ").length <= 3) break;
    out.push(p);
  }
  return out.join("\n\n");
}

/**
 * Read one discussion. `issued` is the product's issuance time where the
 * API gives it; otherwise it's read from the header. Null when the text
 * isn't a mesoscale discussion.
 */
export function parseDiscussion(text: string, issued?: Date | null): Discussion | null {
  // The archive indents every line three spaces.
  const body = text.replace(/^ {3}/gm, "");
  const head = /^Mesoscale (Precipitation )?Discussion (\d+)/im.exec(body);
  if (!head) return null;
  const when = issued ?? issuedFromHeader(body);
  if (!when) return null;
  const rawConcerning = field(body, "Concerning") ?? "";
  const concerning = concerningText(rawConcerning);
  const valid = /^Valid (\d{6}Z) - (\d{6}Z)/im.exec(body);
  const chance = /^Probability of Watch Issuance\.\.\.(\d{1,3}) percent/im.exec(body);
  const discussion = discussionOf(body);
  return {
    center: head[1] ? "WPC" : "SPC",
    number: Number(head[2]),
    kind: kindOf(rawConcerning),
    concerning,
    areas: (field(body, "Areas affected") ?? "").replace(/\.+$/, "").replace(/\.{3}/g, ", "),
    watchChance: chance ? Number(chance[1]) : null,
    issued: when,
    validFrom: valid ? zTime(valid[1], when) : null,
    validUntil: valid ? zTime(valid[2], when) : null,
    summary: summaryOf(body, discussion),
    discussion,
    polygon: parsePolygon(body)
  };
}

/** Same center and number: a re-send (a typo fixed) is the same discussion. */
export function discussionKey(d: Pick<Discussion, "center" | "number">): string {
  return `${d.center}-${d.number}`;
}
