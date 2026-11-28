/**
 * The icon a unit drew beside a weather alert.
 *
 * Only the IntelliStar 2 had alert icons: 21 animated WEBPs, one per kind of
 * hazard, in two styles. shared/icons/42x42sa/ is the plain white glyph, the
 * size of the IS2's other small icons. devices/intellistar2/icons/lot8-sa/ is
 * the same glyph on a red disc, for the LOT8s bar. A device opts in through
 * `visuals.alertIconSet`; the others drew none, and borrowing the IS2's art
 * for them would put a 2013 graphic on a 1990s screen.
 *
 * Decorative, always. The alert's event name is the text beside the icon and
 * is what a screen reader reads; an alt here would say "tornado" twice.
 *
 * The animations loop forever, and an animated WEBP can't be paused, so under
 * prefers-reduced-motion the icon is a still made by
 * scripts/build-icon-stills.py, or nothing when the still is missing.
 */

let alertIconBase: string | null = null;

/** Set the alert icon set, or null for a unit that drew none. Called when the theme changes. */
export function setAlertIconBase(base: string | null): void {
  alertIconBase = base;
}

/**
 * The icon file name for an NWS event, or null when no icon fits.
 *
 * Order matters where one event's name contains another's word: a Hurricane
 * Force Wind Warning is a marine wind warning, not a hurricane, and a Wind
 * Chill Warning is about cold, not wind.
 */
export function alertIconName(event: string): string | null {
  const e = event.toLowerCase();
  if (/tornado/.test(e)) return "alerttornado";
  if (/hurricane force wind/.test(e)) return "alertwindy";
  if (/hurricane|typhoon/.test(e)) return "alerthurricane";
  if (/tropical storm|tropical depression/.test(e)) return "alerttropicalstorm";
  if (/storm surge|flood/.test(e)) return "alertflood";
  if (/thunderstorm/.test(e)) return "alerttstorm";
  if (/wind chill|cold/.test(e)) return "alertcold";
  if (/heat/.test(e)) return "alertheat";
  if (/fire|red flag/.test(e)) return "alertfire";
  if (/fog/.test(e)) return "alertfog";
  if (/ice storm|freezing (rain|drizzle|spray)/.test(e)) return "alerticy";
  if (/freeze/.test(e)) return "alertfreeze";
  if (/frost/.test(e)) return "alertfrost";
  if (/blizzard|winter|snow/.test(e)) return "alertsnow";
  if (/smoke/.test(e)) return "alertsmoke";
  if (/air quality|air stagnation/.test(e)) return "alertpollution";
  if (/ash/.test(e)) return "alertash";
  if (/dust/.test(e)) return "alertdust";
  if (/avalanche/.test(e)) return "alertavalanche";
  if (/earthquake/.test(e)) return "alertearthquake";
  if (/wind|gale|^storm (warning|watch)/.test(e)) return "alertwindy";
  return null;
}

/** Where a set's stills live: shared/icons/stills/<set folder>/. */
function stillsFor(base: string): string {
  return `/assets/shared/icons/stills/${base.slice(base.lastIndexOf("/") + 1)}`;
}

/** The file to show for an event, or null when the unit drew none or no icon fits. */
export function alertIconSrc(event: string, reduced: boolean, base: string | null = alertIconBase): string | null {
  const name = alertIconName(event);
  if (!base || !name) return null;
  return reduced ? `${stillsFor(base)}/${name}.png` : `${base}/${name}.webp`;
}
