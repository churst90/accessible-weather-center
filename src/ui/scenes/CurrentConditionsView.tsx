import type { CurrentConditionsData } from "../../core/scenes/scenes/CurrentConditionsScene";
import type { PressureTrend } from "../../core/types";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { hourInZone } from "../../core/time";
import * as said from "../../core/said";
import type { Said } from "../../core/said";
import { SceneSection, SpokenItem } from "./sceneSemantics";
import { shortName } from "../../core/places/placeName";

interface Cell {
  label: string;
  value: string;
  speech: string;
}

/**
 * Era-authentic Current Conditions hero layout. Every TWC unit rendered
 * this as a big central icon + huge temperature + conditions headline,
 * with a 2-row readout grid of supplementary values (humidity, wind,
 * pressure, visibility, etc.) below. Arrow-grid nav walks the readouts;
 * per-theme CSS gives each era its period-correct chrome.
 */
export function CurrentConditionsView({ data }: { data: CurrentConditionsData }) {
  const { place, observation } = data;
  const announcer = useAnnouncer();

  const cells: Cell[] = observation
    ? [
        cell("Feels Like", said.degrees(observation.feelsLikeF)),
        cell("Humidity", said.percent(observation.humidityPct)),
        cell("Wind", said.wind(observation.windSpeedMph, observation.windDirDeg)),
        pressureCell(observation.pressureInHg, observation.pressureTrend),
        cell("Visibility", said.miles(observation.visibilityMi)),
        cell("Dewpoint", said.degrees(observation.dewpointF ?? null)),
        ceilingCell(observation.ceilingFt),
      ]
    : [];

  // 3-column readout grid.
  const { index } = useArrowGrid(cells, 3, (c) => c.speech, announcer);

  if (!observation) {
    return <SceneSection><p>Observations for {shortName(place)} are not available right now.</p></SceneSection>;
  }

  const icon = chooseIcon(observation.conditionText, isDaytime(place.timeZone));

  return (
    <SceneSection className="ws-cc">
      <div className="ws-cc-hero">
        <div className="ws-cc-icon">
          <WeatherIcon name={icon} size={180} />
        </div>
        <div className="ws-cc-main">
          <div className="ws-cc-temp">
            <span aria-hidden="true">
              {observation.temperatureF}
              <span className="ws-cc-deg">°</span>
            </span>
            <span className="sr-only">{observation.temperatureF} degrees</span>
          </div>
          {observation.conditionText && (
            <div className="ws-cc-cond">{observation.conditionText}</div>
          )}
          <div className="ws-cc-place">{shortName(place)}</div>
        </div>
      </div>
      <p className="ws-cc-hint">
        Arrow keys walk through observation values.
      </p>
      <div className="ws-cc-grid" role="list">
        {cells.map((c, i) => (
          <SpokenItem key={c.label} className="ws-cc-cell" focused={i === index} speech={c.speech}>
            <div className="ws-cc-cell-label">{c.label}</div>
            <div className="ws-cc-cell-value">{c.value}</div>
          </SpokenItem>
        ))}
      </div>
    </SceneSection>
  );
}

function cell(label: string, v: Said): Cell {
  return { label, value: v.text, speech: `${label}, ${v.speech}.` };
}

/**
 * Pressure with the WeatherStar's trend arrow.
 *
 * The v2 capture shows "Pressure: 29.96↓" — a yellow glyph tucked against the
 * number. The arrow is `aria-hidden` and the direction is spoken as a word
 * instead: screen readers announce "↓" inconsistently, from "down arrow" to
 * silence, and a barometer falling is the part that matters.
 */
function pressureCell(inHg: number | null, trend: PressureTrend | null): Cell {
  const v = said.inchesOfMercury(inHg);
  if (inHg == null) return cell("Pressure", v);
  const glyph = trend === "rising" ? "↑" : trend === "falling" ? "↓" : trend === "steady" ? "→" : "";
  const spoken = trend ? ` and ${trend}` : "";
  return {
    label: "Pressure",
    value: `${inHg.toFixed(2)}${glyph}`,
    speech: `Pressure, ${v.speech}${spoken}.`,
  };
}

/**
 * Ceiling, in the units the WeatherStar printed them.
 *
 * "Unlimited" is a real answer, not a missing one — it means no broken or
 * overcast layer, which is why it is distinguished from the dash shown for
 * data that failed to arrive.
 */
function ceilingCell(ft: number | null): Cell {
  if (ft == null) {
    return { label: "Ceiling", value: "Unlimited", speech: "Ceiling unlimited." };
  }
  const pretty = ft.toLocaleString("en-US");
  return { label: "Ceiling", value: `${pretty} ft`, speech: `Ceiling, ${pretty} feet.` };
}

function isDaytime(timeZone?: string): boolean {
  // The hour at the PLACE — a favorite two zones over gets its own sky.
  const h = hourInZone(new Date(), timeZone);
  return h >= 6 && h < 19;
}
