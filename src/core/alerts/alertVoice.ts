import type { CueLevel } from "../../audio/alertCues";
import { isVoiceLine, type VoiceLine } from "../../audio/voiceLines";
import type { WeatherAlert } from "../types";
import type { FreshChange } from "./AlertWatcher";
import { alertLevel, cueFor, emergencyKind, type AlertLevel } from "./alertLevel";

/**
 * The recorded line after an alert's sound (voiceLines.ts): the event's
 * name, for the alert the sound is for.
 *
 * The highest tiers say so first: "Tornado emergency.", or "Particularly
 * dangerous situation." then the event's name. An alert with no line of its
 * own says its level: "Weather Service alert." An all-clear or extension
 * says which alert it was, then what changed: "Tornado warning." "Has ended."
 */

/** "Shelter In Place Warning" as recorded: some names were shortened. */
const SAID_AS: Record<string, VoiceLine> = {
  "shelter in place warning": "alert-shelter-in-place",
  "civil danger warning": "alert-civil-danger"
};

const LEVEL_LINE: Record<AlertLevel, VoiceLine> = {
  emergency: "level-emergency",
  actNow: "level-act-now",
  prepare: "level-prepare",
  watch: "level-watch",
  advisory: "level-advisory"
};

/** The event's own line, or null when none was recorded. */
export function eventLine(event: string): VoiceLine | null {
  const name = event.trim().toLowerCase();
  if (SAID_AS[name]) return SAID_AS[name];
  const id = `alert-${name.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "")}`;
  return isVoiceLine(id) ? id : null;
}

/** What an alert's name is said as, with the tier it's in first. */
function nameLines(a: WeatherAlert): VoiceLine[] {
  const own = eventLine(a.event);
  const name = own ?? LEVEL_LINE[alertLevel(a)];
  switch (emergencyKind(a)) {
    case "tornadoEmergency": return ["alert-tornado-emergency"];
    case "flashFloodEmergency": return ["alert-flash-flood-emergency"];
    case "destructive": return ["alert-destructive-thunderstorm"];
    case "pds": return own ? ["alert-pds", own] : ["alert-pds"];
    default: return [name];
  }
}

const CHANGE_LINE: Partial<Record<FreshChange["kind"] | "ended", VoiceLine>> = {
  ended: "change-ended",
  cancelled: "change-cancelled",
  extended: "change-extended"
};

export interface AlertHeard {
  alert: WeatherAlert;
  change: { kind: FreshChange["kind"] | "ended" };
}

/** The sound an alert in a round gets: an ended warning's is the all-clear. */
function soundOf(h: AlertHeard): CueLevel | null {
  return h.change.kind === "ended" ? "allClear" : cueFor(h.alert, h.change as FreshChange);
}

/**
 * The line for a round's one sound, `cue`: the first alert in the round
 * that sound is for. None when no alert in it has that sound.
 */
export function alertVoice(round: readonly AlertHeard[], cue: CueLevel | null): VoiceLine[] {
  const h = cue && round.find((x) => soundOf(x) === cue);
  if (!h) return [];
  const change = CHANGE_LINE[h.change.kind];
  return change ? [...nameLines(h.alert), change] : nameLines(h.alert);
}
