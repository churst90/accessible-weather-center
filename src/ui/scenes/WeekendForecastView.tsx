import type { WeekendForecastData } from "../../core/scenes/scenes/WeekendForecastScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { DayColumn } from "./ExtendedForecastView";
import { SceneSection } from "./sceneSemantics";

/**
 * Era-authentic Weekend Forecast: Saturday + Sunday, day columns only,
 * each showing the daytime high with the overnight low stacked below —
 * the exact shape every TWC Weekend Outlook used on-air.
 */
export function WeekendForecastView({ data }: { data: WeekendForecastData }) {
  const { days, available } = data;
  const announcer = useAnnouncer();
  const cols = days.length;

  const { index } = useArrowGrid(
    days,
    cols,
    (d) => `${d.name}. ${d.detailedForecast}`,
    announcer,
  );

  if (!available || days.length === 0) {
    return (
      <SceneSection>
        <p style={{ color: "var(--ws-text-dim)" }}>
          Weekend forecast not yet available.
        </p>
      </SceneSection>
    );
  }

  return (
    <SceneSection className="ws-extended">
      <p className="ws-extended-hint">
        Left and right arrows walk through Saturday and Sunday.
      </p>
      <div
        className="ws-extended-grid"
        role="list"
        style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
      >
        {days.map((d, i) => (
          <DayColumn key={d.key} day={d} focused={i === index} />
        ))}
      </div>
    </SceneSection>
  );
}
