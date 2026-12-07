/**
 * What changed in a storm since the last scan, told as typed events.
 *
 * The tracker keeps every scan's record of a storm. This compares the newest
 * record with the one before it, and with the oldest record no more than
 * twelve minutes older for slow trends, and names the differences: a TVS or
 * rotation that appeared, rotation that strengthened or weakened, hail that
 * reached a new size, a storm growing or collapsing quickly, a turn. The
 * narration layer decides how each event is worded and spoken; here an event
 * carries only the storm and scan it came from, a priority tier and the
 * measurements that changed.
 */
import type { StormSnapshot, TrackedStorm } from "./storms";

export type StormEventTier = 1 | 2 | 3 | 4;

interface StormEventBase {
  stormKey: string;
  stormId: string;
  site: string;
  /** The newest snapshot's scan time. */
  scanTime: Date;
}

export interface TvsAppearedEvent extends StormEventBase {
  kind: "tvs-appeared";
  tier: 1;
  /** Largest maxDeltaKt over the TVS signatures, or null when only the meso flag says TVS. */
  maxDeltaKt: number | null;
}

export interface EtvsAppearedEvent extends StormEventBase {
  kind: "etvs-appeared";
  tier: 2;
  maxDeltaKt: number;
}

export interface RotationAppearedEvent extends StormEventBase {
  kind: "rotation-appeared";
  tier: 2 | 3;
  rank: number;
  lowTopped: boolean;
  baseKft: number;
  baseBelow: boolean;
}

export interface RotationStrengthenedEvent extends StormEventBase {
  kind: "rotation-strengthened";
  tier: 2;
  fromRank: number;
  toRank: number;
}

export interface RotationNearGroundEvent extends StormEventBase {
  kind: "rotation-near-ground";
  tier: 1 | 2;
  baseKft: number;
  baseBelow: boolean;
}

export interface HailSizeEvent extends StormEventBase {
  kind: "hail-size";
  tier: 2 | 3;
  step: number;
  maxSizeIn: number;
}

export interface RapidGrowthEvent extends StormEventBase {
  kind: "rapid-growth";
  tier: 3;
  vilFrom: number;
  vilTo: number;
  topFrom: number;
  topTo: number;
  minutes: number;
}

export interface TurnedEvent extends StormEventBase {
  kind: "turned";
  tier: 3;
  fromTowardDeg: number;
  toTowardDeg: number;
  side: "right" | "left";
}

export interface TvsEndedEvent extends StormEventBase {
  kind: "tvs-ended";
  tier: 3;
}

export interface RotationWeakenedEvent extends StormEventBase {
  kind: "rotation-weakened";
  tier: 4;
  fromRank: number;
  toRank: number;
}

export interface RotationEndedEvent extends StormEventBase {
  kind: "rotation-ended";
  tier: 4;
}

export interface CollapsingEvent extends StormEventBase {
  kind: "collapsing";
  tier: 4;
  vilFrom: number;
  vilTo: number;
  topFrom: number;
  topTo: number;
  minutes: number;
}

export interface NewStormEvent extends StormEventBase {
  kind: "new-storm";
  tier: 4;
}

export type StormEvent =
  | TvsAppearedEvent
  | EtvsAppearedEvent
  | RotationAppearedEvent
  | RotationStrengthenedEvent
  | RotationNearGroundEvent
  | HailSizeEvent
  | RapidGrowthEvent
  | TurnedEvent
  | TvsEndedEvent
  | RotationWeakenedEvent
  | RotationEndedEvent
  | CollapsingEvent
  | NewStormEvent;

/** Mesocyclone rank gain that counts as strengthening. */
export const STRENGTHENED_RANK_GAIN = 2;
/** Mesocyclone rank loss that counts as weakening. */
export const WEAKENED_RANK_LOSS = 2;
/** At or below this height (kft), rotation is near the ground. */
export const NEAR_GROUND_BASE_KFT = 3;
/** Rank at which newly appeared rotation is tier 2 rather than tier 3. */
export const TIER_TWO_RANK = 5;
/** Hail sizes (inches) whose first reach is a hail-size event. */
export const HAIL_STEPS: readonly number[] = [1, 1.75, 2.75];
/** Hail at or above this size (inches) is tier 2 rather than tier 3. */
export const TIER_TWO_HAIL_IN = 1.75;
/** VIL change (kg/m²) over the window that counts as rapid growth or collapse. */
export const RAPID_VIL_CHANGE = 15;
/** Echo-top change (kft) over the window that counts as rapid growth or collapse. */
export const RAPID_TOP_CHANGE_KFT = 10;
/** Oldest snapshot, in minutes back, that growth, collapse and turning compare with. */
export const WINDOW_MINUTES = 12;
/** Toward-direction change, in degrees, that counts as a turn. */
export const TURN_DEGREES = 25;
/** Slowest motion, in knots, that can count as a turn. */
export const TURN_MIN_SPEED_KT = 10;

const WINDOW_MS = WINDOW_MINUTES * 60_000;

function hasTvs(snapshot: StormSnapshot | null): boolean {
  if (!snapshot) return false;
  return snapshot.vortices.some((v) => v.type === "TVS") || snapshot.mesocyclones.some((m) => m.tvs);
}

function hasEtvs(snapshot: StormSnapshot | null): boolean {
  if (!snapshot) return false;
  return !hasTvs(snapshot) && snapshot.vortices.some((v) => v.type === "ETVS");
}

function largestDelta(snapshot: StormSnapshot, type: "TVS" | "ETVS"): number | null {
  const deltas = snapshot.vortices.filter((v) => v.type === type).map((v) => v.maxDeltaKt);
  return deltas.length > 0 ? Math.max(...deltas) : null;
}

function strongestRotation(snapshot: StormSnapshot | null) {
  return snapshot?.mesocyclones[0] ?? null;
}

function hailInches(snapshot: StormSnapshot | null): number {
  const hail = snapshot?.hail;
  if (!hail || hail.sizeBelow || hail.maxSizeIn === null) return 0;
  return hail.maxSizeIn;
}

/** The oldest snapshot no more than the window older than the newest, or null. */
function windowSnapshot(history: StormSnapshot[]): StormSnapshot | null {
  const now = history[history.length - 1];
  const oldest = now.scanTime.getTime() - WINDOW_MS;
  for (let i = 0; i < history.length - 1; i++) {
    if (history[i].scanTime.getTime() >= oldest) return history[i];
  }
  return null;
}

export function stormEvents(storm: TrackedStorm): StormEvent[] {
  const now = storm.history[storm.history.length - 1];
  if (!now) return [];
  const before = storm.history.length > 1 ? storm.history[storm.history.length - 2] : null;
  const base = {
    stormKey: storm.key,
    stormId: storm.id,
    site: storm.site,
    scanTime: now.scanTime
  };
  const events: StormEvent[] = [];

  const tvsNow = hasTvs(now);
  const tvsBefore = hasTvs(before);
  const rotationNow = strongestRotation(now);
  const rotationBefore = strongestRotation(before);
  const window = windowSnapshot(storm.history);
  const change =
    window && now.structure && window.structure
      ? {
          vilFrom: window.structure.vil,
          vilTo: now.structure.vil,
          topFrom: window.structure.topKft,
          topTo: now.structure.topKft,
          minutes: Math.round((now.scanTime.getTime() - window.scanTime.getTime()) / 60_000)
        }
      : null;

  if (tvsNow && !tvsBefore) {
    events.push({
      ...base,
      kind: "tvs-appeared",
      tier: 1,
      maxDeltaKt: largestDelta(now, "TVS")
    });
  }

  if (hasEtvs(now) && !tvsBefore && !hasEtvs(before)) {
    events.push({
      ...base,
      kind: "etvs-appeared",
      tier: 2,
      maxDeltaKt: largestDelta(now, "ETVS") ?? 0
    });
  }

  if (rotationNow && !rotationBefore) {
    events.push({
      ...base,
      kind: "rotation-appeared",
      tier: rotationNow.strengthRank >= TIER_TWO_RANK ? 2 : 3,
      rank: rotationNow.strengthRank,
      lowTopped: rotationNow.lowTopped,
      baseKft: rotationNow.baseKft,
      baseBelow: rotationNow.baseBelow
    });
  }

  if (
    rotationNow && rotationBefore &&
    rotationNow.strengthRank - rotationBefore.strengthRank >= STRENGTHENED_RANK_GAIN
  ) {
    events.push({
      ...base,
      kind: "rotation-strengthened",
      tier: 2,
      fromRank: rotationBefore.strengthRank,
      toRank: rotationNow.strengthRank
    });
  }

  if (
    rotationNow && rotationNow.baseKft <= NEAR_GROUND_BASE_KFT &&
    (!rotationBefore || rotationBefore.baseKft > NEAR_GROUND_BASE_KFT)
  ) {
    events.push({
      ...base,
      kind: "rotation-near-ground",
      tier: tvsNow ? 1 : 2,
      baseKft: rotationNow.baseKft,
      baseBelow: rotationNow.baseBelow
    });
  }

  const hailNow = hailInches(now);
  const hailBefore = hailInches(before);
  const hailStep = HAIL_STEPS.filter((step) => hailNow >= step && hailBefore < step).sort((a, b) => b - a)[0];
  if (now.hail && now.hail.maxSizeIn !== null && hailStep !== undefined) {
    events.push({
      ...base,
      kind: "hail-size",
      tier: now.hail.maxSizeIn >= TIER_TWO_HAIL_IN ? 2 : 3,
      step: hailStep,
      maxSizeIn: now.hail.maxSizeIn
    });
  }

  if (change && (change.vilTo - change.vilFrom >= RAPID_VIL_CHANGE || change.topTo - change.topFrom >= RAPID_TOP_CHANGE_KFT)) {
    events.push({
      ...base,
      kind: "rapid-growth",
      tier: 3,
      ...change
    });
  }

  const fromMotion = window?.cell.motion;
  const toMotion = now.cell.motion;
  if (
    fromMotion && toMotion &&
    fromMotion.speedKt >= TURN_MIN_SPEED_KT && toMotion.speedKt >= TURN_MIN_SPEED_KT
  ) {
    const turn = ((toMotion.towardDeg - fromMotion.towardDeg + 540) % 360) - 180;
    if (Math.abs(turn) >= TURN_DEGREES) {
      events.push({
        ...base,
        kind: "turned",
        tier: 3,
        fromTowardDeg: fromMotion.towardDeg,
        toTowardDeg: toMotion.towardDeg,
        side: turn > 0 ? "right" : "left"
      });
    }
  }

  if (tvsBefore && !tvsNow) {
    events.push({ ...base, kind: "tvs-ended", tier: 3 });
  }

  if (
    rotationNow && rotationBefore &&
    rotationBefore.strengthRank - rotationNow.strengthRank >= WEAKENED_RANK_LOSS
  ) {
    events.push({
      ...base,
      kind: "rotation-weakened",
      tier: 4,
      fromRank: rotationBefore.strengthRank,
      toRank: rotationNow.strengthRank
    });
  }

  if (!rotationNow && rotationBefore) {
    events.push({ ...base, kind: "rotation-ended", tier: 4 });
  }

  if (change && (change.vilFrom - change.vilTo >= RAPID_VIL_CHANGE || change.topFrom - change.topTo >= RAPID_TOP_CHANGE_KFT)) {
    events.push({
      ...base,
      kind: "collapsing",
      tier: 4,
      ...change
    });
  }

  if (storm.history.length === 1) {
    events.push({ ...base, kind: "new-storm", tier: 4 });
  }

  return events.sort((a, b) => a.tier - b.tier);
}
