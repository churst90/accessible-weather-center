/**
 * Core domain types. Pure TypeScript — no DOM, no React, no Electron.
 * Every other layer (UI, audio, a11y) speaks this vocabulary.
 */

import type { StormMotion } from "./alerts/warningMotion";

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Place {
  id: string;
  name: string;
  state: string;
  coord: LatLon;
  /** What the user calls it (N in Favorites), said in place of the town.
   *  Say a place with placeName.ts, never `name` alone. */
  label?: string;
  isHome?: boolean;
  /** Warnings here are told as well as home's. Off unless the user turns
   *  it on in Favorites (A); ignored for home, which is always watched. */
  watchAlerts?: boolean;
  /** Mesoscale discussions covering this place are told. Off unless the
   *  user turns it on in Favorites (D); home's is a setting, on by default. */
  watchDiscussions?: boolean;
  /** Told when its forecast office issues a new Area Forecast Discussion,
   *  and which sections changed. Off until the user turns it on in
   *  Favorites (F), home included. */
  watchAfd?: boolean;
  /** The Storm Prediction Center's severe risk here is told, and each
   *  change to it. Off unless the user turns it on in Favorites (O); home's
   *  is a setting, on by default. */
  watchOutlooks?: boolean;
  /** Hurricanes and tropical storms near this place are told. Off unless
   *  the user turns it on in Favorites (H); home's is a setting, on by
   *  default. */
  watchTropical?: boolean;
  /** Flooding at river and tide gauges near this place is told. Off unless
   *  the user turns it on in Favorites (R); home's is a setting, on by
   *  default. */
  watchRivers?: boolean;
  /** Earthquakes near this place are told. Off unless the user turns it
   *  on in Favorites (E); home's is a setting, on by default. */
  watchQuakes?: boolean;
  /** NWS gridpoint cache, populated lazily. */
  nwsGrid?: NwsGridpoint;
  /**
   * IANA zone of the place itself, e.g. "America/Chicago", from the NWS
   * /points response. Persisted with the place so a favorite's times are
   * rendered in ITS zone, not the viewer's. Optional because places saved
   * before this field existed lack it (they are backfilled on load) and
   * because the lookup can fail; formatters fall back to the viewer's zone.
   */
  timeZone?: string;
}

export interface NwsGridpoint {
  office: string;
  gridX: number;
  gridY: number;
  forecastUrl: string;
  forecastHourlyUrl: string;
  observationStationsUrl: string;
  /** IANA zone at the gridpoint, or null when NWS omits it. */
  timeZone: string | null;
}

export type TemperatureUnit = "F" | "C";
export type SpeedUnit = "mph" | "kmh";
export type LengthUnit = "in" | "mm";

export interface Observation {
  placeId: string;
  observedAt: Date;
  temperatureF: number | null;
  feelsLikeF: number | null;
  dewpointF: number | null;
  humidityPct: number | null;
  windDirDeg: number | null;
  windSpeedMph: number | null;
  windGustMph: number | null;
  pressureInHg: number | null;
  visibilityMi: number | null;
  conditionText: string | null;
  conditionIcon: string | null;
  /**
   * Cloud ceiling in feet, or null when there is no ceiling at all.
   *
   * Aviation definition, which is what the WeatherStar showed: the base of
   * the lowest BROKEN or OVERCAST layer. Scattered and few layers do not make
   * a ceiling, so a sky with SCT030 and nothing above it is "Unlimited" —
   * null here, not zero. The v2 Current Conditions screen prints exactly that
   * word (`docs/reference/ws4000/WS4000_Simulator_v2_-_Current_Conditions.jpg`).
   */
  ceilingFt: number | null;
  /**
   * The reporting station's identifier, e.g. "KSEA".
   *
   * Carried because month-to-date precipitation lives in a per-station
   * climate product, and the station that produced this observation is the
   * one whose climate report applies.
   */
  stationId: string | null;
  /**
   * Which way the barometer is going, or null until two readings exist.
   *
   * Not an NWS field — derived by comparing successive observations, so it is
   * absent on the first fetch after a cold start and appears once a second
   * reading lands. See `PressureHistory`.
   */
  pressureTrend: PressureTrend | null;
}

/** Barometer direction, as the WeatherStar's arrow glyph showed it. */
export type PressureTrend = "rising" | "falling" | "steady";

/**
 * One stop on the Weatherscan city ticker: a nearby market's conditions.
 *
 * Deliberately thinner than `Observation` — the ticker showed a name, a
 * temperature and a sky, and nothing that is not on screen should be fetched
 * and held. Callers can rely on `name` and `temperatureF` being present;
 * entries missing either are dropped at the source.
 */
export interface NearbyObservation {
  name: string | null;
  temperatureF: number | null;
  conditionText: string | null;
  windSpeedMph: number | null;
  windDirDeg: number | null;
}

export interface ForecastPeriod {
  startTime: Date;
  endTime: Date;
  name: string;
  isDaytime: boolean;
  temperatureF: number;
  windDirText: string;
  windSpeedText: string;
  precipProbabilityPct: number | null;
  shortForecast: string;
  detailedForecast: string;
}

export interface HourlyForecastPoint {
  time: Date;
  temperatureF: number;
  precipProbabilityPct: number;
  windSpeedMph: number;
  windDirDeg: number;
  shortForecast: string;
}

export type AlertSeverity = "Extreme" | "Severe" | "Moderate" | "Minor" | "Unknown";
export type AlertCertainty = "Observed" | "Likely" | "Possible" | "Unlikely" | "Unknown";
export type AlertUrgency = "Immediate" | "Expected" | "Future" | "Past" | "Unknown";

export interface WeatherAlert {
  id: string;
  event: string;
  headline: string;
  description: string;
  instruction: string | null;
  severity: AlertSeverity;
  certainty: AlertCertainty;
  urgency: AlertUrgency;
  sent: Date;
  effective: Date;
  expires: Date;
  /** When the hazard itself ends. Unlike `expires`, which is when this
   *  message lapses and moves with every reissue. Null when NWS gives none. */
  ends?: Date | null;
  /** The alert's own code says it has no set end, as a river flood warning's
   *  often does. A statement with no code has no `ends` either, but does
   *  end, at `expires`. */
  untilFurtherNotice?: boolean;
  /** Ids of the earlier messages this one updates or replaces. */
  references?: string[];
  /** CAP message type: "Alert", "Update", "Cancel", ... */
  messageType?: string;
  /** The NWS impact tags that can rise within one warning:
   *  tornadoDetection, tornadoDamageThreat, thunderstormDamageThreat,
   *  flashFloodDamageThreat. A Tornado Emergency arrives this way. */
  threatTags?: Record<string, string>;
  /** Where the warned storm was and where it is heading, from the warning's
   *  TIME...MOT...LOC line. Absent when NWS sends no motion description. */
  motion?: StormMotion | null;
  /** The watch number of a Tornado or Severe Thunderstorm Watch, from its
   *  VTEC, which the Storm Prediction Center's probabilities go by. */
  watchNumber?: number | null;
  /** GeoJSON polygon (lon/lat). NWS sometimes omits this — use affectedZones as a fallback. */
  polygon: number[][] | null;
  affectedZones: string[];
  affectedAreaDescription: string;
}

/**
 * Reverse-geocoded location info from the NWS /points endpoint.
 * Used by the grid explorer to tell the user where the cursor is.
 */
export interface LocationInfo {
  city: string;
  state: string;
  /** County name, e.g. "Washington". Null if NWS doesn't return it. */
  county: string | null;
  /** The county's state code, which across a state line isn't the town's. */
  countyState?: string | null;
  /** Distance in miles from the named city. */
  distanceMi: number;
  /** Bearing from the named city in degrees. */
  bearingDeg: number;
  /** IANA zone at the queried point, or null when NWS omits it. */
  timeZone: string | null;
}

/**
 * A radar frame as a navigable model — not pixels. The grid is sparse:
 * cells with no precipitation are absent. Each cell carries an intensity in
 * dBZ and a derived rate in mm/h, plus a plain-language band so the a11y
 * layer can speak it without re-deriving.
 */
export interface RadarFrame {
  capturedAt: Date;
  source: "rainviewer" | "mrms";
  /** Bounding box of the frame in lon/lat. */
  bounds: { west: number; south: number; east: number; north: number };
  cells: RadarCell[];
}

export interface RadarCell {
  lat: number;
  lon: number;
  /** Reflectivity in dBZ if known. */
  dbz: number | null;
  /** Estimated rate in mm/h; liquid equivalent for snow. */
  mmPerHour: number;
  band: PrecipBand;
  precipType: PrecipType;
}

/** "unknown" when the snow tile could not be fetched. */
export type PrecipType = "rain" | "snow" | "unknown";

/** A storm can straddle the rain/snow line. */
export type StormPrecipType = PrecipType | "rain-and-snow";

export type PrecipBand =
  | "none"
  | "trace"
  | "light"
  | "moderate"
  | "heavy"
  | "very-heavy"
  | "extreme";

/** A storm cell identified as a discrete object (for StormCells nav mode). */
export interface StormCell {
  id: string;
  centroid: LatLon;
  peakDbz: number;
  peakMmPerHour: number;
  band: PrecipBand;
  precipType: StormPrecipType;
  /** Bearing in degrees the cell is moving toward, 0 = north. */
  movementDeg: number | null;
  movementMph: number | null;
  radiusMi: number;
}
