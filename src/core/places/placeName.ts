import type { Place } from "../types";

/** The longest name a place can be given. */
export const LABEL_MAX = 40;

type Town = Pick<Place, "name"> & Partial<Pick<Place, "state">>;
type Named = Town & Pick<Place, "label">;

/** The town and state: "Norman, OK". What the place really is, whatever
 *  it's called. */
export function townName(p: Town): string {
  return [p.name, p.state].filter(Boolean).join(", ");
}

/** What the user calls it, or the town and state: "Mom's house", "Norman, OK". */
export function fullName(p: Named): string {
  return p.label || townName(p);
}

/** What the user calls it, or the town alone: "Mom's house", "Norman". */
export function shortName(p: Named): string {
  return p.label || p.name;
}

/** A name as typed or stored, made fit to keep: null when there's nothing
 *  in it. */
export function cleanLabel(text: unknown): string | null {
  if (typeof text !== "string") return null;
  return text.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX).trim() || null;
}

/** The other place already going by this name, in any letter case. */
export function nameTaken(places: readonly Place[], id: string, label: string): Place | null {
  const want = label.toLowerCase();
  return places.find((p) => p.id !== id && [p.label, p.name, townName(p)].some((n) => n?.toLowerCase() === want)) ?? null;
}
