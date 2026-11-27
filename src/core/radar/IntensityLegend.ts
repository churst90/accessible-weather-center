import type { PrecipBand, PrecipType, StormPrecipType } from "../types";

/**
 * One source of truth for radar intensity: band thresholds, the words spoken
 * for each band, and the marker colour drawn for it. Every view, legend and
 * announcement reads from here so the screen and the speech cannot disagree.
 */

const RAIN_BANDS: ReadonlyArray<[minMmPerHour: number, band: PrecipBand]> = [
  [50, "extreme"],
  [25, "very-heavy"],
  [10, "heavy"],
  [2, "moderate"],
  [0.5, "light"],
  [0.05, "trace"],
];

/** Rain intensity from rate. Thresholds follow the RainViewer/NWS convention. */
export function classifyMmPerHour(mmPerHour: number): PrecipBand {
  for (const [min, band] of RAIN_BANDS) if (mmPerHour >= min) return band;
  return "none";
}

/** Marshall-Palmer, Z = 200·R^1.6. Rain only. */
export function dbzToMmPerHour(dbz: number): number {
  if (dbz <= 5) return 0;
  return Math.pow(Math.pow(10, dbz / 10) / 200, 1 / 1.6);
}

/**
 * Snow intensity from reflectivity. The rain rate formula overstates snow
 * badly, and wet snow returns strongly enough to read as "heavy rain", so
 * snow is banded on dBZ directly using the usual NWS rule of thumb.
 * Snow never reaches "extreme".
 */
export function classifySnowDbz(dbz: number): PrecipBand {
  if (dbz <= 5) return "none";
  if (dbz < 10) return "trace";
  if (dbz < 20) return "light";
  if (dbz < 30) return "moderate";
  if (dbz < 40) return "heavy";
  return "very-heavy";
}

/** Liquid-equivalent snowfall rate, Z = 2000·S². */
export function dbzToSnowMmPerHour(dbz: number): number {
  if (dbz <= 5) return 0;
  return Math.sqrt(Math.pow(10, dbz / 10) / 2000);
}

export function classifyDbz(dbz: number, type: PrecipType): { band: PrecipBand; mmPerHour: number } {
  if (type === "snow") return { band: classifySnowDbz(dbz), mmPerHour: dbzToSnowMmPerHour(dbz) };
  const mmPerHour = dbzToMmPerHour(dbz);
  return { band: classifyMmPerHour(mmPerHour), mmPerHour };
}

const INTENSITY: Record<PrecipBand, string> = {
  "none": "None",
  "trace": "Very light",
  "light": "Light",
  "moderate": "Moderate",
  "heavy": "Heavy",
  "very-heavy": "Very heavy",
  "extreme": "Extreme",
};

const NOUN: Record<StormPrecipType, string> = {
  "rain": "rain",
  "snow": "snow",
  "rain-and-snow": "rain and snow",
  "unknown": "precipitation",
};

/** Intensity alone, for legends that key marker colour rather than type. */
export function intensityWord(band: PrecipBand): string {
  return INTENSITY[band];
}

/** "Heavy snow", "Drizzle", "Light rain and snow". Spoken and displayed. */
export function precipLabel(band: PrecipBand, type: StormPrecipType): string {
  if (band === "none") return "No precipitation";
  if (band === "trace" && type === "rain") return "Drizzle";
  if (band === "trace" && type === "snow") return "Flurries";
  return `${INTENSITY[band]} ${NOUN[type]}`;
}

/** A liquid-equivalent snow rate is not what anyone means by a snow rate. */
export function hasMeaningfulRate(type: StormPrecipType): boolean {
  return type === "rain" || type === "unknown";
}

const CODE: Record<PrecipBand, string> = {
  "none": "",
  "trace": "VL",
  "light": "L",
  "moderate": "M",
  "heavy": "H",
  "very-heavy": "VH",
  "extreme": "X",
};

/** The letters drawn beside a storm marker and in the map's key, so the
 *  band does not rest on colour alone. */
export function bandCode(band: PrecipBand | string): string {
  return CODE[band as PrecipBand] ?? "";
}

/** Radar map key as one sentence, for the text beside the map. */
export function radarKeySentence(): string {
  const bands = (["trace", "light", "moderate", "heavy", "very-heavy", "extreme"] as const)
    .map((b) => `${CODE[b]} ${INTENSITY[b].toLowerCase()}`);
  return `Storm markers are lettered by intensity: ${bands.join(", ")}.`;
}

const BAND_COLOR: Record<PrecipBand, string> = {
  "none": "#3a3a3a",
  "trace": "#7fce6b",
  "light": "#3fa63f",
  "moderate": "#ffcc00",
  "heavy": "#ff7300",
  "very-heavy": "#e60000",
  "extreme": "#c700c7",
};

export function bandColor(band: PrecipBand | string): string {
  return BAND_COLOR[band as PrecipBand] ?? BAND_COLOR.none;
}
