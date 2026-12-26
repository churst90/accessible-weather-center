import type { Place, WeatherAlert } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import { alertLevel, LEVEL_WORD } from "../../alerts/alertLevel";
import { untilPhrase } from "../../alerts/alertToast";
import { alertMotionText, motionPlace } from "../../alerts/warningMotion";
import { shortName } from "../../places/placeName";

export interface AlertsData {
  place: Place;
  alerts: WeatherAlert[];
}

/**
 * With no active alerts the scene is marked empty, and the rotation passes
 * over it. Page Down still reaches it and says so.
 */
export class AlertsScene implements Scene<AlertsData> {
  readonly id = "alerts";
  readonly title = "Active Alerts";
  readonly defaultHoldMs = 18_000;

  async prepare(ctx: SceneContext): Promise<RenderedScene<AlertsData>> {
    const alerts = await ctx.weather.getActiveAlerts(ctx.place);
    const data: AlertsData = { place: ctx.place, alerts };
    return {
      id: this.id,
      title: this.title,
      data,
      speech: speak(data),
      holdMs: this.defaultHoldMs,
      empty: alerts.length === 0,
    };
  }

  /** From the alert cache, so Up Next can leave Alerts out when there are none. */
  async isEmpty(ctx: SceneContext): Promise<boolean> {
    return (await ctx.weather.getActiveAlerts(ctx.place)).length === 0;
  }
}

function speak(data: AlertsData, now: Date = new Date()): string {
  if (data.alerts.length === 0) return `No active alerts for ${shortName(data.place)}.`;
  const parts: string[] = [`${data.alerts.length} active alert${data.alerts.length === 1 ? "" : "s"} for ${shortName(data.place)}.`];
  for (const a of data.alerts) {
    // What to do first, then what it is and when it ends. NWS's own ratings
    // go last: they are often Unknown, and they are not what the level
    // means (alertLevel.ts).
    // Where the storm is goes with the headline, before the ratings.
    const motion = alertMotionText(a, motionPlace(data.place), now);
    parts.push(
      `${LEVEL_WORD[alertLevel(a)]}: ${a.event}, ${untilPhrase(a, data.place.timeZone, now)}. ${a.headline.replace(/\.$/, "")}. ` +
        (motion ? `${motion} ` : "") +
        `NWS rates it severity ${a.severity}, urgency ${a.urgency}, certainty ${a.certainty}.`
    );
  }
  return parts.join(" ");
}
