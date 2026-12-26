import type { HourlyForecastData } from "../../core/scenes/scenes/HourlyForecastScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import { formatLocalTime, hourInZone } from "../../core/time";
import * as said from "../../core/said";
import { SceneSection, SpokenItem } from "./sceneSemantics";
import { shortName } from "../../core/places/placeName";

/**
 * Era-authentic columnar Hourly Forecast. Every WeatherStar era from
 * WSXL onward ran an hourly daypart scene as a row of columns — time
 * header, weather icon, temp, precip chance. On-air TWC showed 6 hours a
 * frame; we show the scene's HOURS_SHOWN, which is 8, and the scene keeps no
 * more than that, so nothing narrated is out of the arrows' reach.
 */
export function HourlyForecastView({ data }: { data: HourlyForecastData }) {
  const announcer = useAnnouncer();
  const hours = data.hours;
  const cols = hours.length;

  const tz = data.place.timeZone;
  const { index } = useArrowGrid(hours, cols, (h) => speakHour(h, tz), announcer);

  if (cols === 0) {
    return <SceneSection><p>Hourly forecast for {shortName(data.place)} is not available.</p></SceneSection>;
  }

  return (
    <SceneSection className="ws-extended">
      {data.summary && <p className="ws-hourly-summary">{data.summary}</p>}
      <p className="ws-extended-hint">
        Left and right arrows walk through hours. Each column shows the time,
        conditions, temperature, and precipitation chance.
      </p>
      <div
        className="ws-extended-grid"
        role="list"
        style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
      >
        {hours.map((h, i) => {
          const icon = chooseIcon(h.shortForecast, isDaytime(h.time, tz));
          const time = formatLocalTime(h.time, tz, { hour: "numeric" }).replace(" ", "");
          return (
            <SpokenItem key={h.time.toISOString()} className="ws-extended-cell" focused={i === index} speech={speakHour(h, tz)}>
              <div className="ws-extended-day">{time}</div>
              <div className="ws-extended-icon">
                <WeatherIcon name={icon} size={72} />
              </div>
              <div className="ws-extended-cond">{said.condition(h.shortForecast).text}</div>
              <div className="ws-extended-temps">
                <span className="ws-extended-hi">{said.degrees(h.temperatureF).text}</span>
                {h.precipProbabilityPct > 0 && (
                  <span className="ws-extended-precip">{said.percent(h.precipProbabilityPct).text}</span>
                )}
              </div>
            </SpokenItem>
          );
        })}
      </div>
    </SceneSection>
  );
}

/** One hour, the same whether arrowed to or read in browse mode. */
function speakHour(h: HourlyForecastData["hours"][number], tz?: string): string {
  const time = formatLocalTime(h.time, tz, { hour: "numeric" });
  const precip = h.precipProbabilityPct > 0
    ? `, ${h.precipProbabilityPct} percent chance of precipitation`
    : "";
  return `At ${time}, ${said.degrees(h.temperatureF).speech}, ${said.condition(h.shortForecast).speech}${precip}.`;
}

function isDaytime(t: Date, timeZone?: string): boolean {
  const h = hourInZone(t, timeZone);
  return h >= 6 && h < 19;
}
