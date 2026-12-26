import type { AlertsData } from "../../core/scenes/scenes/AlertsScene";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { formatLocalTime } from "../../core/time";
import { SceneSection } from "./sceneSemantics";
import { useEffect, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";
import { alertIconSrc } from "../weatherscan/alertIcons";
import { alertMotionText, motionPlace, withMotion } from "../../core/alerts/warningMotion";
import { shortName } from "../../core/places/placeName";

/** The unit's icon for the alert, or nothing. Decorative: the event name
 *  beside it is the text. A file that fails to load is dropped, not shown
 *  as a broken image. */
function AlertIcon({ event }: { event: string }) {
  const reduced = useReducedMotion();
  const src = alertIconSrc(event, reduced);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return null;
  return (
    <img
      className="ws-alert-icon"
      src={src}
      alt=""
      aria-hidden="true"
      width={42}
      height={37}
      onError={() => setFailed(true)}
    />
  );
}

export function AlertsView({ data }: { data: AlertsData }) {
  const announcer = useAnnouncer();
  // Expiry in the ALERT AREA's zone — a warning ending at 8 PM there must
  // not read as 8 PM wherever the viewer is.
  const tz = data.place.timeZone;
  const { index } = useArrowList(
    data.alerts,
    (a) => {
      const expiresAt = formatLocalTime(a.expires, tz);
      const instr = a.instruction ? ` Instructions: ${a.instruction}.` : "";
      const motion = alertMotionText(a, motionPlace(data.place), new Date());
      return `${a.event}. Severity ${a.severity}, urgency ${a.urgency}, expires ${expiresAt}. ${withMotion(`${a.headline.replace(/\.$/, "")}.`, motion)}${instr}`;
    },
    announcer
  );

  if (data.alerts.length === 0) {
    return (
      <SceneSection>
        <p>No active alerts for {shortName(data.place)}.</p>
      </SceneSection>
    );
  }
  return (
    <SceneSection>
      <div className="ws-noaa-attribution">
        <img
          src="/assets/shared/logos/noaa/NOAA-Logo-Transparent.png"
          alt=""
          aria-hidden="true"
          className="ws-noaa-logo"
        />
        <span>Alerts from the National Weather Service / NOAA</span>
      </div>
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        Up and down arrows to walk through alerts.
      </p>
      <ul className="ws-list">
        {data.alerts.map((a, i) => (
          <li
            className="ws-list-row"
            key={a.id}
            data-focused={i === index}
            aria-current={i === index ? "true" : undefined}
          >
            <span className="ws-list-row-name"><AlertIcon event={a.event} />{a.event}</span>
            <span className="ws-list-row-detail">
              {a.severity} · {a.urgency} · expires {formatLocalTime(a.expires, tz)}
            </span>
          </li>
        ))}
      </ul>
    </SceneSection>
  );
}
