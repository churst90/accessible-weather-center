import type { LocalRadarData } from "../../core/scenes/scenes/LocalRadarScene";
import type { TrackedStorm } from "../../core/radar/StormTracker";
import type { RainViewerClient } from "../../core/weather/RainViewerClient";
import type { WeatherAlert } from "../../core/types";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { hasMeaningfulRate, precipLabel } from "../../core/radar/IntensityLegend";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import { RadarMapCanvas } from "./RadarMapCanvas";
import type { BaseMapStyle } from "../../core/radar/MapTileCache";
import type { RadarRampId } from "../../core/radar/RadarRamp";
import { useReducedMotion } from "../useReducedMotion";
import { useHighContrast } from "../useHighContrast";
import { formatLocalTime } from "../../core/time";
import { SaidValue, SceneSection } from "./sceneSemantics";
import * as said from "../../core/said";
import type { Said } from "../../core/said";
import { shortName } from "../../core/places/placeName";

/**
 * Storm Scanner view. Renders a TV-style radar map (decorative) alongside
 * the live list of detected storms as a real HTML table for screen readers.
 * Arrow keys walk storms; each focus change announces a full descriptor.
 *
 * The canvas shows animated RainViewer radar, repainted in a TWC ramp, NWS
 * alert polygons, storm movement arrows, and keys over a dark base map.
 * All meaningful content is in the table — the map is aria-hidden.
 */
export function LocalRadarView({
  data,
  rainviewer,
  alerts = [],
  baseMap = "dark",
  ramp = "weatherscan"
}: {
  data: LocalRadarData;
  rainviewer: RainViewerClient;
  alerts?: WeatherAlert[];
  /**
   * The WeatherStar 4000 v2's 2005 radar redesign ran on a light map. Its
   * PRECIP ramp is not here — the capture puts it inside the pink header
   * band, which is frame chrome, so the frame renders it.
   */
  baseMap?: BaseMapStyle;
  /** The WeatherStar 4000 v2 paints in its own PRECIP steps. */
  ramp?: RadarRampId;
}) {
  const announcer = useAnnouncer();

  const onActivate = (storm: TrackedStorm, i: number) => {
    void announcer.announce(describeStormDetail(storm, i), "navigation");
  };

  const { index } = useArrowList(data.storms, describeStormRow, announcer, true, onActivate);

  const icon = chooseIcon(data.storms[0] ? intensityLabel(data.storms[0]) : null, true);
  const capturedText = data.capturedAt
    ? `Captured ${formatLocalTime(data.capturedAt, data.place.timeZone)}`
    : "Waiting for first radar scan…";

  const reducedMotion = useReducedMotion();
  const highContrast = useHighContrast();

  return (
    <SceneSection>
      <RadarMapCanvas
        center={data.place.coord}
        storms={data.storms}
        rainviewer={rainviewer}
        alerts={alerts}
        // High contrast always gets the dark map, and with it Weatherscan's
        // ramp and key: the v2's fourth step is near-black, and would vanish
        // on a dark map. The v2's header key (PrecipLegend) steps aside.
        baseMap={highContrast ? "dark" : baseMap}
        ramp={highContrast ? "weatherscan" : ramp}
        animate={!reducedMotion}
        describe
        timeZone={data.place.timeZone}
        className="ws-radar-map-scene"
      />

      <div style={{ display: "flex", alignItems: "center", gap: 24, marginBottom: 16 }}>
        <WeatherIcon name={icon} size={96} />
        <div>
          <p style={{ margin: 0, fontSize: "1.5rem", color: "var(--ws-text)" }}>{data.summary}</p>
          <p style={{ margin: "6px 0 0", fontSize: "0.8125rem", color: "var(--ws-text-dim)" }}>
            {capturedText}
            {data.error ? ` · last error: ${data.error}` : ""}
          </p>
        </div>
      </div>

      {data.storms.length === 0 ? (
        <p style={{ color: "var(--ws-text-dim)", fontSize: "1.125rem", marginTop: 24 }}>
          No precipitation within 150 miles. All clear.
        </p>
      ) : (
        <>
          <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
            Up and down arrows to walk through detected storms. Enter for details.
          </p>
          {/* The caption names the table; an aria-label would hide it. The
              arrow-key hint is the visible line above. */}
          <table className="ws-readout-table">
            <caption className="sr-only">Detected storms near {shortName(data.place)}, closest first</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Intensity</th>
                <th scope="col">Distance</th>
                <th scope="col">Bearing</th>
                <th scope="col">Movement</th>
                <th scope="col">ETA</th>
              </tr>
            </thead>
            <tbody>
              {data.storms.map((s, i) => (
                <tr
                  key={s.id}
                  className="ws-readout-row"
                  data-focused={i === index}
                  aria-current={i === index ? "true" : undefined}
                >
                  <th scope="row" className="ws-readout-label">{i + 1}</th>
                  <td className="ws-readout-value">{intensityLabel(s)}</td>
                  <td className="ws-readout-value"><SaidValue value={said.miles(Math.round(s.distanceFromHomeMi))} /></td>
                  <td className="ws-readout-value"><SaidValue value={said.compass(s.bearingFromHomeDeg)} /></td>
                  <td className="ws-readout-value"><SaidValue value={said.motion(s.movementMph, s.movementDeg)} /></td>
                  <td className="ws-readout-value"><SaidValue value={etaText(s)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </SceneSection>
  );
}

function describeStormDetail(storm: TrackedStorm, i: number): string {
  const intensity = intensityLabel(storm);
  const distance = `${Math.round(storm.distanceFromHomeMi)} miles`;
  const direction = bearingLong(storm.bearingFromHomeDeg);
  const parts: string[] = [
    `Storm ${i + 1} details.`,
    `${intensity} at ${distance} to the ${direction}.`,
  ];
  if (storm.peakMmPerHour > 0 && hasMeaningfulRate(storm.precipType)) {
    parts.push(`Peak rate ${storm.peakMmPerHour.toFixed(1)} millimeters per hour.`);
  }
  if (storm.radiusMi > 0) {
    parts.push(`Radius approximately ${storm.radiusMi.toFixed(1)} miles.`);
  }
  parts.push(`Movement, ${said.motion(storm.movementMph, storm.movementDeg).speech}.`);
  parts.push(storm.etaMinutes != null
    ? `Estimated ${etaText(storm).speech} to reach your location.`
    : `Time to reach you, ${etaText(storm).speech}.`);
  return parts.join(" ");
}

function describeStormRow(storm: TrackedStorm, i: number): string {
  const intensity = intensityLabel(storm);
  const distance = `${Math.round(storm.distanceFromHomeMi)} miles`;
  const direction = bearingLong(storm.bearingFromHomeDeg);
  // The table's two columns, Movement then ETA, in the table's own words.
  const moving = storm.movementMph != null && storm.movementMph > 0;
  const movement = storm.movementMph == null
    ? ", movement not yet known"
    : `, ${moving ? "moving " : ""}${said.motion(storm.movementMph, storm.movementDeg).speech}`;
  const eta = storm.etaMinutes != null
    ? `, estimated ${etaText(storm).speech} to reach you`
    : moving ? `, ${etaText(storm).speech}` : "";
  // No "Storm N" prefix — useArrowList appends "N of M" to every readout,
  // so leading with the ordinal said the position twice.
  void i;
  return `${intensity}, ${distance} ${direction}${movement}${eta}.`;
}

function intensityLabel(storm: TrackedStorm): string {
  return precipLabel(storm.band, storm.precipType);
}

function bearingLong(deg: number): string {
  return said.compass(deg).speech;
}

/** No ETA is a storm the tracker hasn't seen move yet, one standing
 *  still, or one moving but not toward home. */
function etaText(storm: TrackedStorm): Said {
  if (storm.etaMinutes != null) return said.minutes(storm.etaMinutes);
  if (storm.movementMph == null) return said.minutes(null, "not yet known");
  if (storm.movementMph === 0) return { text: "—", speech: "none, stationary" };
  return { text: "—", speech: "not heading toward you" };
}
