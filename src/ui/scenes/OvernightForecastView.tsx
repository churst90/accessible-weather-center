import type { OvernightForecastData } from "../../core/scenes/scenes/OvernightForecastScene";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import { SceneSection, SpokenItem } from "./sceneSemantics";
import * as said from "../../core/said";
import type { Said } from "../../core/said";

/**
 * Era-authentic Overnight Forecast — a single-period hero card with a
 * large icon, big low temp, conditions headline, and the detailed NWS
 * narrative below. Mirrors the TWC "Tonight's Forecast" / "Overnight"
 * presentation used from WSXL through IS2 HD. Per-theme styling lives in
 * .ws-hero-* CSS classes.
 */
export function OvernightForecastView({ data }: { data: OvernightForecastData }) {
  const { period, available } = data;
  const announcer = useAnnouncer();

  const details: Array<{ label: string; spoken: string; value: Said }> = period
    ? [
        { label: "Low", spoken: "Low", value: said.degrees(period.temperatureF) },
        { label: "Wind", spoken: "Wind", value: windSaid(period.windDirText, period.windSpeedText) },
        ...(period.precipProbabilityPct != null && period.precipProbabilityPct > 0
          ? [{ label: "Precip Chance", spoken: "Chance of precipitation", value: said.percent(period.precipProbabilityPct) }]
          : []),
      ]
    : [];

  const { index } = useArrowList(
    details,
    (d) => `${d.spoken}, ${d.value.speech}.`,
    announcer,
  );

  if (!available || !period) {
    return (
      <SceneSection>
        <p style={{ color: "var(--ws-text-dim)" }}>
          Overnight forecast not yet available.
        </p>
      </SceneSection>
    );
  }

  const icon = chooseIcon(period.shortForecast, false);

  return (
    <SceneSection className="ws-hero">
      <div className="ws-hero-head">
        <span className="ws-hero-period">{period.name.toUpperCase()}</span>
      </div>
      <div className="ws-hero-body">
        <div className="ws-hero-icon">
          <WeatherIcon name={icon} size={160} />
        </div>
        <div className="ws-hero-main">
          <div className="ws-hero-temp" aria-hidden="true">{period.temperatureF}°</div>
          <div className="ws-hero-cond">{period.shortForecast}</div>
        </div>
      </div>
      <div className="ws-hero-stats" role="list">
        {details.map((d, i) => (
          <SpokenItem key={d.label} className="ws-hero-stat" focused={i === index} speech={`${d.spoken}, ${d.value.speech}.`}>
            <span className="ws-hero-stat-label">{d.label}</span>
            <span className="ws-hero-stat-value">{d.value.text}</span>
          </SpokenItem>
        ))}
      </div>
      <p className="ws-hero-narrative">{period.detailedForecast}</p>
    </SceneSection>
  );
}

const COMPASS_WORDS: Record<string, string> = {
  N: "north", NNE: "north-northeast", NE: "northeast", ENE: "east-northeast",
  E: "east", ESE: "east-southeast", SE: "southeast", SSE: "south-southeast",
  S: "south", SSW: "south-southwest", SW: "southwest", WSW: "west-southwest",
  W: "west", WNW: "west-northwest", NW: "northwest", NNW: "north-northwest",
};

/** NWS gives the wind as text, "SW" and "5 to 10 mph". */
function windSaid(dirText: string, speedText: string): Said {
  const text = `${dirText} ${speedText}`.trim();
  if (!text) return said.degrees(null);
  const dir = COMPASS_WORDS[dirText.trim().toUpperCase()] ?? dirText.trim();
  const speed = speedText.replace(/\bmph\b/gi, "miles per hour").trim();
  return { text, speech: [dir, speed].filter(Boolean).join(" at ") };
}
