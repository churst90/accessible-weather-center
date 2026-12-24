/**
 * The short recorded lines that follow an alert sound and say what it's
 * for: "Tornado warning.", "TVS, tornado signature detected.", "Near home."
 *
 * The screen reader says the same and more, at the same time. A line is for
 * when that's missed or cut off, or the window is closed to the tray: the
 * sound alone, then the line, is enough to act on. The details (which storm,
 * how far, which way) stay in the speech and the notification.
 *
 * One file per line, in the media library under VOICE_DIR, named by its ID.
 * Without the library there are no lines, and the sound plays alone.
 */

export const VOICE_DIR = "/assets/shared/sounds/voice";

export const VOICE_LINES = [
  // The radar's own detections.
  "radar-debris", "radar-debris-possible", "radar-tvs", "radar-rotation-ground",
  "radar-tvs-aloft", "radar-rotation-moderate", "radar-rotation-strong", "radar-rotation-very-strong",
  "radar-rotation-stronger", "radar-bow", "radar-hail",
  "radar-debris-ended", "radar-tvs-ended",
  "radar-offline", "radar-online", "radar-several",
  // NOAA's mosaic and storm model, and the satellite.
  "mosaic-giant-hail", "mosaic-rotation-track", "mosaic-rotation-track-very-strong", "model-tornado", "lightning-close",
  // Joined after a radar line.
  "where-home", "where-place",
  // Storm reports.
  "report-tornado", "report-funnel", "report-waterspout", "report-hail", "report-gust",
  "report-damage", "report-flash-flood", "report-debris-flow", "report-several",
  // The Weather Service's alerts: the highest tiers, then each event's name.
  "alert-tornado-emergency", "alert-flash-flood-emergency", "alert-pds", "alert-destructive-thunderstorm",
  "alert-tornado-warning", "alert-severe-thunderstorm-warning", "alert-flash-flood-warning",
  "alert-extreme-wind-warning", "alert-snow-squall-warning", "alert-dust-storm-warning",
  "alert-tsunami-warning", "alert-earthquake-warning", "alert-evacuation-immediate",
  "alert-shelter-in-place", "alert-civil-danger",
  "alert-flood-warning", "alert-coastal-flood-warning", "alert-winter-storm-warning",
  "alert-blizzard-warning", "alert-ice-storm-warning", "alert-lake-effect-snow-warning",
  "alert-high-wind-warning", "alert-extreme-cold-warning", "alert-wind-chill-warning",
  "alert-extreme-heat-warning", "alert-hurricane-warning", "alert-tropical-storm-warning",
  "alert-storm-surge-warning", "alert-red-flag-warning", "alert-freeze-warning",
  "alert-hard-freeze-warning", "alert-avalanche-warning", "alert-special-marine-warning",
  "alert-gale-warning", "alert-storm-warning", "alert-hurricane-force-wind-warning",
  "alert-tornado-watch", "alert-severe-thunderstorm-watch", "alert-flash-flood-watch",
  "alert-flood-watch", "alert-coastal-flood-watch", "alert-winter-storm-watch",
  "alert-high-wind-watch", "alert-extreme-cold-watch", "alert-extreme-heat-watch",
  "alert-hurricane-watch", "alert-tropical-storm-watch", "alert-storm-surge-watch",
  "alert-fire-weather-watch",
  "alert-special-weather-statement", "alert-severe-weather-statement", "alert-flood-advisory",
  "alert-coastal-flood-advisory", "alert-wind-advisory", "alert-winter-weather-advisory",
  "alert-heat-advisory", "alert-cold-weather-advisory", "alert-wind-chill-advisory",
  "alert-dense-fog-advisory", "alert-dense-smoke-advisory", "alert-frost-advisory",
  "alert-small-craft-advisory", "alert-air-quality-alert",
  // For an alert with no line of its own.
  "level-emergency", "level-act-now", "level-prepare", "level-watch", "level-advisory",
  // Joined after an alert's name.
  "change-ended", "change-cancelled", "change-extended",
  // The rest of the app's sounds.
  "discussion", "outlook-storm", "outlook-fire", "tropical-hurricane", "tropical-storm",
  "river", "earthquake", "aurora", "app-update"
] as const;

export type VoiceLine = (typeof VOICE_LINES)[number];

const KNOWN = new Set<string>(VOICE_LINES);

export function isVoiceLine(id: string): id is VoiceLine {
  return KNOWN.has(id);
}

export function voiceSrc(id: VoiceLine): string {
  return `${VOICE_DIR}/${id}.mp3`;
}

/** "Near home." or "Near one of your places.", for news near a place; none otherwise. */
export function whereLine(near: { isHome?: boolean } | null | undefined): VoiceLine[] {
  if (!near) return [];
  return [near.isHome ? "where-home" : "where-place"];
}
