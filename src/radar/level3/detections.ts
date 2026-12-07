/**
 * Turns the radar's own detection tables into typed records.
 *
 * Each NEXRAD radar runs its detection algorithms every scan and writes the
 * findings as 80-column text tables inside Level III products: the storm cells
 * it is tracking (58), mesocyclones (141), tornado vortex signatures (61),
 * hail (59) and storm structure (62). The tables give positions as azimuth and
 * nautical miles from the radar, and motions as the direction a storm comes
 * from, the same convention as wind. This turns them into the storm, rotation,
 * hail and structure records the narration layer speaks.
 *
 * Nothing here throws on a bad table: a row whose columns don't fit is skipped,
 * a product of the wrong code or with no rows is an empty list.
 */

import { destinationPoint } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import type { Level3Product } from "./product";

export interface TablePosition {
  azDeg: number;
  rangeNm: number;
  coord: LatLon;
}

export interface TableMotion {
  fromDeg: number;
  towardDeg: number;
  speedKt: number;
}

/** Product 58, storm tracking (SCIT): every storm cell the radar is following. */
export interface StormCell {
  id: string;
  position: TablePosition;
  /** null when the table says NEW: first seen this scan, no motion yet. */
  motion: TableMotion | null;
  /** The 15/30/45/60-minute forecast positions that are not NO DATA. */
  forecast: Array<{ minutes: 15 | 30 | 45 | 60; position: TablePosition }>;
  /** ERROR FCST/MEAN, nautical miles. */
  forecastErrorNm: number | null;
  meanErrorNm: number | null;
}

/** Product 141, mesocyclone detection (MDA). */
export interface Mesocyclone {
  circulationId: string;
  position: TablePosition;
  /** SR: 1–25, higher is stronger. */
  strengthRank: number;
  /** The "L" after the rank: a low-topped circulation (shallow, common in squall lines). */
  lowTopped: boolean;
  stormId: string;
  lowLevelRotationKt: number;
  lowLevelDeltaKt: number;
  baseKft: number;
  baseBelow: boolean;
  depthKft: number;
  depthAtLeast: boolean;
  stormRelativeDepthPct: number;
  maxRotationHeightKft: number;
  maxRotationKt: number;
  tvs: boolean;
  motion: TableMotion | null;
  /** Mesocyclone strength index. */
  msi: number;
}

/** Product 61, tornado vortex signatures: TVS, and ETVS (elevated, not yet near the ground). */
export interface VortexSignature {
  type: "TVS" | "ETVS";
  stormId: string;
  position: TablePosition;
  avgDeltaKt: number;
  lowLevelDeltaKt: number;
  maxDeltaKt: number;
  maxDeltaHeightKft: number;
  depthKft: number;
  depthAtLeast: boolean;
  baseKft: number;
  baseBelow: boolean;
  topKft: number;
  topAbove: boolean;
  maxShear: number;
  maxShearHeightKft: number;
}

/** Product 59, hail index. The table has no positions: join by stormId with StormCell. */
export interface HailEstimate {
  stormId: string;
  severeHailPct: number | null;
  hailPct: number | null;
  maxSizeIn: number | null;
  /** "<0.50": smaller than the number given. */
  sizeBelow: boolean;
}

/** Product 62, storm structure. */
export interface StormStructure {
  stormId: string;
  position: TablePosition;
  baseKft: number;
  baseBelow: boolean;
  topKft: number;
  topAbove: boolean;
  /** Cell-based VIL, kg/m². */
  vil: number;
  maxDbz: number;
  maxDbzHeightKft: number;
}

const STORM_TRACKING = 58;
const HAIL = 59;
const TVS = 61;
const STORM_STRUCTURE = 62;
const MESOCYCLONE = 141;

const NM_TO_MI = 1.150779;
const CELL_ID = /^[A-Z]\d$/;
const NUMBER = /^\d+(?:\.\d+)?$/;
const AZRAN = /^(\d{1,3})\/(\d{1,3})$/;
const DECIMAL_PAIR = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/;
const MARKED = /^([<>])?(\d+(?:\.\d+)?)$/;
const BASE_TOP = /^([<>])?(\d+(?:\.\d+)?)\/([<>])?(\d+(?:\.\d+)?)$/;

/**
 * A line split into its columns: "NO DATA" stays one column, and the spaces
 * the fixed-width format puts inside "156/ 18" and "< 1.1" are dropped.
 */
function tokens(line: string): string[] {
  return line
    .replace(/NO\s+DATA/g, "NO_DATA")
    .replace(/\s*\/\s*/g, "/")
    .replace(/([<>])\s+/g, "$1")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function number(token: string | undefined): number | null {
  if (!token || !NUMBER.test(token)) return null;
  return Number(token);
}

function pair(token: string | undefined): [number, number] | null {
  const match = DECIMAL_PAIR.exec(token ?? "");
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

interface Azran {
  azDeg: number;
  rangeNm: number;
}

function azran(token: string | undefined): Azran | null {
  const match = AZRAN.exec(token ?? "");
  if (!match) return null;
  return { azDeg: Number(match[1]), rangeNm: Number(match[2]) };
}

interface Marked {
  value: number;
  sign: "<" | ">" | null;
}

function marked(token: string | undefined): Marked | null {
  const match = MARKED.exec(token ?? "");
  if (!match) return null;
  return { value: Number(match[2]), sign: match[1] === "<" || match[1] === ">" ? match[1] : null };
}

function tablePosition(radar: LatLon, at: Azran): TablePosition {
  return {
    azDeg: at.azDeg,
    rangeNm: at.rangeNm,
    coord: destinationPoint(radar, at.azDeg, at.rangeNm * NM_TO_MI)
  };
}

function tableMotion(token: string | undefined): TableMotion | null {
  const match = AZRAN.exec(token ?? "");
  if (!match) return null;
  const fromDeg = Number(match[1]);
  const speedKt = Number(match[2]);
  return { fromDeg, towardDeg: (fromDeg + 180) % 360, speedKt };
}

export function stormCells(p: Level3Product): StormCell[] {
  if (p.code !== STORM_TRACKING) return [];
  const minutes = [15, 30, 45, 60] as const;
  const cells: StormCell[] = [];
  for (const line of p.tabular.flat()) {
    const parts = tokens(line);
    if (parts.length !== 8 || !CELL_ID.test(parts[0])) continue;
    const at = azran(parts[1]);
    if (!at) continue;
    let motion: TableMotion | null = null;
    if (parts[2] !== "NEW") {
      motion = tableMotion(parts[2]);
      if (!motion) continue;
    }
    const forecast: StormCell["forecast"] = [];
    let valid = true;
    for (let i = 0; i < minutes.length; i++) {
      if (parts[3 + i] === "NO_DATA") continue;
      const point = azran(parts[3 + i]);
      if (!point) {
        valid = false;
        break;
      }
      forecast.push({ minutes: minutes[i], position: tablePosition(p.radar, point) });
    }
    if (!valid) continue;
    const errors = pair(parts[7]);
    cells.push({
      id: parts[0],
      position: tablePosition(p.radar, at),
      motion,
      forecast,
      forecastErrorNm: errors ? errors[0] : null,
      meanErrorNm: errors ? errors[1] : null
    });
  }
  return cells;
}

export function mesocyclones(p: Level3Product): Mesocyclone[] {
  if (p.code !== MESOCYCLONE) return [];
  const result: Mesocyclone[] = [];
  for (const line of p.tabular.flat()) {
    const parts = tokens(line);
    if (parts.length !== 13 && parts.length !== 14) continue;
    if (!/^\d+$/.test(parts[0]) || !CELL_ID.test(parts[3])) continue;
    const at = azran(parts[1]);
    const rank = /^(\d{1,2})(L?)$/.exec(parts[2]);
    const base = marked(parts[6]);
    const depth = marked(parts[7]);
    const rotation = number(parts[4]);
    const delta = number(parts[5]);
    const relative = number(parts[8]);
    const maxHeight = number(parts[9]);
    const maxRotation = number(parts[10]);
    const tvs = parts[11] === "Y" ? true : parts[11] === "N" ? false : null;
    if (
      !at || !rank || !base || !depth ||
      rotation === null || delta === null || relative === null ||
      maxHeight === null || maxRotation === null || tvs === null
    ) continue;
    let motion: TableMotion | null = null;
    let msiToken: string | undefined;
    if (parts.length === 14) {
      motion = tableMotion(parts[12]);
      if (!motion) continue;
      msiToken = parts[13];
    } else {
      msiToken = parts[12];
    }
    const msi = number(msiToken);
    if (msi === null) continue;
    result.push({
      circulationId: parts[0],
      position: tablePosition(p.radar, at),
      strengthRank: Number(rank[1]),
      lowTopped: rank[2] === "L",
      stormId: parts[3],
      lowLevelRotationKt: rotation,
      lowLevelDeltaKt: delta,
      baseKft: base.value,
      baseBelow: base.sign === "<",
      depthKft: depth.value,
      depthAtLeast: depth.sign === ">",
      stormRelativeDepthPct: relative,
      maxRotationHeightKft: maxHeight,
      maxRotationKt: maxRotation,
      tvs,
      motion,
      msi
    });
  }
  return result;
}

export function vortexSignatures(p: Level3Product): VortexSignature[] {
  if (p.code !== TVS) return [];
  const result: VortexSignature[] = [];
  for (const line of p.tabular.flat()) {
    const parts = tokens(line);
    if (parts.length !== 9) continue;
    const type = parts[0];
    if ((type !== "TVS" && type !== "ETVS") || !CELL_ID.test(parts[1])) continue;
    const at = azran(parts[2]);
    const avgDelta = number(parts[3]);
    const lowLevelDelta = number(parts[4]);
    const maxDelta = pair(parts[5]);
    const depth = marked(parts[6]);
    const baseTop = BASE_TOP.exec(parts[7]);
    const shear = pair(parts[8]);
    if (
      !at || avgDelta === null || lowLevelDelta === null ||
      !maxDelta || !depth || !baseTop || !shear
    ) continue;
    result.push({
      type,
      stormId: parts[1],
      position: tablePosition(p.radar, at),
      avgDeltaKt: avgDelta,
      lowLevelDeltaKt: lowLevelDelta,
      maxDeltaKt: maxDelta[0],
      maxDeltaHeightKft: maxDelta[1],
      depthKft: depth.value,
      depthAtLeast: depth.sign === ">",
      baseKft: Number(baseTop[2]),
      baseBelow: baseTop[1] === "<",
      topKft: Number(baseTop[4]),
      topAbove: baseTop[3] === ">",
      maxShear: shear[0],
      maxShearHeightKft: shear[1]
    });
  }
  return result;
}

export function hailEstimates(p: Level3Product): HailEstimate[] {
  if (p.code !== HAIL) return [];
  const result: HailEstimate[] = [];
  for (const line of p.tabular.flat()) {
    const parts = tokens(line);
    if (parts.length !== 4 || !CELL_ID.test(parts[0])) continue;
    const severeHailPct = parts[1] === "UNKNOWN" ? null : number(parts[1]);
    const hailPct = parts[2] === "UNKNOWN" ? null : number(parts[2]);
    const size = parts[3] === "UNKNOWN" ? null : marked(parts[3]);
    if (
      (parts[1] !== "UNKNOWN" && severeHailPct === null) ||
      (parts[2] !== "UNKNOWN" && hailPct === null) ||
      (parts[3] !== "UNKNOWN" && size === null)
    ) continue;
    result.push({
      stormId: parts[0],
      severeHailPct,
      hailPct,
      maxSizeIn: size ? size.value : null,
      sizeBelow: size ? size.sign === "<" : false
    });
  }
  return result;
}

export function stormStructures(p: Level3Product): StormStructure[] {
  if (p.code !== STORM_STRUCTURE) return [];
  const result: StormStructure[] = [];
  for (const line of p.tabular.flat()) {
    const parts = tokens(line);
    if (parts.length !== 7 || !CELL_ID.test(parts[0])) continue;
    const at = azran(parts[1]);
    const base = marked(parts[2]);
    const top = marked(parts[3]);
    const vil = number(parts[4]);
    const maxDbz = number(parts[5]);
    const maxDbzHeightKft = number(parts[6]);
    if (
      !at || !base || !top ||
      vil === null || maxDbz === null || maxDbzHeightKft === null
    ) continue;
    result.push({
      stormId: parts[0],
      position: tablePosition(p.radar, at),
      baseKft: base.value,
      baseBelow: base.sign === "<",
      topKft: top.value,
      topAbove: top.sign === ">",
      vil,
      maxDbz,
      maxDbzHeightKft
    });
  }
  return result;
}
