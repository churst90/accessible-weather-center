import type { TemperatureTrendData } from "../../core/scenes/scenes/TemperatureTrendScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { formatLocalTime } from "../../core/time";
import * as said from "../../core/said";
import type { Said } from "../../core/said";
import { SceneSection, SaidValue, SpokenItem } from "./sceneSemantics";

function formatHour(date: Date, timeZone?: string): string {
  return formatLocalTime(date, timeZone, { hour: "numeric" }).replace(" ", "");
}

/**
 * Era-authentic Temperature Trend — LED-style Current/High/Low/Trend
 * readout on top, then a horizontal bar chart of upcoming hours. Columnar
 * bars walkable left/right with arrow-grid.
 */
export function TemperatureTrendView({ data }: { data: TemperatureTrendData }) {
  const { place, hours, currentF, highF, lowF, trend, summary } = data;
  const announcer = useAnnouncer();

  const { index } = useArrowGrid(
    hours,
    hours.length || 1,
    (h) => speakHour(h, place.timeZone),
    announcer,
  );

  if (hours.length === 0) {
    return (
      <SceneSection>
        <p style={{ color: "var(--ws-text-dim)" }}>
          Temperature trend data is not available.
        </p>
      </SceneSection>
    );
  }

  const range = (highF - lowF) || 1;
  const trendArrow = trend === "rising" ? "\u2191" : trend === "falling" ? "\u2193" : "\u2192";
  const trendLabel = trend === "rising" ? "Rising" : trend === "falling" ? "Falling" : "Steady";

  const readouts: Array<{ label: string; value: Said; tone: string }> = [
    { label: "Current", value: said.degrees(currentF), tone: "led" },
    { label: "High", value: said.degrees(highF), tone: "warm" },
    { label: "Low", value: said.degrees(lowF), tone: "cool" },
    { label: "Trend", value: { text: trendArrow, speech: trendLabel }, tone: "neutral" },
  ];

  return (
    <SceneSection className="ws-trend">
      <p className="ws-trend-summary">{summary}</p>
      <div className="ws-trend-readouts">
        {readouts.map((r) => (
          <div key={r.label} className="ws-trend-readout" data-tone={r.tone}>
            <div className="ws-trend-label">{r.label}</div>
            {/* A div's aria-label is dropped, so the arrow glyph was all a
                screen reader got, and a missing current temperature was a
                dash read as nothing. The words go in text of their own. */}
            <div className="ws-trend-value"><SaidValue value={r.value} /></div>
          </div>
        ))}
      </div>
      <p className="ws-extended-hint">Left and right arrows walk through upcoming hours.</p>
      <div className="ws-trend-bars" role="list">
        {hours.map((h, i) => {
          const pct = ((h.tempF - lowF) / range) * 100;
          return (
            <SpokenItem
              className="ws-trend-bar"
              key={h.time.toISOString()}
              focused={i === index}
              speech={speakHour(h, place.timeZone)}
            >
              <div className="ws-trend-bar-hour">{formatHour(h.time, place.timeZone)}</div>
              <div className="ws-trend-bar-track">
                <div
                  className="ws-trend-bar-fill"
                  style={{ height: `${Math.max(pct, 8)}%` }}
                />
              </div>
              <div className="ws-trend-bar-temp">{said.degrees(h.tempF).text}</div>
            </SpokenItem>
          );
        })}
      </div>
    </SceneSection>
  );
}

function speakHour(h: { time: Date; tempF: number }, timeZone?: string): string {
  return `At ${formatLocalTime(h.time, timeZone, { hour: "numeric" })}, ${said.degrees(h.tempF).speech}.`;
}
