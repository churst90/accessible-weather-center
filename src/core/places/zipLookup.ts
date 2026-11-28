import type { Place } from "../types";

/**
 * Resolve a US 5-digit ZIP code into a Place using Zippopotam.us. This is a
 * free, key-less public endpoint that returns place name, state abbreviation,
 * and lat/lon — everything we need to seed an NWS lookup.
 *
 * Throws on invalid ZIP or network failure so callers can surface a readable
 * error to the user.
 */
/** A field of the coordinates form, for pointing an error at it. */
export type CoordinateField = "lat" | "lon" | "city" | "state";

/**
 * A place from coordinates typed by hand: the way in when the ZIP lookup
 * can't be reached, or for a place with no ZIP. Needs no network. The
 * city and state are asked for because every scene says "City, ST".
 */
export function placeFromCoordinates(input: { lat: string; lon: string; city: string; state: string }):
  | { place: Place }
  | { field: CoordinateField; message: string } {
  const num = (t: string) => (t.trim() === "" ? Number.NaN : Number(t.trim()));
  const lat = num(input.lat);
  const lon = num(input.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { field: "lat", message: "Latitude must be a number from -90 to 90, such as 39.74." };
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { field: "lon", message: "Longitude must be a number from -180 to 180, such as -104.99. West is negative." };
  }
  const city = input.city.trim();
  if (city === "") return { field: "city", message: "Enter the city or town name." };
  const state = input.state.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) return { field: "state", message: "Enter the two letter state abbreviation, such as CO." };
  const r = (n: number) => Math.round(n * 1e4) / 1e4;
  return {
    place: { id: `coord_${r(lat)}_${r(lon)}`, name: city, state, coord: { lat: r(lat), lon: r(lon) } },
  };
}

export async function resolveZipToPlace(zip: string): Promise<Place> {
  const trimmed = zip.trim();
  if (!/^\d{5}$/.test(trimmed)) {
    throw new Error("ZIP must be five digits.");
  }
  let res: Response;
  try {
    res = await fetch(`https://api.zippopotam.us/us/${trimmed}`);
  } catch {
    // fetch's own message is "Failed to fetch", which says nothing.
    throw new Error("Could not reach the ZIP code lookup. Check your internet connection.");
  }
  if (res.status === 404) {
    throw new Error(`ZIP ${trimmed} not found.`);
  }
  if (!res.ok) {
    throw new Error(`ZIP lookup failed (${res.status}).`);
  }
  const json = (await res.json()) as ZipResponse;
  const first = json.places?.[0];
  if (!first) {
    throw new Error(`ZIP ${trimmed} returned no places.`);
  }
  return {
    id: `zip_${trimmed}`,
    name: first["place name"],
    state: first["state abbreviation"],
    coord: {
      lat: Number(first.latitude),
      lon: Number(first.longitude)
    }
  };
}

interface ZipResponse {
  "post code": string;
  places: Array<{
    "place name": string;
    "state abbreviation": string;
    latitude: string;
    longitude: string;
  }>;
}
