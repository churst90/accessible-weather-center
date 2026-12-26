import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import { formatLocalTime } from "../../time";
import * as said from "../../said";
import { fullName, shortName } from "../../places/placeName";

export interface TemperatureTrendData {
  place: Place;
  hours: Array<{ time: Date; tempF: number }>;
  currentF: number | null;
  highF: number;
  lowF: number;
  trend: "rising" | "falling" | "steady";
  summary: string;
}

export class TemperatureTrendScene implements Scene<TemperatureTrendData> {
  readonly id = "temptrend";
  readonly title = "Temperature Trend";
  readonly defaultHoldMs = 12_000;

  async prepare(ctx: SceneContext): Promise<RenderedScene<TemperatureTrendData>> {
    const [hourly, observation] = await Promise.all([
      ctx.weather.getHourly(ctx.place),
      ctx.weather.getObservation(ctx.place)
    ]);

    const hours = hourly.slice(0, 12).map((h) => ({ time: h.time, tempF: h.temperatureF }));
    const currentF = observation?.temperatureF ?? null;

    const temps = hours.map((h) => h.tempF);
    const highF = temps.length > 0 ? Math.max(...temps) : 0;
    const lowF = temps.length > 0 ? Math.min(...temps) : 0;

    let trend: "rising" | "falling" | "steady" = "steady";
    if (temps.length >= 2) {
      const diff = temps[temps.length - 1] - temps[0];
      if (diff > 3) trend = "rising";
      else if (diff < -3) trend = "falling";
    }

    // When the high comes is the thing a glance at the bars gives first.
    // The first of equal hours wins, as the eye finds it.
    const at = (t: number) => formatLocalTime(hours[temps.indexOf(t)].time, ctx.place.timeZone, { hour: "numeric" });
    const currentStr = currentF != null ? `Currently ${said.degrees(currentF).speech}` : "Current temperature unavailable";
    // "with", not "reaching": on a falling day the high is often now.
    const summary = hours.length > 0
      ? `Temperature ${trend} over the next ${hours.length} hours. ${currentStr}, with a high of ${said.degrees(highF).speech} at ${at(highF)} and a low of ${said.degrees(lowF).speech} at ${at(lowF)}.`
      : `Temperature trend for ${shortName(ctx.place)} is not available.`;

    const data: TemperatureTrendData = {
      place: ctx.place,
      hours,
      currentF,
      highF,
      lowF,
      trend,
      summary
    };
    return {
      id: this.id,
      title: this.title,
      data,
      speech: speak(data),
      holdMs: this.defaultHoldMs,
    };
  }
}

function speak(data: TemperatureTrendData): string {
  const { place, summary } = data;
  return `Temperature trend for ${fullName(place)}. ${summary}`;
}
