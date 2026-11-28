/**
 * The picture a unit drew for each phase of the moon on its Almanac.
 *
 * Four units have art on disk: the WS4000 (both looks), the Weatherscan
 * Local, V1 and V2. The others list the phases as text. The 3000 and the Jr
 * really were text-only, and the XL and IntelliStars may have drawn moons,
 * but borrowing another unit's would put the wrong decade's art on screen.
 *
 * Decorative: the phase's name is printed beside it and is what a screen
 * reader reads. None of the sets is animated, so Reduce motion has nothing
 * to stop.
 */
import type { MoonIconSet } from "../../devices/types";
import type { PrimaryPhase } from "../../core/weather/SunCalc";

let moonIcons: MoonIconSet | null = null;

/** Set the moon pictures, or null for a unit that drew none. Called when the theme changes. */
export function setMoonIcons(set: MoonIconSet | null): void {
  moonIcons = set;
}

/** The picture for a phase on this unit, or null to show the name alone. */
export function moonIconSrc(phase: PrimaryPhase): string | null {
  return moonIcons?.[phase] ?? null;
}
