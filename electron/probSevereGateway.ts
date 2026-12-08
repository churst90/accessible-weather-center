/**
 * Where NOAA's ProbSevere storm chances live: NCEP's MRMS server, a new
 * GeoJSON file about every two minutes, kept a day. The server sends no
 * CORS headers, so the desktop app fetches it here in main and the web
 * build through the /probsevere/ proxy on our own origin
 * (deploy/nginx/weather.codyhurst.com.conf). The listing is filtered to one
 * hour's files (Apache's `?P=`), about a kilobyte, rather than the whole
 * day's 130. src/radar/probsevere/source.ts reads the same names.
 */

export const PROBSEVERE_BASE = "https://mrms.ncep.noaa.gov/ProbSevere/PROBSEVERE/";

/** Bigger than any day's file (a quiet day's is about 20 KB); a file past this is not one. */
export const PROBSEVERE_MAX_BYTES = 5_000_000;

/** One file, as NCEP names them. */
export const PROBSEVERE_FILE = /^MRMS_PROBSEVERE_\d{8}_\d{6}\.json$/;
/** One hour of the listing, "20261208_20". */
export const PROBSEVERE_HOUR = /^\d{8}_\d{2}$/;

/**
 * The path under PROBSEVERE_BASE for a file, or for one hour's listing when
 * `file` is "", or null when either isn't one we fetch.
 */
export function probSeverePath(file: unknown, hour: unknown): string | null {
  if (typeof file !== "string") return null;
  if (file === "") return typeof hour === "string" && PROBSEVERE_HOUR.test(hour) ? `?P=MRMS_PROBSEVERE_${hour}*` : null;
  return PROBSEVERE_FILE.test(file) ? file : null;
}
