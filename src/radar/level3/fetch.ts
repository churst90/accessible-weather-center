/**
 * Fetches a radar's newest product: the storm tracking, mesocyclone, TVS,
 * hail or structure product from its latest scan, or one of its four lowest
 * sweeps' reflectivity, velocity or correlation coefficient (radial.ts).
 *
 * The files come from the NWS gateway (tgftp.nws.noaa.gov), which sends no
 * CORS headers. The desktop app asks its main process (window.awc.radar,
 * electron/main.ts); the browser goes through the /level3/ proxy on our own
 * origin, nginx in production and Vite in development. Both pass along the
 * Last-Modified of the file we already have, and the gateway answers a 304
 * until the next scan, so polling is cheap.
 *
 * electron/level3Gateway.ts has the twin of the product list below.
 */
import type { StormCell } from "./detections";
import type { RadialField } from "./radial";

export const LEVEL3_DIRS = {
  NST: "DS.58sti",
  NHI: "DS.p59hi",
  NTV: "DS.61tvs",
  NSS: "DS.p62ss",
  NMD: "DS.141md",
  N0Q: "DS.p94r0",
  N0U: "DS.p99v0",
  N0C: "DS.161c0",
  N1Q: "DS.p94r1",
  N2Q: "DS.p94r2",
  N3Q: "DS.p94r3",
  N1U: "DS.p99v1",
  N2U: "DS.p99v2",
  N3U: "DS.p99v3",
  N1C: "DS.161c1",
  N2C: "DS.161c2",
  N3C: "DS.161c3"
} as const;

export type Level3Name = keyof typeof LEVEL3_DIRS;

export type Level3FetchResult =
  | { ok: true; changed: false }
  | {
      ok: true;
      changed: true;
      bytes: Uint8Array;
      lastModified: string | null;
      /** Already read, from a source that holds its scans decoded (a Level II replay): the picture, or for NST the storms. Then `bytes` is empty. */
      field?: RadialField;
      cells?: StormCell[];
    }
  | { ok: false; error: string };

/** window.awc.radar. Mirrors electron/preload.ts. */
export interface RadarBridge {
  fetchLevel3(req: { site: string; product: string; since?: string | null; file?: string }): Promise<Level3FetchResult>;
  /** NOAA's ProbSevere (src/radar/probsevere). Absent in a build older than the page. */
  fetchProbSevere?: import("../probsevere/source").ProbSevereBridge["fetchProbSevere"];
}

const PROXY_PREFIX = "/level3";
const MAX_BYTES = 1_000_000;

/**
 * Which file: the newest ("sn.last"), one of the ring of past scans the
 * gateway keeps ("sn.0000" to "sn.0250", reused in turn), or "" for the
 * listing that dates them. electron/level3Gateway.ts has the twin.
 */
export type Level3File = "sn.last" | "" | `sn.${string}`;
const FILE = /^(sn\.last|sn\.\d{4}|)$/;

/** The proxy path for a radar's product, or null if it isn't one we fetch. */
export function level3ProxyPath(site: string, product: Level3Name, file: Level3File = "sn.last"): string | null {
  if (!/^[A-Za-z]{4}$/.test(site) || !Object.hasOwn(LEVEL3_DIRS, product) || !FILE.test(file)) return null;
  return `${PROXY_PREFIX}/${LEVEL3_DIRS[product]}/SI.${site.toLowerCase()}/${file}`;
}

/**
 * The newest copy of one product from one radar ("KPAH", "NMD"). Pass the
 * lastModified from the previous fetch as `since` to hear `changed: false`
 * until there's a new scan. Never throws.
 */
export async function fetchLevel3(
  site: string,
  product: Level3Name,
  since: string | null = null,
  bridge: RadarBridge | undefined = typeof window !== "undefined" ? window.awc?.radar : undefined,
  file: Level3File = "sn.last"
): Promise<Level3FetchResult> {
  if (bridge) {
    try {
      return await bridge.fetchLevel3(file === "sn.last" ? { site, product, since } : { site, product, since, file });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  const path = level3ProxyPath(site, product, file);
  if (!path) return { ok: false, error: "not a radar product" };
  try {
    const res = await fetch(path, {
      headers: since ? { "If-Modified-Since": since } : {},
      // Our own If-Modified-Since decides freshness, not the browser's cache.
      cache: "no-store",
      signal: AbortSignal.timeout(20_000)
    });
    if (res.status === 304) return { ok: true, changed: false };
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return { ok: false, error: "too large" };
    return { ok: true, changed: true, bytes, lastModified: res.headers.get("Last-Modified") };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
