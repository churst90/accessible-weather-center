import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import type { StormScanner } from "../../radar/StormScanner";
import { describeStorm } from "../../radar/StormScanner";
import type { RadarChange, TrackedStorm } from "../../radar/StormTracker";
import { getDevice } from "../../../devices";
import { productName } from "../../../devices/types";

/**
 * Live radar scene, backed by the StormScanner service. The scene is a
 * thin adapter: it reads the scanner's current snapshot and turns it into
 * something the view can render + something the announcer can read.
 *
 * The scene does NOT trigger a fetch on prepare(). The scanner polls
 * independently on a timer, so by the time this scene is entered, there's
 * already a fresh snapshot sitting in memory. Jumping to the scene gives
 * an instant view instead of a loading flicker.
 */

export interface LocalRadarData {
  place: Place;
  capturedAt: Date | null;
  storms: TrackedStorm[];
  /** What changed since the radar picture before; absent or null until there are two. */
  change?: RadarChange | null;
  /** Plain-text summary: "3 storms near you, closest heavy rain 12 miles west." */
  summary: string;
  /** Non-null if the last scan errored — surfaced in the view as a banner. */
  error: string | null;
}

export class LocalRadarScene implements Scene<LocalRadarData> {
  readonly id = "radar";
  readonly title = "Local Radar";
  readonly defaultHoldMs = 14_000;

  constructor(private readonly scanner: StormScanner) {}

  async prepare(ctx: SceneContext): Promise<RenderedScene<LocalRadarData>> {
    const snap = this.scanner.getSnapshot();
    // What this machine called it, "Local Doppler Radar" on most: the
    // heading shows it, so the entry says it too.
    const title = (ctx.themeId && productName(getDevice(ctx.themeId), "radar")) || this.title;
    const data: LocalRadarData = {
      place: ctx.place,
      capturedAt: snap.capturedAt,
      storms: snap.storms,
      change: snap.change,
      summary: summarize(ctx.place.name, snap.storms),
      error: snap.lastError?.message ?? null
    };
    return {
      id: this.id,
      title,
      data,
      speech: speak(title, data),
      holdMs: this.defaultHoldMs,
    };
  }
}

function summarize(placeName: string, storms: TrackedStorm[]): string {
  if (storms.length === 0) {
    return `No precipitation within radar range near ${placeName}. All clear.`;
  }
  const nearest = storms[0];
  return `${storms.length} storm${storms.length === 1 ? "" : "s"} near ${placeName}. ` +
    `Closest: ${describeStorm(nearest, nearest.centroid)}`;
}

export function speak(title: string, data: LocalRadarData): string {
  const parts: string[] = [`${title} for ${data.place.name}.`];
  if (data.storms.length === 0) {
    parts.push("No precipitation within 150 miles. All clear.");
    // The rain that just left is worth a word; a dry day staying dry isn't.
    if (data.change && data.change.gone > 0) parts.push(changeSentence(data.change));
    return parts.join(" ");
  }
  parts.push(`${data.storms.length} storm${data.storms.length === 1 ? "" : "s"} detected.`);
  if (data.change) parts.push(changeSentence(data.change));
  // Speak the nearest two on scene entry; the user can walk the full list
  // with arrow keys once they're focused.
  const top = data.storms.slice(0, 2);
  for (let i = 0; i < top.length; i++) {
    parts.push(`Storm ${i + 1}: ${describeStorm(top[i], top[i].centroid)}`);
  }
  if (data.storms.length > 2) {
    parts.push(`Up and down arrows to walk the rest.`);
  }
  return parts.join(" ");
}

/**
 * "In the last 10 minutes of radar: 2 new, 1 stronger, and 1 gone." What
 * the screen can't show at a glance: the map is one moment. Said even when
 * nothing changed, briefly, so quiet is told from a tracker not working.
 */
export function changeSentence(c: RadarChange): string {
  const since = `in the last ${c.minutes} minute${c.minutes === 1 ? "" : "s"} of radar`;
  const parts: string[] = [];
  if (c.added > 0) parts.push(`${c.added} new`);
  if (c.stronger > 0) parts.push(`${c.stronger} stronger`);
  if (c.weaker > 0) parts.push(`${c.weaker} weaker`);
  if (c.gone > 0) parts.push(`${c.gone} gone`);
  if (parts.length === 0) return `No change ${since}.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}${parts.length > 2 ? "," : ""} and ${parts[parts.length - 1]}`;
  return `${since[0].toUpperCase()}${since.slice(1)}: ${list}.`;
}
