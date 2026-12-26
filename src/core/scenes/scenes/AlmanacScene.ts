import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import { getSunTimes, getMoonInfo, nextMoonPhases, type PrimaryPhase } from "../../weather/SunCalc";
import { formatLocalDateTime, formatLocalTime } from "../../time";
import { fullName } from "../../places/placeName";

/** One of the next four primary phases, dated in the place's zone. */
export interface UpcomingPhase {
  phase: PrimaryPhase;
  /** "First Quarter" */
  name: string;
  /** "Dec 17", as the WS4000 printed it */
  date: string;
  /** "December 17" */
  longDate: string;
  /** "Thursday" */
  weekday: string;
}

export const PHASE_NAMES: Record<PrimaryPhase, string> = {
  new: "New Moon",
  first: "First Quarter",
  full: "Full Moon",
  last: "Last Quarter",
};

export interface AlmanacData {
  place: Place;
  sunrise: string;
  sunset: string;
  dayLengthHrs: number;
  dayLengthMin: number;
  moonPhase: string;
  moonIllumination: number;
  /** The next four primary phases, soonest first. */
  phases: UpcomingPhase[];
}

export class AlmanacScene implements Scene<AlmanacData> {
  readonly id = "almanac";
  readonly title = "Almanac";
  readonly defaultHoldMs = 12_000;

  async prepare(ctx: SceneContext): Promise<RenderedScene<AlmanacData>> {
    const now = new Date();
    const sun = getSunTimes(ctx.place.coord, now);
    const moon = getMoonInfo(now);

    const totalMin = Math.max(0, Math.round(sun.dayLengthMin));
    const data: AlmanacData = {
      place: ctx.place,
      sunrise: formatLocalTime(sun.sunrise, ctx.place.timeZone),
      sunset: formatLocalTime(sun.sunset, ctx.place.timeZone),
      dayLengthHrs: Math.floor(totalMin / 60),
      dayLengthMin: totalMin % 60,
      moonPhase: moon.phaseName,
      moonIllumination: moon.illuminationPct,
      phases: upcomingPhases(now, ctx.place.timeZone),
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

/** The moon now and each coming phase, as the scene and its cells both say them. */
export function moonNowSpeech(data: Pick<AlmanacData, "moonPhase" | "moonIllumination">): string {
  return `Moon now: ${data.moonPhase}, ${data.moonIllumination} percent illuminated`;
}
export function phaseSpeech(p: UpcomingPhase): string {
  return `${p.name}, ${p.weekday}, ${p.longDate}`;
}

function speak(data: AlmanacData): string {
  const { place } = data;
  const parts: string[] = [
    `Almanac for ${fullName(place)}.`,
    `Sunrise at ${data.sunrise}.`,
    `Sunset at ${data.sunset}.`,
    `Day length ${data.dayLengthHrs} hours ${data.dayLengthMin} minutes.`,
    `${moonNowSpeech(data)}.`
  ];
  if (data.phases.length > 0) {
    parts.push(`Coming up: ${data.phases.map(phaseSpeech).join("; ")}.`);
  }
  return parts.join(" ");
}

export function upcomingPhases(now: Date, timeZone: string | null | undefined): UpcomingPhase[] {
  return nextMoonPhases(now, 4).map(({ phase, date }) => ({
    phase,
    name: PHASE_NAMES[phase],
    date: formatLocalDateTime(date, timeZone, { month: "short", day: "numeric" }),
    longDate: formatLocalDateTime(date, timeZone, { month: "long", day: "numeric" }),
    weekday: formatLocalDateTime(date, timeZone, { weekday: "long" }),
  }));
}
