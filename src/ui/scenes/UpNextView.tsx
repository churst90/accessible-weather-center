import type { UpNextData } from "../../core/scenes/scenes/UpNextScene";
import { useArrowList } from "../../a11y/useArrowList";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { SceneSection, SpokenItem } from "./sceneSemantics";

/** The next few scenes in the rotation, soonest first. */
export function UpNextView({ data }: { data: UpNextData }) {
  const announcer = useAnnouncer();
  const { index } = useArrowList(data.titles, (t, i) => `${i === 0 ? "Next" : "Then"}: ${t}.`, announcer);

  if (data.titles.length === 0) {
    return <SceneSection><p>Nothing else is in the rotation.</p></SceneSection>;
  }

  return (
    <SceneSection className="ws-upnext">
      <p className="ws-extended-hint">Up and down arrows walk through what's coming up.</p>
      <div className="ws-list" role="list">
        {data.titles.map((t, i) => (
          <SpokenItem
            key={`${i}-${t}`}
            className="ws-list-row ws-upnext-row"
            focused={i === index}
            speech={`${i === 0 ? "Next" : "Then"}: ${t}.`}
          >
            <span className="ws-upnext-title">{t}</span>
          </SpokenItem>
        ))}
      </div>
    </SceneSection>
  );
}
