import type { LatLon } from "../core/types";
import { haversineMiles } from "../core/radar/TileMath";
import { stateName } from "../core/states";
import { isFileOrigin, nwrStatusUrl } from "./nwrEndpoints";
import { NWR_TRANSMITTERS } from "./nwrTransmitters";

/**
 * The NOAA Weather Radio stations that can be played.
 *
 * weatherUSA relays receivers run by volunteers, about a tenth of the
 * Weather Service's transmitters, and the list changes as they come and go.
 * Its status page says which are streaming now; `BUNDLED_MOUNTS` stands in
 * until that has been read. Its names for them are often missing or wrong,
 * so where each one is comes from the Weather Service's own transmitter
 * list, by call sign (nwrTransmitters.ts).
 */
export interface NwrStation {
  /** The stream's name at weatherUSA: a call sign, with a suffix where a
   *  transmitter has had more than one receiver, "KEC55_2". */
  callSign: string;
  /** Empty when the call sign isn't in the Weather Service's list. */
  city: string;
  state: string;
  coord: LatLon | null;
  /** "Spanish" or "Marine", for a transmitter that carries only that. */
  only?: string;
}

/** What was streaming on 2026-12-26. */
const BUNDLED_MOUNTS =
  "KDO94 KEB98 KEC42 KEC49 KEC55_2 KEC56_3 KEC60 KEC61_2 KEC63 KEC65 KEC73 KEC74 KEC76 KEC83 KEC92 KGG68 KGG95 KHB31 " +
  "KHB32 KHB33_2 KHB35_3 KHB36_A KHB37 KHB37_3 KHB41_2 KHB46 KID77_3 KIG76 KIG78_2 KIG78_3 KIG86 KIG98 KIH28_3 KIH35 " +
  "KIH41 KIH42 KIH61 KIH62_2 KJY85 KWN34 KWO37 KWO39_2 KWO39_4 KXI58 KXI87 KZZ41 KZZ55 KZZ57 KZZ58 KZZ69 WNG538 WNG572 " +
  "WNG641 WNG644 WNG648 WNG651 WNG674 WNG676 WNG712 WNG736 WWF34 WWF35 WWF56_2 WWF64 WWF76 WWG20 WWG49 WWG75 WXJ21 WXJ23 " +
  "WXJ40 WXJ73 WXJ76 WXJ84 WXJ87 WXJ88 WXJ96_2 WXK24 WXK27 WXK30 WXK36 WXK36_2 WXK38_2 WXK47 WXK58 WXK63 WXK65 WXK74 " +
  "WXK76 WXK81 WXK83 WXK85 WXK86 WXK89 WXK96 WXK97 WXL28 WXL34 WXL56 WXL57 WXL58 WXL58_2 WXL60_A WXL78 WXL86 WXL87 WXL92 " +
  "WXL93 WXM20 WXM32 WXM45 WXM49 WXM60 WXM61 WXM66 WXN99 WZ2527";

const transmitters = new Map(
  NWR_TRANSMITTERS.split("\n").map((line) => {
    const [callSign, city, state, lat, lon, only] = line.split("|");
    return [callSign, { city, state, coord: { lat: Number(lat), lon: Number(lon) }, ...(only ? { only } : {}) }] as const;
  })
);

/** "KEC55" of "KEC55_2". */
const baseSign = (callSign: string) => callSign.split("_")[0];

/** A stream by its name, whether or not it's on the air. */
export function stationFor(callSign: string): NwrStation {
  const t = transmitters.get(baseSign(callSign).toUpperCase());
  return t ? { callSign, ...t } : { callSign, city: "", state: "", coord: null };
}

let stations: readonly NwrStation[] = BUNDLED_MOUNTS.split(" ").map(stationFor);

/** Every station that can be played, as last read. */
export function nwrStations(): readonly NwrStation[] {
  return stations;
}

/** Miles from `from`, or null when either place isn't known. */
export function stationMiles(s: NwrStation, from: LatLon | null | undefined): number | null {
  return s.coord && from ? haversineMiles(s.coord, from) : null;
}

/** Nearest first; stations with no known place last. */
export function stationsByDistance(from: LatLon): NwrStation[] {
  return stations
    .map((s) => ({ s, miles: stationMiles(s, from) ?? Infinity }))
    .sort((a, b) => (a.miles === b.miles ? a.s.callSign.localeCompare(b.s.callSign) : a.miles - b.miles))
    .map((x) => x.s);
}

/** The nearest station that carries the ordinary broadcast. */
export function nearestStation(from: LatLon): NwrStation | null {
  return stationsByDistance(from).find((s) => s.coord && !s.only) ?? null;
}

/** "Minneapolis and St. Paul, Minnesota", "El Paso, Texas, in Spanish", or
 *  empty for a station whose place isn't known. */
export function stationPlace(s: NwrStation): string {
  if (!s.city) return "";
  const state = s.state === "DC" ? "D.C." : stateName(s.state);
  const only = s.only === "Spanish" ? ", in Spanish" : s.only === "Marine" ? ", marine forecasts" : "";
  return `${s.city}, ${state}${only}`;
}

/** "KEC65". The suffix is said only when two receivers carry the same
 *  transmitter: "KIG78, stream 2". */
export function stationSign(s: NwrStation): string {
  const [base, suffix] = s.callSign.split("_");
  const shared = stations.some((o) => o.callSign !== s.callSign && baseSign(o.callSign) === base);
  return suffix && shared ? `${base}, stream ${suffix}` : base;
}

/** The call signs streaming now, from Icecast's status page. Throws on text
 *  that isn't one. weatherUSA's sometimes has `"title": - ,`, which isn't
 *  JSON. One stream alone comes as an object, not a list. */
export function parseNwrStatus(text: string): string[] {
  const data = JSON.parse(text.replace(/"title":\s*-\s*([,}])/g, '"title":null$1')) as {
    icestats?: { source?: Array<{ listenurl?: string }> | { listenurl?: string } };
  };
  return [data.icestats?.source ?? []].flat().flatMap((s) => {
    const m = /\/NWR\/([A-Z0-9_]{1,16})\.mp3$/.exec(s.listenurl ?? "");
    return m ? [m[1]] : [];
  });
}

/**
 * Read which stations are streaming now. The desktop app asks the main
 * process, since weatherUSA sends no CORS header; the web build asks its
 * own proxy (nwrEndpoints.ts). On a failure the list stays as it was, and
 * the reason is returned; null is success.
 */
export async function refreshNwrStations(): Promise<string | null> {
  try {
    const text = await statusText();
    const mounts = parseNwrStatus(text);
    if (mounts.length === 0) return "no stations listed";
    stations = [...new Set(mounts)].map(stationFor);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

async function statusText(): Promise<string> {
  const bridge = window.awc?.fetchNwrStatus;
  if (bridge) {
    const r = await bridge();
    if (!r.ok) throw new Error(r.error);
    return r.text;
  }
  if (isFileOrigin()) throw new Error("not available in this build");
  const res = await fetch(nwrStatusUrl());
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
