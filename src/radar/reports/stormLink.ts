/**
 * Storm reports tied to the radar storm that was near them.
 *
 * A report is tied to a storm when the storm's scan nearest the report's
 * time, within LINK_MINUTES of it, puts the storm within LINK_MI of the
 * report once moved along its motion to that time. The nearest such storm
 * wins. With no scan that close in time, the report isn't tied: no guess.
 *
 * A storm seen by several radars is one storm here (`stormViews`), named as
 * the Storms list names it. Flash flooding isn't tied: water runs on after
 * the storm has gone.
 *
 * Only the distance is claimed, never that the storm made what was reported:
 * the radar's storm centre is the middle of its rain, and a tornado is often
 * at the storm's edge.
 */
import { destinationPoint, haversineMiles } from "../../core/radar/TileMath";
import type { StormSnapshot, TrackedStorm } from "../level3/storms";
import type { StormView } from "../level3/views";
import type { ReportKind, StormReport } from "./stormReports";

/** How near the storm must have been to the report. The Mayfield supercell's
 *  centre ran 5 to 6 miles ahead of its tornado. */
export const LINK_MI = 8;
/** How near in time the storm's scan must be to the report. */
export const LINK_MINUTES = 10;

const NM_TO_MI = 1.150779;
const TIED = new Set<ReportKind>(["tornado", "funnel", "waterspout", "hail", "gust", "damage"]);

export interface ReportLink {
  view: StormView;
  /** From the storm, as of the report's time, to the report. */
  miles: number;
}

/** How far the storm was from the report at the report's time; null with no scan near that time. */
function missMi(storm: TrackedStorm, report: StormReport): number | null {
  const t = report.at.getTime();
  let best: StormSnapshot | null = null;
  for (const s of storm.history) {
    if (!best || Math.abs(s.scanTime.getTime() - t) < Math.abs(best.scanTime.getTime() - t)) best = s;
  }
  if (!best || Math.abs(best.scanTime.getTime() - t) > LINK_MINUTES * 60_000) return null;
  const m = best.cell.motion;
  const hours = (t - best.scanTime.getTime()) / 3_600_000;
  const at = m
    ? destinationPoint(best.cell.position.coord, m.towardDeg, m.speedKt * NM_TO_MI * hours)
    : best.cell.position.coord;
  return haversineMiles(at, report.coord);
}

/** The storm near the report at its time, nearest first; null for none. */
export function stormForReport(report: StormReport, views: readonly StormView[]): ReportLink | null {
  if (!TIED.has(report.kind)) return null;
  let best: ReportLink | null = null;
  for (const view of views) {
    for (const sighting of [view, ...view.alsoSeen]) {
      const miles = missMi(sighting.storm, report);
      if (miles === null || miles > LINK_MI) continue;
      if (!best || miles < best.miles) best = { view, miles };
    }
  }
  return best;
}

/** Each storm's reports, newest first, by the key of the radar that sees it best. */
export function reportsByStorm(reports: readonly StormReport[], views: readonly StormView[]): Map<string, StormReport[]> {
  const out = new Map<string, StormReport[]>();
  for (const r of reports) {
    const link = stormForReport(r, views);
    if (!link) continue;
    const key = link.view.storm.key;
    out.set(key, [...(out.get(key) ?? []), r]);
  }
  for (const list of out.values()) list.sort((a, b) => b.at.getTime() - a.at.getTime());
  return out;
}
