import { moonNowSpeech, phaseSpeech, type AlmanacData } from "../../core/scenes/scenes/AlmanacScene";
import type { PrimaryPhase } from "../../core/weather/SunCalc";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { moonIconSrc } from "../weatherscan/moonIcons";
import { SceneSection, SpokenItem } from "./sceneSemantics";

interface Cell {
  panel: "sun" | "moon";
  label: string;
  value: string;
  detail?: string;
  phase?: PrimaryPhase;
  speech: string;
}

/**
 * The Almanac: today's sun and moon on the top row, and the next four
 * primary phases of the moon below, each with its date and, where the unit
 * drew one, its picture. That second row is the WS4000's "Moon Data" (see
 * docs/reference/ws4000/4000-v1-Almanac.jpg). Arrow-grid nav walks a row
 * with left/right and moves between the rows with up/down.
 */
export function AlmanacView({ data }: { data: AlmanacData }) {
  const announcer = useAnnouncer();

  const cells: Cell[] = [
    { panel: "sun", label: "Sunrise", value: data.sunrise, speech: `Sunrise at ${data.sunrise}` },
    { panel: "sun", label: "Sunset", value: data.sunset, speech: `Sunset at ${data.sunset}` },
    { panel: "sun", label: "Day Length", value: `${data.dayLengthHrs}h ${data.dayLengthMin}m`, speech: `Day length ${data.dayLengthHrs} hours ${data.dayLengthMin} minutes` },
    {
      panel: "moon", label: "Moon Now", value: data.moonPhase, detail: `${data.moonIllumination}% lit`,
      speech: moonNowSpeech(data),
    },
    ...data.phases.map((p): Cell => ({
      panel: "moon", label: p.name, value: p.date, phase: p.phase,
      speech: phaseSpeech(p),
    })),
  ];

  const { index } = useArrowGrid(cells, 4, (c) => c.speech, announcer);

  return (
    <SceneSection className="ws-almanac">
      <p className="ws-extended-hint">
        Left and right walk a row. Up and down move between today's sun and moon and the next four phases of the moon.
      </p>
      <div className="ws-almanac-grid" role="list">
        {cells.map((c, i) => {
          const icon = c.phase ? moonIconSrc(c.phase) : null;
          return (
            <SpokenItem
              key={`${c.panel}-${c.label}-${i}`}
              className={`ws-almanac-cell ws-almanac-${c.panel}${c.phase ? " ws-almanac-phase" : ""}`}
              focused={i === index}
              speech={`${c.speech}.`}
            >
              <div className="ws-almanac-label">{c.label}</div>
              {icon && <img className="ws-almanac-moon-icon" src={icon} alt="" />}
              <div className="ws-almanac-value">{c.value}</div>
              {c.detail && <div className="ws-almanac-detail">{c.detail}</div>}
            </SpokenItem>
          );
        })}
      </div>
    </SceneSection>
  );
}
