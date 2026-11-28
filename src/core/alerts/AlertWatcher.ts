import type { Place, WeatherAlert } from "../types";
import type { WeatherService } from "../weather/WeatherService";

/**
 * NWS active-alert poller — the Tier 1 (authoritative) alert source.
 *
 * Mirrors StormScanner's shape: one service owns the polling loop and the
 * seen-id bookkeeping, the UI just subscribes. This used to live inline in
 * an App.tsx effect, where it captured the boot-time home place and never
 * noticed home changes — the highest-stakes bug of the 2026-08 audit.
 * Here, `setPlace()` is the single re-pointing seam (App calls it from the
 * same places-store subscription that re-points the scheduler and the
 * storm scanner), and it resets the seen-set so alerts already active at
 * the new home are surfaced as fresh.
 *
 * What "fresh" means: an alert id not seen on the previous poll for this
 * place, unless it is a reissue that changes nothing the user acts on. NWS
 * mints a new id for every update, so an advisory reissued every few hours
 * used to sound, toast and announce as if it were new each time. A message
 * that `references` one already seen is classed by what changed (see
 * `AlertChange`); only "continued" ones leave `fresh`. Fresh alerts are what
 * the UI announces, plays tones for and fires OS notifications about; the
 * full list is what the Alerts scene and the ticker render.
 */

/** What a fresh alert is, relative to anything it updates. */
export type AlertChange =
  /** Nothing it updates was seen here (or what it updates was forgotten). */
  | "new"
  /** It now ends later, or no longer has an end. */
  | "extended"
  /** Anything about the threat rose: severity, certainty, urgency, or an
   *  NWS impact tag such as tornadoDamageThreat. */
  | "upgraded"
  /** A different event: a Watch became a Warning, or a Tornado Warning
   *  became a Severe Thunderstorm Warning. Neither direction is quiet. */
  | "replaced"
  /** NWS ended it early. */
  | "cancelled"
  /** An Update that changes none of that. The only class that is quiet. */
  | "continued";

/** A fresh alert's class, and for an upgrade the event it replaced. */
export interface FreshChange {
  kind: Exclude<AlertChange, "continued">;
  /** For "replaced", the event it replaced. */
  fromEvent?: string;
}

export interface AlertUpdate {
  /** All currently-active alerts for the watched place. */
  alerts: WeatherAlert[];
  /** Alerts not present on the previous poll (or active at a newly-set home),
   *  minus reissues that change nothing. */
  fresh: WeatherAlert[];
  /** How each fresh alert relates to what it updates, by id. */
  changes: ReadonlyMap<string, FreshChange>;
  /** Updates of alerts already reported that change nothing above. */
  continued: WeatherAlert[];
  /** Alerts on the previous poll that are gone now because their time ran
   *  out. Not ones NWS replaced or cancelled: those arrive as fresh. */
  ended: WeatherAlert[];
  /** True while any active alert is Severe or Extreme. */
  severeActive: boolean;
}

/** A Cancel keeps the severity of what it cancels, and must not interrupt
 *  the rotation or keep the severe state up. */
export function isSevereAlert(a: WeatherAlert): boolean {
  return a.messageType !== "Cancel" && (a.severity === "Extreme" || a.severity === "Severe");
}

const SEVERITY_RANK: Record<string, number> = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 };
const CERTAINTY_RANK: Record<string, number> = { Observed: 4, Likely: 3, Possible: 2, Unlikely: 1 };
const URGENCY_RANK: Record<string, number> = { Immediate: 4, Expected: 3, Future: 2, Past: 1 };
/** NWS impact-tag values, lowest first. Unknown values rank above all of
 *  these, so a tag NWS adds later reads as a rise rather than nothing. */
const TAG_ORDER = ["NONE", "RADAR INDICATED", "POSSIBLE", "BASE", "OBSERVED", "CONSIDERABLE", "DESTRUCTIVE", "CATASTROPHIC"];

const ENDED_GRACE_MS = 60_000;

const LOUDNESS: Record<FreshChange["kind"], number> = { cancelled: 0, extended: 1, new: 2, upgraded: 3, replaced: 4 };

export function severityRank(s: WeatherAlert["severity"]): number {
  return SEVERITY_RANK[s] ?? 0;
}

function tagRank(v: string | undefined): number {
  if (!v) return -1;
  const i = TAG_ORDER.indexOf(v);
  return i < 0 ? TAG_ORDER.length : i;
}

function threatRose(prior: WeatherAlert, next: WeatherAlert): boolean {
  const rose = (r: Record<string, number>, a: string, b: string) => (r[b] ?? 0) > (r[a] ?? 0);
  if (rose(SEVERITY_RANK, prior.severity, next.severity)) return true;
  if (rose(CERTAINTY_RANK, prior.certainty, next.certainty)) return true;
  if (rose(URGENCY_RANK, prior.urgency, next.urgency)) return true;
  const tags = { ...prior.threatTags, ...next.threatTags };
  return Object.keys(tags).some((k) => tagRank(next.threatTags?.[k]) > tagRank(prior.threatTags?.[k]));
}

/** When the hazard ends, in ms; null for until further notice. */
function endOf(a: WeatherAlert): number | null {
  return a.ends ? a.ends.getTime() : null;
}

/**
 * How `next` differs from `prior`, the message it updates.
 *
 * "continued" silences a message, so everything else fails toward being
 * heard: any rise in severity, certainty, urgency or an impact tag is an
 * upgrade, and only a CAP "Update" (or a message with no type) can be quiet.
 */
export function classifyUpdate(prior: WeatherAlert, next: WeatherAlert): AlertChange {
  if (next.messageType === "Cancel") return "cancelled";
  if (next.event !== prior.event) return "replaced";
  if (threatRose(prior, next)) return "upgraded";
  if (next.messageType && next.messageType !== "Update") return "new";
  const before = endOf(prior);
  const after = endOf(next);
  // An end that moved later, or one that became "until further notice".
  // An alert that never had an end and still has none is not extended: its
  // `expires` is the message's lapse time and moves on every reissue.
  if (before !== null && (after === null || after > before)) return "extended";
  return "continued";
}

export class AlertWatcher {
  private place: Place | null = null;
  private seenIds = new Set<string>();
  /** Every alert reported at this place, by id, so a later message can be
   *  matched to the one it `references`. Dropped once its time has passed. */
  private known = new Map<string, WeatherAlert>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(u: AlertUpdate) => void>();
  private generation = 0;

  constructor(
    private readonly weather: WeatherService,
    private readonly pollMs = 60_000
  ) {}

  subscribe(fn: (u: AlertUpdate) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Begin polling. Safe to call repeatedly; no-ops while running. */
  start(place: Place): void {
    if (this.timer) return;
    this.place = place;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), this.pollMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.generation++;
  }

  /** Re-point at a new home. Clears the seen-set so alerts already in
   *  effect there announce as fresh — the user must never silently sit
   *  inside a warning they weren't told about. */
  setPlace(place: Place, refreshNow = true): void {
    if (this.place && this.place.id === place.id) return;
    this.place = place;
    this.seenIds.clear();
    this.known.clear();
    this.generation++;
    // FavoriteAlertWatcher polls its watchers together with check(), so a
    // refresh of its own here would race that and report alerts twice.
    if (refreshNow) void this.refresh();
  }

  /**
   * Compared with every earlier message it names that is still remembered,
   * the loudest result wins: one message can merge several, and it is quiet
   * only if it is quiet against all of them. None remembered: "new".
   */
  private changeOf(a: WeatherAlert): FreshChange | "continued" {
    const priors = (a.references ?? []).flatMap((id) => this.known.get(id) ?? []);
    if (a.messageType === "Cancel") {
      return { kind: "cancelled" };
    }
    if (priors.length === 0) return { kind: "new" };
    let best: FreshChange | "continued" = "continued";
    for (const prior of priors) {
      const kind = classifyUpdate(prior, a);
      if (kind === "continued") continue;
      const c: FreshChange = kind === "replaced" ? { kind, fromEvent: prior.event } : { kind };
      if (best === "continued" || LOUDNESS[c.kind] > LOUDNESS[best.kind]) best = c;
    }
    return best;
  }

  /**
   * Which alerts from the previous poll have run out.
   *
   * An alert that leaves the feed has not necessarily ended. NWS drops a
   * message when a newer one replaces it, and a feed hiccup can drop
   * everything. So it counts only when nothing current references it and its
   * time is up: the hazard's end if NWS gave one, else the message's expiry.
   * A minute's grace covers NWS removing it a little early. One already
   * reported cancelled does not end a second time.
   */
  private endedSince(current: readonly WeatherAlert[], now: number): WeatherAlert[] {
    const present = new Set(current.map((a) => a.id));
    const referenced = new Set(current.flatMap((a) => a.references ?? []));
    // Already told as cancelled; the all-clear must not sound twice.
    for (const k of this.known.values()) if (k.messageType === "Cancel") for (const r of k.references ?? []) referenced.add(r);
    const ended: WeatherAlert[] = [];
    for (const id of this.seenIds) {
      if (present.has(id) || referenced.has(id)) continue;
      const a = this.known.get(id);
      if (!a || a.messageType === "Cancel") continue;
      const end = a.ends ?? a.expires;
      if (end && end.getTime() <= now + ENDED_GRACE_MS) ended.push(a);
    }
    return ended;
  }

  async refresh(): Promise<void> {
    const update = await this.check();
    if (update) for (const fn of this.listeners) fn(update);
  }

  /** One poll, returned rather than sent to subscribers; null when there
   *  is no place, the fetch failed, or the place changed meanwhile. */
  async check(): Promise<AlertUpdate | null> {
    const place = this.place;
    if (!place) return null;
    const gen = this.generation;
    let alerts: WeatherAlert[];
    try {
      alerts = await this.weather.getActiveAlerts(place);
    } catch {
      // Network error or NWS outage — keep polling, keep previous state.
      return null;
    }
    // A setPlace()/stop() while we awaited makes this result stale.
    if (gen !== this.generation) return null;

    const fresh: WeatherAlert[] = [];
    const continued: WeatherAlert[] = [];
    const changes = new Map<string, FreshChange>();
    for (const a of alerts) {
      if (this.seenIds.has(a.id)) continue;
      const change = this.changeOf(a);
      if (change === "continued") continued.push(a);
      else {
        fresh.push(a);
        changes.set(a.id, change);
      }
    }
    const now = Date.now();
    const ended = this.endedSince(alerts, now);
    this.seenIds = new Set(alerts.map((a) => a.id));
    for (const [id, a] of this.known) {
      const end = a.ends ?? a.expires;
      if (end && end.getTime() < now && !this.seenIds.has(id)) this.known.delete(id);
    }
    for (const a of alerts) this.known.set(a.id, a);
    const update: AlertUpdate = {
      alerts,
      fresh,
      changes,
      continued,
      ended,
      severeActive: alerts.some(isSevereAlert)
    };
    return update;
  }
}
