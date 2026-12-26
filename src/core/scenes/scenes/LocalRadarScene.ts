import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import type { StormScanner } from "../../radar/StormScanner";
import { describeStorm } from "../../radar/StormScanner";
import type { RadarChange, TrackedStorm } from "../../radar/StormTracker";
import { getDevice } from "../../../devices";
import { productName } from "../../../devices/types";
import type { TrackedStorm as RadarStorm } from "../../../radar/level3/storms";
import { STRONG_VROT_KT } from "../../../radar/level3/couplets";
import { stormViews } from "../../../radar/level3/views";
import { TIER_TWO_RANK } from "../../../radar/level3/stormEvents";
import type { RadarWording } from "../../../radar/level3/narrate";
import { haversineMiles } from "../../radar/TileMath";
import { shortName } from "../../places/placeName";

/**
 * Live radar scene, backed by the StormScanner service. The scene is a
 * thin adapter: it reads the scanner's current snapshot and turns it into
 * something the view can render + something the announcer can read.
 *
 * The scene does NOT trigger a fetch on prepare(). The scanner polls
 * independently on a timer, so by the time this scene is entered, there's
 * already a fresh snapshot sitting in memory. Jumping to the scene gives
 * an instant view instead of a loading flicker.
 *
 * The picture is RainViewer's, the TV look. What the Weather Service's own
 * radars detect near the place (radar/level3) is said after it, while
 * that's switched on: the picture shows rain, the radars say what's in it.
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
  /** What the radars detect near the place, or absent while that's off: "The radars detect 3 storms within 50 miles. Among them: 1 with strong rotation." */
  detections?: string | null;
}

/** The radars' storms counted within this of the place, as the narration measures near. */
export const DETECTIONS_MI = 50;

export class LocalRadarScene implements Scene<LocalRadarData> {
  readonly id = "radar";
  readonly title = "Local Radar";
  readonly defaultHoldMs = 14_000;

  /** `detections` is the radars' storms in their newest scans, or null while their announcements are off or nothing's in yet. */
  constructor(
    private readonly scanner: StormScanner,
    private readonly detections?: () => { storms: readonly RadarStorm[]; wording: RadarWording } | null
  ) {}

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
      summary: summarize(shortName(ctx.place), snap.storms),
      error: snap.lastError?.message ?? null
    };
    const radar = this.detections?.();
    if (radar) data.detections = detectionsSentence(ctx.place, radar.storms, radar.wording);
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
  const parts: string[] = [`${title} for ${shortName(data.place)}.`];
  if (data.storms.length === 0) {
    // Rain off the picture but a storm on the radars is still worth saying,
    // and then it isn't all clear.
    const radars = data.detections && !data.detections.startsWith("The radars detect no ") ? data.detections : null;
    parts.push(radars ? `No precipitation on the picture within 150 miles. ${radars}` : "No precipitation within 150 miles. All clear.");
    // The rain that just left is worth a word; a dry day staying dry isn't.
    if (data.change && data.change.gone > 0) parts.push(changeSentence(data.change));
    return parts.join(" ");
  }
  parts.push(`${data.storms.length} storm${data.storms.length === 1 ? "" : "s"} detected.`);
  if (data.change) parts.push(changeSentence(data.change));
  if (data.detections) parts.push(data.detections);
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

/**
 * "The radars detect 3 storms within 50 miles. Among them: 1 with strong
 * rotation, 1 with hail an inch or larger." Counted from each storm's
 * newest scan, once though two radars see it, as the storm list does.
 * Strong rotation is the storm list's: a mesocyclone of rank 5 or more, or
 * strong rotation the app measured; weaker mesocyclones are counted apart.
 * A storm is counted under every finding it has, so "among them".
 */
export function detectionsSentence(place: Place, storms: readonly RadarStorm[], wording: RadarWording = "plain"): string {
  const near = stormViews(storms)
    .map((v) => v.storm.history[v.storm.history.length - 1])
    .filter((s) => haversineMiles(place.coord, s.cell.position.coord) <= DETECTIONS_MI);
  if (near.length === 0) return `The radars detect no storms within ${DETECTIONS_MI} miles.`;
  const worded = (plain: string, radar: string) => (wording === "plain" || plain === radar ? plain : wording === "radar" ? radar : `${plain} (${radar})`);
  const n = (test: (s: (typeof near)[number]) => boolean) => near.filter(test).length;
  const strong = (s: (typeof near)[number]) => (s.mesocyclones[0]?.strengthRank ?? 0) >= TIER_TWO_RANK || (s.measured?.couplet?.vrotKt ?? 0) >= STRONG_VROT_KT;
  const bows = n((s) => !!s.measured?.line?.bow);
  const bowWord = bows === 1 ? "bow echo" : "bow echoes";
  const counts: Array<[number, string, string]> = [
    [n((s) => s.vortices.some((v) => v.type === "TVS") || s.mesocyclones.some((m) => m.tvs)), "with very tight rotation that could be a tornado", "TVS"],
    [n((s) => s.measured?.debris?.confidence === "seen"), "with debris from a likely tornado", "TDS"],
    [n((s) => s.measured?.debris?.confidence === "possible"), "possibly with debris", "possible TDS"],
    [n(strong), "with strong rotation", "strong mesocyclone or rotation"],
    [n((s) => !strong(s) && s.mesocyclones.length > 0), "with weaker rotation", "weaker mesocyclone"],
    [n((s) => !!s.hail && !s.hail.sizeBelow && (s.hail.maxSizeIn ?? 0) >= 1), "with hail an inch or larger", "max hail 1 inch or more"],
    [bows, `${bowWord} with strong winds behind ${bows === 1 ? "it" : "them"}`, bowWord]
  ];
  const lead = `The radars detect ${near.length} storm${near.length === 1 ? "" : "s"} within ${DETECTIONS_MI} miles`;
  const seen = counts.filter(([c]) => c > 0);
  if (seen.length === 0) return `${lead}, ${worded(near.length === 1 ? "without strong rotation" : "none with strong rotation", "no mesocyclone or TVS")}.`;
  if (near.length > 1) return `${lead}. Among them: ${seen.map(([c, plain, radar]) => `${c} ${worded(plain, radar)}`).join(", ")}.`;
  // One storm: what it has, without counting to one.
  const one = seen.map(([, plain, radar]) => worded(plain.startsWith("bow") ? `a ${plain}` : plain, radar));
  const list = one.length === 1 ? one[0] : `${one.slice(0, -1).join(", ")} and ${one[one.length - 1]}`;
  return wording === "radar" ? `${lead}: ${one.join(", ")}.` : `${lead}, ${list}.`;
}
