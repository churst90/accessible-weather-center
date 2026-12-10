/**
 * Decides what the radar narration says after each scan, and what it leaves
 * unsaid.
 *
 * Feed it each radar's storms as the scans come in (from `RadarWatch`). It
 * turns them into announcements with `announce`, keeping to these rules:
 *
 * - A radar's first scan gets one line summing up what it sees, plus the
 *   storms with urgent news (tiers 1 and 2). Every storm is new then, and
 *   saying so 34 times would bury the one with a tornado signature.
 * - Routine news (tiers 3 and 4) about a storm isn't repeated within the
 *   cooldown: a storm growing fast stays "growing fast" for several scans.
 *   Urgent news always gets through: rotation that tightens again after
 *   loosening is worth hearing twice.
 * - A storm seen by several radars is spoken from the one that sees it best
 *   (`stormViews`). The others stay quiet about it, except for a tornado
 *   signature, which is said by whichever radar sees it first. Once one radar
 *   has said something, the others don't say it again within the cooldown.
 */
import { haversineMiles } from "../../core/radar/TileMath";
import { formatLocalTime } from "../../core/time";
import { announce, type NarrationPlace, type RadarWording, type StormAnnouncement } from "./narrate";
import { stormEvents, type StormEvent } from "./stormEvents";
import type { StormSnapshot, StormUpdate, TrackedStorm } from "./storms";
import { STRONG_VROT_KT } from "./couplets";
import { stormViews } from "./views";

export type Tier = StormEvent["tier"];

export interface NarratorOptions {
  /** The least urgent news said; 4 says everything. */
  maxTier?: Tier;
  cooldownMs?: number;
}

export interface NarrationContext {
  /** How this radar is spoken: "Paducah". */
  radarName: string;
  /** Home first, then favorites. */
  places: readonly NarrationPlace[];
  wording: RadarWording;
  now: Date;
  /** Every storm on every radar watched, to speak each real storm once. */
  allStorms: readonly TrackedStorm[];
  /** Overrides the narrator's own, for a setting changed since it was made. */
  maxTier?: Tier;
}

export interface ScanNarration {
  /** On a radar's first scan, what it sees in one line; otherwise null. */
  summary: string | null;
  /** Most urgent first, then nearest a place first. */
  announcements: StormAnnouncement[];
}

export const DEFAULT_MAX_TIER: Tier = 3;
export const DEFAULT_COOLDOWN_MS = 15 * 60_000;
/** On a radar's first scan, only news this urgent is said storm by storm. */
const FIRST_SCAN_MAX_TIER: Tier = 2;

export class RadarNarrator {
  private readonly maxTier: Tier;
  private readonly cooldownMs: number;
  private readonly started = new Set<string>();
  /** When each kind of news was last said about each storm: "key kind" → ms. */
  private readonly said = new Map<string, number>();

  constructor(opts: NarratorOptions = {}) {
    this.maxTier = opts.maxTier ?? DEFAULT_MAX_TIER;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  }

  /** What to say about one radar's scan. */
  scan(site: string, update: StormUpdate, ctx: NarrationContext): ScanNarration {
    const id = site.toUpperCase();
    const now = ctx.now.getTime();
    for (const [k, at] of this.said) if (now - at >= this.cooldownMs) this.said.delete(k);

    const first = !this.started.has(id);
    this.started.add(id);
    const chosen = ctx.maxTier ?? this.maxTier;
    const maxTier = first ? Math.min(chosen, FIRST_SCAN_MAX_TIER) : chosen;
    const views = new Map<string, { best: boolean; others: string[] }>();
    for (const v of stormViews(ctx.allStorms)) {
      const keys = [v.storm.key, ...v.alsoSeen.map((s) => s.storm.key)];
      for (const k of keys) views.set(k, { best: k === v.storm.key, others: keys.filter((o) => o !== k) });
    }

    const found: Array<{ a: StormAnnouncement; mi: number }> = [];
    for (const storm of update.active) {
      const view = views.get(storm.key) ?? { best: true, others: [] };
      const events = stormEvents(storm).filter((e) => {
        if (e.tier > maxTier) return false;
        if (!view.best && e.tier > 1) return false;
        if (view.others.some((k) => this.said.has(`${k} ${e.kind}`))) return false;
        return e.tier <= 2 || !this.said.has(`${storm.key} ${e.kind}`);
      });
      const a = announce(storm, events, ctx);
      if (!a) continue;
      for (const e of a.events) this.said.set(`${storm.key} ${e.kind}`, now);
      const at = storm.history[storm.history.length - 1].cell.position.coord;
      found.push({ a, mi: Math.min(...ctx.places.map((p) => haversineMiles(p.coord, at))) });
    }
    found.sort((x, y) => x.a.tier - y.a.tier || x.mi - y.mi);
    return { summary: first ? summarize(update.active, ctx) : null, announcements: found.map((f) => f.a) };
  }

  /** Forget a radar no longer watched, so its next first scan is summed up again. */
  forget(site: string): void {
    const id = site.toUpperCase();
    this.started.delete(id);
    for (const k of this.said.keys()) if (k.startsWith(`${id} `)) this.said.delete(k);
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * One radar's storms in one line: how many, how many rotating, tornado
 * signatures, big hail, debris, lines of storms and bows. Rotating is the radar's mesocyclones, or for
 * the storms the app found itself (Level II), which have none, rotation it
 * measured strong or more.
 */
export function summarize(storms: readonly TrackedStorm[], ctx: Pick<NarrationContext, "radarName" | "places" | "wording">): string {
  const newest = storms.map((s) => s.history[s.history.length - 1]);
  const scanTime = newest[0]?.scanTime;
  const head = scanTime
    ? `${ctx.radarName} radar, ${formatLocalTime(scanTime, ctx.places[0]?.timeZone)} scan`
    : `${ctx.radarName} radar`;
  if (newest.length === 0) return `${head}: no storms.`;
  const own = newest.some((s) => s.own);
  const measuredStrong = (s: StormSnapshot) => (s.measured?.couplet?.vrotKt ?? 0) >= STRONG_VROT_KT;
  const rotating = newest.filter((s) => (own ? measuredStrong(s) : s.mesocyclones.length > 0)).length;
  const debris = newest.filter((s) => s.measured?.debris).length;
  const tvs = newest.filter((s) => s.vortices.some((v) => v.type === "TVS")).length;
  const hail = newest.filter((s) => (s.hail?.maxSizeIn ?? 0) >= 1).length;
  // Each line is told by the storm nearest its middle; the longest named.
  const lines = newest.flatMap((s) => (s.measured?.line?.middle && s.measured.line.lengthMi != null ? [s.measured.line.lengthMi] : []));
  const longest = Math.round(Math.max(0, ...lines) / 10) * 10;
  const bows = newest.filter((s) => s.measured?.line?.bow).length;

  const plain = [count(newest.length, "storm", "storms")];
  if (own) plain.push(rotating ? `${rotating} with strong rotation` : "none with strong rotation");
  else plain.push(rotating ? `${rotating} rotating` : "none rotating");
  if (tvs) plain.push(`${tvs} with very tight rotation that could be a tornado`);
  if (hail) plain.push(`${hail} with hail an inch or larger`);
  if (debris) plain.push(`${debris} with debris`);
  if (lines.length === 1) plain.push(`a line of storms about ${longest} miles long`);
  if (lines.length > 1) plain.push(`${lines.length} lines of storms, the longest about ${longest} miles`);
  if (bows) plain.push(`${count(bows, "bow echo", "bow echoes")} with strong winds behind ${bows === 1 ? "it" : "them"}`);
  // Radar terms count the detections themselves: a storm can carry two mesocyclones.
  const mesos = newest.reduce((n, s) => n + s.mesocyclones.length, 0);
  const tvsCount = newest.reduce((n, s) => n + s.vortices.filter((v) => v.type === "TVS").length, 0);
  const radar = [count(newest.length, "cell", "cells"), own ? count(rotating, `couplet Vrot ${STRONG_VROT_KT} knots or more`, `couplets Vrot ${STRONG_VROT_KT} knots or more`) : count(mesos, "mesocyclone", "mesocyclones")];
  if (tvsCount) radar.push(count(tvsCount, "TVS", "TVSs"));
  if (hail) radar.push(`${hail} with max expected hail 1 inch or more`);
  if (debris) radar.push(`${debris} TDS`);
  if (lines.length) radar.push(`${count(lines.length, "line", "lines")} of 40 dBZ echo, longest ${longest} miles`);
  if (bows) radar.push(count(bows, "bow echo", "bow echoes"));

  if (ctx.wording === "radar") return `${head}: ${radar.join(", ")}.`;
  if (ctx.wording === "plain") return `${head}: ${plain.join("; ")}.`;
  return `${head}: ${plain.join("; ")} (${radar.join(", ")}).`;
}
