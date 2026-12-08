/**
 * NOAA's ProbSevere 3.0 storm chances: NCEP's statistical model, run on the
 * radars, the satellites, lightning and the environment, gives each storm
 * it follows the chance of severe weather, severe hail (an inch or larger),
 * severe wind (58 mph or more) and a tornado in the next 60 minutes. A new
 * file comes about every two minutes; NCEP keeps a day of them, so replays
 * don't have it.
 *
 * The server sends no CORS headers. The desktop app asks its main process
 * (window.awc.radar, electron/main.ts); the browser goes through the
 * /probsevere/ proxy on our own origin, nginx in production and Vite in
 * development. electron/probSevereGateway.ts has the twin of the names.
 *
 * The newest file is found from the listing of the current hour's files
 * (and the hour before, early in an hour), about a kilobyte.
 */
import type { LatLon } from "../../core/types";

export type ProbSevereFetchResult = { ok: true; text: string } | { ok: false; error: string };

/** window.awc.radar's part for this. Mirrors electron/preload.ts. */
export interface ProbSevereBridge {
  fetchProbSevere(req: { file: string; hour?: string }): Promise<ProbSevereFetchResult>;
}

export interface ProbSevereObject {
  /** NCEP's id, kept from file to file while it follows the storm. */
  id: string;
  /** Percent, 0 to 100. */
  severe: number;
  hail: number;
  wind: number;
  tor: number;
  /** The storm's outline, [lon, lat] pairs. */
  ring: number[][];
  centre: LatLon;
}

export interface ProbSevereRead {
  /** When the model's inputs were valid, ms. */
  validTime: number;
  objects: ProbSevereObject[];
}

const PROXY = "/probsevere/";
const FILE = /MRMS_PROBSEVERE_(\d{8})_(\d{6})\.json/g;
/** A newest file older than this means NCEP has stopped; nothing's read. */
export const STALE_MS = 15 * 60_000;

const pct = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
};

/** "20261208_200440 UTC" as ms, or NaN. */
export function probSevereTime(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

/** A ProbSevere file's storms; throws on one that isn't. */
export function parseProbSevere(text: string): ProbSevereRead {
  const json = JSON.parse(text) as { validTime?: string; features?: Array<{ properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: number[][][] } }> };
  const validTime = probSevereTime(json.validTime ?? "");
  if (!Number.isFinite(validTime) || !Array.isArray(json.features)) throw new Error("not a ProbSevere file");
  const objects: ProbSevereObject[] = [];
  for (const f of json.features) {
    const p = f.properties ?? {};
    const ring = f.geometry?.type === "Polygon" ? f.geometry.coordinates?.[0] : undefined;
    if (!ring || ring.length < 3 || p.ID === undefined) continue;
    const lon = ring.reduce((a, c) => a + c[0], 0) / ring.length;
    const lat = ring.reduce((a, c) => a + c[1], 0) / ring.length;
    objects.push({ id: String(p.ID), severe: pct(p.ProbSevere), hail: pct(p.ProbHail), wind: pct(p.ProbWind), tor: pct(p.ProbTor), ring, centre: { lat, lon } });
  }
  return { validTime, objects };
}

/** "20261208_20": the listing's hour for `t`. */
export function hourKey(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}`;
}

export class ProbSevereSource {
  private readonly bridge: Partial<ProbSevereBridge> | undefined;
  private readonly fetchFn: typeof fetch;

  constructor(
    bridge: Partial<ProbSevereBridge> | undefined = typeof window !== "undefined" ? window.awc?.radar : undefined,
    fetchFn: typeof fetch = (...a) => fetch(...a)
  ) {
    this.bridge = bridge;
    this.fetchFn = fetchFn;
  }

  private async get(file: string, hour?: string): Promise<string> {
    if (this.bridge?.fetchProbSevere) {
      const r = await this.bridge.fetchProbSevere(hour ? { file, hour } : { file });
      if (!r.ok) throw new Error(r.error);
      return r.text;
    }
    const res = await this.fetchFn(file ? PROXY + file : `${PROXY}?P=MRMS_PROBSEVERE_${hour}*`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  /** The newest file's name at `now`, or null when there's none in the last hour or so. */
  async newestName(now: number): Promise<string | null> {
    let names = this.names(await this.get("", hourKey(now)));
    if (!names.length || new Date(now).getUTCMinutes() < 10) names = [...names, ...this.names(await this.get("", hourKey(now - 3_600_000)))];
    return names.sort().pop() ?? null;
  }

  private names(listing: string): string[] {
    return [...new Set([...listing.matchAll(FILE)].map((m) => m[0]))];
  }

  /** The newest file, unless it's `after` or older than STALE_MS: then null. Throws when NCEP can't be reached. */
  async newest(now: number, after: string | null = null): Promise<{ name: string; read: ProbSevereRead } | null> {
    const name = await this.newestName(now);
    if (!name || name === after) return null;
    const m = /_(\d{8})_(\d{6})\.json$/.exec(name)!;
    if (now - probSevereTime(`${m[1]}_${m[2]}`) > STALE_MS) return null;
    return { name, read: parseProbSevere(await this.get(name)) };
  }
}
