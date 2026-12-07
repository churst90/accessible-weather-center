/**
 * The Weather Service's notices about its radars: the FTM, "free text
 * message", each office sends when a radar goes down, will go down for
 * maintenance, or is back. They're the office's own words, so they're told
 * as the office's, apart from what the radar itself shows (service.ts says
 * when a radar's scans stop coming).
 *
 * A notice is filed under the radar's last three letters, FTMEYX for KEYX,
 * and terminal radars at airports (TDWRs, TPIT) send them too; the app
 * watches only the Weather Service's own, so a notice that names a terminal
 * radar is for no radar of ours. The text is free: some offices write a
 * header, some a "MESSAGE DATE:" line, most sign off after "$$" or "&&",
 * and times are in UTC as "18Z", "2300Z", "18 UTC" or "050600Z". What's
 * said is the text alone, in sentence case, with the radar's code as "the
 * radar" and the times as the place's clock.
 */
import { formatLocalTime } from "../../core/time";

/** "down": down, or going down; "back": back in service; "note": anything else. */
export type RadarMessageState = "down" | "back" | "note";

export interface RadarMessage {
  /** The product's id on api.weather.gov. */
  id: string;
  issued: Date;
  /** The three letters it's filed under: "EYX" from FTMEYX. */
  code: string;
  /** For an airport's terminal radar, which the app doesn't watch. */
  terminal: boolean;
  state: RadarMessageState;
  /** What the office wrote, on one line, its header and sign-off dropped. */
  body: string;
}

const HEADER = [
  /^\s*MESSAGE DATE\b/i,
  /^\s*(TDWR|WSR-88D|RADAR)?\s*(OUTAGE NOTIFICATION|FREE TEXT MESSAGE)\s*$/i,
  /^\s*NATIONAL WEATHER SERVICE\b/i,
  /^\s*\d{3,4}\s+[AP]M\s+[A-Z]{3,4}\s+[A-Z]{3}\s+[A-Z]{3}\s+\d{1,2}\s+\d{4}\s*$/i
];

/** The notice in a product's text; null for one that isn't an FTM. */
export function parseRadarMessage(id: string, text: string, issued: Date): RadarMessage | null {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*FTM[A-Z0-9]{3}\s*$/.test(l));
  if (at < 0) return null;
  const code = lines[at].trim().slice(3);
  let joined = "";
  let prev = "";
  for (const line of lines.slice(at + 1)) {
    // What follows the sign-off is the forecaster's name or initials.
    if (/^\s*(\$\$|&&)/.test(line)) break;
    if (HEADER.some((re) => re.test(line))) continue;
    // A line cut at the 80th column mid-word, "REMAI" then "N DOWN".
    joined += prev.length >= 80 && /\w$/.test(prev) && /^\w/.test(line) ? line : ` ${line}`;
    prev = line;
  }
  let body = joined.replace(/\*+/g, " ").replace(/\s+/g, " ").trim();
  // Initials after the last sentence, "...BACK IN SERVICE. DME", "/DAS", "- DEA".
  body = body.replace(/(?:(?<=[.!])\s+|\s+[-/]\s*)[A-Z]{2,4}\s*$/, "").trim();
  if (!/[A-Za-z]{2}/.test(body)) return null;
  const upper = body.toUpperCase();
  const terminal = /\bTERMINAL DOPPLER|\bTDWR\b/.test(upper) || new RegExp(`\\bT${code}\\b`).test(upper);
  return { id, issued, code, terminal, state: stateOf(upper), body };
}

const BACK = /\bRETURN(?:ED|ING)\b|\bRETRUNING\b|\bBACK (?:IN|TO|ON) ?(?:SERVICE|LINE|OPERATION)|\bBACK UP AND RUNNING\b|\bIS (?:NOW )?(?:FULLY )?OPERATIONAL\b|\b(?:HAS BEEN|IS) RESTORED\b|\bMAINTENANCE (?:HAS BEEN|IS) COMPLETED?\b/;
const DOWN = /\bDOWN\b|\bOUT OF SERVICE\b|\bOFF ?LINE\b|\bINOPERABLE\b|\bOUTAGE\b|\bUNAVAILABLE\b|\bNOT AVAILABLE\b|\bMAINT|\bMATENENCE\b|\bEXTENDED\b|\bNOT TRANSMITTING\b/;

function stateOf(upper: string): RadarMessageState {
  // "Will be down... estimated time back up around 23 UTC" is going down;
  // "has returned to service" can't be read as down.
  if (BACK.test(upper)) return "back";
  if (DOWN.test(upper)) return "down";
  return "note";
}

/** Whether a notice is about this radar: "KEYX". */
export function messageIsFor(msg: RadarMessage, site: string): boolean {
  return !msg.terminal && site.length === 4 && msg.code === site.slice(1).toUpperCase();
}

const SHORTHAND: Array<[RegExp, string]> = [
  [/\bel techs?\b/gi, "electronics technicians"],
  [/\btechs\b/gi, "technicians"],
  [/\bmaint\b\.?/gi, "maintenance"],
  [/\bmatenence\b/gi, "maintenance"],
  [/\bretruning\b/gi, "returning"],
  [/\brts\b/gi, "return to service"],
  [/\bwfo\b/gi, "Weather Service office"],
  [/\bsw note\b/gi, "software note"]
];

const STATES = "al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy|pr|gu";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * A UTC time in a notice, resolved against when it was sent: the first
 * such time at or after two hours before, since "returned to service as of
 * 04:25Z" looks back a little and "down 12Z to 22Z Monday" ahead. A time
 * that would come before the one just said in the notice is the next day.
 */
function resolver(issued: Date) {
  let last = -Infinity;
  return (day: number | null, h: number, m: number): Date | null => {
    if (h > 23 || m > 59) return null;
    const base = new Date(Date.UTC(issued.getUTCFullYear(), issued.getUTCMonth(), issued.getUTCDate(), h, m));
    let t: number;
    if (day !== null) {
      // "050600Z": the 5th at 06:00, this month or the next.
      const d = new Date(Date.UTC(issued.getUTCFullYear(), issued.getUTCMonth(), day, h, m));
      if (d.getTime() < issued.getTime() - 15 * 86_400_000) d.setUTCMonth(d.getUTCMonth() + 1);
      t = d.getTime();
    } else {
      t = base.getTime();
      while (t < issued.getTime() - 2 * 3_600_000) t += 86_400_000;
      while (t < last) t += 86_400_000;
    }
    last = t;
    return new Date(t);
  };
}

/** "6 AM", "4:25 PM", "6 AM tomorrow", "6 AM Tuesday": the place's clock, and the day when it isn't today. */
function clockWords(t: Date, timeZone: string | undefined, now: Date): string {
  const opts: Intl.DateTimeFormatOptions = t.getUTCMinutes() === 0 && minutesInZone(t, timeZone) % 60 === 0
    ? { hour: "numeric" }
    : { hour: "numeric", minute: "2-digit" };
  const clock = formatLocalTime(t, timeZone, opts).replace(/^12 PM$/, "noon");
  const days = dayNumber(t, timeZone) - dayNumber(now, timeZone);
  // Midnight starting tomorrow is tonight's; "midnight tomorrow" could be either end of the day.
  if (clock === "12 AM" && days === 1) return "midnight tonight";
  if (clock === "12 AM" && days === 0) return "midnight last night";
  if (days === 0) return clock;
  if (days === 1) return `${clock} tomorrow`;
  if (days === -1) return `${clock} yesterday`;
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", ...(timeZone ? { timeZone } : {}) }).format(t);
  return `${clock} ${weekday}`;
}

function minutesInZone(t: Date, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat("en-US", { minute: "numeric", ...(timeZone ? { timeZone } : {}) }).formatToParts(t);
  return Number(parts.find((p) => p.type === "minute")?.value ?? 0);
}

/** Days since the epoch on the place's calendar. */
function dayNumber(t: Date, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", ...(timeZone ? { timeZone } : {}) }).formatToParts(t);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Math.floor(Date.UTC(get("year"), get("month") - 1, get("day")) / 86_400_000);
}

/** "6 AM-noon" is heard as two times; a range is said with "to". */
const spokenRange = (between: string) => (/^\s*[-–]\s*$/.test(between) ? " to " : between);

/** The notice's UTC times as the place's clock. */
function timesInWords(s: string, issued: Date, timeZone: string | undefined, now: Date): string {
  const at = resolver(issued);
  const say = (d: Date | null, whole: string) => (d ? clockWords(d, timeZone, now) : whole);
  const Z = String.raw`\s?(?:Z|UTC|GMT)\b`;
  const month = String.raw`(?:${MONTHS.map((m) => m.slice(0, 3)).join("|")})[a-z]*\.?`;
  // One pass, so the times are met in the order they're written: each is
  // taken as no earlier than the one before it.
  const forms = [
    // "1300 TO 2100 UTC": the zone said once for both.
    String.raw`(?<h1>\d{2})(?<m1>\d{2})(?<between>\s*[-–]\s*|\s+(?:to|and|until|through)\s+)(?<h2>\d{2})(?<m2>\d{2})${Z}`,
    // "01z 4 December 2026", "1400Z DEC 7": with the date after.
    String.raw`(?<dh>\d{1,2}):?(?<dm>\d{2})?${Z}\s+(?:(?<dd1>\d{1,2})\s+${month}|${month}\s+(?<dd2>\d{1,2})\b)(?:,?\s+\d{4})?`,
    // "03/2235Z", "050600Z": with the day of the month first.
    String.raw`(?<day>\d{2})/?(?<hh>\d{2})(?<mm>\d{2})${Z}`,
    // "2300Z", "04:25Z", "22:00z", "18Z", "18 UTC", "01z".
    String.raw`(?<h>\d{1,2}):?(?<m>\d{2})?${Z}`
  ];
  s = s.replace(new RegExp(String.raw`\b(?:${forms.join("|")})`, "gi"), (whole: string, ...rest: unknown[]) => {
    const g = rest.at(-1) as Record<string, string | undefined>;
    const n = (v: string | undefined) => Number(v ?? 0);
    if (g.h1 !== undefined) {
      const a = at(null, n(g.h1), n(g.m1));
      const b = at(null, n(g.h2), n(g.m2));
      return a && b ? `${say(a, whole)}${spokenRange(g.between!)}${say(b, whole)}` : whole;
    }
    if (g.dh !== undefined) return say(at(n(g.dd1 ?? g.dd2), n(g.dh), n(g.dm)), whole);
    if (g.day !== undefined) return say(at(n(g.day), n(g.hh), n(g.mm)), whole);
    return say(at(null, n(g.h), n(g.m)), whole);
  });
  // "6 AM tomorrow to 4 PM tomorrow": the day said once, at the end.
  const clock = String.raw`(?:\d{1,2}(?::\d{2})? [AP]M|noon|midnight)`;
  const day = String.raw`(?:tomorrow|yesterday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)`;
  s = s.replace(new RegExp(String.raw`(${clock}(?: ${day})?)(\s*[-–]\s*)(${clock})`, "gi"), (_, a: string, between: string, b: string) => `${a}${spokenRange(between)}${b}`);
  return s.replace(new RegExp(String.raw`(${clock}) (${day})(\s+(?:to|and|until|through)\s+)(${clock}) \2\b`, "gi"),
    (_, a: string, d: string, between: string, b: string) => `${a}${between}${b} ${d}`);
}

/** The notice's text as it's said: the radar's code as "the radar", its
 *  shorthand in words, its times as the place's clock, in sentence case. */
export function messageWords(msg: RadarMessage, timeZone: string | undefined, now: Date): string {
  let s = msg.body;
  const letters = s.replace(/[^A-Za-z]/g, "");
  const shouted = letters === letters.toUpperCase();
  const id = `[KPT]?${msg.code}`;
  s = s.replace(new RegExp(String.raw`\s*\(\s*${id}\s*\)`, "gi"), "");
  s = s.replace(new RegExp(String.raw`\bradar\s+${id}\b`, "gi"), "radar");
  s = s.replace(new RegExp(String.raw`\b(?:the\s+)?${id}\b(?:\s*\([^)]*\))?(?:\s+(?:nexrad|wsr-88d))?(?:\s+radar)?`, "gi"), "the radar");
  if (shouted) {
    s = s.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase());
    // Month and day names keep their capitals; so do a state after a town.
    s = s.replace(new RegExp(`\\b(${MONTHS.join("|")}|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b`, "g"),
      (w: string) => w[0].toUpperCase() + w.slice(1));
    s = s.replace(/\b(rda|rpg|vcp|faa|afb|nws|zr)\b/g, (w: string) => w.toUpperCase());
    // The radar's place: "the moody AFB radar", "radar wakefield va".
    const title = (w: string) => (w.length <= 3 && w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1));
    s = s.replace(/\b(the )((?:(?!the |radar\b|nexrad\b|terminal\b|weather\b|doppler\b)[a-z]+ ){1,3})(?=radar\b)/gi,
      (_, the: string, name: string) => the + name.split(" ").map((w) => (w ? title(w) : w)).join(" "));
    s = s.replace(new RegExp(String.raw`\b(radar )([a-z]+) (${STATES})\b`, "g"),
      (_, r: string, town: string, st: string) => `${r}${title(town)} ${st.toUpperCase()}`);
  }
  for (const [re, words] of SHORTHAND) s = s.replace(re, words);
  s = timesInWords(s, msg.issued, timeZone, now);
  s = s.replace(/\s+([.,;])/g, "$1").replace(/\s+/g, " ").trim();
  s = s.replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase());
  if (!/[.!?]$/.test(s)) s += ".";
  return s;
}

/** "Weather Service notice for the Las Vegas radar: The radar will be down today for maintenance." */
export function messageAnnouncement(msg: RadarMessage, radarName: string, timeZone: string | undefined, now: Date): string {
  const ageMin = Math.round((now.getTime() - msg.issued.getTime()) / 60_000);
  const when = ageMin >= 15 ? `, sent ${formatLocalTime(msg.issued, timeZone)}${dayNumber(msg.issued, timeZone) === dayNumber(now, timeZone) ? "" : " yesterday"}` : "";
  return `Weather Service notice for the ${radarName} radar${when}: ${messageWords(msg, timeZone, now)}`;
}

export function messageToast(msg: RadarMessage, radarName: string, timeZone: string | undefined, now: Date): { title: string; body: string; urgency: "normal" } {
  return { title: `${radarName} radar: Weather Service notice`, body: messageWords(msg, timeZone, now), urgency: "normal" };
}
