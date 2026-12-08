/**
 * One radar's picture as the map shows it: what's drawn, and the words that
 * go with it, the map's time stamp and its description for screen readers.
 *
 * The description is fixed for a scan: it says what the map shows, never
 * the value under the Grid Explorer's cursor, which the cursor says itself,
 * and never a running age, so a screen reader reading it isn't moved by a
 * minute passing. Only the scan, or its turning old, changes it.
 */
import { formatLocalDateTime, formatLocalTime } from "../../core/time";
import type { PictureKind } from "./pictures";
import type { RadialField } from "./radial";
import { fieldKeyWords, type VelocityColors } from "./fieldColors";
import { LAYER_NAME } from "./layerWords";
import { ageWords, OLD_SCAN_MS } from "./stormList";

export interface MapLayer {
  kind: PictureKind;
  field: RadialField;
  /** "Paducah" */
  siteName: string;
  /** A past scan: which of those held. */
  step?: { index: number; count: number };
  /** One frame of the loop: the scans it runs through. */
  loop?: { count: number; first: Date; last: Date };
}

/** A scan this old has its weekday in the stamp, not only its time. */
const WEEKDAY_MS = 6 * 3_600_000;
const KM_TO_MI = 0.621371;

/** "velocity", "storm-relative velocity" */
export const layerWord = (kind: PictureKind) => (kind === "srv" ? "storm-relative velocity" : LAYER_NAME[kind].toLowerCase());

/** Past this, the date, as a weekday would be ambiguous. */
const WEEK_MS = 6 * 86_400_000;

/** "9:29 PM", "Fri 9:29 PM" once 6 hours old, "Dec 10, 9:29 PM" once 6 days old. */
function scanTime(layer: MapLayer, now: Date, timeZone: string | null | undefined): string {
  const age = now.getTime() - layer.field.scanTime.getTime();
  const t = layer.field.scanTime;
  if (age >= WEEK_MS) return formatLocalDateTime(t, timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (age >= WEEKDAY_MS) return formatLocalDateTime(t, timeZone, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return formatLocalTime(t, timeZone);
}

/** The map's stamp: "Velocity, Paducah radar, 9:29 PM", and how old once it's old. */
export function mapLayerStamp(layer: MapLayer, now: Date, timeZone: string | null | undefined): { text: string; old: string | null } {
  const age = now.getTime() - layer.field.scanTime.getTime();
  const step = layer.step ? `, scan ${layer.step.index} of ${layer.step.count}` : "";
  return {
    text: `${LAYER_NAME[layer.kind]}, ${layer.siteName} radar, ${scanTime(layer, now, timeZone)}${step}`,
    // A past scan is old by choice; its place in the scans says so.
    old: !layer.step && age >= OLD_SCAN_MS ? `${ageWords(age)} old` : null
  };
}

/** How far the picture reaches from its radar, in round miles. */
export function layerReachMi(field: RadialField): number {
  return Math.round((field.bins * field.binKm * KM_TO_MI) / 5) * 5;
}

/** The map's description while it shows one radar's picture. */
export function mapLayerDescription(layer: MapLayer, colors: VelocityColors, now: Date, timeZone: string | null | undefined): string {
  const reach = `It reaches about ${layerReachMi(layer.field)} miles from the radar; nothing is drawn past that.`;
  if (layer.loop) {
    // The same words for every frame, so the loop doesn't change them.
    const at = (t: Date) => formatLocalTime(t, timeZone);
    return (
      `Looping ${layerWord(layer.kind)} from the ${layer.siteName} radar, its last ${layer.loop.count} scans, ` +
      `${at(layer.loop.first)} to ${at(layer.loop.last)}. ${fieldKeyWords(layer.kind, colors)} ${reach}`
    );
  }
  const which = layer.step
    ? `, ${layer.step.index} of the last ${layer.step.count}`
    : now.getTime() - layer.field.scanTime.getTime() >= OLD_SCAN_MS ? ", an old one" : "";
  return (
    `Showing ${layerWord(layer.kind)} from the ${layer.siteName} radar, the ${scanTime(layer, now, timeZone)} scan${which}. ` +
    `${fieldKeyWords(layer.kind, colors)} ${reach} A single scan, not a loop.`
  );
}
