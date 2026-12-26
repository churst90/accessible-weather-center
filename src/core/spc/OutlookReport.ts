import { formatLocalTime } from "../time";
import type { Place } from "../types";
import type { DayRead } from "./dayFiles";
import { dryText, fireLevelsAt, fireRiskText, type FireDay, type FireLayers } from "./fire";
import { HAZARD_LAYERS, MARGINAL, chancesText, dayName, riskText, valueAt, type OutlookDay } from "./outlook";
import type { DayLayers } from "./OutlookWatcher";
import { parseOutlookText, type OutlookText } from "./outlookText";

/**
 * The storm and fire outlooks in effect at a place, for the O reader: each
 * day's risk there, then what the forecasters wrote for the whole country.
 * What couldn't be read says so; it never passes for no risk.
 */
export interface OutlookSection {
  title: string;
  paragraphs: string[];
  /** Too long to read in one go: Enter reads a paragraph of it. */
  long?: boolean;
}

export interface OutlookReport {
  place: Place;
  sections: OutlookSection[];
}

export interface OutlookTextSource {
  listProducts(type: string): Promise<Array<{ id: string; issued: Date | null; wmo?: string }>>;
  getProductText(id: string): Promise<string>;
}

export interface OutlookDays {
  storms: { current(): Promise<DayRead<OutlookDay, DayLayers>[]> };
  fire: { current(): Promise<DayRead<FireDay, FireLayers>[]> };
}

type Kind = "storm" | "fire";

/** The written outlooks, by the heading each is sent under, in day order. */
const TEXTS: Record<Kind, { type: string; wmo: readonly string[] }> = {
  storm: { type: "SWO", wmo: ["ACUS01", "ACUS02", "ACUS03"] },
  fire: { type: "FWD", wmo: ["FNUS21", "FNUS22"] }
};

const DAY_MS = 86_400_000;
/** Going through the places asks for the same texts each time. */
const LIST_KEPT_MS = 2 * 60_000;
const NOT_COVERED = new Set(["AK", "HI", "PR", "VI", "GU", "AS", "MP"]);
const TRIED_AGAIN = "It's tried again each time you open the outlooks.";

/** "today", "tomorrow", "on Monday". */
function inSentence(expires: Date, now: Date, place: Place): string {
  const name = dayName(expires, now, place.timeZone);
  return /^(Tonight|Today|Tomorrow)$/.test(name) ? name.toLowerCase() : `on ${name}`;
}

/** "10:03 AM", or "10:03 PM Friday" when that isn't today. */
function issuedAt(issued: Date, now: Date, place: Place): string {
  const day = (d: Date) => {
    const opts: Intl.DateTimeFormatOptions = { weekday: "long" };
    try {
      return d.toLocaleDateString("en-US", place.timeZone ? { ...opts, timeZone: place.timeZone } : opts);
    } catch {
      return d.toLocaleDateString("en-US", opts);
    }
  };
  return `${formatLocalTime(issued, place.timeZone)}${day(issued) === day(now) ? "" : ` ${day(issued)}`}`;
}

interface Dated<L> {
  expires: Date;
  layers: L | null;
  stale: boolean;
}

/**
 * The days still to come, each once, soonest first. A day that wasn't read
 * is dated from one that was, or from the next 12Z. Early in the morning
 * the new Day 1 is out before the new Day 2, so for a while two files are
 * for the same day; the lower day number is the newer.
 */
function dated<D extends number, L>(reads: DayRead<D, L>[], expiresOf: (l: L) => Date, now: Date): Dated<L>[] {
  const live = (r: DayRead<D, L>) => r.layers !== null && expiresOf(r.layers) > now;
  const known = reads.find(live);
  const next12Z = new Date(now);
  next12Z.setUTCHours(12, 0, 0, 0);
  if (next12Z <= now) next12Z.setTime(next12Z.getTime() + DAY_MS);
  const day1 = known ? expiresOf(known.layers!).getTime() - (known.day - 1) * DAY_MS : next12Z.getTime();
  const out: Dated<L>[] = [];
  for (const r of reads) {
    const isLive = live(r);
    const expires = isLive ? expiresOf(r.layers!) : new Date(day1 + (r.day - 1) * DAY_MS);
    if (expires <= now || out.some((o) => o.expires.getTime() === expires.getTime())) continue;
    out.push({ expires, layers: isLive ? r.layers : null, stale: r.stale });
  }
  return out;
}

function daySection<L>(
  kind: Kind, d: Dated<L>, issuedOf: (l: L) => Date, say: (l: L) => string[], now: Date, place: Place
): OutlookSection {
  const when = inSentence(d.expires, now, place);
  const title = `${kind === "storm" ? "Storms" : "Fire weather"} ${when}`;
  if (!d.layers) {
    return { title, paragraphs: [`Couldn't read the ${kind === "storm" ? "storm" : "fire weather"} outlook for ${when.replace(/^on /, "")}. ${TRIED_AGAIN}`] };
  }
  const issued = issuedAt(issuedOf(d.layers), now, place);
  return {
    title,
    paragraphs: d.stale
      ? [`Couldn't update. This is the outlook issued at ${issued}.`, ...say(d.layers)]
      : [...say(d.layers), `Issued at ${issued}.`]
  };
}

function stormText(day: OutlookDay, l: DayLayers, place: Place): string[] {
  const level = valueAt(l.category, place.coord);
  if (level === MARGINAL - 1) return ["No severe risk. General thunderstorms are possible."];
  if (level < MARGINAL) return ["No severe risk. Thunderstorms aren't expected."];
  const out = [`${riskText(level)}.`];
  const chances = l.hazards
    .map((h) => ({ hazard: h.hazard, percent: valueAt(h.layer, place.coord) }))
    .filter((c) => c.percent > 0);
  if (chances.length > 0) out.push(chancesText(chances));
  if (l.hazards.length === 0) out.push("The chance of each hazard couldn't be read.");
  else if (l.hazards.length < HAZARD_LAYERS[day].length) out.push("The chances of some hazards couldn't be read.");
  return out;
}

function fireText(l: FireLayers, place: Place): string[] {
  const at = fireLevelsAt(l, place.coord);
  const out = [at.fire > 0 ? `${fireRiskText(at.fire)}.` : "No fire weather risk."];
  if (!l.dry) out.push("The outlook for dry thunderstorms couldn't be read.");
  else if (at.dry > 0) out.push(`${dryText(at.dry)}.`);
  return out;
}

export class OutlookReporter {
  private readonly lists = new Map<string, { at: number; ids: Map<string, string> }>();
  private readonly texts = new Map<string, OutlookText>();

  constructor(
    private readonly days: OutlookDays,
    private readonly source: OutlookTextSource,
    private readonly now: () => number = Date.now
  ) {}

  /** Rejects only when nothing at all could be read. */
  async report(place: Place): Promise<OutlookReport> {
    if (NOT_COVERED.has(place.state.toUpperCase())) {
      return {
        place,
        sections: [{
          title: "Storm and fire outlooks",
          paragraphs: ["The Storm Prediction Center's outlooks don't cover this place. They're for the 48 states between Canada and Mexico."]
        }]
      };
    }
    const [storms, fire, stormTexts, fireTexts] = await Promise.all([
      this.days.storms.current(), this.days.fire.current(), this.written("storm"), this.written("fire")
    ]);
    const now = new Date(this.now());
    const live = (t: OutlookText | null) => t !== null && t.expires > now;
    const stormDays = dated(storms.map((r) => ({ ...r, layers: r.layers && { day: r.day, l: r.layers } })), (x) => x.l.category.expires, now);
    const fireDays = dated(fire, (l) => l.fire.expires, now);
    if (![...stormDays, ...fireDays].some((d) => d.layers) && ![...stormTexts, ...fireTexts].some(live)) {
      throw new Error("No outlook could be read");
    }
    return {
      place,
      sections: [
        ...stormDays.map((d) => daySection("storm", d, (x) => x.l.category.issued, (x) => stormText(x.day, x.l, place), now, place)),
        ...fireDays.map((d) => daySection("fire", d, (l) => l.fire.issued, (l) => fireText(l, place), now, place)),
        ...this.discussions("storm", stormTexts, now, place),
        ...this.discussions("fire", fireTexts, now, place)
      ]
    };
  }

  private discussions(kind: Kind, texts: Array<OutlookText | null>, now: Date, place: Place): OutlookSection[] {
    const what = kind === "storm" ? "storms" : "fire weather";
    const seen = new Set<number>();
    const out: OutlookSection[] = [];
    let missing = 0;
    for (const t of texts) {
      if (!t || t.expires <= now) {
        missing++;
        continue;
      }
      if (seen.has(t.expires.getTime())) continue;
      seen.add(t.expires.getTime());
      out.push({
        title: `Forecaster's discussion, ${what} ${inSentence(t.expires, now, place)}`,
        paragraphs: [...t.paragraphs, `Issued at ${issuedAt(t.issued, now, place)}, for the whole country.`],
        long: true
      });
    }
    if (missing > 0) {
      out.push({
        title: `Forecaster's discussion, ${what}`,
        paragraphs: [`Couldn't read ${out.length > 0 ? "some of the" : "the"} forecasters' discussions. They're tried again each time you open the outlooks.`]
      });
    }
    return out;
  }

  /** The newest text of each day, in day order; null for one not read. */
  private async written(kind: Kind): Promise<Array<OutlookText | null>> {
    const { type, wmo } = TEXTS[kind];
    let ids: Map<string, string>;
    try {
      ids = await this.newest(type);
    } catch {
      return wmo.map(() => null);
    }
    const out = await Promise.all(wmo.map(async (w) => {
      const id = ids.get(w);
      if (!id) return null;
      const known = this.texts.get(id);
      if (known) return known;
      try {
        const t = parseOutlookText(await this.source.getProductText(id));
        if (t) this.texts.set(id, t);
        return t;
      } catch {
        return null;
      }
    }));
    // Only the texts still listed as newest are worth keeping.
    const kept = new Set([...this.lists.values()].flatMap((l) => [...l.ids.values()]));
    for (const id of this.texts.keys()) if (!kept.has(id)) this.texts.delete(id);
    return out;
  }

  private async newest(type: string): Promise<Map<string, string>> {
    const had = this.lists.get(type);
    if (had && this.now() - had.at < LIST_KEPT_MS) return had.ids;
    const ids = new Map<string, string>();
    for (const p of await this.source.listProducts(type)) if (p.wmo && !ids.has(p.wmo)) ids.set(p.wmo, p.id);
    this.lists.set(type, { at: this.now(), ids });
    return ids;
  }
}
