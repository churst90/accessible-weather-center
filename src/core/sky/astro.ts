import {
  Body, Equator, Horizon, Illumination, MoonPhase, NextLocalSolarEclipse, NextLunarEclipse, NextMoonQuarter,
  Observer, SearchAltitude, SearchLocalSolarEclipse, SearchLunarEclipse, SearchMoonQuarter, SearchRiseSet, Seasons,
  type AstroTime
} from "astronomy-engine";
import type { LatLon } from "../types";
import { formatLocalDateTime, formatLocalTime } from "../time";
import * as said from "../said";

/**
 * Tonight's sky, worked out here from the place and the clock: no feed.
 * astronomy-engine (MIT) gives the sun, moon and planets to well under a
 * minute of arc, which is far finer than anything said here needs.
 *
 * "Tonight" is the night ahead from the afternoon on, and the night under
 * way after dark, so at 3 AM it's still the night that began at sunset.
 * Times are the place's, as every weather time is (core/time.ts).
 */

const DAY_MS = 24 * 60 * 60_000;
const at = (t: AstroTime | null | undefined): Date | null => (t ? t.date : null);

export function observer(c: LatLon): Observer {
  return new Observer(c.lat, c.lon, 0);
}

/** Degrees above the horizon, and the compass bearing, of a body. */
export function altAz(body: Body, obs: Observer, t: Date): { alt: number; az: number } {
  const eq = Equator(body, t, obs, true, true);
  const h = Horizon(t, obs, eq.ra, eq.dec, "normal");
  return { alt: h.altitude, az: h.azimuth };
}

export interface Night {
  /** Null where the sun doesn't set (or rise) in the day either side. */
  sunset: Date | null;
  sunrise: Date | null;
  /** Full darkness, the sun 18 degrees down: null on a summer night far
   *  enough north that twilight lasts until dawn. */
  dark: Date | null;
  dawn: Date | null;
  /** The sun 6 degrees down: dark enough for the planets and the station. */
  dusk6: Date | null;
  dawn6: Date | null;
  /** The span looked at for the planets and the clouds. */
  start: Date;
  end: Date;
}

/** The night ahead, or the one under way. */
export function nightOf(c: LatLon, now: Date): Night {
  const obs = observer(c);
  const sunDown = altAz(Body.Sun, obs, now).alt < -0.833;
  const sunset = sunDown ? at(SearchRiseSet(Body.Sun, obs, -1, now, -1)) : at(SearchRiseSet(Body.Sun, obs, -1, now, 1));
  const sunrise = at(SearchRiseSet(Body.Sun, obs, +1, sunset ?? now, 1));
  const from = sunset ?? now;
  const until = sunrise ?? new Date(from.getTime() + 12 * 60 * 60_000);
  const within = (d: Date | null) => (d && d.getTime() > from.getTime() && d.getTime() < until.getTime() ? d : null);
  const dark = within(at(SearchAltitude(Body.Sun, obs, -1, from, 1, -18)));
  const dawn = dark ? within(at(SearchAltitude(Body.Sun, obs, +1, dark, 1, -18))) : null;
  const dusk6 = within(at(SearchAltitude(Body.Sun, obs, -1, from, 1, -6)));
  const dawn6 = dusk6 ? within(at(SearchAltitude(Body.Sun, obs, +1, dusk6, 1, -6))) : null;
  return {
    sunset, sunrise, dark, dawn, dusk6, dawn6,
    start: dusk6 ?? from,
    end: dawn6 ?? until
  };
}

const time = (d: Date, tz: string | null | undefined) => formatLocalTime(d, tz);

/** "Sunset at 4:52 PM. Fully dark from 6:22 PM until 5:39 AM. Sunrise at 6:51 AM." */
export function nightText(n: Night, tz: string | null | undefined): string {
  if (!n.sunset && !n.sunrise) return "The sun doesn't set or rise in the day ahead.";
  const out: string[] = [];
  out.push(n.sunset ? `Sunset at ${time(n.sunset, tz)}.` : "The sun doesn't set in the day ahead.");
  if (n.dark && n.dawn) out.push(`Fully dark from ${time(n.dark, tz)} until ${time(n.dawn, tz)}.`);
  else out.push("It doesn't get fully dark: twilight lasts until dawn.");
  out.push(n.sunrise ? `Sunrise at ${time(n.sunrise, tz)}.` : "The sun doesn't rise in the day ahead.");
  return out.join(" ");
}

// ─── The moon ───

/** The phase's name, from the moon's angle past the sun: within a day of
 *  new, a quarter or full, that; between, crescent or gibbous. */
export function phaseName(angle: number): string {
  const a = ((angle % 360) + 360) % 360;
  const near = (x: number) => Math.min(Math.abs(a - x), 360 - Math.abs(a - x)) <= 12;
  if (near(0)) return "new";
  if (near(90)) return "first quarter";
  if (near(180)) return "full";
  if (near(270)) return "last quarter";
  if (a < 90) return "a waxing crescent";
  if (a < 180) return "a waxing gibbous";
  if (a < 270) return "a waning gibbous";
  return "a waning crescent";
}

/** "The moon is a waxing gibbous, 72 percent lit. It rises at 2:14 PM and
 *  sets at 3:40 AM." With the moon's rise and set as they fall in the night. */
export function moonText(c: LatLon, n: Night, tz: string | null | undefined): string {
  const obs = observer(c);
  const mid = new Date((n.start.getTime() + n.end.getTime()) / 2);
  const name = phaseName(MoonPhase(mid));
  const lit = Math.round(Illumination(Body.Moon, mid).phase_fraction * 100);
  if (name === "new") return "The moon is new, so it's dark all night.";
  const head = `The moon is ${name.endsWith("quarter") ? `at ${name}` : name}, ${lit} percent lit.`;
  const span = (n.end.getTime() - n.start.getTime()) / DAY_MS;
  const upAtStart = altAz(Body.Moon, obs, n.start).alt > 0;
  const rise = at(SearchRiseSet(Body.Moon, obs, +1, n.start, span));
  const set = at(SearchRiseSet(Body.Moon, obs, -1, n.start, span));
  let when: string;
  if (upAtStart) {
    when = set ? `It's up as it gets dark and sets at ${time(set, tz)}.` : "It's up all night.";
    if (set && rise && rise > set) when = `It sets at ${time(set, tz)} and rises again at ${time(rise, tz)}.`;
  } else if (rise) {
    const later = set && set > rise ? set : null;
    when = later ? `It rises at ${time(rise, tz)} and sets at ${time(later, tz)}.` : `It rises at ${time(rise, tz)}${rise.getTime() > n.end.getTime() - 3 * 60 * 60_000 ? ", near dawn" : ""}.`;
  } else {
    when = "It isn't up while it's dark.";
  }
  return `${head} ${when}`;
}

// ─── The planets ───

interface PlanetSpec {
  body: Body;
  name: string;
  /** Low planets near the sun are seen lower down, in twilight. */
  minAlt: number;
}

const PLANETS: readonly PlanetSpec[] = [
  { body: Body.Mercury, name: "Mercury", minAlt: 5 },
  { body: Body.Venus, name: "Venus", minAlt: 5 },
  { body: Body.Mars, name: "Mars", minAlt: 10 },
  { body: Body.Jupiter, name: "Jupiter", minAlt: 10 },
  { body: Body.Saturn, name: "Saturn", minAlt: 10 }
];

/** How bright, in words, from the magnitude: Venus is "the brightest". */
export function brightnessWord(mag: number): string {
  if (mag <= -3) return "the brightest planet";
  if (mag <= -1.5) return "very bright";
  if (mag <= 0.5) return "bright";
  if (mag <= 2) return "easy to see";
  return "faint";
}

/** "low", "partway up", "high", "nearly overhead". */
export function heightWord(alt: number): string {
  if (alt < 15) return "low";
  if (alt < 35) return "partway up";
  if (alt < 65) return "high";
  return "nearly overhead";
}

/** The same, after "peaks": "peaks high up", "peaks nearly overhead". */
function peakWord(alt: number): string {
  const w = heightWord(alt);
  return w === "high" ? "high up" : w;
}

export interface PlanetTonight {
  name: string;
  visible: boolean;
  /** When it's first seen in the dark, for the order they're told in. */
  first: Date | null;
  text: string;
}

const STEP_MS = 10 * 60_000;

/** Each planet: up in the dark, when and where, or not. */
export function planetsTonight(c: LatLon, n: Night, tz: string | null | undefined): PlanetTonight[] {
  const obs = observer(c);
  const times: Date[] = [];
  for (let t = n.start.getTime(); t <= n.end.getTime(); t += STEP_MS) times.push(new Date(t));
  if (times[times.length - 1]?.getTime() !== n.end.getTime()) times.push(n.end);
  const span = (n.end.getTime() - n.start.getTime()) / DAY_MS;
  return PLANETS.map((p) => {
    const pos = times.map((t) => ({ t, ...altAz(p.body, obs, t) }));
    const seen = pos.filter((x) => x.alt >= p.minAlt);
    if (seen.length === 0) return { name: p.name, visible: false, first: null, text: "" };
    const top = seen.reduce((a, b) => (b.alt > a.alt ? b : a));
    const first = seen[0];
    const last = seen[seen.length - 1];
    const mag = Illumination(p.body, top.t).mag;
    const dir = (az: number) => said.compass(az).speech;
    // Each part a verb, so "Saturn, easy to see, is high in the southeast
    // as it gets dark, peaks high up in the south at 8:06 PM, and sets in
    // the west at 2:06 AM" reads as one sentence.
    const parts: string[] = [];
    const startUp = pos[0].alt > 0;
    if (startUp) {
      parts.push(`is ${heightWord(pos[0].alt)} in the ${dir(pos[0].az)} as it gets dark`);
    } else {
      const rise = at(SearchRiseSet(p.body, obs, +1, n.start, span)) ?? first.t;
      parts.push(`rises in the ${dir(altAz(p.body, obs, rise).az)} at ${time(rise, tz)}`);
    }
    // The highest point, unless it's where the planet starts or ends.
    if (top !== first && top !== last) parts.push(`peaks ${peakWord(top.alt)} in the ${dir(top.az)} at ${time(top.t, tz)}`);
    const endUp = pos[pos.length - 1].alt > 0;
    if (endUp) {
      parts.push(top === last ? `is ${heightWord(last.alt)} in the ${dir(last.az)} at dawn` : "is still up at dawn");
    } else {
      const set = at(SearchRiseSet(p.body, obs, -1, first.t, span)) ?? last.t;
      parts.push(`sets in the ${dir(altAz(p.body, obs, set).az)} at ${time(set, tz)}`);
    }
    const list = parts.length === 3 ? `${parts[0]}, ${parts[1]}, and ${parts[2]}` : parts.join(" and ");
    return { name: p.name, visible: true, first: first.t, text: `${p.name}, ${brightnessWord(mag)}, ${list}.` };
  });
}

/** One paragraph per planet in the dark, in the order they appear, then one
 *  naming the rest. */
export function planetParagraphs(c: LatLon, n: Night, tz: string | null | undefined): string[] {
  if (!n.dusk6) return ["The sky stays too bright for the planets tonight."];
  const all = planetsTonight(c, n, tz);
  const seen = all.filter((p) => p.visible).sort((a, b) => a.first!.getTime() - b.first!.getTime());
  const not = all.filter((p) => !p.visible).map((p) => p.name);
  const out = seen.map((p) => p.text);
  if (seen.length === 0) out.push("None of the bright planets is up while it's dark tonight.");
  else if (not.length > 0) {
    const names = not.length === 1 ? not[0] : `${not.slice(0, -1).join(", ")} and ${not[not.length - 1]}`;
    out.push(`${names} ${not.length === 1 ? "isn't" : "aren't"} up while it's dark tonight.`);
  }
  return out;
}

// ─── Coming up ───

export interface SkyEvent {
  time: Date;
  text: string;
}

/** "Thursday, December 3", with the year when it isn't this one. */
export function dayText(d: Date, now: Date, tz: string | null | undefined): string {
  const year = formatLocalDateTime(d, tz, { year: "numeric" }) !== formatLocalDateTime(now, tz, { year: "numeric" });
  return formatLocalDateTime(d, tz, { weekday: "long", month: "long", day: "numeric", ...(year ? { year: "numeric" } : {}) });
}

const QUARTER_NAMES = ["New moon", "First quarter moon", "Full moon", "Last quarter moon"];

/** The next two of new, first quarter, full and last quarter. */
export function moonPhaseEvents(now: Date, tz: string | null | undefined): SkyEvent[] {
  let q = SearchMoonQuarter(now);
  const out: SkyEvent[] = [];
  for (let i = 0; i < 2; i++) {
    out.push({ time: q.time.date, text: `${QUARTER_NAMES[q.quarter]}: ${dayText(q.time.date, now, tz)}, at ${time(q.time.date, tz)}.` });
    q = NextMoonQuarter(q);
  }
  return out;
}

interface Shower {
  name: string;
  /** The evening the peak night begins, as month (1-12) and day. */
  month: number;
  day: number;
  /** The rate under a perfectly dark sky with the radiant overhead. */
  zhr: number;
  /** Seen well only from the north, or the south. */
  hemisphere?: "north" | "south";
  /** When it's best: most are after midnight, when the radiant is high. */
  best?: string;
}

/** The year's major showers. Peaks drift by a day from year to year, so the
 *  night is told as "around". From the International Meteor Organization's
 *  calendar. */
export const SHOWERS: readonly Shower[] = [
  { name: "Quadrantids", month: 1, day: 3, zhr: 80, hemisphere: "north", best: "Best in the hours before dawn" },
  { name: "Lyrids", month: 4, day: 21, zhr: 18 },
  { name: "Eta Aquariids", month: 5, day: 5, zhr: 50, best: "Best in the hour or two before dawn, and better the farther south you are" },
  { name: "Perseids", month: 8, day: 12, zhr: 100, hemisphere: "north" },
  { name: "Orionids", month: 10, day: 21, zhr: 20 },
  { name: "Leonids", month: 11, day: 16, zhr: 15 },
  { name: "Geminids", month: 12, day: 13, zhr: 150, best: "Good from about 10 PM, and best around 2 AM" },
  { name: "Ursids", month: 12, day: 21, zhr: 10, hemisphere: "north" }
];

/** Local noon on a calendar day at a longitude, near enough to find the
 *  night that follows it. */
function noonAt(c: LatLon, y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, 12) - (c.lon / 15) * 60 * 60_000);
}

/** How much the moon will spoil a shower, on its night. */
export function moonOnShower(c: LatLon, n: Night): string {
  const obs = observer(c);
  // The early morning hours are when most showers are best.
  const t = new Date(n.end.getTime() - 2.5 * 60 * 60_000);
  const lit = Math.round(Illumination(Body.Moon, t).phase_fraction * 100);
  const up = altAz(Body.Moon, obs, t).alt > 0;
  if (!up || lit < 25) return "The moon won't get in the way.";
  if (lit < 60) return `A moon ${lit} percent lit will be up, washing out the fainter ones.`;
  return `A bright moon, ${lit} percent lit, will wash out all but the brightest.`;
}

/** Showers whose peak night is from last night to `days` ahead. */
export function showerEvents(c: LatLon, now: Date, tz: string | null | undefined, days = 30): SkyEvent[] {
  const out: SkyEvent[] = [];
  const y = new Date(now.getTime()).getUTCFullYear();
  for (const s of SHOWERS) {
    if (s.hemisphere === "north" && c.lat < -10) continue;
    if (s.hemisphere === "south" && c.lat > 10) continue;
    for (const year of [y, y + 1]) {
      const noon = noonAt(c, year, s.month, s.day);
      const ahead = noon.getTime() - now.getTime();
      if (ahead < -DAY_MS || ahead > days * DAY_MS) continue;
      const n = nightOf(c, noon);
      const next = new Date(noon.getTime() + DAY_MS);
      const night = `${formatLocalDateTime(noon, tz, { weekday: "long", month: "long", day: "numeric" })} into ${formatLocalDateTime(next, tz, { weekday: "long" })}`;
      out.push({
        time: noon,
        text: `The ${s.name} meteor shower peaks around the night of ${night}: up to about ${s.zhr} an hour from a dark place, far fewer from town. ` +
          `${s.best ?? "Best after midnight"}. ${moonOnShower(c, n)}`
      });
    }
  }
  return out;
}

/** Lunar and solar eclipses seen from the place within a year. */
export function eclipseEvents(c: LatLon, now: Date, tz: string | null | undefined, days = 365): SkyEvent[] {
  const obs = observer(c);
  const until = now.getTime() + days * DAY_MS;
  const out: SkyEvent[] = [];
  for (let e = SearchLunarEclipse(now); e.peak.date.getTime() < until; e = NextLunarEclipse(e.peak)) {
    const peak = e.peak.date;
    if (altAz(Body.Moon, obs, peak).alt <= 0) continue;
    const min = (m: number) => new Date(peak.getTime() + m * 60_000);
    let text: string;
    if (e.kind === "total") {
      text = `A total lunar eclipse, ${dayText(peak, now, tz)}: the moon is wholly in Earth's shadow from ${time(min(-e.sd_total), tz)} to ${time(min(e.sd_total), tz)}, ` +
        `often turning it a coppery red, with the partial eclipse from ${time(min(-e.sd_partial), tz)} to ${time(min(e.sd_partial), tz)}. Safe to watch with the eye.`;
    } else if (e.kind === "partial") {
      text = `A partial lunar eclipse, ${dayText(peak, now, tz)}: from ${time(min(-e.sd_partial), tz)} to ${time(min(e.sd_partial), tz)}, ` +
        `${Math.round(e.obscuration * 100)} percent of the moon covered at ${time(peak, tz)}. Safe to watch with the eye.`;
    } else {
      text = `A penumbral lunar eclipse, ${dayText(peak, now, tz)}, deepest at ${time(peak, tz)}: only a faint shading of the moon, easy to miss.`;
    }
    out.push({ time: peak, text });
  }
  for (let e = SearchLocalSolarEclipse(now, obs); e.peak.time.date.getTime() < until; e = NextLocalSolarEclipse(e.peak.time, obs)) {
    if (e.peak.altitude <= 0) continue;
    const peak = e.peak.time.date;
    const from = e.partial_begin.altitude > 0 ? `from ${time(e.partial_begin.time.date, tz)}` : "from sunrise";
    const to = e.partial_end.altitude > 0 ? `to ${time(e.partial_end.time.date, tz)}` : "to sunset";
    const kind = e.kind === "total" ? "A total solar eclipse" : e.kind === "annular" ? "An annular solar eclipse" : "A partial solar eclipse";
    const most = e.kind === "total" ? "the sun wholly covered" : `${Math.round(e.obscuration * 100)} percent of the sun covered`;
    out.push({
      time: peak,
      text: `${kind} seen from here, ${dayText(peak, now, tz)}, ${from} ${to}, ${most} at ${time(peak, tz)}. ` +
        "Never look at the sun without eclipse glasses, even when most of it is covered."
    });
  }
  return out;
}

/** The next solstice or equinox, named for the place's hemisphere. */
export function seasonEvent(c: LatLon, now: Date, tz: string | null | undefined): SkyEvent {
  const north = c.lat >= 0;
  const y = now.getUTCFullYear();
  const names = north
    ? ["spring equinox", "summer solstice, the longest day", "fall equinox", "winter solstice, the shortest day"]
    : ["fall equinox", "winter solstice, the shortest day", "spring equinox", "summer solstice, the longest day"];
  for (const year of [y, y + 1]) {
    const s = Seasons(year);
    const list = [s.mar_equinox, s.jun_solstice, s.sep_equinox, s.dec_solstice];
    for (let i = 0; i < 4; i++) {
      const d = list[i].date;
      if (d.getTime() > now.getTime()) {
        const name = names[i];
        return { time: d, text: `The ${name}: ${dayText(d, now, tz)}, at ${formatLocalTime(d, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.` };
      }
    }
  }
  throw new Error("no season ahead"); // unreachable: there are four a year
}

/** Everything coming up, soonest first. */
export function comingUp(c: LatLon, now: Date, tz: string | null | undefined): string[] {
  return [
    ...moonPhaseEvents(now, tz),
    ...showerEvents(c, now, tz),
    ...eclipseEvents(c, now, tz),
    seasonEvent(c, now, tz)
  ].sort((a, b) => a.time.getTime() - b.time.getTime()).map((e) => e.text);
}
