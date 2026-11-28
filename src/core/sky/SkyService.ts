import type { SatRec } from "satellite.js";
import type { Place } from "../types";
import { formatLocalTime } from "../time";
import { altAz, comingUp, moonText, nightOf, nightText, observer, planetParagraphs, type Night } from "./astro";
import { auroraParagraphs, kpNow, kpReaches, kpText, parseKp, stormWords, type KpBlock } from "./aurora";
import { clearEnough, cloudText, coverAt, parseSkyCover, skyWord, type CoverSpan } from "./clouds";
import { orbitAgeDays, parseOrbit, passes, passText } from "./iss";
import { Body } from "astronomy-engine";

/**
 * Tonight's sky for a place, as the S reader reads it, and the aurora
 * notice. The sun, moon and planets are worked out here; the clouds come
 * from the NWS, the aurora forecast from NOAA's Space Weather Prediction
 * Center, and the station's orbit from CelesTrak. Any feed that fails
 * leaves its section saying so, and the rest is read.
 */

export interface SkySection {
  title: string;
  paragraphs: string[];
}

export interface SkyReport {
  place: Place;
  sections: SkySection[];
}

export interface SkySource {
  /** SWPC's noaa-planetary-k-index-forecast.json. */
  kp(): Promise<unknown>;
  /** CelesTrak's OMM JSON for the ISS. */
  issOrbit(): Promise<unknown>;
}

/** A place's NWS sky cover grid, as the gridpoint JSON. */
export type SkyCoverSource = (place: Place) => Promise<unknown>;

export function placeLabel(p: Place): string {
  return [p.name, p.state].filter(Boolean).join(", ");
}

/** The orbit is too old to place the station within a minute or so. */
const ORBIT_TOO_OLD_DAYS = 14;

/** Build the report from what came back; null for a feed that failed. */
export function skyReport(place: Place, now: Date, cover: CoverSpan[] | null, kp: KpBlock[] | null, orbit: SatRec | null): SkyReport {
  const tz = place.timeZone;
  const n = nightOf(place.coord, now);
  const tonight = [nightText(n, tz), moonText(place.coord, n, tz), cloudText(cover, n, now)];
  const sections: SkySection[] = [
    { title: "Tonight", paragraphs: tonight },
    { title: "Planets", paragraphs: planetParagraphs(place.coord, n, tz) },
    { title: "Coming up", paragraphs: comingUp(place.coord, now, tz) },
    {
      title: place.coord.lat >= 0 ? "Northern lights" : "Southern lights",
      paragraphs: kp && kp.length > 0
        ? auroraParagraphs(kp, place.coord, n, placeLabel(place), tz)
        : ["The aurora forecast couldn't be loaded from the Space Weather Prediction Center."]
    },
    { title: "Space station", paragraphs: stationParagraphs(orbit, place, now) }
  ];
  return { place, sections };
}

function stationParagraphs(orbit: SatRec | null, place: Place, now: Date): string[] {
  if (!orbit) return ["The space station's orbit couldn't be loaded from CelesTrak."];
  if (orbitAgeDays(orbit, now) > ORBIT_TOO_OLD_DAYS) return ["The space station's orbit data is too old to say when it passes."];
  const list = passes(orbit, place.coord, now).slice(0, 6);
  if (list.length === 0) {
    return ["No passes you can see in the next five days. The station shows only after dusk or before dawn, when it's lit by the sun and the sky is dark."];
  }
  return [
    `${list.length} pass${list.length === 1 ? "" : "es"} you can see in the next five days. It looks like a bright, steady star moving across the sky, with no blinking.`,
    ...list.map((p) => passText(p, now, place.timeZone))
  ];
}

// ─── The aurora notice ───

export interface AuroraPrefs {
  home: boolean;
}

export interface AuroraNotice {
  place: Place;
  kp: number;
  cover: number;
}

/** "The northern lights may be visible from home now: geomagnetic activity
 *  is at Kp 6.3, a moderate geomagnetic storm, G2, and the sky is mostly
 *  clear. Look low to the north from somewhere dark." */
export function auroraAnnouncement(n: AuroraNotice): string {
  const side = n.place.coord.lat >= 0 ? "northern" : "southern";
  const dir = side === "northern" ? "north" : "south";
  const where = n.place.isHome ? "home" : placeLabel(n.place);
  return `The ${side} lights may be visible from ${where} now: geomagnetic activity is at ${kpText(n.kp)}, ${stormWords(n.kp)}, ` +
    `and the sky is ${skyWord(n.cover)}. Look low to the ${dir} from somewhere dark.`;
}

export function auroraToast(n: AuroraNotice, now: Date): { title: string; body: string; urgency: "normal" } {
  const side = n.place.coord.lat >= 0 ? "Northern" : "Southern";
  return {
    title: `${side} lights possible`,
    body: [
      `${kpText(n.kp)}, ${stormWords(n.kp)}.`,
      `Sky ${skyWord(n.cover)} at ${n.place.isHome ? "home" : placeLabel(n.place)}.`,
      `Look low to the ${side === "Northern" ? "north" : "south"} from somewhere dark.`,
      `At ${formatLocalTime(now, n.place.timeZone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.`
    ].join("\n"),
    urgency: "normal"
  };
}

const KP_FRESH_MS = 15 * 60_000;
const ORBIT_FRESH_MS = 12 * 60 * 60_000;
const COVER_FRESH_MS = 60 * 60_000;

export class SkyService {
  private kpCache: { at: number; blocks: KpBlock[] } | null = null;
  private orbitCache: { at: number; rec: SatRec } | null = null;
  private coverCache = new Map<string, { at: number; spans: CoverSpan[] }>();
  private inflight = new Map<string, Promise<unknown>>();
  /** The nights the aurora has been told at a place: "placeId@sunset". */
  private told = new Set<string>();

  constructor(
    private readonly source: SkySource,
    private readonly skyCover: SkyCoverSource,
    private readonly now: () => number = Date.now
  ) {}

  async report(place: Place): Promise<SkyReport> {
    const [cover, kp, orbit] = await Promise.all([this.cover(place), this.kp(), this.orbit()]);
    return skyReport(place, new Date(this.now()), cover, kp, orbit);
  }

  /**
   * The aurora, once a night, at home: when the Kp now is what it usually
   * takes here, the sun is 12 degrees down, and the sky is clear or mostly
   * clear. A night whose cloud forecast can't be had is never told.
   */
  async pollAurora(places: readonly Place[], prefs: AuroraPrefs): Promise<AuroraNotice | null> {
    const home = places.find((p) => p.isHome);
    if (!prefs.home || !home) return null;
    const now = new Date(this.now());
    if (altAz(Body.Sun, observer(home.coord), now).alt > -12) return null;
    const night: Night = nightOf(home.coord, now);
    // To the hour: the backward search lands a few milliseconds apart each time.
    const key = `${home.id}@${Math.round((night.sunset ?? night.start).getTime() / 3_600_000)}`;
    if (this.told.has(key)) return null;
    const blocks = await this.kp();
    const block = blocks ? kpNow(blocks, now) : null;
    if (!block || !kpReaches(block.kp, home.coord)) return null;
    const spans = await this.cover(home);
    const pct = spans ? coverAt(spans, now) : null;
    if (pct === null || !clearEnough(pct)) return null;
    this.told.add(key);
    return { place: home, kp: block.kp, cover: pct };
  }

  private async kp(): Promise<KpBlock[] | null> {
    const hit = this.kpCache;
    if (hit && this.now() - hit.at < KP_FRESH_MS) return hit.blocks;
    try {
      const blocks = parseKp(await this.once("kp", () => this.source.kp()));
      if (blocks.length === 0) return hit?.blocks ?? null;
      this.kpCache = { at: this.now(), blocks };
      return blocks;
    } catch {
      return hit?.blocks ?? null;
    }
  }

  private async orbit(): Promise<SatRec | null> {
    const hit = this.orbitCache;
    if (hit && this.now() - hit.at < ORBIT_FRESH_MS) return hit.rec;
    try {
      const rec = parseOrbit(await this.once("orbit", () => this.source.issOrbit()));
      if (!rec) return hit?.rec ?? null;
      this.orbitCache = { at: this.now(), rec };
      return rec;
    } catch {
      return hit?.rec ?? null;
    }
  }

  private async cover(place: Place): Promise<CoverSpan[] | null> {
    const hit = this.coverCache.get(place.id);
    if (hit && this.now() - hit.at < COVER_FRESH_MS) return hit.spans;
    try {
      const spans = parseSkyCover(await this.once(`cover:${place.id}`, () => this.skyCover(place)));
      if (spans.length === 0) return hit?.spans ?? null;
      this.coverCache.set(place.id, { at: this.now(), spans });
      return spans;
    } catch {
      return hit?.spans ?? null;
    }
  }

  /** One request at a time per feed: the reader and the notice can ask together. */
  private once(key: string, f: () => Promise<unknown>): Promise<unknown> {
    const running = this.inflight.get(key);
    if (running) return running;
    const p = f().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}

/** NOAA SWPC and CelesTrak, for the app. Both answer CORS with `*`. */
export class WebSkySource implements SkySource {
  constructor(private readonly timeoutMs = 15_000) {}

  kp(): Promise<unknown> {
    return this.get("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json");
  }

  issOrbit(): Promise<unknown> {
    return this.get("https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json");
  }

  private async get(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}
