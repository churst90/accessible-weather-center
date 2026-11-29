import type { Device } from "../types";

/**
 * WeatherStar 4000 v1 — 1992-1995, the 4000 while Dan Chandler narrated it.
 *
 * Flat orange header strip with a dark-blue diagonal cut, full-bleed solid
 * blue content pane with a cyan inner border, yellow Star4000 Extended
 * titles, gold Star4000 Large temps. No persistent footer. Almanac has its
 * own orange/purple split background.
 *
 * Dated hardware milestones (docs/legacy-eras.md background timeline):
 *   Feb 1991  Extended became the 3-day graphical format
 *   Mar 1992  The icon set this profile draws (see below)
 *   Nov 1992  Local radar with 6-image loop (J, K, M flavors)
 *   Aug 1994  Radar upgraded to 8 intensity levels
 *   Spring 1995  Chandler's narration ended with the Local Update
 *
 * Icons: the GIF pool at /assets/shared/icons is the 4000's March 1992 set.
 * Its files are byte-identical to assets/shared/icons/legacy/1992-cc and
 * 1992-ef. The reference screenshots in docs/reference/ws4000 ("4000-v1-*")
 * are from November 2003 and show the 1998 cartoon icons, which this
 * profile does not use. Its layout is the same one the 4000 had from 1990.
 *
 * Voice: Dan Chandler. Until 1995 the 4000 "incorporated a narration track
 * provided by Dan Chandler" that "introduced forecast products presented in
 * each flavor" (Wikipedia, WeatherStar). That is the library we hold: 4000
 * flavor intros only, `hasTemps: false`, `hasConditions: false`. Allen
 * Jackson's Vocal Local arrived with the XL and was never on a 4000. See
 * docs/reference/vocal-local.md.
 *
 * Until 2026-11-27 this profile was labelled 2001-2004 after the
 * screenshots. No 4000 spoke then, and every milestone above is 1991-95,
 * so the years moved to match the voice, the icons and the milestones.
 */
export const WS4000_V1: Device = {
  id: "ws4000-v1",
  label: "WeatherStar 4000 v1 (1992-1995)",
  years: "1992-1995",
  era: "pre-2004",
  voice: "chandler",
  musicTags: ["trammell-starks"],
  extendedDays: 3,
  capabilities: { ldl: false, footer: false, icons: true, radar: true, narration: true, sponsorSlot: false },
  rundown: ["current", "localforecast", "extended", "radar", "almanac", "travel"],
  products: {
    current:       { availability: "core" },
    localforecast: { availability: "core", name: "36 Hour Forecast", intro: ["thirtySixHour"] },
    extended:      { availability: "core", name: "Extended Forecast" },
    radar:         { availability: "core", name: "Local Doppler Radar" },
    almanac:       { availability: "core" },
    travel:        { availability: "core", name: "Travel Cities Forecast" },
    alerts:        { availability: "core" },
    hourly:        { availability: "optional", name: "Daily Planner", intro: ["dailyPlanner"] },
    airport:       { availability: "absent", absentNote: "Airport delays were not a WeatherStar 4000 product." },
    marine:        { availability: "optional", narration: "none" }
  },
  visuals: {
    iconSet: "/assets/shared/icons",
    moonIcons: {
      new: "/assets/shared/icons/legacy/ws4000-moon/Moon_Phase_New.gif",
      first: "/assets/shared/icons/legacy/ws4000-moon/Moon_Phase_First.gif",
      full: "/assets/shared/icons/legacy/ws4000-moon/Moon_Phase_Full.gif",
      last: "/assets/shared/icons/legacy/ws4000-moon/Moon_Phase_Last.gif",
    },
    backgroundImage: "/assets/shared/backgrounds/BackGround1.webp",
    extendedTitle: "Extended Forecast",
    sceneBackgroundSet: "ws4000-v1",
    vars: {
      "--ws-bg-deep":       "#050d28",
      "--ws-bg-mid":        "#0a1f4a",
      "--ws-bg-top":        "#1b3b87",
      "--ws-accent":        "#4ec9ff",
      "--ws-accent-warm":   "#ff9933",
      "--ws-text":          "#ffffff",
      "--ws-text-dim":      "#b8c6e0",
      "--ws-led":           "#ffd24d",
      "--ws-alert":         "#ff5050",
      "--ws-font-display":  '"Star4000", "Star4000 Extended", "Lato", "Helvetica Neue", "Arial", sans-serif',
      "--ws-font-led":      '"Star4000 Large", "Star4000", "Courier New", monospace',
      "--ws-font-small":    '"Star4000 Small", "Star4000", "Arial", sans-serif',
    }
  },
  gaps: [
    "Extended Forecast should be 3 vertical day-panels with the louvered blue gradient.",
    "Current Conditions wants the icon-left / fields-right layout from the broadcast stills.",
    "Almanac needs its scene-specific orange-top / purple-bottom split background.",
    "Some product titles may be later than the 1992-1995 label: \"Local Doppler Radar\", \"Travel Cities Forecast\" and the optional \"Daily Planner\" are unconfirmed for those years."
  ]
};
