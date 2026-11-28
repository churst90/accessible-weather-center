import { SceneSection } from "./sceneSemantics";

/**
 * Shared placeholder for scenes that don't have data to render — either
 * because there's no data source (Traffic) or the source is temporarily
 * unreachable (Airport Delays during an FAA outage, Overnight before
 * sunset, Weekend mid-week, etc.). Use this instead of hand-rolling a
 * dim <p> in each view so the unavailable state stays visually consistent
 * across themes.
 */
export function SceneUnavailable({
  title,
  reason,
}: {
  /** Scene title, e.g. "Airport Delays". */
  title: string;
  /** Optional custom sub-line shown under the headline. */
  reason?: string;
}) {
  const sub = reason ?? "This scene is not available right now.";
  return (
    <SceneSection className="ws-unavailable">
      {/* The frame's h2 already says the title, and names this region. */}
      <p className="ws-unavailable-title" aria-hidden="true">{title}</p>
      <p className="ws-unavailable-reason">{sub}</p>
    </SceneSection>
  );
}
