/**
 * One radar's picture as the map shows it, or a layer of NOAA's mosaic of
 * all radars: what's drawn, and the words that go with it, the map's time
 * stamp and its description for screen readers.
 *
 * The description is fixed for a scan: it says what the map shows, never
 * the value under the Grid Explorer's cursor, which the cursor says itself,
 * and never a running age, so a screen reader reading it isn't moved by a
 * minute passing. Only the scan, or its turning old, changes it.
 */
import * as said from "../../core/said";
import { formatLocalDateTime, formatLocalTime } from "../../core/time";
import type { Grib2Field } from "../mrms/grib2";
import { mosaicKeyWords } from "../mrms/mosaicColors";
import { OLD_MOSAIC_MS, SPIN, type MosaicLayer } from "../mrms/layerWords";
import type { NearRead } from "../mrms/near";
import { hailInches, inchWords, rotationBand } from "../mrms/placeNews";
import type { PictureKind } from "./pictures";
import type { RadialField } from "./radial";
import { fieldKeyWords, type VelocityColors } from "./fieldColors";
import { LAYER_NAME } from "./layerWords";
import { hailName } from "./narrate";
import { ageWords, OLD_SCAN_MS } from "./stormList";

export type MapLayer = RadarMapLayer | MosaicMapLayer;

export interface RadarMapLayer {
  kind: PictureKind;
  field: RadialField;
  /** "Paducah" */
  siteName: string;
  /** A past scan: which of those held. */
  step?: { index: number; count: number };
  /** One frame of the loop: the scans it runs through. */
  loop?: { count: number; first: Date; last: Date };
}

/** A layer of NOAA's mosaic, read for the map's whole area. */
export interface MosaicMapLayer {
  kind: MosaicLayer;
  mosaic: Grib2Field;
  /** What the map is centered on, as the largest value's distance is said from it: "Mayfield". */
  around: string;
  /** The largest value within `PEAK_MI` of the map's center. */
  peak: NearRead;
}

/** How far from the map's center its mosaic's largest value is looked for: its outer ring. */
export const PEAK_MI = 150;

export const isMosaicMap = (layer: MapLayer): layer is MosaicMapLayer => "mosaic" in layer;

/** The scan's or the mosaic file's time. */
export const mapLayerTime = (layer: MapLayer): Date => (isMosaicMap(layer) ? new Date(layer.mosaic.time) : layer.field.scanTime);

/** A scan this old has its weekday in the stamp, not only its time. */
const WEEKDAY_MS = 6 * 3_600_000;
const KM_TO_MI = 0.621371;

/** "the Paducah radar", "NOAA's mosaic" */
export const mapLayerFrom = (layer: MapLayer): string => (isMosaicMap(layer) ? "NOAA's mosaic" : `the ${layer.siteName} radar`);

/** "velocity", "storm-relative velocity", "hail size" */
export const layerWord = (kind: PictureKind | MosaicLayer) => (kind === "srv" ? "storm-relative velocity" : LAYER_NAME[kind].toLowerCase());

/** Past this, the date, as a weekday would be ambiguous. */
const WEEK_MS = 6 * 86_400_000;

/** "9:29 PM", "Fri 9:29 PM" once 6 hours old, "Dec 10, 9:29 PM" once 6 days old. */
function scanTime(layer: MapLayer, now: Date, timeZone: string | null | undefined): string {
  const t = mapLayerTime(layer);
  const age = now.getTime() - t.getTime();
  if (age >= WEEK_MS) return formatLocalDateTime(t, timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (age >= WEEKDAY_MS) return formatLocalDateTime(t, timeZone, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return formatLocalTime(t, timeZone);
}

/** The map's stamp: "Velocity, Paducah radar, 9:29 PM", and how old once it's old. */
export function mapLayerStamp(layer: MapLayer, now: Date, timeZone: string | null | undefined): { text: string; old: string | null } {
  if (isMosaicMap(layer)) {
    const age = now.getTime() - layer.mosaic.time;
    return {
      text: `${LAYER_NAME[layer.kind]}, NOAA mosaic, ${scanTime(layer, now, timeZone)}, ${peakStamp(layer)}`,
      old: age >= OLD_MOSAIC_MS ? `${ageWords(age)} old` : null
    };
  }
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

/** "largest 1.75 inches", "largest 25", "none": the stamp's peak. */
function peakStamp(layer: MosaicMapLayer): string {
  const p = layer.peak;
  if (p.kind !== "value") return p.kind === "none" ? "none" : "no coverage";
  if (layer.kind === "rotation") return `largest ${Math.round(p.value)}`;
  const inches = hailInches(p.value);
  return inches < 0.25 ? "largest under 0.25 inches" : `largest ${inchWords(inches)}`;
}

/** "The largest estimated within 150 miles of Mayfield is 1.75 inches, golf ball size, 20 miles southwest of Mayfield." */
function peakWords(layer: MosaicMapLayer): string {
  const p = layer.peak;
  const within = `within ${PEAK_MI} miles of ${layer.around}`;
  if (p.kind === "no-coverage") return `No radar covers the area ${within}.`;
  if (p.kind !== "value") return layer.kind === "hail" ? `No hail ${within}.` : `No rotation ${within} in the last hour.`;
  let what: string;
  if (layer.kind === "hail") {
    const inches = hailInches(p.value);
    const name = hailName(inches);
    what = inches < 0.25 ? "under a quarter inch" : `${inchWords(inches)}${name ? `, ${name} size` : ""}`;
  } else {
    const strength = Math.round(p.value);
    what = `strength ${strength}, ${rotationBand("low", strength) ?? "very little"}`;
  }
  const mi = Math.round(p.miles);
  const where = mi < 1 ? `at ${layer.around}` : `${mi === 1 ? "1 mile" : `${mi} miles`} ${said.compass(p.bearingDeg).speech} of ${layer.around}`;
  return `The largest ${layer.kind === "hail" ? "hail size estimated" : "rotation"} ${within} is ${what}, ${where}.`;
}

/** The map's description while it shows a mosaic layer. */
function mosaicDescription(layer: MosaicMapLayer, now: Date, timeZone: string | null | undefined): string {
  const old = now.getTime() - layer.mosaic.time >= OLD_MOSAIC_MS ? ", an old one" : "";
  // "estimated" is in the largest's sentence when there is one.
  const what =
    layer.kind === "rotation" ? `${SPIN} The track is the strongest spin near the ground over the last hour.`
    : layer.peak.kind === "value" ? ""
    : "Hail size is estimated from the radars.";
  return (
    `Showing ${layerWord(layer.kind)} from NOAA's mosaic of all radars combined, the ${scanTime(layer, now, timeZone)} file${old}. ` +
    `${peakWords(layer)} ${mosaicKeyWords(layer.kind)}${what ? ` ${what}` : ""}`
  );
}

/** The map's description while it shows one radar's picture, or a mosaic layer. */
export function mapLayerDescription(layer: MapLayer, colors: VelocityColors, now: Date, timeZone: string | null | undefined): string {
  if (isMosaicMap(layer)) return mosaicDescription(layer, now, timeZone);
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
