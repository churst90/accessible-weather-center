/**
 * What the storm scanner's per-storm events say, as notices: spoken
 * politely, toasted, and one radar chime a scan.
 *
 * The scanner fans out one event per storm and kind, all in one scan, so a
 * storm first seen already heading for home was two announcements, "new"
 * and then "approaching", back to back. Here a scan's events are one notice
 * per storm, the kinds said together, nearest storm first. Three or more
 * are one summary: a squall line comes onto the radar as half a dozen
 * cells at once.
 *
 * Radar's own judgement, never worded as a warning. NWS warnings come
 * through the alert watcher, with their own sounds.
 */
import { describeStorm, type StormEvent } from "./StormScanner";
import type { TrackedStorm } from "./StormTracker";
import type { LatLon } from "../types";

export interface StormNotice {
  storm: TrackedStorm;
  isNew: boolean;
  approaching: boolean;
  intensified: boolean;
}

/** More than this in one scan are told as one summary. */
export const STORM_NOTICES_SPOKEN = 2;

/** Closer than this, a storm is near enough to toast and chime for. */
export const STORM_NEAR_MI = 30;

/**
 * Whether a round is toasted and chimed, or only said. On an outbreak day
 * the scanner finds new cells and stronger ones all over its 150 miles,
 * scan after scan; a ping every two minutes for hours would teach anyone
 * to ignore it. A storm heading for home, or one close by, is worth it.
 */
export function stormRoundNotifies(round: readonly StormNotice[]): boolean {
  return round.some((n) => n.approaching || n.storm.distanceFromHomeMi <= STORM_NEAR_MI);
}

/** One notice per storm, approaching first, then nearest. */
export function stormNotices(events: readonly StormEvent[]): StormNotice[] {
  const byId = new Map<string, StormNotice>();
  for (const e of events) {
    if (!e.storm) continue;
    const n = byId.get(e.storm.id) ?? { storm: e.storm, isNew: false, approaching: false, intensified: false };
    n.storm = e.storm;
    if (e.kind === "storm-new") n.isNew = true;
    else if (e.kind === "storm-approaching") n.approaching = true;
    else if (e.kind === "storm-intensified") n.intensified = true;
    else continue;
    byId.set(e.storm.id, n);
  }
  return [...byId.values()].sort(
    (a, b) => Number(b.approaching) - Number(a.approaching) || a.storm.distanceFromHomeMi - b.storm.distanceFromHomeMi
  );
}

/** "New storm approaching", "Storm approaching, and has intensified", "Storm has intensified". */
export function stormHeadline(n: StormNotice): string {
  const what = n.isNew ? "New storm" : "Storm";
  if (n.approaching) return `${what} approaching${n.intensified ? ", and has intensified" : ""}`;
  if (n.intensified) return n.isNew ? "New storm, and strengthening" : "Storm has intensified";
  return "New storm detected";
}

export function stormAnnouncement(n: StormNotice, home: LatLon): string {
  return `${stormHeadline(n)}. ${describeStorm(n.storm, home)}`;
}

function counted(notices: readonly StormNotice[]): string {
  const approaching = notices.filter((n) => n.approaching).length;
  const parts: string[] = [];
  if (approaching > 0) parts.push(`${approaching} approaching`);
  const rest = notices.length - approaching;
  if (rest > 0) parts.push(`${rest} ${approaching > 0 ? "others " : ""}new or stronger`);
  return parts.join(", ");
}

/** Notices are sorted approaching first, so the first is the nearest of those. */
function lead(notices: readonly StormNotice[]): string {
  return notices[0].approaching ? "Nearest approaching" : "Nearest of them";
}

const LISTED = "The radar scene and Map Navigation list them all.";

/** "4 storms on radar: 1 approaching, 3 others new or stronger. Nearest approaching: …" */
export function stormSummary(notices: readonly StormNotice[], home: LatLon): string {
  return `${notices.length} storms on radar: ${counted(notices)}. ${lead(notices)}: ${describeStorm(notices[0].storm, home)} ${LISTED}`;
}

export function stormToast(n: StormNotice, home: LatLon): { title: string; body: string; urgency: "normal" } {
  return { title: stormHeadline(n), body: describeStorm(n.storm, home), urgency: "normal" };
}

export function stormSummaryToast(notices: readonly StormNotice[], home: LatLon): { title: string; body: string; urgency: "normal" } {
  return {
    title: `${notices.length} storms on radar: ${counted(notices)}`,
    body: `${lead(notices)}: ${describeStorm(notices[0].storm, home)}\n${LISTED}`,
    urgency: "normal"
  };
}
