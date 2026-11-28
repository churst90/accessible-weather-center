import type { Place } from "../types";
import { formatLocalDateTime, formatLocalTime } from "../time";
import type { Afd, AfdSection } from "./afd";
import { sectionUnits } from "./afd";
import type { AfdChanges, SectionChange } from "./afdChanges";
import { placesText } from "../alerts/FavoriteAlertWatcher";

/**
 * What the forecast-discussion reader says. The reader's words are spoken
 * on each key press rather than left to focus, which a screen reader in
 * application mode may not read on a plain paragraph.
 */

/** Past this, the discussion's age is the first thing said: during a
 *  severe event a fourteen-hour-old discussion is actively misleading. */
export const STALE_MS = 12 * 3_600_000;

/** A section written this long before the product is one carried over
 *  unchanged from an earlier issue. A few minutes is the same issue:
 *  sections are stamped as they're written, the product when it's sent. */
const CARRIED_MS = 30 * 60_000;

/** "40 minutes", "2 hours", "3 days". */
export function ageText(issued: Date, now: Date): string {
  const min = Math.max(0, Math.floor((now.getTime() - issued.getTime()) / 60_000));
  if (min < 1) return "less than a minute";
  if (min < 60) return min === 1 ? "1 minute" : `${min} minutes`;
  const h = Math.floor(min / 60);
  if (h < 48) return h === 1 ? "1 hour" : `${h} hours`;
  const d = Math.floor(h / 24);
  return `${d} days`;
}

export function isStale(afd: Afd, now: Date): boolean {
  return now.getTime() - afd.issued.getTime() > STALE_MS;
}

export function carriedOver(s: AfdSection, afd: Afd): boolean {
  return !!s.written && afd.issued.getTime() - s.written.getTime() > CARRIED_MS;
}

const time = (d: Date, tz: string | null | undefined) =>
  formatLocalTime(d, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });

/** "Aviation", "near term and short term": the sections an update changed. */
export function updatedText(afd: Afd): string | null {
  const names = afd.sections.filter((s) => s.updated).map((s) => s.title.toLowerCase());
  if (names.length === 0) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return list[0].toUpperCase() + list.slice(1);
}

/** "aviation", but "Short Term Forecast Southcentral Alaska" keeps its
 *  capitals, which are places'. */
export const inSentence = (title: string) => (/[A-Z]/.test(title.slice(1)) ? title : title[0].toLowerCase() + title.slice(1));

const dayKey = (d: Date, tz: string | null | undefined) =>
  formatLocalDateTime(d, tz, { year: "numeric", month: "2-digit", day: "2-digit" });

/** "the 5:00 PM CST issue", "yesterday's 5:00 PM CST issue", "Wednesday's
 *  5:00 PM CST issue": the bare time when it was today, as heard now. */
function issueAt(d: Date, tz: string | null | undefined, now: Date): string {
  const day = dayKey(d, tz);
  if (day === dayKey(now, tz)) return `the ${time(d, tz)} issue`;
  if (day === dayKey(new Date(now.getTime() - 86_400_000), tz)) return `yesterday's ${time(d, tz)} issue`;
  return `${formatLocalDateTime(d, tz, { weekday: "long" })}'s ${time(d, tz)} issue`;
}

/** "Changed since the 5:00 PM CST issue: aviation." "2 sections changed
 *  since the 5:00 PM CST issue: aviation; watches, warnings and
 *  advisories." Past one, the count first and semicolons between: titles
 *  have commas and "and" in them, and by ear the count is what says where
 *  each ends. */
export function changesText(afd: Afd, ch: AfdChanges, tz: string | null | undefined, now: Date): string {
  const titles = (k: SectionChange) => afd.sections.filter((_, i) => ch.sections[i] === k).map((s) => inSentence(s.title));
  const changed = titles("changed");
  const added = titles("new");
  const dropped = ch.dropped.map(inSentence);
  const since = `since ${issueAt(ch.since, tz, now)}`;
  /** "Changed since …: aviation." or "2 sections changed since …: a; b." */
  const say = (t: readonly string[], one: string, many: string, rest: string) =>
    t.length === 1 ? `${one}${rest}: ${t[0]}.` : `${t.length} ${many}${rest}: ${t.join("; ")}.`;
  if (changed.length + added.length + dropped.length === 0) return `Nothing has changed ${since}.`;
  const parts: string[] = [];
  if (afd.sections.length > 1 && changed.length + added.length === afd.sections.length) {
    parts.push(`Every section has changed ${since}.`);
  } else if (changed.length) {
    parts.push(say(changed, "Changed", "sections changed", ` ${since}`));
    if (added.length) parts.push(say(added, "New", "new sections", ""));
  } else if (added.length) {
    parts.push(say(added, "New", "new sections", ` ${since}`));
  } else {
    parts.push(`No section has changed ${since}.`);
  }
  if (dropped.length) parts.push(say(dropped, "No longer included", "sections no longer included", ""));
  return parts.join(" ");
}

/** "Issued 9:33 PM CST, 2 hours ago." Without the age when it's already
 *  been said, as it is first on a stale one. */
export function issuedText(afd: Afd, tz: string | null | undefined, now: Date, withAge = true): string {
  return withAge ? `Issued ${time(afd.issued, tz)}, ${ageText(afd.issued, now)} ago.` : `Issued ${time(afd.issued, tz)}.`;
}

/**
 * Said on entry and on switching office. The first time in a session it
 * says the keys and that the warnings are the authority; after that it's
 * short, since it's heard on every entry.
 */
export function afdIntro(
  afd: Afd,
  opts: { timeZone: string | null | undefined; now: Date; first: boolean; places: readonly Place[]; changes?: AfdChanges | null }
): string {
  const parts: string[] = [];
  if (isStale(afd, opts.now)) parts.push(`This discussion is ${ageText(afd.issued, opts.now)} old.`);
  const where = opts.places.length ? ` for ${placesText(opts.places)}` : "";
  parts.push(opts.first
    ? `Forecast discussion from ${afd.officeName}${where}. ${issuedText(afd, opts.timeZone, opts.now, !isStale(afd, opts.now))}`
    : `Forecast discussion, ${afd.officeName}${where}${isStale(afd, opts.now) ? "" : `, ${ageText(afd.issued, opts.now)} old`}.`);
  // What changed since the last issue when it's known; otherwise what the
  // office's update note says.
  const upd = updatedText(afd);
  if (opts.changes) parts.push(changesText(afd, opts.changes, opts.timeZone, opts.now));
  else if (upd) parts.push(`Updated: ${upd.toLowerCase()}.`);
  parts.push(`${afd.sections.length} section${afd.sections.length === 1 ? "" : "s"}.`);
  if (opts.first) {
    parts.push(
      "Up and down arrows for sections, left and right for paragraphs, Enter reads a whole section. " +
      "T or Escape to return. This is the forecaster's reasoning; the warnings are the authority."
    );
  }
  return parts.join(" ");
}

/** What a heading leads with: "Changed" or "New" against the last issue
 *  when that's known, otherwise "Updated" when the office's note names it. */
function headingMark(s: AfdSection, change: SectionChange | undefined): string {
  if (change) return change === "changed" ? "Changed. " : change === "new" ? "New. " : "";
  return s.updated ? "Updated. " : "";
}

/** The badge shown before a heading, the same mark as said. */
export function headingBadge(s: AfdSection, change: SectionChange | undefined): string | null {
  return headingMark(s, change).replace(/\. $/, "") || null;
}

/** "Updated. Short term, Saturday through Sunday night. Written 11:35 AM
 *  CST, carried over from an earlier issue." */
export function sectionHeading(s: AfdSection, afd: Afd, tz: string | null | undefined, change?: SectionChange): string {
  const lead = `${headingMark(s, change)}${s.title}${s.period ? `, ${s.period}` : ""}.`;
  return carriedOver(s, afd) ? `${lead} Written ${time(s.written!, tz)}, carried over from an earlier issue.` : lead;
}

/** Up or Down onto a section: its heading and how long it is, in
 *  paragraphs, or in parts when it has a list, subheadings or a table, since
 *  each item and row is a press of its own. */
export function sectionArrival(s: AfdSection, afd: Afd, tz: string | null | undefined, change?: SectionChange): string {
  const n = sectionUnits(s).length;
  const unit = s.blocks.every((b) => b.kind === "paragraph") ? "paragraph" : "part";
  return `${sectionHeading(s, afd, tz, change)} ${n} ${unit}${n === 1 ? "" : "s"}.`;
}

/** Enter: the heading, then every paragraph. */
export function sectionInFull(s: AfdSection, afd: Afd, tz: string | null | undefined, change?: SectionChange): string {
  return [sectionHeading(s, afd, tz, change), ...sectionUnits(s)].join(" ");
}
