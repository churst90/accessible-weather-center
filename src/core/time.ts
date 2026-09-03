/**
 * Time formatting anchored to a place, not the viewer.
 *
 * Every weather time in the app — sunrise, hourly forecast, alert expiry,
 * radar capture — describes a moment AT the reported location, so it must be
 * rendered in that location's zone. `toLocale*String` without a `timeZone`
 * option silently means "the browser's zone", which is only right when the
 * viewer and the location happen to share one. Favorites are exactly the
 * case where they don't, and an alert expiry shifted by a zone is the kind
 * of wrong that matters.
 *
 * The zone travels with the Place (NWS /points reports it; see
 * NwsClient.resolveGridpoint). When it is missing — a favorite saved before
 * the field existed, a lookup that failed — these helpers fall back to the
 * viewer's zone, which is exactly the old behaviour: never worse than today.
 *
 * Deliberate non-users: the wall clocks in the TV chrome (WeatherscanFrame,
 * the L-bar, LOT8s, the LDL crawl, the WS4000 footer). Those simulate a set
 * in the room with the viewer and correctly show the viewer's clock.
 */

/** hh:mm in the place's zone. The options mirror the app-wide house style
 *  (`6:29 AM`); pass `{ hour: "numeric" }` for the bare-hour variant. */
export function formatLocalTime(
  date: Date,
  timeZone: string | null | undefined,
  opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" }
): string {
  try {
    return date.toLocaleTimeString([], timeZone ? { ...opts, timeZone } : opts);
  } catch {
    // A malformed zone string throws RangeError. The viewer's zone beats a
    // crash, and matches the missing-zone fallback above.
    return date.toLocaleTimeString([], opts);
  }
}

/** Date + time in the place's zone — the `toLocaleString()` replacement. */
export function formatLocalDateTime(
  date: Date,
  timeZone: string | null | undefined,
  opts: Intl.DateTimeFormatOptions = {}
): string {
  try {
    return date.toLocaleString([], timeZone ? { ...opts, timeZone } : opts);
  } catch {
    return date.toLocaleString([], opts);
  }
}

/**
 * The hour-of-day (0-23) at the place, for day/night heuristics like icon
 * selection. `Date.getHours()` answers the same question in the viewer's
 * zone, which put moons on a favorite's afternoon forecast.
 */
export function hourInZone(date: Date, timeZone: string | null | undefined): number {
  if (timeZone) {
    try {
      const h = Number(
        new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(date)
      );
      if (Number.isFinite(h)) return h;
    } catch {
      // Fall through to the viewer's clock.
    }
  }
  return date.getHours();
}
