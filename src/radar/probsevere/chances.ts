/**
 * NOAA's storm model's chances for the storms the radars track near the
 * places (source.ts), and what's said of them.
 *
 * Each ProbSevere storm is matched to a tracked storm by where the tracked
 * one was at the model's time: inside the model's outline, or failing that
 * the outline's centre within `MATCH_MI`. A storm's chance of a tornado,
 * hail or wind is said when it first reaches one of `LEVELS`, only on the
 * way up; a level is said again once the chance has stayed under half of
 * it for `REARM_MS`. Hazards that cross together are one message, tornado
 * first.
 *
 * It's a model's estimate, not a warning or an observation, and the words
 * say so before the numbers: every time for a tornado, and for hail and
 * wind the first time it's said. A tornado chance of 50 percent or more
 * is urgent storm news (tier 2), which is NOAA's estimate sound at most:
 * never a warning's sound, and never the window raised.
 */
import { haversineMiles, pointInPolygon } from "../../core/radar/TileMath";
import { stormAt, minutesAgoWords, STORMS_WITHIN_MI } from "../glm/stormLightning";
import type { StormsNow } from "../glm/lightningWatch";
import { placing, whereText, type NarrationPlace, type RadarWording } from "../level3/narrate";
import type { TrackedStorm } from "../level3/storms";
import { stormViews } from "../level3/views";
import type { PlaceAnnouncement } from "../mrms/placeNews";
import { ProbSevereSource, STALE_MS, type ProbSevereObject, type ProbSevereRead } from "./source";

/** The chances said as they're reached, percent. */
export const LEVELS = [30, 50, 70] as const;
/** Under half a level this long, and it's said again when reached. */
export const REARM_MS = 10 * 60_000;
/** A model storm's centre this near a tracked one, outside its outline, is the same storm. */
export const MATCH_MI = 5;
/** A tornado chance this high is urgent. */
const URGENT_TOR = 50;
/** "Up from" looks back about this far, no less than `PRIOR_MIN_MS`. */
const PRIOR_MS = 10 * 60_000;
const PRIOR_MIN_MS = 4 * 60_000;
const KEEP_MS = 30 * 60_000;
const STORM_STALE_MS = 15 * 60_000;

export type Hazard = "tor" | "hail" | "wind";
const HAZARDS: readonly Hazard[] = ["tor", "hail", "wind"];

/** "a 52 percent chance of a tornado", without the number. */
const CHANCE_OF: Record<Hazard, string> = {
  tor: "a tornado",
  hail: "hail an inch or larger",
  wind: "wind of 58 miles an hour or more"
};
const TITLE_WORD: Record<Hazard, string> = { tor: "tornado", hail: "hail", wind: "wind" };
const RADAR_NAME: Record<Hazard | "severe", string> = { tor: "ProbTor", hail: "ProbHail", wind: "ProbWind", severe: "ProbSevere" };

type Chances = Pick<ProbSevereObject, Hazard | "severe">;

/** A storm's chances, and what they were about ten minutes before. */
export interface StormChances {
  now: ProbSevereObject;
  validTime: number;
  prior: { chances: Chances; minutesAgo: number } | null;
}

export interface ProbSevereCheck {
  check(places: readonly NarrationPlace[], wording: RadarWording, now: number, storms: StormsNow): Promise<PlaceAnnouncement[]>;
  forget(): void;
  /** The storm's chances; "far" when it's too far from the places to be read, "none" when the model has none for it. */
  chances(storm: TrackedStorm, now: number): StormChances | "far" | "none" | null;
}

interface Said {
  /** The highest level said, per hazard; 0 for none. */
  level: Record<Hazard, number>;
  /** Since when it's been under half that level. */
  lowSince: Record<Hazard, number | null>;
}

/** The highest level at or under `pct`, or 0. */
const levelOf = (pct: number) => LEVELS.filter((l) => pct >= l).pop() ?? 0;

/** The model storm matching `storm` in `read`, or null. */
export function matchStorm(storm: TrackedStorm, read: ProbSevereRead): ProbSevereObject | null {
  const at = stormAt(storm, read.validTime);
  const inside = read.objects.find((o) => pointInPolygon(at, o.ring));
  if (inside) return inside;
  let best: ProbSevereObject | null = null;
  let bestMi = MATCH_MI;
  for (const o of read.objects) {
    const mi = haversineMiles(at, o.centre);
    if (mi <= bestMi) [best, bestMi] = [o, mi];
  }
  return best;
}

export class ProbSevereWatch implements ProbSevereCheck {
  private readonly source: ProbSevereSource;
  private last: { name: string; read: ProbSevereRead } | null = null;
  /** The ids in the read before the last, and its time, for a storm's first estimate. */
  private before: { ids: Set<string>; validTime: number } | null = null;
  private readonly history = new Map<string, Array<{ t: number } & Chances>>();
  private readonly said = new Map<string, Said>();
  /** Hail or wind told with the caveat once; a tornado always has it. */
  private caveated = false;
  private places: readonly NarrationPlace[] = [];

  constructor(source: ProbSevereSource = new ProbSevereSource()) {
    this.source = source;
  }

  async check(places: readonly NarrationPlace[], wording: RadarWording, now: number, storms: StormsNow): Promise<PlaceAnnouncement[]> {
    this.places = places;
    const got = await this.source.newest(now, this.last?.name ?? null);
    if (!got) return [];
    if (this.last) this.before = { ids: new Set(this.last.read.objects.map((o) => o.id)), validTime: this.last.read.validTime };
    this.last = got;
    const t = got.read.validTime;
    for (const o of got.read.objects) {
      const h = this.history.get(o.id) ?? [];
      h.push({ t, tor: o.tor, hail: o.hail, wind: o.wind, severe: o.severe });
      this.history.set(o.id, h.filter((e) => e.t > t - KEEP_MS));
    }
    for (const [id, h] of this.history) if (h[h.length - 1].t <= t - KEEP_MS) this.history.delete(id);

    const out: PlaceAnnouncement[] = [];
    const matched = new Set<string>();
    const fresh = stormViews(storms.list)
      .map((v) => v.storm)
      .filter((s) => now - s.history[s.history.length - 1].scanTime.getTime() <= STORM_STALE_MS && this.near(s, now));
    for (const storm of fresh) {
      const o = matchStorm(storm, got.read);
      if (!o || matched.has(o.id)) continue;
      matched.add(o.id);
      const crossed = this.crossed(o, t);
      if (!crossed.length) continue;
      const a = this.news(storm, o, crossed, places, wording, now, storms.radarName);
      if (a) out.push(a);
    }
    // A model storm gone KEEP_MS forgets what was said of it; one merely
    // unmatched for a read keeps it, so a flicker isn't said twice.
    for (const id of this.said.keys()) if (!this.history.has(id)) this.said.delete(id);
    return out;
  }

  /** The hazards whose chance reached a new level, re-arming those long under half theirs. */
  private crossed(o: ProbSevereObject, t: number): Hazard[] {
    let s = this.said.get(o.id);
    if (!s) this.said.set(o.id, (s = { level: { tor: 0, hail: 0, wind: 0 }, lowSince: { tor: null, hail: null, wind: null } }));
    const out: Hazard[] = [];
    for (const h of HAZARDS) {
      if (s.level[h] && o[h] < s.level[h] / 2) {
        s.lowSince[h] ??= t;
        if (t - s.lowSince[h]! >= REARM_MS) {
          s.level[h] = levelOf(o[h]);
          s.lowSince[h] = null;
        }
      } else s.lowSince[h] = null;
      const l = levelOf(o[h]);
      if (l > s.level[h]) {
        s.level[h] = l;
        out.push(h);
      }
    }
    return out;
  }

  /** What it was about PRIOR_MS before the newest, no less than PRIOR_MIN_MS. */
  private prior(id: string, t: number): { chances: Chances; minutesAgo: number } | null {
    let best: ({ t: number } & Chances) | null = null;
    for (const e of this.history.get(id) ?? []) {
      if (t - e.t < PRIOR_MIN_MS) continue;
      if (!best || Math.abs(t - PRIOR_MS - e.t) < Math.abs(t - PRIOR_MS - best.t)) best = e;
    }
    return best ? { chances: best, minutesAgo: Math.round((t - best.t) / 60_000) } : null;
  }

  /** New in the newest read, and the one before was minutes earlier. */
  private firstEstimate(id: string): boolean {
    return !!this.before && !this.before.ids.has(id) && (this.last?.read.validTime ?? 0) - this.before.validTime <= 6 * 60_000;
  }

  private news(
    storm: TrackedStorm,
    o: ProbSevereObject,
    crossed: Hazard[],
    places: readonly NarrationPlace[],
    wording: RadarWording,
    now: number,
    radarName: (site: string) => string
  ): PlaceAnnouncement | null {
    const snap = storm.history[storm.history.length - 1];
    const p = placing(snap, places, new Date(now));
    if (!p) return null;
    const radar = radarName(storm.site);
    const where = whereText(snap, places, new Date(now));
    const lead = crossed[0];
    const urgent = crossed.includes("tor") && o.tor >= URGENT_TOR;
    const caveat = crossed.includes("tor") || !this.caveated;
    if (caveat && wording !== "radar") this.caveated = true;
    const prior = crossed.length === 1 ? this.prior(o.id, this.last!.read.validTime) : null;
    const first = this.firstEstimate(o.id);
    const others = HAZARDS.filter((h) => !crossed.includes(h));
    const pctNum = (n: number) => Math.round(n);

    let text: string;
    let title: string;
    if (wording === "radar") {
      const rise = prior ? `, up from ${upFrom(prior.chances[lead], "%")} in ${prior.minutesAgo} ${prior.minutesAgo === 1 ? "minute" : "minutes"}` : first ? ", first estimate" : "";
      const [head, ...tail] = [...crossed, ...others].map((h) => `${RADAR_NAME[h]} ${pctNum(o[h])}%`);
      // A semicolon after the rise, so "in 8 minutes" isn't read as the next one's.
      const listed = tail.length ? `${head}${rise}${rise ? ";" : ","} ${tail.join(", ")}` : `${head}${rise}`;
      text = `ProbSevere, cell ${storm.id}, ${radar} radar: ${listed}. ${where}`;
      title = `ProbSevere: ${RADAR_NAME[lead]} ${pctNum(o[lead])}% near ${p.of}`;
    } else {
      const model = wording === "both" ? "NOAA's storm model (ProbSevere)" : "NOAA's storm model";
      const intro = caveat ? `${model}, an estimate and not a warning, gives` : `${model} gives`;
      const chances = joinAnd(crossed.map((h) => `a ${pctNum(o[h])} percent chance of ${CHANCE_OF[h]}`));
      const rise = prior
        ? `, up from ${upFrom(prior.chances[lead], " percent")} ${minutesAgoWords(prior.minutesAgo)}`
        : first ? ", its first estimate for this storm" : "";
      const rest = others.length === 0 ? ""
        : others.length === 1 ? ` The chance of ${CHANCE_OF[others[0]]} is ${pctNum(o[others[0]])} percent.`
        : ` The chance of ${CHANCE_OF[others[0]]} is ${pctNum(o[others[0]])} percent, and of ${CHANCE_OF[others[1]]}, ${pctNum(o[others[1]])} percent.`;
      text = `${intro} storm ${storm.id} on the ${radar} radar ${chances} in the next hour${rise}.${rest} ${where}`;
      title = `Storm model: ${TITLE_WORD[lead]} chance ${pctNum(o[lead])} percent near ${p.of}`;
    }
    return { kind: "probsevere", place: p.place, tier: urgent ? 2 : 3, text, title, quiet: !urgent, at: { coord: snap.cell.position.coord, lead: "The storm is" } };
  }

  /** Within STORMS_WITHIN_MI of a place at `t`. */
  private near(storm: TrackedStorm, t: number): boolean {
    const at = stormAt(storm, t);
    return this.places.some((p) => haversineMiles(p.coord, at) <= STORMS_WITHIN_MI);
  }

  chances(storm: TrackedStorm, now: number): StormChances | "far" | "none" | null {
    // Before the first read there are no places to be far from.
    if (this.places.length && !this.near(storm, now)) return "far";
    const read = this.last?.read;
    if (!read || now - read.validTime > STALE_MS) return null;
    const o = matchStorm(storm, read);
    return o ? { now: o, validTime: read.validTime, prior: this.prior(o.id, read.validTime) } : "none";
  }

  forget(): void {
    this.last = null;
    this.before = null;
    this.history.clear();
    this.said.clear();
    this.caveated = false;
  }
}

/** "18 percent", or "under 5 percent" for less. */
const upFrom = (n: number, unit: string) => (n < 5 ? `under 5${unit}` : `${Math.round(n)}${unit}`);

const joinAnd = (parts: string[]) =>
  parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;

/** Storms mode's C: the selected storm's chances. */
export function chancesText(c: StormChances | "far" | "none" | "off" | "replay" | null, wording: RadarWording, now: number): string {
  if (c === "off") return "NOAA's storm chances aren't read. Turn on Announce NOAA's storm chances (ProbSevere), in Settings, What to tell me.";
  if (c === "replay") return "NOAA keeps the storm model's data only a day, so replays don't have it.";
  if (c === "far") return `NOAA's storm model is read only for storms within ${STORMS_WITHIN_MI} miles of home or a favorite.`;
  if (c === null) return "No recent estimate from NOAA's storm model.";
  if (c === "none") return "NOAA's storm model has no estimate for this storm.";
  const age = Math.max(0, Math.round((now - c.validTime) / 60_000));
  const o = c.now;
  if (wording === "radar") {
    return `ProbSevere: ${(["tor", "hail", "wind", "severe"] as const).map((h) => `${RADAR_NAME[h]} ${Math.round(o[h])}%`).join(", ")}, ${age} ${age === 1 ? "minute" : "minutes"} old.`;
  }
  const change = (h: Hazard | "severe") => {
    if (!c.prior) return "";
    const was = c.prior.chances[h];
    if (Math.abs(o[h] - was) < 10) return "";
    return `, ${o[h] > was ? "up" : "down"} from ${was < 5 ? "under 5" : Math.round(was)} ${minutesAgoWords(c.prior.minutesAgo)}`;
  };
  const items = [
    ...HAZARDS.map((h) => `${h === "tor" ? "tornado" : CHANCE_OF[h]} ${Math.round(o[h])} percent${change(h)}`),
    `any severe weather ${Math.round(o.severe)} percent${change("severe")}`
  ];
  const model = wording === "both" ? "NOAA's storm model (ProbSevere)" : "NOAA's storm model";
  const updated = age === 0 ? "Updated less than a minute ago." : `Updated ${age} ${age === 1 ? "minute" : "minutes"} ago.`;
  return `An estimate, not a warning. Chances in the next hour, from ${model}: ${items.join("; ")}. ${updated}`;
}
