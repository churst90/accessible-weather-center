/**
 * Where the newest NEXRAD Level III products live: the NWS gateway's
 * tgftp server, one directory per product, one per radar, the newest file
 * always named sn.last. It is updated within about a minute of each scan.
 *
 * The server sends no CORS headers, so the desktop app fetches it here in
 * main and the web build through the /level3/ proxy on our own origin
 * (deploy/nginx/weather.codyhurst.com.conf). It answers If-Modified-Since
 * with a 304, which keeps a 30-second poll down to a header exchange
 * between scans. src/radar/level3/fetch.ts keeps a twin of the product list.
 */

export const LEVEL3_GATEWAY = "https://tgftp.nws.noaa.gov/SL.us008001/DF.of/DC.radar";

/** The radar's detections and pictures, by the short names the AWS archive uses. */
export const LEVEL3_DIRS = {
  /** 58, storm tracking. */
  NST: "DS.58sti",
  /** 59, hail. */
  NHI: "DS.p59hi",
  /** 61, tornado vortex signatures. */
  NTV: "DS.61tvs",
  /** 62, storm structure. */
  NSS: "DS.p62ss",
  /** 141, mesocyclones. */
  NMD: "DS.141md",
  /** 94, reflectivity, lowest tilt. */
  N0Q: "DS.p94r0",
  /** 99, velocity, lowest tilt. */
  N0U: "DS.p99v0",
  /** 161, correlation coefficient, lowest tilt. */
  N0C: "DS.161c0"
} as const;

export type Level3Name = keyof typeof LEVEL3_DIRS;

/** Bigger than any product we fetch (correlation, the largest, is about 140 KB); a file past this is not one. */
export const LEVEL3_MAX_BYTES = 1_000_000;

/**
 * The path of a radar's newest product under the gateway, or null when the
 * radar or product isn't one we fetch. Radars are four letters, the way
 * api.weather.gov names them ("KLSX", "PAHG", "TJUA").
 */
export function level3Path(site: unknown, product: unknown): string | null {
  if (typeof site !== "string" || !/^[A-Za-z]{4}$/.test(site)) return null;
  if (typeof product !== "string" || !Object.hasOwn(LEVEL3_DIRS, product)) return null;
  return `/${LEVEL3_DIRS[product as Level3Name]}/SI.${site.toLowerCase()}/sn.last`;
}
