import type { Place } from "../types";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { sectionUnits, type Afd, type AfdSection } from "./afd";
import type { AfdStore } from "./AfdStore";
import { officesFor, type GridSource } from "./offices";

/**
 * New forecast discussions at the offices of the places switched on for
 * them (F in Favorites, home included; off by default). One notice per
 * office, however many of the places it covers, saying which sections
 * changed: offices reissue every few hours, and what a listener wants to
 * know is whether to open it.
 *
 * The first discussion seen at an office is where it starts, not news: the
 * reader (T) is there for the one already out. An office left with no place
 * switched on is forgotten, so switching one on again starts afresh.
 *
 * App calls `poll` after each home alert update; AfdStore fetches an office
 * at most every five minutes.
 */

export interface AfdNotice {
  afd: Afd;
  /** The switched-on places the office covers, home first. Never empty. */
  places: Place[];
  /** The changed sections' titles, in the discussion's order. Never empty:
   *  a reissue that changes nothing isn't a notice. */
  changed: string[];
  /** Every section changed. */
  all: boolean;
}

export function watchedForAfd(places: readonly Place[]): Place[] {
  return places.filter((p) => p.watchAfd === true);
}

/** The sections whose text differs from the earlier issue's same-named
 *  section, or that it didn't have. The text, not the update note: an
 *  office's "...New AVIATION..." is sometimes left over from an earlier
 *  issue, and the table of point temperatures is redone without a word. */
export function changedSections(afd: Afd, prev: Afd): AfdSection[] {
  const before = new Map(prev.sections.map((s) => [s.name, sectionUnits(s).join("\n")]));
  return afd.sections.filter((s) => before.get(s.name) !== sectionUnits(s).join("\n"));
}

/** "aviation", but "Short Term Forecast Southcentral Alaska" keeps its
 *  capitals, which are places'. */
const inSentence = (title: string) => (/[A-Z]/.test(title.slice(1)) ? title : title[0].toLowerCase() + title.slice(1));

/** Past this many, the spoken notice names the first few and the count:
 *  it's said to decide whether to open the reader, not instead of it. */
export const SAID_SECTIONS = 3;

/** "Changed: aviation." "3 sections changed: aviation; marine; watches,
 *  warnings and advisories." Semicolons, since titles have commas and
 *  "and" in them. Spoken, more than SAID_SECTIONS: "6 of 7 sections
 *  changed: synopsis; aviation; marine; and 3 more." */
export function changedText(n: AfdNotice, spoken = false): string {
  if (n.all) return "Every section changed.";
  const names = n.changed.map(inSentence);
  if (names.length === 1) return `Changed: ${names[0]}.`;
  if (spoken && names.length > SAID_SECTIONS) {
    const rest = names.length - SAID_SECTIONS;
    return `${names.length} of ${n.afd.sections.length} sections changed: ${names.slice(0, SAID_SECTIONS).join("; ")}; and ${rest} more.`;
  }
  return `${names.length} sections changed: ${names.join("; ")}.`;
}

export function afdAnnouncement(n: AfdNotice): string {
  return `New forecast discussion from ${n.afd.officeName}, for ${placesText(n.places)}. ${changedText(n, true)}`;
}

export function afdToast(n: AfdNotice): { title: string; body: string; urgency: "normal" } {
  return {
    title: `Forecast discussion: ${n.afd.officeName}`,
    body: `${changedText(n)}\nFor ${placesText(n.places)}.`,
    urgency: "normal"
  };
}

export class AfdWatcher {
  /** The newest discussion seen at each office watched. */
  private seen = new Map<string, Afd>();
  private polling = false;

  constructor(
    private readonly store: Pick<AfdStore, "latest">,
    private readonly grids: GridSource
  ) {}

  /** The offices with a newer discussion than last time. A round still
   *  running when the next is asked for answers the later call with nothing. */
  async poll(places: readonly Place[]): Promise<AfdNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const offices = await officesFor(watchedForAfd(places), this.grids);
      const ids = new Set(offices.map((o) => o.id));
      for (const id of this.seen.keys()) if (!ids.has(id)) this.seen.delete(id);

      const latest = await Promise.all(offices.map((o) => this.store.latest(o.id).catch(() => null)));
      const out: AfdNotice[] = [];
      offices.forEach((o, i) => {
        const afd = latest[i];
        if (!afd) return; // tried again next poll
        const prev = this.seen.get(o.id);
        if (prev && afd.issued.getTime() <= prev.issued.getTime()) return;
        this.seen.set(o.id, afd);
        if (!prev) return;
        const changed = changedSections(afd, prev);
        if (changed.length === 0) return;
        out.push({ afd, places: o.places, changed: changed.map((s) => s.title), all: changed.length === afd.sections.length });
      });
      return out;
    } finally {
      this.polling = false;
    }
  }
}
