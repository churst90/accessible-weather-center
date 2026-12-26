import type { HourlyForecastPoint, Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import { formatLocalTime } from "../../time";
import * as said from "../../said";
import { shortName } from "../../places/placeName";

/** Columns the view has room for. The scene keeps only these, so it never
 *  narrates an hour the arrows can't reach. */
export const HOURS_SHOWN = 8;

export interface HourlyForecastData {
  place: Place;
  hours: HourlyForecastPoint[];
  /** What a glance at the columns gives: the high and low and when, and the
   *  wettest hour. */
  summary: string;
}

export class HourlyForecastScene implements Scene<HourlyForecastData> {
  readonly id = "hourly";
  readonly title = "Hourly Forecast";
  readonly defaultHoldMs = 14_000;

  async prepare(ctx: SceneContext): Promise<RenderedScene<HourlyForecastData>> {
    const all = await ctx.weather.getHourly(ctx.place);
    const hours = all.slice(0, HOURS_SHOWN);
    const data: HourlyForecastData = { place: ctx.place, hours, summary: summarize(hours, ctx.place.timeZone) };
    return {
      id: this.id,
      title: this.title,
      data,
      speech: speak(data),
      holdMs: this.defaultHoldMs,
    };
  }
}

/**
 * "Next 8 hours: high of 78 degrees at 3 PM, low of 61 degrees at 10 PM.
 * Chance of precipitation is highest at 6 PM, 40 percent." The first of
 * equal hours wins, as the eye finds it.
 */
export function summarize(hours: HourlyForecastPoint[], timeZone?: string): string {
  if (hours.length === 0) return "";
  const at = (h: HourlyForecastPoint) => formatLocalTime(h.time, timeZone, { hour: "numeric" });
  const pick = (better: (a: HourlyForecastPoint, b: HourlyForecastPoint) => boolean) =>
    hours.reduce((best, h) => (better(h, best) ? h : best));
  const hi = pick((a, b) => a.temperatureF > b.temperatureF);
  const lo = pick((a, b) => a.temperatureF < b.temperatureF);
  const wet = pick((a, b) => a.precipProbabilityPct > b.precipProbabilityPct);
  const span = hours.length === 1 ? "Next hour" : `Next ${hours.length} hours`;
  const deg = (h: HourlyForecastPoint) => said.degrees(h.temperatureF).speech;
  const temps = hi.temperatureF === lo.temperatureF
    ? `${deg(hi)} throughout.`
    : `high of ${deg(hi)} at ${at(hi)}, low of ${deg(lo)} at ${at(lo)}.`;
  // A 0% hour is a forecast of no chance, not a promise of no rain.
  const precip = wet.precipProbabilityPct > 0
    ? `Chance of precipitation is highest at ${at(wet)}, ${said.percent(wet.precipProbabilityPct).speech}.`
    : "No chance of precipitation in these hours.";
  return `${span}: ${temps} ${precip}`;
}

function speak(data: HourlyForecastData): string {
  if (data.hours.length === 0) return `Hourly forecast for ${shortName(data.place)} is not available.`;
  const parts: string[] = [`Hourly forecast for ${shortName(data.place)}.`, data.summary];
  // Every third hour, all of them columns the arrows reach.
  const samples = data.hours.filter((_, i) => i % 3 === 0);
  for (const h of samples) {
    const time = formatLocalTime(h.time, data.place.timeZone, { hour: "numeric" });
    const precip = h.precipProbabilityPct > 0 ? `, ${h.precipProbabilityPct} percent chance of precipitation` : "";
    parts.push(`At ${time}, ${h.temperatureF} degrees, ${h.shortForecast}${precip}.`);
  }
  return parts.join(" ");
}
