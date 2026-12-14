/**
 * The satellite's lightning in each storm the radars track: how many
 * flashes a minute within `STORM_MI` of its centre, and a lightning jump.
 *
 * A storm's centre at each minute is its nearest scan's, moved along its
 * motion. The flashes are those read around the places, out to
 * `STORM_BOX_MI`, kept for `KEEP_MS`, so only storms within
 * `STORMS_WITHIN_MI` of a place are counted.
 *
 * The jump is the "2σ" test (Schultz and others, 2009): the flash rate
 * averaged over two minutes, its change over two minutes, against the
 * spread of that change over the ten minutes before; a change more than
 * twice that spread, at `JUMP_RATE` flashes a minute or more, is a jump.
 * The test was built on ground networks that see more flashes than the
 * satellite, so the threshold is AWC's choice, kept here to tune. A jump
 * often comes before severe weather at the ground, and often doesn't; it's
 * said as what the satellite saw, never as a warning.
 */
import { destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import { placing, whereText, type NarrationPlace, type RadarWording } from "../level3/narrate";
import type { TrackedStorm } from "../level3/storms";
import type { PlaceAnnouncement } from "../mrms/placeNews";
import type { Flash } from "./glmFile";
import { GLM_FILE_MS, type GlmRead } from "./source";

/** A flash this near a storm's centre is the storm's. */
export const STORM_MI = 6;
/** Storms this near a place are counted. */
export const STORMS_WITHIN_MI = 50;
/** Flashes are kept this far around each place: the storms', near their edge. */
export const STORM_BOX_MI = STORMS_WITHIN_MI + STORM_MI + 1;
/** A jump needs this many flashes a minute. */
export const JUMP_RATE = 10;
/** A storm's jump isn't said again this soon, nor another's this near it. */
export const JUMP_AGAIN_MS = 15 * 60_000;
const MINUTE = 60_000;
/** Fourteen minutes: the rate now, two minutes back, and ten minutes of change before. */
const JUMP_MINUTES = 14;
const KEEP_MS = 20 * MINUTE;
const NM_TO_MI = 1.15078;

export interface StormRate {
  /** Flashes a minute over the newest two whole minutes. */
  now: number;
  /** The same, `minutesAgo` before, or null when the files don't reach that far. */
  before: number | null;
  minutesAgo: number;
  /** Whole minutes read without a gap, up to the newest. */
  covered: number;
  /** The newest flash within STORM_MI, or null in the covered minutes. */
  lastFlashAt: number | null;
}

export interface Jump {
  storm: TrackedStorm;
  rate: number;
  from: number;
  minutesAgo: number;
}

/** Where `storm` was at `t`: its scan nearest then, moved along its motion. */
export function stormAt(storm: TrackedStorm, t: number): LatLon {
  let snap = storm.history[storm.history.length - 1];
  for (const s of storm.history) if (Math.abs(s.scanTime.getTime() - t) < Math.abs(snap.scanTime.getTime() - t)) snap = s;
  const m = snap.cell.motion;
  const at = snap.cell.position.coord;
  if (!m) return at;
  const hours = (t - snap.scanTime.getTime()) / 3_600_000;
  return destinationPoint(at, m.towardDeg, m.speedKt * NM_TO_MI * hours);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export class StormLightning {
  private flashes: Flash[] = [];
  /** The files run on without a gap from here to `through`. */
  private coveredFrom = 0;
  private through = -Infinity;
  /** Jumps said: where and when. */
  private said: Array<{ key: string; at: number; where: LatLon }> = [];
  /** The end of the newest minute asked about for jumps. */
  private askedTo = -Infinity;

  /** Adds a read of the files since the last. */
  add(read: GlmRead): void {
    if (read.from === null || read.through === null) return;
    if (read.gap || read.from > this.through + GLM_FILE_MS / 2) this.coveredFrom = read.from;
    this.through = Math.max(this.through, read.through);
    const seen = new Set(this.flashes.map((f) => `${f.time},${f.lat},${f.lon}`));
    this.flashes.push(...read.flashes.filter((f) => !seen.has(`${f.time},${f.lat},${f.lon}`)));
    const keep = this.through - KEEP_MS;
    this.flashes = this.flashes.filter((f) => f.time >= keep).sort((a, b) => a.time - b.time);
    this.said = this.said.filter((s) => s.at > this.through - JUMP_AGAIN_MS);
  }

  forget(): void {
    this.flashes = [];
    this.coveredFrom = 0;
    this.through = -Infinity;
    this.said = [];
    this.askedTo = -Infinity;
  }

  /** The storm's flashes in each whole minute covered, newest last; the first is the minute starting at `first`. */
  private bins(storm: TrackedStorm, upTo: number): { first: number; counts: number[]; last: number | null } {
    const end = Math.floor(Math.min(upTo, this.through) / MINUTE) * MINUTE;
    const first = Math.max(Math.ceil(this.coveredFrom / MINUTE) * MINUTE, end - KEEP_MS);
    const counts: number[] = [];
    let last: number | null = null;
    for (let m = first; m + MINUTE <= end; m += MINUTE) {
      const at = stormAt(storm, m + MINUTE / 2);
      let n = 0;
      for (const f of this.flashes) {
        if (f.time < m || f.time >= m + MINUTE) continue;
        if (haversineMiles(at, f) <= STORM_MI) {
          n++;
          last = Math.max(last ?? f.time, f.time);
        }
      }
      counts.push(n);
    }
    return { first, counts, last };
  }

  /** The storm's flash rate now, and ten minutes before when the files reach; null under two minutes read. */
  rate(storm: TrackedStorm, now: number): StormRate | null {
    const { counts, last } = this.bins(storm, now);
    const n = counts.length;
    if (n < 2) return null;
    const avg = (i: number) => (counts[i] + counts[i - 1]) / 2;
    const ago = Math.min(10, n - 2);
    return { now: avg(n - 1), before: ago >= 2 ? avg(n - 1 - ago) : null, minutesAgo: ago, covered: n, lastFlashAt: last };
  }

  /**
   * Storms whose lightning jumped in a minute since the last asked (a replay
   * asks once a scan), each said once in JUMP_AGAIN_MS: the latest jump.
   */
  jumps(storms: readonly TrackedStorm[], now: number): Jump[] {
    const out: Jump[] = [];
    const end = Math.floor(Math.min(now, this.through) / MINUTE) * MINUTE;
    for (const storm of storms) {
      const { first, counts } = this.bins(storm, now);
      const rate = (i: number) => (counts[i] + counts[i - 1]) / 2;
      const change = (i: number) => (rate(i) - rate(i - 2)) / 2;
      let found: Jump | null = null;
      // Minute i ends at first + (i + 1) minutes; only those not asked about before.
      for (let i = Math.max(JUMP_MINUTES - 1, (this.askedTo - first) / MINUTE); i < counts.length; i++) {
        const before = [2, 4, 6, 8, 10].map((k) => change(i - k));
        const mean = before.reduce((a, b) => a + b, 0) / before.length;
        const sigma = Math.sqrt(before.reduce((a, b) => a + (b - mean) ** 2, 0) / before.length);
        const d = change(i);
        if (rate(i) < JUMP_RATE || d <= 0 || d <= 2 * sigma) continue;
        // From the least in the six minutes before: what it jumped from.
        let low = i - 2;
        for (let k = i - 6; k < i - 2; k++) if (rate(k) <= rate(low)) low = k;
        found = { storm, rate: round1(rate(i)), from: round1(rate(low)), minutesAgo: i - low };
      }
      if (!found) continue;
      const where = stormAt(storm, now);
      if (this.said.some((s) => now - s.at < JUMP_AGAIN_MS && (s.key === storm.key || haversineMiles(s.where, where) <= STORM_MI))) continue;
      this.said.push({ key: storm.key, at: now, where });
      out.push(found);
    }
    this.askedTo = Math.max(this.askedTo, end);
    return out;
  }
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "four minutes ago": in words, so it doesn't run into the rate's number (the radar wording keeps digits: "from 6 in 4 minutes"). */
export const minutesAgoWords = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? "minute" : "minutes"} ago`;
const perMinute = (n: number) => `${Math.round(n)} ${Math.round(n) === 1 ? "flash" : "flashes"} a minute`;

/** What's said of a jump, from the place nearest the storm. */
export function jumpNews(
  jump: Jump,
  places: readonly NarrationPlace[],
  wording: RadarWording,
  now: number,
  radarName: (site: string) => string
): PlaceAnnouncement | null {
  const snap = jump.storm.history[jump.storm.history.length - 1];
  const p = placing(snap, places, new Date(now));
  if (!p) return null;
  const radar = radarName(jump.storm.site);
  const from = Math.round(jump.from);
  const where = whereText(snap, places, new Date(now));
  const plain = `Lightning jumped in storm ${jump.storm.id} on the ${radar} radar: ${perMinute(jump.rate)}, up from ${from} ${minutesAgoWords(jump.minutesAgo)}. ${where} Seen by a weather satellite`;
  const text =
    wording === "plain" ? `${plain}.`
    : wording === "radar" ? `GLM lightning jump, cell ${jump.storm.id}, ${radar} radar: ${perMinute(jump.rate)}, up from ${from} in ${jump.minutesAgo} ${jump.minutesAgo === 1 ? "minute" : "minutes"}. ${where}`
    : `${plain} (GOES GLM).`;
  return { kind: "lightning-jump", place: p.place, tier: 3, text, title: `Lightning jumped in a storm near ${p.of}`, quiet: true, at: { coord: snap.cell.position.coord, lead: "The storm is" } };
}

/** Storms mode's L: the storm's flash rate, and how it's changed. */
export function rateText(rate: StormRate | "far" | "off" | null, now: number): string {
  if (rate === "off") return "Lightning isn't read. Turn on Announce lightning near your places, in Settings, What to tell me.";
  if (rate === "far") return `Lightning is read only for storms within ${STORMS_WITHIN_MI} miles of home or a favorite.`;
  if (rate === null) return "No lightning read for this storm yet.";
  if (rate.lastFlashAt === null || now - rate.lastFlashAt >= 5 * MINUTE) {
    if (rate.covered >= 5) return "No lightning seen in the last 5 minutes.";
    if (rate.lastFlashAt === null) return `No lightning seen in the ${WORDS[rate.covered]} minutes read so far.`;
  }
  const nowText = `Lightning: ${perMinute(rate.now)}`;
  if (rate.before === null) return `${nowText}.`;
  const ago = minutesAgoWords(rate.minutesAgo);
  const diff = rate.now - rate.before;
  if (Math.abs(diff) < Math.max(2, rate.before / 4)) return `${nowText}, about the same as ${ago}.`;
  return `${nowText}, ${diff > 0 ? "up" : "down"} from ${Math.round(rate.before)} ${ago}.`;
}
