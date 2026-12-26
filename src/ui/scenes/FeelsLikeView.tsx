import type { FeelsLikeData } from "../../core/scenes/scenes/FeelsLikeScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import * as said from "../../core/said";
import { SceneSection, SpokenItem } from "./sceneSemantics";
import { shortName } from "../../core/places/placeName";

/**
 * Era-authentic Feels Like scene — two side-by-side hero temps
 * (Actual vs Feels Like), optionally a tinted advisory band below when
 * wind chill or heat index is driving the delta. Per-theme CSS controls
 * the panel chrome (.ws-feels-*).
 */
export function FeelsLikeView({ data }: { data: FeelsLikeData }) {
  const { place, actualF, feelsLikeF, windChillActive, heatIndexActive, advisory } = data;
  const announcer = useAnnouncer();

  // Hooks must run on every render, including the "no data" one. A live
  // refresh can flip actualF from null to a number on the *same* mounted
  // instance, and a hook call that only happens on some renders makes React
  // throw "rendered more hooks than during the previous render".
  const cells =
    actualF == null
      ? []
      : [
          { label: "Actual", value: said.degrees(actualF).text, speech: `Actual temperature, ${said.degrees(actualF).speech}.` },
          { label: "Feels Like", value: said.degrees(feelsLikeF).text, speech: `Feels like, ${said.degrees(feelsLikeF).speech}.` },
        ];

  const { index } = useArrowGrid(cells, 2, (c) => c.speech, announcer, actualF != null);

  if (actualF == null) {
    return <SceneSection><p>Feels like information for {shortName(place)} is not available.</p></SceneSection>;
  }

  const driver = windChillActive ? "wind-chill" : heatIndexActive ? "heat-index" : "neutral";

  return (
    <SceneSection className="ws-feels">
      <p className="ws-feels-hint">
        Left and right arrows compare the actual and perceived temperature.
      </p>
      <div className="ws-feels-pair" role="list" data-driver={driver}>
        {cells.map((c, i) => (
          <SpokenItem
            key={c.label}
            className="ws-feels-panel"
            focused={i === index}
            speech={c.speech}
            data-panel={i === 1 ? "feels" : "actual"}
          >
            <div className="ws-feels-label">{c.label}</div>
            <div className="ws-feels-value">{c.value}</div>
          </SpokenItem>
        ))}
      </div>
      {advisory && (
        <p className="ws-feels-advisory">
          {advisory}
        </p>
      )}
    </SceneSection>
  );
}
