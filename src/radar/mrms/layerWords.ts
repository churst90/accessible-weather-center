/**
 * The words for the Grid Explorer's two layers from NOAA's multi-radar
 * mosaic: the hail size it estimates now, and the low-level rotation track
 * of the last hour.
 *
 * As with the radar's own layers, every reading keeps its number in every
 * wording. The cursor reads the largest value in its box, not the point at
 * its centre, so a track a mile wide isn't stepped over; Enter says where
 * in the box that largest value is.
 */
import * as said from "../../core/said";
import { hailName, type RadarWording } from "../level3/narrate";
import type { NearRead } from "./near";
import { hailInches, inchWords, ROTATION_BANDS, rotationBand } from "./placeNews";
import type { MrmsKind } from "./source";

export type MosaicLayer = "hail" | "rotation";

/** In the order L steps through them, after the radar's own. */
export const MOSAIC_LAYERS: readonly MosaicLayer[] = ["hail", "rotation"];

export const MOSAIC_KIND: Record<MosaicLayer, MrmsKind> = { hail: "hail", rotation: "rotationLow" };

export const isMosaicLayer = (layer: string): layer is MosaicLayer => layer === "hail" || layer === "rotation";

/** NOAA's mosaic on the bucket starts here; a replay before it has none. */
export const MOSAIC_ARCHIVE_FROM = Date.UTC(2020, 9, 1);

/** A mosaic file this old is said to be old. */
export const OLD_MOSAIC_MS = 10 * 60_000;

const ESTIMATED = "Hail size is estimated from the radars.";
/** The spin sentence, in the wordings with plain words. */
export const SPIN = "The radar sees spin, not a tornado.";

/** Said when the layer is chosen, before its first value. */
export function mosaicFirstWords(layer: MosaicLayer, wording: RadarWording): string {
  if (layer === "hail") return ESTIMATED;
  return wording === "radar" ? "" : SPIN;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Rotation track 25" in brackets is "rotation track 25"; "MESH" stays as it is. */
const bracketed = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

function pick(wording: RadarWording, plain: string, radar: string): string {
  return wording === "plain" ? plain : wording === "radar" ? radar : `${plain} (${bracketed(radar)})`;
}

export interface MosaicWordsOptions {
  /** Say the hail size is estimated: on the first value after L, and on Enter. */
  estimated?: boolean;
  /** Where in the box the largest is, when it isn't at the cursor: "2 miles southwest". */
  where?: string;
}

/**
 * Where in the cursor's box a value is, "2 miles southwest", or null when
 * it's within `atMi`: Enter says "at the cursor" under 0.3 miles; an arrow
 * says nothing within half a mile, so a walk isn't full of half-miles.
 */
export function boxWhereWords(read: NearRead, atMi = 0.3): string | null {
  if (read.kind !== "value" || read.miles < atMi) return null;
  const mi = Math.round(read.miles * 2) / 2;
  return `${mi === 1 ? "1 mile" : `${mi} miles`} ${said.compass(read.bearingDeg).speech}`;
}

/** One box's value, as a sentence without its full stop. */
export function mosaicWords(layer: MosaicLayer, read: NearRead, wording: RadarWording, opts: MosaicWordsOptions = {}): string {
  if (read.kind === "no-coverage") return "No radar coverage here";
  if (read.kind === "outside") return "Not read here yet";
  const at = opts.where ? `, ${opts.where}` : "";
  if (layer === "hail") {
    if (read.kind === "none") return pick(wording, "No hail", "MESH none");
    const est = opts.estimated ? ", estimated" : "";
    const inches = hailInches(read.value);
    if (inches < 0.25) return pick(wording, `Hail under a quarter inch${at}${est}`, `MESH under 0.25 inches${at}`);
    const name = hailName(inches);
    return pick(wording, `Hail up to ${inchWords(inches)}${at}${name ? `, ${name} size` : ""}${est}`, `MESH ${inchWords(inches)}${at}`);
  }
  if (read.kind === "none") return pick(wording, "No rotation in the last hour", "Rotation track none");
  const strength = Math.round(read.value);
  // Banded on the strength said, as the map's colours are.
  const band = rotationBand("low", strength);
  // The strength last, so the number is what's heard to compare.
  const plain = `${band ? capital(band) : "Very little"} rotation${opts.where ? ` ${opts.where}` : ""} in the last hour, strength ${strength}`;
  return pick(wording, plain, `Rotation track ${strength}${at}`);
}

/** "Under 10 is very little, 10 to 15 weak, …" */
export function rotationScaleWords(): string {
  const b = ROTATION_BANDS.low;
  return (
    `Strength is the spin rate near the ground: under ${b[0]} is very little, ${b[0]} to ${b[1]} weak, ` +
    `${b[1]} to ${b[2]} moderate, ${b[2]} to ${b[3]} strong, ${b[3]} or more very strong.`
  );
}

/** Enter's words about what the layer is, after the value. */
export function mosaicExplainWords(layer: MosaicLayer, wording: RadarWording): string {
  if (layer === "hail") {
    const mesh = "MESH is the maximum estimated size of hail.";
    return wording === "radar" ? mesh : wording === "plain" ? ESTIMATED : `${ESTIMATED} ${mesh}`;
  }
  const track = "The rotation track is the strongest low-level spin over the last 60 minutes.";
  return wording === "radar" ? `${track} ${rotationScaleWords()}` : `${SPIN} ${track} ${rotationScaleWords()}`;
}
