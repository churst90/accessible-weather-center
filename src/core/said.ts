/**
 * Every value a scene shows, as the screen prints it and as it is said.
 *
 * The screen prints "78°", "29.92 inHg", "SW 12 mph", "T-Storms" and an em-dash
 * for a value that never arrived. A screen reader says the degree sign as
 * anything from "degrees" to nothing, spells "inHg", and reads the em-dash as
 * silence, so a missing wind sounded like a label with nothing after it. Each
 * formatter here returns both strings from the one number, so the two cannot
 * drift apart. The view shows `text` hidden from assistive tech and `speech`
 * beside it in words (sceneSemantics.tsx).
 */
export interface Said {
  /** What the screen prints. */
  text: string;
  /** The same value in words. */
  speech: string;
}

/** The screen's mark for a value that never arrived. */
const DASH = "—";

/** Words for a missing value, by why it is missing. "unavailable" is a feed
 *  that failed; "not yet known" is a storm seen once, so no motion yet;
 *  "not reported" is a field the source leaves out. Three, so a listener
 *  can tell them apart without a key. */
export type Missing = "unavailable" | "not yet known" | "not reported";

function missing(why: Missing): Said {
  return { text: DASH, speech: why };
}

export function degrees(f: number | null, why: Missing = "unavailable"): Said {
  if (f == null) return missing(why);
  return { text: `${f}°`, speech: `${f} degrees` };
}

/** Degrees with the scale printed, as a table shows a dewpoint. */
export function degreesF(f: number | null, why: Missing = "unavailable"): Said {
  if (f == null) return missing(why);
  return { text: `${f}°F`, speech: `${f} degrees Fahrenheit` };
}

export function percent(n: number | null, why: Missing = "unavailable"): Said {
  if (n == null) return missing(why);
  return { text: `${n}%`, speech: `${n} percent` };
}

export function miles(n: number | null, why: Missing = "unavailable"): Said {
  if (n == null) return missing(why);
  return { text: `${n} mi`, speech: `${n} ${n === 1 ? "mile" : "miles"}` };
}

export function minutes(n: number | null, why: Missing = "unavailable"): Said {
  if (n == null) return missing(why);
  return { text: `${n} min`, speech: `${n} ${n === 1 ? "minute" : "minutes"}` };
}

export function inchesOfMercury(n: number | null, why: Missing = "unavailable"): Said {
  if (n == null) return missing(why);
  const v = n.toFixed(2);
  return { text: `${v} inHg`, speech: `${v} inches of mercury` };
}

export function mmPerHour(n: number): Said {
  const v = n.toFixed(1);
  return { text: `${v} mm/hr`, speech: `${v} millimeters per hour` };
}

const SHORT = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const LONG = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

export function compass(deg: number): Said {
  const i = ((Math.round(deg / 45) % 8) + 8) % 8;
  return { text: SHORT[i], speech: LONG[i] };
}

/**
 * Wind as the WeatherStar printed it, "SW 12 mph", and said, "southwest at
 * 12 miles per hour". A wind without a direction is "variable"; zero is calm.
 */
export function wind(mph: number | null, deg: number | null, gustMph: number | null = null): Said {
  if (mph == null) return missing("unavailable");
  if (mph === 0) return { text: "Calm", speech: "calm" };
  const dir = deg != null ? compass(deg) : { text: "", speech: "variable" };
  const gust = gustMph != null && gustMph > mph;
  return {
    text: `${dir.text} ${mph} mph${gust ? `, gusts ${gustMph}` : ""}`.trim(),
    speech: `${dir.speech} at ${mph} miles per hour${gust ? `, gusting to ${gustMph}` : ""}`,
  };
}

/** A storm's motion, from the radar tracker. */
export function motion(mph: number | null, deg: number | null): Said {
  if (mph == null) return missing("not yet known");
  if (mph === 0) return { text: "Stationary", speech: "stationary" };
  if (deg == null) return { text: `${mph} mph`, speech: `${mph} miles per hour` };
  const dir = compass(deg);
  return { text: `${dir.text} ${mph} mph`, speech: `${dir.speech} at ${mph} miles per hour` };
}

/**
 * A forecast's short condition as a narrow column prints it, "Chance
 * T-Storms / Rain", and as NWS wrote it, which is how it should be heard.
 */
export function condition(text: string | null, why: Missing = "unavailable"): Said {
  if (!text) return missing(why);
  const short = text
    .replace(/ and /gi, " / ")
    .replace(/ with /gi, " w/ ")
    // The word joiner keeps "T-Storms" on one line in a narrow column.
    .replace(/thunderstorms?/gi, "T-\u2060Storms")
    .replace(/\s+/g, " ")
    .trim();
  return { text: short, speech: text.trim() };
}
