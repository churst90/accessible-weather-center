/**
 * The words for what one of the radar's pictures holds at a point, for the
 * Grid Explorer's layers.
 *
 * Every reading keeps its number, in every wording, so a listener can compare
 * one box with the next while arrowing. Plain words follow the number and say
 * what it's commonly from; radar terms are the number as a radar user reads
 * it. "Both" is the plain words with the radar term in brackets, as the storm
 * narration does. What a value is commonly from is said as a list of
 * possibilities, most common first: the radar can't tell debris from birds,
 * and this never says which it is.
 */
import { classifyDbz, precipLabel } from "../../core/radar/IntensityLegend";
import type { RadarWording } from "./narrate";
import { ageWords } from "./stormList";
import type { BoxValue } from "./radial";
import type { PictureKind } from "./pictures";
import type { MosaicLayer } from "../mrms/layerWords";

export type GridLayer = "rain" | PictureKind | MosaicLayer;

/** In the order L steps through them; the mosaic's own follow, where it's read. */
export const GRID_LAYERS: readonly GridLayer[] = ["rain", "reflectivity", "velocity", "srv", "cc"];

export const LAYER_NAME: Record<GridLayer, string> = {
  rain: "Rain and snow",
  reflectivity: "Reflectivity",
  velocity: "Velocity",
  srv: "Storm-relative velocity",
  cc: "Correlation coefficient",
  hail: "Hail size",
  rotation: "Rotation track"
};

/** Under this many knots either way, the air is said to be nearly still. */
export const STILL_KT = 3;
/** Correlation at or over this is uniform: rain or snow. */
export const CC_UNIFORM = 0.95;
/** At or over this (and under uniform), mixed sizes. Under it, very mixed. */
export const CC_MIXED = 0.85;

const KT_TO_MPH = 1.150779;

/** A whole number as said: "minus 10", not a dash a reader may skip. */
const spoken = (n: number) => (n < 0 ? `minus ${-n}` : `${n}`);

const pick = (wording: RadarWording, plain: string, radar: string, both: string) =>
  wording === "plain" ? plain : wording === "radar" ? radar : both;

/** One box's value, as a sentence without its full stop. */
export function boxWords(kind: PictureKind, box: BoxValue, wording: RadarWording): string {
  if (box.kind === "none") return pick(wording, "Nothing on the radar here", "No echo", "Nothing on the radar here (no echo)");
  if (box.kind === "folded") return pick(wording, "Can't measure here, range folded", "Range folded", "Can't measure here, range folded");
  const v = box.value;
  if (kind === "reflectivity") {
    const dbz = Math.round(v);
    const what = dbz <= 5 ? "very faint" : precipLabel(classifyDbz(dbz, "rain").band, "unknown").toLowerCase();
    return pick(wording, `${spoken(dbz)} dBZ, ${what}`, `${spoken(dbz)} dBZ`, `${spoken(dbz)} dBZ, ${what}`);
  }
  if (kind === "cc") {
    // Banded by the number said, so "0.95" is never called mixed.
    const said = v.toFixed(2);
    const cc = Number(said);
    const what =
      cc >= CC_UNIFORM ? "uniform, like rain or snow"
      : cc >= CC_MIXED ? "mixed sizes, such as hail or melting snow"
      : "very mixed: insects, birds, clutter or debris";
    return pick(wording, `Correlation ${said}, ${what}`, `CC ${said}`, `CC ${said}, ${what}`);
  }
  const kt = Math.round(Math.abs(v));
  if (kt < STILL_KT) return `Nearly still, ${kt} knot${kt === 1 ? "" : "s"}`;
  const toward = v < 0;
  return pick(
    wording,
    `${kt} knots ${toward ? "toward" : "away from"} the radar`,
    `${toward ? "Inbound" : "Outbound"} ${kt} knots`,
    `${kt} knots ${toward ? "toward" : "away from"} the radar (${toward ? "inbound" : "outbound"})`
  );
}

/** Velocity's miles per hour, for Enter: "about 55 miles per hour". Null for other layers. */
export function mphWords(kind: PictureKind, box: BoxValue): string | null {
  if ((kind !== "velocity" && kind !== "srv") || box.kind !== "value") return null;
  const kt = Math.abs(box.value);
  if (Math.round(kt) < STILL_KT) return null;
  return `about ${Math.round(kt * KT_TO_MPH)} miles per hour`;
}

/** How long ago a scan began: "3 minutes ago". */
export function scanAgeWords(scanTime: Date, now: Date): string {
  const ms = now.getTime() - scanTime.getTime();
  return ms < 30_000 ? "under a minute ago" : `${ageWords(ms)} ago`;
}
