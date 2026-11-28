import type { AirportDelaysData } from "../../core/scenes/scenes/AirportDelaysScene";
import type { AirportDelay } from "../../core/weather/FaaClient";
import { SceneUnavailable } from "./SceneUnavailable";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { SaidValue, SceneSection } from "./sceneSemantics";
import * as said from "../../core/said";
import type { Said } from "../../core/said";

export function AirportDelaysView({ data }: { data: AirportDelaysData }) {
  // Every hook runs on every render — including the unavailable/empty ones.
  // A live refresh can flip availability on the same mounted instance, and
  // hooks behind an early return make React throw when that happens.
  const announcer = useAnnouncer();
  // The same words the row shows, as one sentence per part.
  const describe = (d: AirportDelay) =>
    [d.name, kindLabel(d.kind), d.kind === "closure" ? formatDelayDetail(d).speech : `Average delay ${formatDelayDetail(d).speech}`,
      d.reason ? `Reason, ${d.reason}` : "Reason not reported"].join(". ") + ".";
  const usable = data.available && data.delays.length > 0;
  const { index } = useArrowList(data.delays, describe, announcer, usable);

  if (!data.available) {
    return <SceneUnavailable title="Airport Delays" reason={data.reason} />;
  }
  if (data.delays.length === 0) {
    return <SceneUnavailable title="Airport Delays" reason="No delays reported nationwide." />;
  }

  return (
    <SceneSection>
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        Up and down arrows to walk through delayed airports.
      </p>
      <ul className="ws-list">
        {data.delays.map((d, i) => (
          <li
            key={`${d.iata}-${d.kind}`}
            className="ws-list-row"
            data-focused={i === index}
            aria-current={i === index ? "true" : undefined}
          >
            <span className="ws-list-row-name">
              {d.iata}<span aria-hidden="true"> —</span><span className="sr-only">,</span> {d.name}
            </span>
            <span className="ws-list-row-detail">
              {kindLabel(d.kind)}<span aria-hidden="true"> ·</span><span className="sr-only">,</span>{" "}
              <SaidValue value={formatDelayDetail(d)} />
              {d.reason ? <><span aria-hidden="true"> ·</span><span className="sr-only">,</span> {d.reason}</> : ""}
            </span>
          </li>
        ))}
      </ul>
    </SceneSection>
  );
}

function formatDelayDetail(d: AirportDelay): Said {
  const words = (text: string): Said => ({ text, speech: text });
  if (d.kind === "closure") {
    if (d.closureReopen) return words(`reopens ${d.closureReopen}`);
    if (d.closureStart) return words(`since ${d.closureStart}`);
    return words("closed");
  }
  return said.minutes(d.avgDelayMinutes, "not reported");
}

function kindLabel(k: AirportDelay["kind"]): string {
  switch (k) {
    case "ground-delay": return "Ground Delay";
    case "ground-stop":  return "Ground Stop";
    case "arrival":      return "Arrival Delay";
    case "departure":    return "Departure Delay";
    case "closure":      return "Airport Closed";
    default:             return "Delay";
  }
}
