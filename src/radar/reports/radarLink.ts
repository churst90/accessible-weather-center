/**
 * The radar's word on a storm report: which storm was near it at the time,
 * how near, and where that storm is now, in the radar narration's own words.
 * Spoken after the report's lead and before what the report says.
 */
import { whereText } from "../level3/narrate";
import { OLD_SCAN_MS, stormName, type StormListContext } from "../level3/stormList";
import type { RadarStormsNow } from "../level3/service";
import { stormViews, type StormView } from "../level3/views";
import { stormForReport } from "./stormLink";
import type { StormReport } from "./stormReports";

const miles = (n: number) => (n === 1 ? "1 mile" : `${n} miles`);

/**
 * "Storm W0 on Birmingham radar was about 3 miles from there at the time.
 * It is 5 miles west of you, moving east at 35 miles an hour, reaching you
 * about 4:10 PM." "" when no storm was near it, or the storm's newest scan
 * is too old to say where it is now.
 */
export function radarLinkText(report: StormReport, views: readonly StormView[], ctx: StormListContext): string {
  const link = stormForReport(report, views);
  if (!link) return "";
  const storm = link.view.storm;
  const newest = storm.history[storm.history.length - 1];
  if (ctx.now.getTime() - newest.scanTime.getTime() >= OLD_SCAN_MS) return "";
  const mi = Math.round(link.miles);
  const how = mi < 1 ? "under a mile from there" : `about ${miles(mi)} from there`;
  const lead = `${stormName(storm, ctx)} on ${ctx.radarName(storm.site)} radar was ${how} at the time.`;
  const where = whereText(newest, ctx.places, ctx.now);
  return where ? `${lead} ${where}` : lead;
}

/** radarLinkText against the storms the radars track now; "" while they have none in. */
export function radarLinkNow(report: StormReport, status: RadarStormsNow, ctx: StormListContext): string {
  return status.state === "ready" ? radarLinkText(report, stormViews(status.storms), ctx) : "";
}
