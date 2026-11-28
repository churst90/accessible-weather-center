import type { Place } from "../types";

/** What fills in a place's forecast office when it isn't saved yet. */
export interface GridSource {
  ensureGrid(place: Place): Promise<Place>;
}

/** One forecast office and the places it covers. */
export interface Office {
  id: string;
  places: Place[];
}

/** Home's office first, then each favorite's, once each. A place whose
 *  office can't be found is left out. */
export async function officesFor(places: readonly Place[], weather: GridSource): Promise<Office[]> {
  const ordered = [...places].sort((a, b) => Number(!!b.isHome) - Number(!!a.isHome));
  const ready = await Promise.all(ordered.map((p) => (p.nwsGrid ? p : weather.ensureGrid(p).catch(() => p))));
  const out: Office[] = [];
  for (const p of ready) {
    const id = p.nwsGrid?.office;
    if (!id) continue;
    const hit = out.find((o) => o.id === id);
    if (hit) hit.places.push(p);
    else out.push({ id, places: [p] });
  }
  return out;
}
