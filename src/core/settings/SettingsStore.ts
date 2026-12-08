/**
 * User-facing settings, persisted to localStorage.
 *
 * This used to say disk persistence via Electron's userData path was still
 * to do, as though settings did not survive a restart. They do: in a packaged
 * build Chromium backs localStorage with a LevelDB store under userData, and
 * the same code persists in a browser for the web deployment.
 *
 * What is genuinely still open is narrower — localStorage is *origin*-scoped,
 * so the dev server (`localhost:5173`) and a packaged build (`awc-asset://app`)
 * keep separate settings. Moving to a file under `app.getPath("userData")`
 * would unify them. See docs/TODO.md. The store is reactive —
 * subscribers are notified on every change so the UI and the scheduler can
 * respond without a global event bus.
 */
import { THEMES } from "./themes";
import { NARRATORS } from "../../audio/manifests/narratorSchema";

export interface Settings {
  /** Map of flavor (scene) id → whether it's enabled in the cycle. */
  enabledFlavors: Record<string, boolean>;
  /** Music master enable. */
  musicEnabled: boolean;
  /** Confidence threshold for using AJ clips vs TTS fallback. */
  clipConfidence: "confirmed" | "likely" | "guess";
  /** Use recorded narrator clips at all (vs announcements only). */
  useAjVoice: boolean;
  /** Use high-contrast theme. */
  highContrast: boolean;
  /** Hold still: animated icons as stills, the radar on its latest frame,
   *  crawls stopped. Also on when the system asks for reduced motion. */
  reduceMotion: boolean;
  /** Single-key shortcuts (M, N, digits, Space, comma, ?). Off for speech
   *  recognition users and anyone who presses keys by accident; keys with
   *  Ctrl, the arrows, Page Up/Down and Escape still work (WCAG 2.1.4). */
  singleKeyShortcuts: boolean;
  /** Automatically advance scenes on their hold timer. When false, scenes
   *  only change on explicit user input (left/right/1-5). */
  autoCycle: boolean;
  /** Alert sound bus volume, 0..1. 0: alerts are announced and notified, silently. */
  alertVolume: number;
  /** Play the machine's own recorded alert beep, where its voice recorded
   *  one, instead of the synthesized alert sound. */
  machineAlertBeeps: boolean;
  /** After an Act now or Emergency sound, the narrator's recorded "A tornado
   *  warning has been issued" clip opens the alerts scene. */
  narratorAlertClips: boolean;
  /** Tell mesoscale discussions covering home. Favorites have their own
   *  switch (Place.watchDiscussions). */
  discussionsHome: boolean;
  /** Which kinds of discussion to tell, at home and favorites alike. */
  discussionsSevere: boolean;
  discussionsWinter: boolean;
  discussionsRain: boolean;
  /** Tell the Storm Prediction Center's severe risk for home, and each
   *  change to it. Favorites have their own switch (Place.watchOutlooks). */
  outlooksHome: boolean;
  /** Tell the Storm Prediction Center's fire weather risk for home, and
   *  each change to it. Favorites follow their storm outlook switch. */
  fireHome: boolean;
  /** Tell hurricanes and tropical storms near home. Favorites have their
   *  own switch (Place.watchTropical). */
  tropicalHome: boolean;
  /** Tell river and coastal flooding at gauges near home. Favorites have
   *  their own switch (Place.watchRivers). */
  riversHome: boolean;
  /** Tell earthquakes near home. Favorites have their own switch
   *  (Place.watchQuakes). */
  quakesHome: boolean;
  /** The smallest earthquake told, at home and favorites alike. */
  quakesMinMagnitude: number;
  /** How far from a place an earthquake is told, in miles. */
  quakesRadiusMi: number;
  /** Tell when the northern lights may be visible from home now. */
  skyAuroraHome: boolean;
  /** The desktop app checks weather.codyhurst.com for a newer version at
   *  start and every `updateCheckMinutes`, and says when there is one. */
  checkForUpdates: boolean;
  /** How often those checks run, in minutes. */
  updateCheckMinutes: number;
  /** The version that last ran here, so the first start of a newer one shows
   *  What's new. Null until a version that knows to set it has run. */
  lastVersion: string | null;
  /** Active visual theme. */
  theme:
    | "ws3000"
    | "ws4000-v1"
    | "ws4000-v2"
    | "wsjr"
    | "weatherstarxl"
    | "weatherscan-local"
    | "weatherscan-v1"
    | "weatherscan-v2"
    | "intellistar1"
    | "intellistar2";
  /** Voice narrator selection. Null = use theme default. */
  narrator: string | null;
  /** Seconds to wait after narration finishes before transitioning. */
  postNarrationDelay: number;
  /** Scene length: every scene's hold is multiplied by this, 0.5 to 10. */
  sceneLength: number;
  /** Speak the rain and snow the app finds in the radar picture (new,
   *  approaching, intensified). NWS alerts are announced whatever this says. */
  radarNowcasts: boolean;
  /** Speak what the Weather Service radars detect in storms: rotation,
   *  tornado signatures, large hail (src/radar/level3). A second source,
   *  so a second switch: either can be heard without the other. */
  radarDetections: boolean;
  /** Speak lightning near home and favorites, from the GOES satellite
   *  (src/radar/glm). Its own switch: its files cost about 80 MB an hour
   *  while read, which is only while a tracked storm is near a place. */
  lightningNearPlaces: boolean;
  /** Speak NOAA's storm model's chances of a tornado, hail and wind for the
   *  storms near the places (src/radar/probsevere). Its own switch: an
   *  estimate, not what the radars saw. On by default; under 1 MB an hour. */
  probSevere: boolean;
  /** How the radar's own detections are told: plain words, radar terms
   *  (TVS, mesocyclone, delta-V), or both, radar terms in brackets. */
  radarWording: "plain" | "radar" | "both";
  /** How much of the radar's news is told: 1 tornado signatures only, 2 with
   *  strong rotation and large hail, 3 with routine changes, 4 everything. */
  radarMaxTier: 1 | 2 | 3 | 4;
  /** The colours one radar's velocity is drawn in on the map: red toward
   *  and green away, as radar users know them, or blue and orange, which
   *  colour-blind eyes tell apart. Not tied to high contrast. */
  radarVelocityColors: "red-green" | "blue-orange";
  /** Speak storm reports near home and the favorites: tornadoes, hail,
   *  damaging wind and flash flooding people reported to the Weather Service
   *  (src/radar/reports). Ground truth, so a switch apart from the radar's. */
  stormReports: boolean;
  /** Music bus volume, 0..1. */
  musicVolume: number;
  /** NOAA Weather Radio stream master enable. */
  nwrEnabled: boolean;
  /** NWR transmitter call sign (e.g. "KEC49"). Null = use favorite location. */
  nwrCallSign: string | null;
  /** NWR bus volume, 0..1. */
  nwrVolume: number;
  /** Map Navigation grid-explorer step size in miles per arrow press.
   *  Adjustable live with [ and ] inside grid mode; this stores the
   *  preference across sessions. One of GRID_STEP_PRESETS_MI. */
  mapGridStepMi: number;
}

/** Every 10 minutes, hour, 6 hours, day. A check fetches one small file. */
export const UPDATE_CHECK_PRESETS_MIN = [10, 60, 360, 1440] as const;
/** The Scene length choices, as multipliers of each scene's own hold. */
export const SCENE_LENGTH_PRESETS = [0.5, 0.75, 1, 1.5, 2, 3, 5, 10] as const;

/** Allowed grid-explorer step sizes, miles per arrow press. */
export const GRID_STEP_PRESETS_MI = [1, 3, 5, 10, 25] as const;
/** Magnitude 2.5 is about the smallest most people feel; 3.5 is felt
 *  widely enough to be talked about, which is why it is the default. */
export const QUAKE_MAGNITUDE_PRESETS = [2.5, 3, 3.5, 4, 4.5, 5, 6] as const;
export const QUAKE_RADIUS_PRESETS_MI = [25, 50, 100, 200, 300, 500] as const;

const STORAGE_KEY = "awc.settings.v1";

const isBool = (v: unknown) => typeof v === "boolean";
const inRange = (lo: number, hi: number) => (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const oneOf = (xs: readonly unknown[]) => (v: unknown) => xs.includes(v);

/**
 * What each setting may hold. A value outside it is dropped and the setting
 * keeps what it had, whether it came from the panel, a hotkey or a stored
 * file someone edited by hand: a scene length of 0 froze the loop, and a
 * volume of 40 (a percentage where a fraction belongs) clipped every sound.
 */
const VALID: { [K in keyof Settings]: (v: unknown) => boolean } = {
  enabledFlavors: (v) => typeof v === "object" && v !== null && Object.values(v).every(isBool),
  musicEnabled: isBool,
  clipConfidence: oneOf(["confirmed", "likely", "guess"]),
  useAjVoice: isBool,
  highContrast: isBool,
  reduceMotion: isBool,
  singleKeyShortcuts: isBool,
  autoCycle: isBool,
  alertVolume: inRange(0, 1),
  machineAlertBeeps: isBool,
  narratorAlertClips: isBool,
  discussionsHome: isBool,
  discussionsSevere: isBool,
  discussionsWinter: isBool,
  discussionsRain: isBool,
  outlooksHome: isBool,
  fireHome: isBool,
  tropicalHome: isBool,
  riversHome: isBool,
  quakesHome: isBool,
  quakesMinMagnitude: oneOf(QUAKE_MAGNITUDE_PRESETS),
  quakesRadiusMi: oneOf(QUAKE_RADIUS_PRESETS_MI),
  skyAuroraHome: isBool,
  checkForUpdates: isBool,
  updateCheckMinutes: oneOf(UPDATE_CHECK_PRESETS_MIN),
  lastVersion: (v) => v === null || (typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v)),
  theme: (v) => THEMES.some((t) => t.id === v),
  narrator: (v) => v === null || NARRATORS.some((n) => n.id === v),
  postNarrationDelay: inRange(0, 10),
  sceneLength: oneOf(SCENE_LENGTH_PRESETS),
  radarNowcasts: isBool,
  radarDetections: isBool,
  lightningNearPlaces: isBool,
  probSevere: isBool,
  radarWording: oneOf(["plain", "radar", "both"]),
  radarMaxTier: oneOf([1, 2, 3, 4]),
  radarVelocityColors: oneOf(["red-green", "blue-orange"]),
  stormReports: isBool,
  musicVolume: inRange(0, 1),
  nwrEnabled: isBool,
  // Call signs are letters then digits, KEC49 or WXK27, and a second mount
  // at one transmitter adds a suffix, KEC55_2. Typing one in builds it a
  // character at a time, so a partial one is allowed.
  nwrCallSign: (v) => v === null || (typeof v === "string" && /^[A-Z0-9_]{1,16}$/.test(v)),
  nwrVolume: inRange(0, 1),
  mapGridStepMi: oneOf(GRID_STEP_PRESETS_MI),
};

/** The valid part of a patch, and the names of the keys that were not. */
export function validatePatch(patch: Partial<Settings>): { ok: Partial<Settings>; rejected: string[] } {
  const ok: Record<string, unknown> = {};
  const rejected: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const rule = VALID[k as keyof Settings];
    if (rule && rule(v)) ok[k] = v;
    else rejected.push(k);
  }
  return { ok: ok as Partial<Settings>, rejected };
}

export const DEFAULT_SETTINGS: Settings = {
  enabledFlavors: {
    // Core Weatherscan loop (default theme) — ON by default
    current: true,
    localforecast: true,
    radar: true,
    extended: true,
    hourly: true,
    travel: true,
    almanac: true,
    alerts: true,
    // Value-add scenes — OFF by default (toggled in Settings)
    detailed: false,
    feelslike: false,
    overnight: false,
    weekend: false,
    precip: false,
    temptrend: false,
    traffic: false,
    airport: false,
    upnext: false,
    // On: it only comes up where there's water near home.
    marine: true,
  },
  musicEnabled: true,
  clipConfidence: "likely",
  useAjVoice: true,
  highContrast: false,
  reduceMotion: false,
  singleKeyShortcuts: true,
  autoCycle: true,
  alertVolume: 0.8,
  machineAlertBeeps: false,
  narratorAlertClips: true,
  discussionsHome: true,
  discussionsSevere: true,
  discussionsWinter: true,
  discussionsRain: true,
  outlooksHome: true,
  fireHome: true,
  tropicalHome: true,
  riversHome: true,
  quakesHome: true,
  quakesMinMagnitude: 3.5,
  quakesRadiusMi: 100,
  skyAuroraHome: true,
  checkForUpdates: true,
  updateCheckMinutes: 10,
  lastVersion: null,
  theme: "ws4000-v2" as const,
  narrator: null,
  postNarrationDelay: 3,
  sceneLength: 1,
  radarNowcasts: true,
  radarDetections: true,
  lightningNearPlaces: false,
  probSevere: true,
  radarWording: "both" as const,
  radarMaxTier: 3 as const,
  radarVelocityColors: "red-green" as const,
  stormReports: true,
  musicVolume: 0.6,
  nwrEnabled: false,
  nwrCallSign: null,
  nwrVolume: 0.5,
  mapGridStepMi: 10,
};

export class SettingsStore {
  private state: Settings = { ...DEFAULT_SETTINGS };
  private listeners = new Set<(s: Settings) => void>();

  constructor() {
    this.load();
  }

  get(): Settings {
    return this.state;
  }

  update(patch: Partial<Settings>): void {
    const { ok, rejected } = validatePatch(patch);
    if (rejected.length > 0) console.warn(`Settings: ignored invalid ${rejected.join(", ")}`);
    if (Object.keys(ok).length === 0) return;
    this.state = { ...this.state, ...ok };
    this.persist();
    this.notify();
  }

  setFlavorEnabled(flavorId: string, enabled: boolean): void {
    this.state = {
      ...this.state,
      enabledFlavors: { ...this.state.enabledFlavors, [flavorId]: enabled }
    };
    this.persist();
    this.notify();
  }

  isFlavorEnabled(flavorId: string): boolean {
    const v = this.state.enabledFlavors[flavorId];
    if (v !== undefined) return v;
    // Fall back to the default for this flavor (value-add scenes default OFF)
    const d = DEFAULT_SETTINGS.enabledFlavors[flavorId];
    return d !== undefined ? d : false;
  }

  subscribe(fn: (s: Settings) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private load(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Settings>;
      // Migrate old "intellistar" theme ID to "intellistar1"
      if ((parsed as Record<string, unknown>).theme === "intellistar") {
        parsed.theme = "intellistar1";
      }
      // Migrate retired themes: classic90s was a soft duplicate of WS4000;
      // intellistar2jr was consolidated into the unified "intellistar2"
      // theme (IntelliStar 2 / 2 Jr HD). The single "weatherscan" theme
      // was split into three era-specific themes in v0.5 — existing users
      // land on V1 since the screenshots that shipped matched that era.
      const retired = (parsed as Record<string, unknown>).theme;
      if (retired === "classic90s") parsed.theme = "ws4000-v2";
      if (retired === "intellistar2jr") parsed.theme = "intellistar2";
      if (retired === "weatherscan") parsed.theme = "weatherscan-v1";
      // v0.6: WS4000 split into v1 (2001-2004 flat-orange header) and
      // v2 (2005-2009 floating pane / footer). Existing users land on
      // v2 since it's the more polished and longer-lived broadcast look.
      if (retired === "ws4000") parsed.theme = "ws4000-v2";
      // High Contrast was never a TWC hardware unit — retired as a theme.
      // The `highContrast` boolean remains as an overlay on any theme.
      if (retired === "highcontrast") parsed.theme = "weatherscan-v1";
      // The bundled-tone checkbox was never wired to anything. Someone who
      // ticked it wanted the recorded tone, which is what the setting that
      // replaced it does.
      const legacy = parsed as Record<string, unknown>;
      if (legacy.useBundledAlertTone === true && legacy.machineAlertBeeps === undefined) parsed.machineAlertBeeps = true;
      delete legacy.useBundledAlertTone;
      // The radars' detections were told under "Announce storms found on
      // radar" until they had a switch of their own. Someone who had turned
      // that off didn't want them either.
      if (legacy.radarNowcasts === false && legacy.radarDetections === undefined) parsed.radarDetections = false;
      // Unknown keys from older versions, and values out of range, fall back
      // to the defaults one setting at a time rather than all at once.
      const { ok } = validatePatch(parsed);
      this.state = {
        ...DEFAULT_SETTINGS,
        ...ok,
        enabledFlavors: { ...DEFAULT_SETTINGS.enabledFlavors, ...(ok.enabledFlavors ?? {}) }
      };
    } catch {
      // Ignore corrupt settings; fall back to defaults.
    }
  }

  private persist(): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota errors.
    }
  }

  private notify(): void {
    for (const fn of this.listeners) fn(this.state);
  }
}
