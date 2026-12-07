import * as said from "../../core/said";
import { formatLocalTime } from "../../core/time";
import { FUNNEL_MI, REPORT_MI, eventWords, nearShort, reportBrief, reportId, type ReportAt } from "../../radar/reports/stormReports";
import { LIST_HOURS } from "../../radar/reports/StormReportWatcher";

/**
 * Map Navigation's Storm reports mode: the reports near home and the
 * favorites over the last LIST_HOURS, newest first, as they would be told.
 * Walked like the earthquakes; MapNavView holds the list and the keys.
 */

export const REPORTS_LOADING_TEXT = "Loading storm reports from the Iowa Environmental Mesonet.";

const NO_REPORTS_TEXT =
  `No storm reports near your places in the past ${LIST_HOURS} hours: tornadoes and funnel clouds within ${FUNNEL_MI} miles, ` +
  `hail, damaging wind and flash flooding within ${REPORT_MI}.`;

/** Why the list can't be had, or is old; never said as "no reports". */
export function reportsTroubleText(shown: number, loadedAt: number | null, now: number): string {
  if (shown === 0 || loadedAt === null) {
    return "Couldn't reach the Iowa Environmental Mesonet, so the storm reports can't be listed.";
  }
  const min = Math.floor((now - loadedAt) / 60_000);
  const ago = min < 1 ? "under a minute ago" : min === 1 ? "1 minute ago" : `${min} minutes ago`;
  return `Couldn't reach the Iowa Environmental Mesonet. This list was loaded ${ago} and may be out of date.`;
}

/** The empty panel: none found, or that they couldn't be had. */
export function reportsEmptyText(trouble: string | null): string {
  return trouble ? `${trouble} Switch to another mode and back to try again.` : NO_REPORTS_TEXT;
}

export function reportsCountText(n: number): string {
  return `${n} storm report${n === 1 ? "" : "s"} in the past ${LIST_HOURS} hours, newest first.`;
}

const optionId = (a: ReportAt) => `report-opt-${reportId(a.report).replace(/[^A-Za-z0-9_-]/g, "_")}`;

export function StormReportsPanel({ items, focusIdx, trouble, emptyId }: {
  items: ReportAt[] | null;
  focusIdx: number;
  trouble: string | null;
  emptyId: string;
}) {
  if (items === null) return <p id={emptyId} className="ws-map-nav-empty">{REPORTS_LOADING_TEXT}</p>;
  if (items.length === 0) return <p id={emptyId} className="ws-map-nav-empty">{reportsEmptyText(trouble)}</p>;
  // No keydown handler of its own; see MapNavView's StormNavPanel.
  const active = items[Math.min(Math.max(focusIdx, 0), items.length - 1)];
  const now = Date.now();
  return (
    <>
    {/* The count stays out of the description, as the earthquakes' does: the
        list is fetched again on each switch to it while the last one stays
        up, so a count there could change under focus and be said again. */}
    <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {reportsCountText(items.length)}{trouble ? ` ${trouble}` : ""}{" "}
      <span id="mapnav-reports-hint">Up and down arrows walk the reports; Enter for what each one says.</span>
    </p>
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Storm reports"
      aria-describedby="mapnav-reports-hint"
      tabIndex={0}
      aria-activedescendant={optionId(active)}
    >
      {items.map((a, i) => (
        <div
          key={optionId(a)}
          id={optionId(a)}
          className="ws-map-nav-item"
          role="option"
          aria-selected={i === focusIdx}
          data-focused={i === focusIdx}
          aria-label={reportBrief(a, now)}
        >
          <span className="ws-map-nav-item-primary" aria-hidden="true">
            <span className="ws-map-nav-code">{eventWords(a.report, false)}</span>
            {`${Math.max(1, Math.round(a.miles))} mi ${said.compass(a.bearing).text} of ${a.place.isHome ? "home" : a.place.name}`}
          </span>
          <span className="ws-map-nav-item-secondary" aria-hidden="true">
            {[nearShort(a), formatLocalTime(a.report.at, a.place.timeZone)].filter(Boolean).join(" · ")}
          </span>
        </div>
      ))}
    </div>
    </>
  );
}

