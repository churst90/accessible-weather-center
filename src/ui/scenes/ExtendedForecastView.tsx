import type { DayForecast, ExtendedForecastData } from "../../core/scenes/scenes/ExtendedForecastScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import * as said from "../../core/said";
import { SceneSection, SpokenItem } from "./sceneSemantics";
import { shortName } from "../../core/places/placeName";

/**
 * Era-authentic columnar Extended Forecast: one column per day with day
 * name, icon, condition, and the daytime high + overnight low stacked
 * together — exactly the way every WeatherStar / IntelliStar unit rendered
 * the 5-day or 7-day outlook. Leading "TONIGHT" column (low-only) appears
 * when the feed starts after sunset.
 */
export function ExtendedForecastView({ data }: { data: ExtendedForecastData }) {
  const announcer = useAnnouncer();
  const cols = data.days.length;
  const { index } = useArrowGrid(
    data.days,
    cols,
    (d) => `${d.name}. ${d.detailedForecast}`,
    announcer,
    cols > 0,
  );

  // The same words the narration says (narrateExtended), not an empty grid.
  if (cols === 0) {
    return <SceneSection><p>{data.title} for {shortName(data.place)} is not available.</p></SceneSection>;
  }

  return (
    <SceneSection className="ws-extended">
      <p className="ws-extended-hint">
        Left and right arrows walk through the days. Each column shows the
        day, conditions, and the high and low temperatures.
      </p>
      <div
        className="ws-extended-grid"
        role="list"
        style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
      >
        {data.days.map((d, i) => (
          <DayColumn key={d.key} day={d} focused={i === index} />
        ))}
      </div>
    </SceneSection>
  );
}

/** A day column, shared with the Weekend Forecast. */
export function DayColumn({ day, focused }: { day: DayForecast; focused: boolean }) {
  const icon = chooseIcon(day.shortForecast, day.isDaytime);
  return (
    <SpokenItem className="ws-extended-cell" focused={focused} speech={daySpeech(day)}>
      <div className="ws-extended-day">{day.label}</div>
      <div className="ws-extended-icon">
        <WeatherIcon name={icon} size={80} />
      </div>
      <div className="ws-extended-cond">{said.condition(day.shortForecast).text}</div>
      <div className="ws-extended-temps">
        {day.highF != null && <span className="ws-extended-hi">{said.degrees(day.highF).text}</span>}
        {day.lowF != null && <span className="ws-extended-lo">{said.degrees(day.lowF).text}</span>}
      </div>
    </SpokenItem>
  );
}

function daySpeech(d: DayForecast): string {
  const parts = [d.name, d.shortForecast];
  if (d.highF != null) parts.push(`high ${said.degrees(d.highF).speech}`);
  if (d.lowF != null) parts.push(`low ${said.degrees(d.lowF).speech}`);
  return `${parts.join(", ")}.`;
}
