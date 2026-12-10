import type { WeatherAlert } from "../types";
import type { CueLevel } from "../../audio/alertCues";
import type { FreshChange } from "./AlertWatcher";

/**
 * Which of the six alert sounds an alert gets, and whether it takes over the
 * scene rotation.
 *
 * The level is what the user should do, not NWS's severity field. NWS rates
 * a Tornado Watch and a Winter Storm Warning about the same, but one means
 * "be ready" and the other "it is coming". So the event name decides, and
 * the impact tags can raise it:
 *
 *   emergency  A Tornado or Flash Flood Emergency, or a destructive or PDS
 *              warning. NWS sends these as an ordinary warning with a raised
 *              impact tag or the words in the text, never as their own event.
 *   actNow     Short-fuse warnings: take cover now.
 *   prepare    Every other warning, and a PDS watch.
 *   watch      Watches: conditions are favourable.
 *   advisory   Everything else: statements, advisories, outlooks.
 *
 * allClear is not a level an alert has. It is the sound for a warning that
 * was cancelled or has ended. Nor is discussion: that is the sound for a
 * mesoscale discussion, which is not an alert, tropical for a hurricane
 * nearing a place, whose watches and warnings are, river for flooding at a
 * gauge near a place, whose warnings are too, earthquake for a quake
 * that has happened near a place, and aurora for the northern lights,
 * which are not alerts either.
 */

export type AlertLevel = Extract<CueLevel, "emergency" | "actNow" | "prepare" | "watch" | "advisory">;

/** The level as a word, for speech and beside the shape on screen. The same
 *  names as the sounds (CUE_GUIDE in alertCues.ts). */
export const LEVEL_WORD: Record<AlertLevel, string> = {
  emergency: "Emergency",
  actNow: "Act now",
  prepare: "Prepare",
  watch: "Watch",
  advisory: "Advisory"
};

const RANK: Record<CueLevel, number> = { radarCritical: 0, radarUrgent: 0, radarEstimate: 0, radarUpdate: 0, radarOffline: 0, discussion: 0, forecastDiscussion: 0, outlook: 0, tropical: 0, river: 0, earthquake: 0, aurora: 0, radar: 0, stormReport: 0, tornadoReport: 0, update: 0, allClear: 1, advisory: 2, watch: 3, prepare: 4, actNow: 5, emergency: 6 };

/** Seconds to minutes of warning: the threat is already happening or about to. */
const ACT_NOW_EVENTS = new Set([
  "tornado warning",
  "severe thunderstorm warning",
  "flash flood warning",
  "extreme wind warning",
  "snow squall warning",
  "dust storm warning",
  "tsunami warning",
  "earthquake warning",
  "evacuation immediate",
  "shelter in place warning",
  "civil danger warning",
  // A thunderstorm's gusts or waterspouts over water, for up to two hours.
  "special marine warning"
]);

/** NWS's own words for its highest tiers, across its hard line wraps. Never
 *  bare "emergency", which descriptions use for "emergency management". */
const EMERGENCY_TEXT = /\b(tornado|flash\s+flood)\s+emergency\b/i;
const PDS_TEXT = /\bparticularly\s+dangerous\s+situation\b/i;

function textOf(a: WeatherAlert): string {
  return `${a.headline}\n${a.description}`;
}

/**
 * Which of the highest tiers an alert is in, or null for none: a Tornado or
 * Flash Flood Emergency, a destructive severe thunderstorm warning, or a
 * particularly dangerous situation (a PDS warning, or a PDS watch).
 */
export function emergencyKind(a: WeatherAlert): "tornadoEmergency" | "flashFloodEmergency" | "destructive" | "pds" | null {
  const event = a.event.trim().toLowerCase();
  const t = a.threatTags ?? {};
  const said = EMERGENCY_TEXT.exec(textOf(a));
  const sayable = event === "tornado warning" || event === "flash flood warning";
  if (t.tornadoDamageThreat === "CATASTROPHIC" || (sayable && said && /tornado/i.test(said[1]))) return "tornadoEmergency";
  if (t.flashFloodDamageThreat === "CATASTROPHIC" || (sayable && said)) return "flashFloodEmergency";
  if (t.thunderstormDamageThreat === "DESTRUCTIVE") return "destructive";
  if (t.tornadoDamageThreat === "CONSIDERABLE") return "pds";
  if ((sayable || /\bwatch$/.test(event)) && PDS_TEXT.test(textOf(a))) return "pds";
  return null;
}

function isEmergency(a: WeatherAlert, event: string): boolean {
  const t = a.threatTags ?? {};
  if (t.tornadoDamageThreat === "CATASTROPHIC" || t.tornadoDamageThreat === "CONSIDERABLE") return true;
  if (t.flashFloodDamageThreat === "CATASTROPHIC") return true;
  if (t.thunderstormDamageThreat === "DESTRUCTIVE") return true;
  if (event !== "tornado warning" && event !== "flash flood warning") return false;
  return EMERGENCY_TEXT.test(textOf(a)) || PDS_TEXT.test(textOf(a));
}

/** The level of the alert itself, whatever message carried it. */
export function alertLevel(a: WeatherAlert): AlertLevel {
  const event = a.event.trim().toLowerCase();
  if (isEmergency(a, event)) return "emergency";
  if (ACT_NOW_EVENTS.has(event)) return "actNow";
  // Fails toward being heard: an event this list has never seen, rated
  // Extreme and Immediate by NWS, is not left as an advisory chime.
  if (a.severity === "Extreme" && a.urgency === "Immediate") return "actNow";
  if (/\bwarning$/.test(event)) return "prepare";
  if (/\bwatch$/.test(event)) return PDS_TEXT.test(textOf(a)) ? "prepare" : "watch";
  return "advisory";
}

/** Prepare and above take over the rotation and get the narrator's warning. */
export function interrupts(level: CueLevel | null): boolean {
  return level !== null && RANK[level] >= RANK.prepare;
}

/**
 * The sound for one fresh alert, or null for none.
 *
 * A cancellation sounds the all-clear only for a warning: a watch or an
 * advisory lifted early is news, but not news worth a sound. An extension
 * is the advisory chime whatever the alert: nothing new to do, but its end
 * moved.
 */
export function cueFor(a: WeatherAlert, change: FreshChange): CueLevel | null {
  switch (change.kind) {
    case "cancelled": return interrupts(alertLevel(a)) ? "allClear" : null;
    case "extended": return "advisory";
    default: return alertLevel(a);
  }
}

/** The one sound for a batch: the most urgent. */
export function loudest(levels: Iterable<CueLevel | null>): CueLevel | null {
  let best: CueLevel | null = null;
  for (const l of levels) if (l && (!best || RANK[l] > RANK[best])) best = l;
  return best;
}
