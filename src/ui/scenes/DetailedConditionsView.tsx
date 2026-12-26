import type { DetailedConditionsData } from "../../core/scenes/scenes/DetailedConditionsScene";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { SaidValue, SceneSection } from "./sceneSemantics";
import * as said from "../../core/said";
import type { Said } from "../../core/said";
import { shortName } from "../../core/places/placeName";

export function DetailedConditionsView({ data }: { data: DetailedConditionsData }) {
  const { place, observation } = data;
  const announcer = useAnnouncer();

  // Hooks run unconditionally: a live refresh can flip `observation` from
  // null to a reading on the same mounted instance, and a hook call that
  // only happens on some renders makes React throw.
  const rows = observation
    ? [
        { label: "Wind", value: said.wind(observation.windSpeedMph, observation.windDirDeg, observation.windGustMph) },
        { label: "Humidity", value: said.percent(observation.humidityPct) },
        { label: "Dewpoint", value: said.degreesF(observation.dewpointF) },
        { label: "Pressure", value: said.inchesOfMercury(observation.pressureInHg) },
        { label: "Visibility", value: said.miles(observation.visibilityMi) },
      ]
    : [];

  const describeRow = (r: { label: string; value: Said }) => `${r.label}: ${r.value.speech}`;
  const { index } = useArrowList(rows, describeRow, announcer, observation != null);

  if (!observation) {
    return <SceneSection><p>Detailed conditions for {shortName(place)} are not available.</p></SceneSection>;
  }

  return (
    <SceneSection>
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        Up and down arrows to walk measurements.
      </p>
      <table className="ws-readout-table">
        <caption className="sr-only">Detailed conditions for {shortName(place)}</caption>
        <thead>
          <tr>
            <th scope="col">Measurement</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.label}
              className="ws-readout-row"
              data-focused={i === index}
              aria-current={i === index ? "true" : undefined}
            >
              <th scope="row" className="ws-readout-label">{r.label}</th>
              <td className="ws-readout-value"><SaidValue value={r.value} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </SceneSection>
  );
}
