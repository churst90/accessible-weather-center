import { haversineMiles } from "../../core/radar/TileMath";
import type { NarrationPlace } from "../level3/narrate";
import { parseStormReports, reach, reportAt, worthTelling, type ReportAt, type StormReport } from "./stormReports";

/**
 * Storm reports near home and the favorites, each told once.
 *
 * A report is told when it happened within the last hour and is within
 * reach of a place: FUNNEL_MI for a tornado, funnel cloud or waterspout,
 * REPORT_MI for the rest. It's told from the place nearest it.
 *
 * The same report comes back in later products from the office, under a new
 * product id, sometimes nudged or corrected. So a report counts as told
 * when one of the same kind was told within REPEAT_MI and REPEAT_MINUTES of
 * it. A funnel cloud later reported as a tornado is a new kind, and told.
 *
 * Reports from the hour before the app started are told then, as quakes
 * are. App calls `poll` after each home alert update; the feed is fetched
 * at most every FETCH_EVERY_MS.
 */

export interface StormReportSource {
  /** IEM's storm reports from the last `hours` hours, as GeoJSON. */
  recent(hours: number): Promise<unknown>;
}

export const FETCH_EVERY_MS = 60_000;
/** How far back Map Navigation's list goes. */
export const LIST_HOURS = 12;
const TELL_WITHIN_MS = 60 * 60_000;
/** A clock a few minutes fast at an office shouldn't hide its report. */
const FUTURE_SLACK_MS = 5 * 60_000;
const REPEAT_MI = 3;
const REPEAT_MINUTES = 10;
/** Told reports are forgotten this long after they happened. */
const FORGET_MS = 3 * 60 * 60_000;

export class StormReportWatcher {
  private latest: StormReport[] = [];
  private told: StormReport[] = [];
  private lastFetch = -Infinity;
  private polling = false;

  constructor(
    private readonly source: StormReportSource,
    private readonly now: () => number = Date.now
  ) {}

  /** The reports newly near a place, as the round to tell. A round still
   *  running when the next is asked for answers it with nothing. */
  async poll(places: readonly NarrationPlace[]): Promise<ReportAt[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      if (this.now() - this.lastFetch >= FETCH_EVERY_MS) {
        this.lastFetch = this.now();
        try {
          this.latest = parseStormReports(await this.source.recent(2));
        } catch {
          // tried again at the next fetch; the last feed is kept
        }
      }
      return this.fresh(places);
    } finally {
      this.polling = false;
    }
  }

  /**
   * Map Navigation's list: the reports of the last LIST_HOURS near a place,
   * within the reach and sizes that are told, each once, newest first.
   * Fetched afresh, apart from the feed `poll` keeps; a failed fetch throws.
   */
  async list(places: readonly NarrationPlace[]): Promise<ReportAt[]> {
    const reports = parseStormReports(await this.source.recent(LIST_HOURS));
    const now = this.now();
    const kept: StormReport[] = [];
    const out: ReportAt[] = [];
    for (const r of [...reports].sort((a, b) => b.at.getTime() - a.at.getTime())) {
      const age = now - r.at.getTime();
      if (age > LIST_HOURS * 60 * 60_000 || age < -FUTURE_SLACK_MS) continue;
      if (!worthTelling(r)) continue;
      const a = reportAt(r, places);
      if (!a || a.miles > reach(r.kind)) continue;
      if (kept.some((k) => sameReport(k, r))) continue;
      kept.push(r);
      out.push(a);
    }
    return out;
  }

  /** The reports of the feed `poll` keeps (the last two hours), wherever
   *  they are, worth telling, each once: for tying to the radar's storms. */
  recentReports(): StormReport[] {
    const kept: StormReport[] = [];
    for (const r of [...this.latest].sort((a, b) => b.at.getTime() - a.at.getTime())) {
      if (worthTelling(r) && !kept.some((k) => sameReport(k, r))) kept.push(r);
    }
    return kept;
  }

  private fresh(places: readonly NarrationPlace[]): ReportAt[] {
    const now = this.now();
    this.told = this.told.filter((r) => now - r.at.getTime() < FORGET_MS);
    const out: ReportAt[] = [];
    for (const r of this.latest) {
      const age = now - r.at.getTime();
      if (age > TELL_WITHIN_MS || age < -FUTURE_SLACK_MS) continue;
      if (!worthTelling(r)) continue;
      const a = reportAt(r, places);
      if (!a || a.miles > reach(r.kind)) continue;
      if (this.told.some((t) => sameReport(t, r))) continue;
      this.told.push(r);
      out.push(a);
    }
    return out;
  }
}

function sameReport(a: StormReport, b: StormReport): boolean {
  return a.kind === b.kind &&
    Math.abs(a.at.getTime() - b.at.getTime()) <= REPEAT_MINUTES * 60_000 &&
    haversineMiles(a.coord, b.coord) <= REPEAT_MI;
}

/** The Iowa Environmental Mesonet, which answers CORS with `*`, so no proxy. */
export class IemStormReportSource implements StormReportSource {
  constructor(
    private readonly base = "https://mesonet.agron.iastate.edu",
    private readonly timeoutMs = 15_000
  ) {}

  async recent(hours: number): Promise<unknown> {
    const url = `${this.base}/geojson/lsr.geojson?hours=${hours}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { headers: { Accept: "application/geo+json" }, signal: controller.signal });
      if (!res.ok) throw new Error(`IEM ${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}
