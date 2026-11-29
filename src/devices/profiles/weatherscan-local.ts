import type { Device } from "../types";

/**
 * Weatherscan Local — 1999-2003.
 *
 * Pre-IntelliStar era running on WeatherStar XL hardware. Regional
 * photographic backgrounds (neighbourhood, forest, ocean, mountain,
 * southwest) from the XL's regional pool, Akzidenz-Grotesk typography, UDL
 * and LDL text strips framing the content, Trammell Starks' Music for Local
 * Forecast as the soundtrack. No skylines, no yellow wedge accents — those
 * arrived with Era 2.
 *
 * Pre-Weatherscan Plus, so no activity packs in the rotation.
 *
 * The voice gave product titles and never read the data: at launch only
 * Current Conditions ("your current conditions") and the 36-hour forecast
 * ("the forecast for your area") spoke, and Weatherscan used only generic
 * narrations (TWC Archive; docs/reference/vocal-local.md). The radar's
 * title ("your local Doppler radar") is from a viewer who watched it, as
 * the sources only describe the launch. Every year of it is before
 * Jackson's November 2004 switch to "our".
 *
 * Alerts still read the warning. No source says this unit did, but it is
 * the one screen where staying quiet for accuracy's sake would cost the
 * listener something.
 */
export const WEATHERSCAN_LOCAL: Device = {
  id: "weatherscan-local",
  label: "Weatherscan Local (1999-2003)",
  years: "1999-2003",
  era: "pre-2004",
  voice: "allan-jackson",
  possessive: "your",
  musicTags: ["trammell-starks"],
  // 7-day, matching the XL hardware it ran on and the "7-Day Outlook"
  // branding. docs/weatherscan-eras.md line 71 lists a "5-day forecast" in
  // the core set, which may describe a different sub-era — flagged in gaps
  // rather than changed on an ambiguous reading.
  extendedDays: 7,
  capabilities: { ldl: true, footer: false, icons: true, radar: true, narration: true, sponsorSlot: true },
  rundown: ["current", "localforecast", "radar", "extended", "hourly", "travel", "almanac"],
  products: {
    current:       { availability: "core", narration: "title" },
    localforecast: { availability: "core", name: "36 Hour Forecast", intro: ["thirtySixHour"], narration: "title" },
    radar:         { availability: "core", name: "Local Doppler Radar", narration: "title" },
    extended:      { availability: "core", name: "Extended Forecast", narration: "none" },
    hourly:        { availability: "core", name: "Daily Planner", intro: ["dailyPlanner"], narration: "none" },
    travel:        { availability: "core", narration: "none" },
    almanac:       { availability: "core", narration: "none" },
    alerts:        { availability: "core", narration: "read" },
    traffic:       { availability: "optional", narration: "none" },
    // The neighborhood pack's sixth plate is "upnext"; there is no capture
    // of the screen itself, so it stays off until someone switches it on.
    upnext:        { availability: "optional", narration: "none" },
    marine:        { availability: "optional", narration: "none" }
  },
  visuals: {
    iconSet: "/assets/shared/icons/large",
    moonIcons: {
      new: "/assets/devices/weatherscan-local/backgrounds/moon/New.webp",
      first: "/assets/devices/weatherscan-local/backgrounds/moon/First.webp",
      full: "/assets/devices/weatherscan-local/backgrounds/moon/Full.webp",
      last: "/assets/devices/weatherscan-local/backgrounds/moon/Last.webp",
    },
    backgroundImage: "/assets/devices/weatherscan-local/backgrounds/neighborhood/now.webp",
    extendedTitle: "7-Day Outlook",
    backgroundPool: "ws-local-neighborhood",
    sceneBackgroundSet: "weatherscan-local",
    vars: {
      "--ws-bg-deep":       "#040915",
      "--ws-bg-mid":        "#0a1838",
      "--ws-bg-top":        "#14295c",
      "--ws-accent":        "#8ec8e8",
      "--ws-accent-warm":   "#e4c878",
      "--ws-text":          "#f0f4fa",
      "--ws-text-dim":      "#a6b4cc",
      "--ws-led":           "#e4c878",
      "--ws-alert":         "#ff4040",
      "--ws-font-display":  '"AkzidenzGroteskBE-BoldEx", "AkzidenzGroteskBE", "Helvetica Neue", "Arial", sans-serif',
      "--ws-font-led":      '"AkzidenzGroteskBE", "Helvetica Neue", "Courier New", monospace',
      "--ws-font-small":    '"AkzidenzGroteskBE-MdEx", "AkzidenzGroteskBE", "Helvetica", "Arial", sans-serif',
    }
  },
  gaps: [
    "Only the 'neighborhood' regional background pack is sourced. Forest, ocean, mountain and southwest packs are missing.",
    "UDL (upper display line) strip is not rendered — only the LDL exists.",
    "Extended day count unconfirmed: kept at 7-day to match the XL hardware and the '7-Day Outlook' branding, but docs/weatherscan-eras.md lists a 5-day forecast in the core set."
  ]
};
