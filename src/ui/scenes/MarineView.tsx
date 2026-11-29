import type { MarineData } from "../../core/scenes/scenes/MarineScene";
import type { MarineItem } from "../../core/marine/marine";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { SceneSection } from "./sceneSemantics";
import { SceneUnavailable } from "./SceneUnavailable";

/**
 * The coastal waters forecast, one stop at a time like the Local Forecast:
 * what's in effect, each forecast period, then the tides. Up/down walks.
 */
export function MarineView({ data }: { data: MarineData }) {
  // Every hook on every render: a refresh can empty the same mounted view.
  const announcer = useAnnouncer();
  const { index } = useArrowList(data.items, (i: MarineItem) => `${i.label}: ${i.text}`, announcer, data.items.length > 0);

  if (data.items.length === 0) {
    return <SceneUnavailable title="Marine Forecast" reason={data.reason} />;
  }
  const at = Math.max(0, index);
  const active = data.items[at];

  return (
    <SceneSection className="ws-narrative">
      {data.zoneName && (
        <p className="ws-narrative-zone"><span className="sr-only">Marine forecast for </span>{data.zoneName}</p>
      )}
      <div className="ws-narrative-period">{active.label}</div>
      <p className="ws-narrative-text">{active.text}</p>
      <p className="ws-narrative-pager" aria-hidden="true">
        {at + 1} of {data.items.length} · ↑ ↓ to walk
      </p>
    </SceneSection>
  );
}
