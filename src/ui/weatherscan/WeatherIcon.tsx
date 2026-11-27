/**
 * Weather icons, in the art of the machine the viewer picked.
 *
 * The theme sets the icon set (setIconBase, from the device profile's
 * `iconSet`); iconSets.ts says which file each set uses for each condition
 * and which still replaces it under prefers-reduced-motion.
 *
 * Icons are decorative and aria-hidden by default; scene views state the
 * condition in text.
 */

import { useEffect, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";
import { iconCandidates, type IconName } from "./iconSets";

export type { IconName } from "./iconSets";

let _iconBase = "/assets/shared/icons";

/** Set the icon base path. Called when the theme changes. */
export function setIconBase(base: string): void {
  _iconBase = base;
}

interface Props {
  name: IconName;
  size?: number;
  title?: string;
}

export function WeatherIcon({ name, size = 64, title }: Props) {
  const reduced = useReducedMotion();
  // Tried in order, advancing on a load error. When everything fails, render
  // nothing: a broken-image placeholder is worse than no icon, and the
  // condition is in the scene's text either way.
  const candidates = iconCandidates(_iconBase, name, reduced);
  const key = candidates.join("|");

  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [key]);

  if (failed >= candidates.length) return null;
  return (
    <img
      src={candidates[failed]}
      onError={() => setFailed((n) => n + 1)}
      alt={title ?? ""}
      width={size}
      height={size}
      aria-hidden={!title}
      style={{ objectFit: "contain" }}
    />
  );
}

/**
 * Map an NWS condition text (or a PrecipBand for radar) to an icon name.
 */
export function chooseIcon(conditionText: string | null, isDay = true): IconName {
  if (!conditionText) return "no-data";
  const t = conditionText.toLowerCase();

  // Thunderstorm variants
  if (/thunder.*snow/.test(t))                           return "thundersnow";
  if (/scattered.*thunder/.test(t) || /isolated.*thunder/.test(t))
                                                          return "scattered-thunderstorms";
  if (/thunderstorm/.test(t))                            return "thunderstorms";
  if (/thunder/.test(t))                                 return "thunder";

  // Freezing / ice / wintry
  if (/freezing rain.*snow|snow.*freezing rain/.test(t)) return "freezing-rain-snow";
  if (/freezing rain.*sleet|sleet.*freezing rain/.test(t)) return "freezing-rain-sleet";
  if (/freezing rain/.test(t))                           return "freezing-rain";
  if (/ice.*snow/.test(t))                               return "ice-snow";
  if (/wintry mix/.test(t))                              return "wintry-mix";
  if (/snow.*sleet/.test(t))                             return "snow-sleet";
  if (/rain.*sleet/.test(t))                             return "rain-sleet";
  if (/snow.*rain|rain.*snow/.test(t))                   return "rain-snow";
  if (/sleet/.test(t))                                   return "sleet";

  // Snow
  if (/blowing snow/.test(t))                            return "blowing-snow";
  if (/scattered.*snow/.test(t))                         return "scattered-snow-showers";
  if (/heavy snow/.test(t))                              return "heavy-snow";
  if (/light snow|flurr/.test(t))                        return "light-snow";
  if (/snow/.test(t))                                    return "snow";

  // Rain / showers
  if (/scattered.*shower/.test(t))                       return "scattered-showers";
  if (/shower/.test(t))                                  return "showers";
  if (/rain|drizzle/.test(t))                            return "rain";

  // Visibility
  if (/fog|mist/.test(t))                                return "fog";
  if (/haze|smoke/.test(t))                              return "smoke";
  if (/wind|breezy/.test(t))                             return "windy";

  // Sky conditions
  if (/partly cloudy|partly sunny/.test(t))              return isDay ? "partly-cloudy" : "partly-clear";
  if (/mostly cloudy/.test(t))                           return "mostly-cloudy";
  if (/mostly clear|mostly sunny/.test(t))               return "mostly-clear";
  if (/cloud|overcast/.test(t))                          return "cloudy";
  if (/clear/.test(t))                                   return isDay ? "sunny" : "clear";
  if (/sunny/.test(t))                                   return "sunny";
  if (/fair/.test(t))                                    return isDay ? "sunny" : "clear";

  // Radar bands
  if (/extreme|very.heavy|heavy/.test(t))                return "rain";
  if (/moderate|light/.test(t))                          return "showers";
  if (/trace|drizzle/.test(t))                           return "shower";

  return "no-data";
}
