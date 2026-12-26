import type { PrecipOutlookData } from "../../core/scenes/scenes/PrecipOutlookScene";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { formatLocalTime } from "../../core/time";
import { SaidValue, SceneSection } from "./sceneSemantics";
import * as said from "../../core/said";
import { shortName } from "../../core/places/placeName";

export function PrecipOutlookView({ data }: { data: PrecipOutlookData }) {
  const { place, hours, summary } = data;
  const announcer = useAnnouncer();

  const { index } = useArrowList(
    hours,
    (h) => {
      const time = formatHour(h.time, place.timeZone);
      return `${time}, ${said.percent(h.precipPct).speech} chance, ${h.forecast}.`;
    },
    announcer
  );

  if (hours.length === 0) {
    return <SceneSection><p>Precipitation outlook for {shortName(place)} is not available.</p></SceneSection>;
  }

  return (
    <SceneSection>
      <p style={{ color: "var(--ws-accent)", marginTop: 0, marginBottom: 12 }}>
        {summary}
      </p>
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        Up and down arrows to walk through hours.
      </p>
      <table className="ws-readout-table">
        <caption className="sr-only">Hourly precipitation outlook for {shortName(place)}</caption>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Chance</th>
            <th scope="col">Forecast</th>
          </tr>
        </thead>
        <tbody>
          {hours.map((h, i) => {
            const highlight = h.precipPct > 50;
            return (
              <tr
                key={h.time.toISOString()}
                className="ws-readout-row"
                data-focused={i === index}
                aria-current={i === index ? "true" : undefined}
                style={highlight ? { color: "var(--ws-accent-warm)" } : undefined}
              >
                <th scope="row" className="ws-readout-label">
                  {formatHour(h.time, place.timeZone)}
                </th>
                <td className="ws-readout-value"><SaidValue value={said.percent(h.precipPct)} /></td>
                <td className="ws-readout-value">{h.forecast}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </SceneSection>
  );
}

function formatHour(date: Date, timeZone?: string): string {
  return formatLocalTime(date, timeZone, {
    hour: "numeric",
    hour12: true,
  });
}
