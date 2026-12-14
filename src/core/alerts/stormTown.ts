/**
 * The town a storm is near, for its notification: "The storm is near Trio,
 * Alabama.", or, out in open country, "The storm is in Bibb County,
 * Alabama." Said with what it's about, the hail or the storm, so it isn't
 * heard as where the user is. A distance and a compass point say little to
 * someone who doesn't know the area; a town or county name is what they can
 * place, or look up, or pass on.
 *
 * Notifications only: the narration and the recorded clips stay as they are.
 *
 * Looked up from the Weather Service's points API at the storm's position,
 * never the user's, and only as the notification goes out. A slow or failed
 * lookup never holds a notification back: past TOWN_WAIT_MS it goes without.
 */
import type { LatLon, LocationInfo } from "../types";
import { isStateCode, stateName } from "../states";

/** Within this of a town, the storm is "near" it; farther, its county is named. */
export const NEAR_TOWN_MI = 10;
/** How long a notification may wait for its town. */
export const TOWN_WAIT_MS = 2000;

/** NWS's fallback when it can't name the county: its zone code, "ALC007". */
const ZONE_CODE = /^[A-Z]{2}[CZ]\d{3}$/;
/** Names that already say what they are, or need no word after them. */
const ALREADY_NAMED = /\b(county|parish|borough|census area|municipality|city)$|^city of\b/i;

/** What's where, and how its notification says so: "The hail is", "The rotation passed". */
export interface StormAt {
  coord: LatLon;
  lead: string;
}

/** "Alabama", "U.S. Virgin Islands": as it reads after a comma. */
function stateWords(code: string): string | null {
  if (!isStateCode(code)) return null;
  return stateName(code).replace(/^the /, "");
}

/** "Bibb County", "Orleans Parish"; Alaska's boroughs, D.C. and the territories as named. */
export function countyWords(name: string, state: string | null | undefined): string {
  const st = state?.trim().toUpperCase() ?? "";
  if (ALREADY_NAMED.test(name) || ["AK", "DC", "PR", "GU", "VI", "AS", "MP"].includes(st)) return name;
  return `${name} ${st === "LA" ? "Parish" : "County"}`;
}

/** The line for the notification, `lead` first, or null when there's nothing to name. */
export function townLine(info: LocationInfo, lead = "The storm is"): string | null {
  const city = info.city?.trim();
  if (city && city !== "Unknown" && info.distanceMi <= NEAR_TOWN_MI) {
    if (info.state === "DC") return `${lead} near ${city}, D.C.`;
    const st = stateWords(info.state);
    return `${lead} near ${st ? `${city}, ${st}` : city}.`;
  }
  const county = info.county?.trim();
  if (!county || ZONE_CODE.test(county)) return null;
  const code = info.countyState ?? info.state;
  if (code === "DC") return `${lead} in the District of Columbia.`;
  const st = stateWords(code);
  return `${lead} in ${countyWords(county, code)}${st ? `, ${st}` : ""}.`;
}

/**
 * A lookup that gives up after `waitMs`, answering null; the reverse
 * geocoder's own cache keeps a late answer for the next notification.
 */
export function townLookup(
  geocode: (at: LatLon) => Promise<LocationInfo>,
  waitMs: number = TOWN_WAIT_MS
): (where: StormAt | null | undefined) => Promise<string | null> {
  return async (where) => {
    if (!where) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
    try {
      const info = await Promise.race([geocode(where.coord), late]);
      return info ? townLine(info, where.lead) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** `body` with `line` put in after its first `after` lines, last by default; unchanged without one. */
export function withTown(body: string, line: string | null, after = Infinity): string {
  if (!line) return body;
  const lines = body ? body.split("\n") : [];
  lines.splice(Math.min(after, lines.length), 0, line);
  return lines.join("\n");
}
