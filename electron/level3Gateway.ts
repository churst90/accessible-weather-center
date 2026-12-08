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
  N0C: "DS.161c0",
  /** The next three tilts' reflectivity, velocity and correlation coefficient, for how high debris goes. */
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

/** Bigger than any product we fetch (correlation, the largest, is about 140 KB); a file past this is not one. */
export const LEVEL3_MAX_BYTES = 1_000_000;

/**
 * Which file: the newest ("sn.last"), one of the ring of past scans the
 * gateway keeps, about a day's worth ("sn.0000" to "sn.0250", reused in
 * turn), or "" for the directory's listing, which dates each of them.
 */
export const LEVEL3_FILE = /^(sn\.last|sn\.\d{4}|)$/;

/**
 * The path of a radar's product under the gateway, or null when the radar,
 * product or file isn't one we fetch. Radars are four letters, the way
 * api.weather.gov names them ("KLSX", "PAHG", "TJUA").
 */
export function level3Path(site: unknown, product: unknown, file: unknown = "sn.last"): string | null {
  if (typeof site !== "string" || !/^[A-Za-z]{4}$/.test(site)) return null;
  if (typeof product !== "string" || !Object.hasOwn(LEVEL3_DIRS, product)) return null;
  if (typeof file !== "string" || !LEVEL3_FILE.test(file)) return null;
  return `/${LEVEL3_DIRS[product as Level3Name]}/SI.${site.toLowerCase()}/${file}`;
}
