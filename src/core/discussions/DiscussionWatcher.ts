import type { Place } from "../types";
import type { Settings } from "../settings/SettingsStore";
import { placesText } from "../alerts/FavoriteAlertWatcher";
import { formatLocalTime } from "../time";
import { covers, discussionKey, parseDiscussion, type Discussion, type DiscussionKind } from "./discussion";

/**
 * Mesoscale discussions that cover the user's places.
 *
 * Home's are told unless the user turns them off; a favorite's only once
 * the user switches it on (D in Favorites). Only discussions whose polygon
 * covers the place: one for "portions of Texas into Oklahoma" is not news
 * in Dallas if the polygon stops at the Red River.
 *
 * Each discussion is told once per place, however often it is re-sent: WPC
 * re-sends a discussion under the same number to fix a typo. A place
 * switched off and on again starts afresh, as warnings at favorites do.
 * Discussions still in effect when the app starts are told then, because
 * they are as much news to someone who just opened it as a new one.
 *
 * App calls `poll` after each home alert update. The lists are fetched at
 * most every `FETCH_EVERY_MS`, and a product's text only once; between
 * fetches the discussions already read are checked against the places, so a
 * place switched on is told within a poll, not a fetch.
 */

/** Where NWS files each center's discussions: SPC's under SWO/MCD, WPC's
 *  under FFG/MPD (listed as "Flash Flood Guidance", which they are not). */
export const DISCUSSION_LISTS: ReadonlyArray<{ type: string; location: string }> = [
  { type: "SWO", location: "MCD" },
  { type: "FFG", location: "MPD" }
];

export interface DiscussionSource {
  listProducts(type: string, location: string): Promise<Array<{ id: string; issued: Date | null }>>;
  getProductText(id: string): Promise<string>;
}

export interface DiscussionPrefs {
  /** Discussions covering home. */
  home: boolean;
  /** The kinds to tell. A discussion of any other kind is always told. */
  kinds: Record<Exclude<DiscussionKind, "other">, boolean>;
}

export interface DiscussionNotice {
  discussion: Discussion;
  /** The watched places it covers that haven't been told it, in list
   *  order. Never empty: a discussion covering none isn't a notice. */
  places: Place[];
}

export function discussionPrefs(s: Settings): DiscussionPrefs {
  return {
    home: s.discussionsHome,
    kinds: { severe: s.discussionsSevere, winter: s.discussionsWinter, rain: s.discussionsRain }
  };
}

export const FETCH_EVERY_MS = 2 * 60_000;
/** Only products this recent are read: no discussion runs longer. */
const LOOKBACK_MS = 8 * 60 * 60_000;
/** A discussion with no Valid line is taken to run this long. */
const DEFAULT_SPAN_MS = 3 * 60 * 60_000;

/** The places whose discussions are told: home if on, then favorites switched on. */
export function watchedPlaces(places: readonly Place[], prefs: DiscussionPrefs): Place[] {
  return places.filter((p) => (p.isHome ? prefs.home : p.watchDiscussions === true));
}

export function wantsKind(kind: DiscussionKind, prefs: DiscussionPrefs): boolean {
  return kind === "other" || prefs.kinds[kind];
}

export function endsAt(d: Discussion): Date {
  return d.validUntil ?? new Date(d.issued.getTime() + DEFAULT_SPAN_MS);
}

/** "Mesoscale discussion 423", or WPC's "Precipitation discussion 1594". */
export function discussionName(d: Discussion): string {
  return `${d.center === "WPC" ? "Precipitation" : "Mesoscale"} discussion ${d.number}`;
}

function chanceText(d: Discussion): string {
  return d.watchChance === null ? "" : `, ${d.watchChance} percent chance of a watch`;
}

function untilText(d: Discussion, timeZone: string | null | undefined): string {
  return `Until ${formatLocalTime(endsAt(d), timeZone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}`;
}

/** What and where, first: "Mesoscale discussion 423 for Norman, OK:
 *  Severe potential, Tornado Watch likely, 95 percent chance of a watch." */
export function discussionHeadline(n: DiscussionNotice): string {
  return `${discussionName(n.discussion)} for ${placesText(n.places)}: ${n.discussion.concerning}${chanceText(n.discussion)}.`;
}

/** The headline and until when: one in Map Navigation's list. */
export function discussionBrief(n: DiscussionNotice): string {
  return `${discussionHeadline(n)} ${untilText(n.discussion, n.places[0].timeZone)}.`;
}

/** The headline, then until when and the forecaster's summary. */
export function discussionAnnouncement(n: DiscussionNotice): string {
  const d = n.discussion;
  return `${discussionBrief(n)}${d.summary ? ` ${d.summary}` : ""}`;
}

/** All of it, for Enter in Map Navigation: the headline, until when, the
 *  areas, then the forecaster's discussion in full. */
export function discussionDetail(n: DiscussionNotice): string {
  const d = n.discussion;
  const areas = d.areas ? ` Areas affected: ${d.areas}.` : "";
  const body = d.discussion || d.summary;
  return `${discussionBrief(n)}${areas}${body ? ` ${body.replace(/\n\n/g, " ")}` : ""}`;
}

export function discussionToast(n: DiscussionNotice): { title: string; body: string; urgency: "normal" } {
  const d = n.discussion;
  const chance = d.watchChance === null ? [] : [`${d.watchChance} percent chance of a watch.`];
  return {
    title: `${discussionName(d)}: ${d.concerning}`,
    body: [...chance, `${untilText(d, n.places[0].timeZone)}.`, `For ${placesText(n.places)}.`].join("\n"),
    urgency: "normal"
  };
}

export class DiscussionWatcher {
  /** Product ids read from each list, whether or not they parsed, so none
   *  is fetched twice. Per list: each list forgets only its own ids. */
  private read = new Map<string, Set<string>>();
  /** Discussions still in effect, by center and number. */
  private kept = new Map<string, Discussion>();
  /** For each discussion, the places it has been told at. */
  private told = new Map<string, Set<string>>();
  private lastFetch = -Infinity;
  private polling = false;

  constructor(
    private readonly source: DiscussionSource,
    private readonly now: () => number = Date.now
  ) {}

  /** The discussions newly covering a watched place. A round still running
   *  when the next is asked for answers the later call with nothing. */
  async poll(places: readonly Place[], prefs: DiscussionPrefs): Promise<DiscussionNotice[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      if (this.now() - this.lastFetch >= FETCH_EVERY_MS) {
        this.lastFetch = this.now();
        await Promise.all(DISCUSSION_LISTS.map((l) => this.fetchList(l.type, l.location)));
      }
      return this.notices(watchedPlaces(places, prefs), prefs);
    } finally {
      this.polling = false;
    }
  }

  private async fetchList(type: string, location: string): Promise<void> {
    let list: Array<{ id: string; issued: Date | null }>;
    try {
      list = await this.source.listProducts(type, location);
    } catch {
      return; // tried again at the next fetch
    }
    const key = `${type}/${location}`;
    const read = this.read.get(key) ?? new Set<string>();
    this.read.set(key, read);
    const since = this.now() - LOOKBACK_MS;
    const recent = list.filter((p) => p.issued !== null && p.issued.getTime() >= since && !read.has(p.id));
    // Oldest first, so a re-send replaces the first copy rather than the reverse.
    recent.sort((a, b) => a.issued!.getTime() - b.issued!.getTime());
    for (const p of recent) {
      let text: string;
      try {
        text = await this.source.getProductText(p.id);
      } catch {
        continue; // not marked read, so tried again
      }
      read.add(p.id);
      const d = parseDiscussion(text, p.issued);
      if (d) this.kept.set(discussionKey(d), d);
    }
    // Forget ids that have left the list: they'll never be offered again.
    const listed = new Set(list.map((p) => p.id));
    for (const id of read) if (!listed.has(id)) read.delete(id);
  }

  /**
   * Every discussion in effect that covers a watched place, with all the
   * places it covers, newest first: for reading them again. Tells nothing,
   * and fetches nothing; what the last poll read.
   */
  inEffect(places: readonly Place[], prefs: DiscussionPrefs): DiscussionNotice[] {
    this.prune();
    const watched = watchedPlaces(places, prefs);
    const out: DiscussionNotice[] = [];
    for (const d of this.kept.values()) {
      if (!wantsKind(d.kind, prefs)) continue;
      const at = watched.filter((p) => covers(d.polygon, p.coord));
      if (at.length > 0) out.push({ discussion: d, places: at });
    }
    return out.sort((a, b) => b.discussion.issued.getTime() - a.discussion.issued.getTime());
  }

  /** Forget discussions that have ended, and whom they were told to. */
  private prune(): void {
    const now = this.now();
    for (const [key, d] of this.kept) {
      if (endsAt(d).getTime() <= now) {
        this.kept.delete(key);
        this.told.delete(key);
      }
    }
  }

  private notices(watched: readonly Place[], prefs: DiscussionPrefs): DiscussionNotice[] {
    this.prune();
    const ids = new Set(watched.map((p) => p.id));
    // A place no longer watched starts afresh if it's switched on again.
    for (const at of this.told.values()) for (const id of at) if (!ids.has(id)) at.delete(id);

    const out: DiscussionNotice[] = [];
    for (const [key, d] of this.kept) {
      if (!wantsKind(d.kind, prefs)) continue;
      const at = this.told.get(key) ?? new Set<string>();
      const fresh = watched.filter((p) => !at.has(p.id) && covers(d.polygon, p.coord));
      if (fresh.length === 0) continue;
      for (const p of fresh) at.add(p.id);
      this.told.set(key, at);
      out.push({ discussion: d, places: fresh });
    }
    return out.sort((a, b) => a.discussion.issued.getTime() - b.discussion.issued.getTime());
  }
}
