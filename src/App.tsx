import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildServices, FLAVORS, type Services } from "./bootstrap";
import type { RainViewerClient } from "./core/weather/RainViewerClient";
import type { StormEvent } from "./core/radar/StormScanner";
import { STORM_NOTICES_SPOKEN, stormAnnouncement, stormNotices, stormRoundNotifies, stormSummary, stormSummaryToast, stormToast } from "./core/radar/stormNotices";
import { isSevereAlert, severityRank, type AlertUpdate } from "./core/alerts/AlertWatcher";
import { alertToast, continuedText, motionUpdateToast, traySummary } from "./core/alerts/alertToast";
import { alertMotionText, motionAt, nearestPlace, withMotion } from "./core/alerts/warningMotion";
import { townLookup, withTown } from "./core/alerts/stormTown";
import { watchProbsBrief, watchProbsToast } from "./core/spc/watchProbs";
import { MotionTeller } from "./core/alerts/MotionTeller";
import { favoriteAlertText, favoriteAnnouncement, favoriteCue, placesText } from "./core/alerts/FavoriteAlertWatcher";
import { discussionAnnouncement, discussionPrefs, discussionToast } from "./core/discussions/DiscussionWatcher";
import { outlookAnnouncement, outlookPrefs, outlookToast } from "./core/spc/OutlookWatcher";
import { fireAnnouncement, firePrefs, fireToast } from "./core/spc/FireWatcher";
import { tropicalAnnouncement, tropicalPrefs, tropicalToast, tropicalVoice } from "./core/tropical/TropicalWatcher";
import { riverPrefs } from "./core/rivers/RiverWatcher";
import { RIVER_NOTICES_SPOKEN, riverAnnouncement, riverSummary, riverSummaryToast, riverToast } from "./core/rivers/gauge";
import { QUAKE_NOTICES_SPOKEN, quakeAnnouncement, quakePrefs, quakeSummary, quakeSummaryToast, quakeToast } from "./core/quakes/QuakeWatcher";
import { auroraAnnouncement, auroraToast } from "./core/sky/SkyService";
import { afdAnnouncement, afdToast } from "./core/afd/AfdWatcher";
import { alertLevel, cueFor, interrupts, loudest } from "./core/alerts/alertLevel";
import { alertVoice } from "./core/alerts/alertVoice";
import type { VoiceLine } from "./audio/voiceLines";
import { machineBeepSrc } from "./audio/AlertTones";
import type { CueLevel } from "./audio/alertCues";
import { notificationProblem, onNotificationProblem, sendDesktopNotification, type DesktopNotification } from "./core/alerts/desktopNotify";
import { NoticeGate } from "./radar/level3/notices";
import { heardNews, narrationPlaces, speechOrder } from "./radar/level3/service";
import { moreReportsText, moreReportsToast, reportAnnouncement, reportCue, reportRound, reportToast, reportVoice } from "./radar/reports/stormReports";
import { radarLinkNow } from "./radar/reports/radarLink";
import { getTheme, applyTheme, getSceneOrder, setSceneBackdrop, type ThemeId } from "./core/settings/themes";
import { getSceneBackground, pickBackground } from "./core/settings/backgroundCatalog";
import type { NarratorId } from "./audio/manifests/narratorSchema";
import type { SchedulerEvent } from "./core/scenes/SceneScheduler";
import type { CurrentConditionsData } from "./core/scenes/scenes/CurrentConditionsScene";
import type { ExtendedForecastData } from "./core/scenes/scenes/ExtendedForecastScene";
import type { HourlyForecastData } from "./core/scenes/scenes/HourlyForecastScene";
import type { AlertsData } from "./core/scenes/scenes/AlertsScene";
import type { LocalForecastData } from "./core/scenes/scenes/LocalForecastScene";
import type { OvernightForecastData } from "./core/scenes/scenes/OvernightForecastScene";
import type { WeekendForecastData } from "./core/scenes/scenes/WeekendForecastScene";

import { AnnouncerContext } from "./a11y/AnnouncerContext";
import { focusStage, refocusStage, stageHasFocus, stageIsOnlyTabStop } from "./a11y/stageFocus";
import { usePauseWhileOpen } from "./a11y/usePauseWhileOpen";
import { isActivatable, isEditable } from "./a11y/KeyboardRouter";
import { isModalOpen } from "./a11y/modality";
import { suggestCallSignForPlace, findStation } from "./audio/nwrStations";
import { composeCurrentConditions, composeExtendedForecast, composeHourlyForecast, composeAlerts, composeRadar, composeLocalForecast, composeOvernightForecast, composeWeekendForecast, composeSceneIntro } from "./audio/PhraseComposer";

import { setIconBase, chooseIcon } from "./ui/weatherscan/WeatherIcon";
import { setAlertIconBase } from "./ui/weatherscan/alertIcons";
import { setMoonIcons } from "./ui/weatherscan/moonIcons";
import { systemReducesMotion } from "./ui/useReducedMotion";
import { setProductEra } from "./audio/manifests/sceneSegments";
import { WeatherscanFrame } from "./ui/weatherscan/WeatherscanFrame";
import { WeatherscanLBar } from "./ui/weatherscan/WeatherscanLBar";
import { Ws4000Footer } from "./ui/weatherscan/Ws4000Footer";
import { Lot8sFrame } from "./ui/weatherscan/Lot8sFrame";
import { PrecipLegend } from "./ui/scenes/PrecipLegend";
import { CityTicker } from "./ui/weatherscan/CityTicker";
import { AnnouncementRegion } from "./ui/semantic/AnnouncementRegion";
import { ErrorBoundary } from "./ui/semantic/ErrorBoundary";
import { HelpDialog } from "./ui/semantic/HelpDialog";
import { keysHereSpeech, type MapNavMode } from "./a11y/keyHelp";
import { setSceneRepeat } from "./a11y/sceneRepeat";
import { VIEW_KEYS, letterApplies, viewAfterKey, type View, type ViewMode } from "./a11y/viewKeys";
import { WhatsNewDialog } from "./ui/semantic/WhatsNewDialog";
import { UpdateService, availableText } from "./core/update/UpdateService";
import { MEDIA_CHECK_MS, MEDIA_UPDATE_HOW, mediaUpdateText } from "./core/media/mediaNotice";
import { packLabel } from "./ui/settings/MediaLibrarySection";
import { showWhatsNew, whatsNewFor } from "./core/update/whatsNew";
import { FirstRunSetup } from "./ui/semantic/FirstRunSetup";
import { StartupSplash } from "./ui/semantic/StartupSplash";
import { SceneUnavailable } from "./ui/scenes/SceneUnavailable";
import { ProductUnavailable } from "./ui/scenes/ProductUnavailable";
import { getDevice, productAvailability, absentNote, resolveNarrator, narrationOf, type ProductId } from "./devices";
import { resolveSceneView } from "./ui/scenes/sceneRegistry";
import { PlacesMode } from "./ui/mapnav/PlacesMode";
import { ReaderView } from "./ui/reader/ReaderView";
import { SkyReader } from "./ui/sky/SkyReader";
import { OutlookReader } from "./ui/report/OutlookReader";
import { MapNavView } from "./ui/mapnav/MapNavView";
import { SettingsPanel } from "./ui/settings/SettingsPanel";

import "./ui/weatherscan/weatherscan.css";
import { fullName, shortName } from "./core/places/placeName";
import type { Place } from "./core/types";

/** How long after the window is back before music, radio and narration
 *  resume: room for the screen reader to say where focus is. */
const RESUME_AFTER_MS = 1500;

/**
 * What a download or check the user started says as it goes (media library,
 * updates). With Settings or another dialog open, on the "ui" channel, which
 * a dialog doesn't hold, so it's heard as it happens; otherwise polite and
 * kept, so a dialog opened meanwhile doesn't lose it.
 */
function tellProgress(services: Services, text: string): void {
  if (isModalOpen()) void services.announcer.announce(text, "ui");
  else void services.announcer.announce(text, "polite", { keep: true });
}

export default function App() {
  const services = useMemo(() => buildServices(), []);
  const [event, setEvent] = useState<SchedulerEvent>({ status: "stopped", index: 0, scene: null, interrupted: false, sceneToken: 0 });
  const [viewMode, setViewMode] = useState<ViewMode>("scenes");
  const [audioStarted, setAudioStarted] = useState(false);
  // Music waits for both: the mnemonic first, then the weather for the
  // place it's about. Starting with the mnemonic put the two on top of
  // each other, with nothing on screen yet.
  const [mnemonicPlayed, setMnemonicPlayed] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  // Closed to the tray (Electron): alerts only. The ref is for effects that
  // read it without re-running.
  const [inBackground, setInBackground] = useState(false);
  const backgroundRef = useRef(false);
  const [alertCount, setAlertCount] = useState(0);
  const [alertsList, setAlertsList] = useState<import("./core/types").WeatherAlert[]>([]);
  const alertsListRef = useRef<import("./core/types").WeatherAlert[]>([]);
  useEffect(() => { alertsListRef.current = alertsList; }, [alertsList]);
  const [alertTickerText, setAlertTickerText] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Escape in a dialog closes it, and the dialog keeps the key from the
  // router's own Escape. So it silences here, as Escape does on the scenes.
  const silence = useCallback(() => {
    services.announcer.cancel();
    services.sequencer.abort();
  }, [services]);
  const [placesList, setPlacesList] = useState(services.places.list());
  // Fresh install / fresh browser profile: nothing is in storage, so the
  // places list is a placeholder. Hold the scene cycle and every poller
  // until the user picks a home — otherwise we'd fetch and announce weather
  // for a location they never chose.
  const [needsSetup, setNeedsSetup] = useState(() => services.places.isFirstRun());
  // What's new, once, on the first start of a newer version than last ran
  // here; decided before this start records its own version.
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const whatsNewAtStart = useRef(showWhatsNew(services.settings.get().lastVersion, __APP_VERSION__, !needsSetup));
  const whatsNew = useMemo(() => whatsNewFor(__WHATS_NEW__, __APP_VERSION__), []);
  useEffect(() => {
    if (services.settings.get().lastVersion !== __APP_VERSION__) services.settings.update({ lastVersion: __APP_VERSION__ });
  }, [services]);
  const [activeThemeId, setActiveThemeId] = useState<ThemeId>(services.settings.get().theme as ThemeId);
  const [ldlIconName, setLdlIconName] = useState<string | undefined>(undefined);
  // Persistent chrome — the Weatherscan V2 L-bar and the WeatherStar 4000 v2
  // footer bar — reads live observations beside every scene. Fed from data
  // the app already polls (the 60-second refresh below and the storm scanner)
  // rather than a timer of its own, so the chrome can never disagree with the
  // scene it frames.
  const [chromeObs, setChromeObs] = useState<import("./core/types").Observation | null>(null);
  const [chromeStorms, setChromeStorms] = useState<import("./core/radar/StormTracker").TrackedStorm[]>([]);
  /** Nearby markets for the Weatherscan city ticker. Ten-minute cache in
   *  WeatherService, so this poll is cheap despite costing six requests. */
  const [tickerCities, setTickerCities] = useState<import("./core/types").NearbyObservation[]>([]);
  /** Month-to-date rainfall for the footer bar, from the station's NWS
   *  climate report. Null where the station does not issue one. */
  const [monthPrecipIn, setMonthPrecipIn] = useState<number | null>(null);
  /** The role="application" wrapper inside the stage. Focus has to be inside
   *  it or NVDA and JAWS never leave browse mode — see focusStage below. */
  const stageRef = useRef<HTMLDivElement>(null);
  // Whether the forecast discussion has said its full introduction (the
  // keys, and that the warnings are the authority) this session. Set by the
  // reader when it's said, not on the key: an entry left before the
  // discussion loads hasn't heard it, and StrictMode runs updaters twice.
  const readerIntroducedRef = useRef(false);
  // The same for tonight's sky (S): its keys are said the first time only.
  const skyIntroducedRef = useRef(false);
  // And for the outlooks (O).
  const outlooksIntroducedRef = useRef(false);
  const startedRef = useRef(false);
  const audioStartedRef = useRef(false);
  /** The audio-unlock routine, exposed so a known-good user gesture (the
   *  first-run form submit) can trigger it directly rather than relying on
   *  the window-level listeners having seen the keystroke. */
  const unlockAudioRef = useRef<(() => void) | null>(null);
  const viewModeRef = useRef<ViewMode>(viewMode);
  /** Map Navigation's mode, for Shift+F1. */
  const mapNavModeRef = useRef<MapNavMode>("storms");
  /** A radar replay is loading or running: Escape in Replay mode ends it. */
  const replayBusyRef = useRef(false);
  viewModeRef.current = viewMode;
  /** Which scene is on screen, readable from service callbacks without
   *  re-subscribing them on every scene change. */
  const currentSceneIdRef = useRef<string | null>(null);
  currentSceneIdRef.current = event.scene?.id ?? null;

  // In the scene loop the stage is the only tab stop, so in the desktop app
  // Tab would leave focus on <body>, which drops a screen reader out of the
  // application without a word. There Tab stays on the stage and says which
  // keys change scenes, which also answers anyone with the old Tab habit.
  // Where there is somewhere to go (a browser's toolbar, a control) Tab goes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
      const stage = stageRef.current;
      if (!stage || !window.awc || isModalOpen() || viewModeRef.current !== "scenes") return;
      if (!stageHasFocus(stage) || !stageIsOnlyTabStop(stage)) return;
      e.preventDefault();
      // Focused again, so a screen reader that missed the first focus (and
      // stayed in browse mode, keeping the arrows) hears it now.
      refocusStage(stage);
      void services.announcer.announce("Page Down for the next scene, Page Up for the previous.", "ui");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [services]);

  // The window back in front (from the tray, Alt+Tab, a restart): focus the
  // stage again, or the scene keys go to the screen reader's browse mode and
  // nothing says why. Again even when the page says the stage has focus:
  // NVDA drops a focus event from a window that isn't in front yet, so the
  // stage could hold focus with NVDA never told. A beat later, once NVDA has
  // seen the window come forward.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const recover = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (viewModeRef.current !== "scenes" || document.visibilityState === "hidden" || !document.hasFocus()) return;
        const stage = stageRef.current;
        if (stageHasFocus(stage)) refocusStage(stage);
        else focusStage(stage, { onlyIfLost: true });
      }, 150);
    };
    window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
    };
  }, []);

  // Wire scheduler subscription.
  useEffect(() => services.scheduler.subscribe(setEvent), [services]);

  // Using a scene is reading it: an arrow, any other key, or a click starts
  // the hold over, so the scene doesn't change under someone halfway down the
  // hours. Keys that change the scene reschedule it anyway; Tab and lone
  // modifiers are not reading.
  useEffect(() => {
    const IGNORED = new Set(["Tab", "Shift", "Control", "Alt", "Meta"]);
    const onActivity = (e: Event) => {
      if (e instanceof KeyboardEvent && IGNORED.has(e.key)) return;
      if (viewModeRef.current !== "scenes" || isModalOpen() || isEditable(e.target)) return;
      services.scheduler.extendHold();
    };
    window.addEventListener("keydown", onActivity);
    window.addEventListener("pointerdown", onActivity);
    return () => {
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("pointerdown", onActivity);
    };
  }, [services]);

  // Recovery only — see focusStage. A scene change unmounts whatever the user
  // was inside, and if that element held focus it goes to <body>, which drops
  // NVDA back into browse mode silently. This puts it back. If focus is
  // somewhere valid (a dialog, an input, the stage itself) this does nothing.
  useEffect(() => {
    focusStage(stageRef.current, { onlyIfLost: true });
  }, [event.sceneToken]);

  // Keep the places list reactive to store changes (add/remove/set home).
  // Also push the active home into the scheduler AND storm scanner so
  // both refetch for the new location when the user changes home.
  useEffect(() => {
    return services.places.subscribe((list) => {
      setPlacesList(list);
      const home = list.find((p) => p.isHome) ?? list[0];
      if (home) {
        const themeId = services.settings.get().theme as ThemeId;
        services.scheduler.setContext({ place: home, weather: services.weather, themeId });
        services.stormScanner.setPlace(home);
        // Same seam re-points NWS alert polling — the watcher resets its
        // seen-set so alerts already active at the new home announce fresh.
        services.alertWatcher.setPlace(home);
      }
      // Favorites switched on for warnings, minus home.
      services.favoriteAlerts.sync(list);
    });
  }, [services]);

  // Backfill each place's timezone. Places created since the field existed
  // pick it up from the /points lookup below on first resolve; places saved
  // to localStorage before it existed never will on their own, and without
  // it every weather time falls back to the viewer's zone. One resolve per
  // place, persisted, so this is a no-op on every later launch. ensureGrid
  // is the same call the scenes make anyway, so for the home place this
  // costs no extra request.
  const tzBackfillRef = useRef(new Set<string>());
  useEffect(() => {
    if (needsSetup) return;
    for (const p of placesList) {
      if (p.timeZone || tzBackfillRef.current.has(p.id)) continue;
      tzBackfillRef.current.add(p.id);
      void services.weather
        .ensureGrid(p)
        .then((ready) => {
          if (ready.timeZone) services.places.patch(p.id, { timeZone: ready.timeZone });
        })
        .catch(() => {
          // Allow a retry on the next list change — the fetch failed, the
          // place did not get worse than it already was.
          tzBackfillRef.current.delete(p.id);
        });
    }
  }, [services, needsSetup, placesList]);

  // Keep the scheduler context's themeId in sync when the user changes
  // themes — scenes that read it (ExtendedForecastScene) re-render with
  // the era-appropriate title and period count.
  useEffect(() => {
    // Only re-enter the current scene when something the scheduler context
    // actually depends on changes — namely the home place or the active
    // theme. Without this guard, every settings update (volume nudges,
    // music toggle, NWR toggle, etc.) would call setContext() which
    // re-prepares the current scene and restarts narration. The user
    // perceives that as "pressing 1 keeps changing scenes."
    let lastPlaceKey: string | null = null;
    let lastThemeId: string | null = null;
    return services.settings.subscribe((s) => {
      const home = services.places.list().find((p) => p.isHome) ?? services.places.list()[0];
      if (!home) return;
      const placeKey = home.id;
      const themeId = s.theme as ThemeId;
      if (placeKey === lastPlaceKey && themeId === lastThemeId) return;
      lastPlaceKey = placeKey;
      lastThemeId = themeId;
      services.scheduler.setContext({
        place: home,
        weather: services.weather,
        themeId,
      });
    });
  }, [services]);

  // Reactive flavor predicate.
  useEffect(() => {
    services.scheduler.setEnabledPredicate((id) => services.settings.isFlavorEnabled(id));
    return services.settings.subscribe(() => {
      services.scheduler.setEnabledPredicate((id) => services.settings.isFlavorEnabled(id));
    });
  }, [services]);

  // Motion: the setting or the system's, on `body[data-motion]` for the CSS
  // and useReducedMotion. Before the first paint, so nothing moves for a
  // frame first.
  useLayoutEffect(() => {
    const apply = () => {
      const reduce = services.settings.get().reduceMotion || systemReducesMotion();
      document.body.dataset.motion = reduce ? "reduce" : "full";
    };
    apply();
    const off = services.settings.subscribe(apply);
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    mq?.addEventListener?.("change", apply);
    return () => {
      off();
      mq?.removeEventListener?.("change", apply);
    };
  }, [services]);

  // Apply theme on mount and when settings change.
  // Also updates music filtering, icon set, and scene order to match the active theme.
  //
  // Only does expensive DOM/CSS work when the theme or contrast actually
  // changed — without this guard, every volume nudge (1 / Shift+1 / 2 /
  // Shift+2) would re-run applyTheme() and trigger a CSS transition
  // cascade, making the screen flash dark/light on every keypress.
  useEffect(() => {
    let prevThemeId: ThemeId | null = null;
    let prevContrast: boolean | null = null;
    const apply = (s: typeof services.settings extends { get(): infer R } ? R : never) => {
      const themeId = s.theme as ThemeId;
      const contrast = s.highContrast || systemWantsContrast();
      const themeChanged = themeId !== prevThemeId;
      const contrastChanged = contrast !== prevContrast;
      if (!themeChanged && !contrastChanged) return;

      if (themeChanged) {
        setActiveThemeId(themeId);
        const theme = getTheme(themeId);
        applyTheme(theme);
        document.body.dataset.theme = themeId;
        setIconBase(theme.iconSet);
        setAlertIconBase(theme.alertIconSet ?? null);
        setMoonIcons(theme.moonIcons ?? null);
        // Narration must use the product names this hardware actually used —
        // "36 Hour Forecast" and "Daily Planner" before September 2004.
        setProductEra(themeId);
        try { services.music.setMusicTags(theme.musicTags); } catch { /* ignore */ }
        // Stop any playing narration first — the old clips belong to the
        // previous theme's narrator and shouldn't overlap into the new one.
        services.sequencer.stop();
        services.scheduler.setSceneOrder(getSceneOrder(themeId));
        prevThemeId = themeId;
      }
      if (contrastChanged) {
        document.body.dataset.contrast = contrast ? "high" : "normal";
        prevContrast = contrast;
      }
    };
    apply(services.settings.get());
    const off = services.settings.subscribe(apply);
    // The system's own setting counts too: Windows High Contrast (which
    // Chromium reports as forced-colors) and the "increase contrast"
    // preference on macOS and GNOME. Followed live, as the OS changes it.
    const queries = CONTRAST_QUERIES.map((q) => window.matchMedia?.(q)).filter((m): m is MediaQueryList => !!m);
    const onSystem = () => apply(services.settings.get());
    queries.forEach((m) => m.addEventListener?.("change", onSystem));
    return () => {
      off();
      queries.forEach((m) => m.removeEventListener?.("change", onSystem));
    };
  }, [services]);

  // Music master enable + auto-cycle: react to setting changes.
  useEffect(() => {
    return services.settings.subscribe((s) => {
      services.music.setEnabled(s.musicEnabled);
      services.router.setEnabled(s.singleKeyShortcuts);
      services.scheduler.setAutoCycle(s.autoCycle);
      services.scheduler.setPostNarrationDelay(s.postNarrationDelay);
      services.scheduler.setHoldScale(s.sceneLength);
    });
  }, [services]);

  // Start the storm scanner and the NWS alert watcher. Both poll
  // independently of the scene cycle; both re-point on home change via the
  // places subscription above.
  useEffect(() => {
    if (needsSetup) return;
    const home = services.places.home();
    if (home) {
      services.stormScanner.start(home);
      services.favoriteAlerts.sync(services.places.list());
      services.alertWatcher.start(home);
    }
    return () => {
      services.stormScanner.stop();
      services.alertWatcher.stop();
    };
  }, [services, needsSetup]);

  // Keep weather data fresh independently of the scene loop, and push what
  // arrives onto the screen the user is actually looking at.
  //
  // Two failures used to combine here. First, WeatherService only fetched
  // when something asked it to, and the only thing that asked was a scene
  // entering — so a paused loop meant hours-old conditions with nothing
  // saying so. Second, and worse, even a successful background refresh went
  // nowhere: scene data is a snapshot taken at prepare() time, so refilling
  // the cache didn't change a single number on screen. The display only
  // moved when the cycle happened to come back around to that scene.
  //
  // So: poll every minute, then ask the scheduler to re-prepare the current
  // scene from the freshened caches. refreshCurrent() is silent — no clip
  // restart, no re-narration, no effect on the hold timer — so the numbers
  // update underneath the user without interrupting them.
  //
  // Alerts (AlertWatcher, 1 min) and radar (StormScanner, 2 min) poll on
  // their own; this closes the gap for observations and forecasts.
  useEffect(() => {
    if (needsSetup) return;
    const REFRESH_MS = 60_000;
    let stopped = false;
    const refresh = async () => {
      const home = services.places.home();
      if (!home) return;
      // Settle all three before re-preparing: a scene that reads more than
      // one product (Current Conditions reads observation + forecast) would
      // otherwise re-prepare against a half-updated cache and need a second
      // pass to show a consistent picture. allSettled — one product being
      // down must not stop the others from reaching the screen.
      const [obs] = await Promise.allSettled([
        services.weather.getObservation(home),
        services.weather.getForecast(home),
        services.weather.getHourly(home)
      ]);
      if (stopped) return;
      // Same fetch the scenes just re-prepared against, so the chrome shows
      // the reading the scene shows rather than one poll behind it.
      if (obs.status === "fulfilled") setChromeObs(obs.value ?? null);
      try {
        await services.scheduler.refreshCurrent();
      } finally {
        // Settled, not necessarily fetched: offline, the music still starts.
        if (!stopped) setDataReady(true);
      }

      // The city ticker, on the same tick but not the same cadence: this call
      // costs six HTTP requests, so WeatherService holds it for ten minutes
      // and the extra calls here are cache hits. Deliberately last and
      // unawaited by the scene refresh — a slow station must not delay the
      // numbers on screen.
      void services.weather
        .getNearbyObservations(home)
        .then((cities) => { if (!stopped) setTickerCities(cities); })
        .catch(() => { /* the strip just keeps its last list */ });

      // Month-to-date rainfall for the footer bar. Three-hour cache behind a
      // once-a-day product, so this is almost always a cache hit; the station
      // comes from the observation because the climate report is per-station.
      if (obs.status === "fulfilled" && obs.value?.stationId) {
        void services.weather
          .getMonthToDatePrecipIn(obs.value.stationId)
          .then((inches) => { if (!stopped) setMonthPrecipIn(inches); })
          .catch(() => { /* the stop simply stays out of the rotation */ });
      }
    };
    void refresh();
    const id = setInterval(() => void refresh(), REFRESH_MS);
    // Background tabs get their timers throttled; catch up on return.
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [services, needsSetup]);

  // Tier 2 announcements: storm observations from radar (nowcasts).
  // Note this is SEPARATE from NWS alerts (Tier 1) polled below — both
  // routes can fire, with NWS always taking priority.
  useEffect(() => {
    const stormRound: StormEvent[] = [];
    return services.stormScanner.subscribe((e: StormEvent) => {
      const home = services.places.home();
      if (!home) return;
      // Every event carries a fresh snapshot; the L-bar radar reads from the
      // same one the scenes do.
      setChromeStorms(services.stormScanner.getSnapshot().storms);
      // Every completed scan repositions the storms. The radar and storm
      // tracker scenes hold a snapshot from when they were entered, so
      // without this the plotted positions, distances and ETAs on screen
      // stayed at wherever the storms were minutes ago. Silent re-prepare:
      // no re-narration, just moved storms.
      if (e.kind === "updated") {
        const id = currentSceneIdRef.current;
        if (id === "radar") {
          void services.scheduler.refreshCurrent();
        }
      }
      // Radar's own judgement, which some people would rather not hear. NWS
      // alerts come through the alert watcher and are not affected.
      if (!services.settings.get().radarNowcasts) return;
      if (e.kind === "updated") return;
      // A scan's per-storm events arrive together, one after another, so
      // they are gathered and told as one round (stormNotices.ts): a storm
      // new and approaching is one line, and a squall line one summary.
      // Polite, not alert: this is radar-derived judgement, not an NWS
      // product, and letting a 2-minute poller fire role="alert" is exactly
      // what devalued the alert prefix in the first place. Kept and toasted,
      // like the earthquakes, with one radar chime after any alert sound,
      // when a storm is heading for home or close by; a far one is only said.
      stormRound.push(e);
      if (stormRound.length > 1) return;
      queueMicrotask(() => {
        const round = stormNotices(stormRound.splice(0));
        if (round.length === 0) return;
        const notify = stormRoundNotifies(round);
        // Each notification names the town its storm is near (stormTown.ts).
        const town = townLookup((at) => services.weather.reverseGeocode(at));
        if (round.length > STORM_NOTICES_SPOKEN) {
          void services.announcer.announce(stormSummary(round, home.coord), "polite", { keep: true });
          if (notify) {
            const t = stormSummaryToast(round, home.coord);
            void town({ coord: round[0].storm.centroid, lead: "That storm is" }).then((line) =>
              sendDesktopNotification({ ...t, body: withTown(t.body, line, 1), silent: true }));
          }
        } else {
          for (const n of round) {
            void services.announcer.announce(stormAnnouncement(n, home.coord), "polite", { keep: true });
          }
          if (notify) {
            void Promise.all(round.map((n) => town({ coord: n.storm.centroid, lead: "The storm is" }))).then((lines) => {
              round.forEach((n, i) => {
                const t = stormToast(n, home.coord);
                void sendDesktopNotification({ ...t, body: withTown(t.body, lines[i]), silent: true });
              });
            });
          }
        }
        if (!notify) return;
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "radar").catch(() => {});
        })();
      });
    });
  }, [services]);

  // The radars' own detections in the storms near home and favorites:
  // rotation, tornado signatures, large hail (src/radar/level3). Watched
  // while "Announce what the radars detect" or lightning near places is on
  // (lightning is read only while the radars track a storm near a place),
  // or while Map Navigation is open to list them; re-pointed as places
  // change. Keeps running in the tray, like the alert watcher.
  const mapNavOpen = viewMode === "mapnav";
  const mapNavOpenRef = useRef(mapNavOpen);
  const radarSyncRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (mapNavOpenRef.current === mapNavOpen) return;
    mapNavOpenRef.current = mapNavOpen;
    radarSyncRef.current?.();
  }, [mapNavOpen]);
  useEffect(() => {
    if (needsSetup) return;
    const wanted = (s: { radarDetections: boolean; lightningNearPlaces: boolean; probSevere: boolean }) =>
      s.radarDetections || s.lightningNearPlaces || s.probSevere;
    let detections = services.settings.get().radarDetections;
    let on = wanted(services.settings.get());
    let round = 0;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const mine = ++round;
      if (retry) clearTimeout(retry);
      retry = null;
      if (!on && !mapNavOpenRef.current) {
        services.radarNarration.stop();
        return;
      }
      services.weather.getRadarSites().then(
        (sites) => {
          if (mine === round) services.radarNarration.watch(sites, narrationPlaces(services.places.list()));
        },
        () => {
          // Offline at startup: try again rather than stay silent until places change.
          if (mine === round) retry = setTimeout(sync, 60_000);
        }
      );
    };
    sync();
    radarSyncRef.current = sync;
    const offPlaces = services.places.subscribe(sync);
    const offSettings = services.settings.subscribe((s) => {
      const was = detections;
      detections = s.radarDetections;
      if (wanted(s) === on && detections === was) return;
      on = wanted(s);
      // Turned on while watching for Map Navigation or lightning: what's on
      // the radar now is summed up at the next scans, as if just started.
      // Nothing heard while it was off is caught up on.
      if (detections && !was) services.radarNarration.restartNarration();
      sync();
    });
    return () => {
      radarSyncRef.current = null;
      round++;
      if (retry) clearTimeout(retry);
      offPlaces();
      offSettings();
      services.radarNarration.stop();
    };
  }, [services, needsSetup]);

  // What the radars found, a batch at a time (service.ts): polite, never
  // assertive, which is the Weather Service's warnings' alone. A tornado
  // signature first, then what newly watched radars see, then the rest.
  // The same facts go to notifications, and one sound follows any alert
  // sound already playing. Nothing here raises or focuses the window. On an
  // outbreak day the notifications past a few are gathered (notices.ts).
  useEffect(() => {
    const gate = new NoticeGate();
    const town = townLookup((at) => services.weather.reverseGeocode(at));
    return services.radarNarration.subscribe((all) => {
      const s = services.settings.get();
      const news = heardNews(all, { detections: s.radarDetections, lightning: s.lightningNearPlaces, probSevere: s.probSevere });
      if (!news) return;
      for (const text of speechOrder(news)) void services.announcer.announce(text, "polite", { keep: true });
      const sent = gate.pass(news.notices, Date.now());
      // Each with the town its storm is near, in order, waiting for none past TOWN_WAIT_MS.
      void Promise.all(sent.map((n) => town(n.at))).then((lines) => {
        sent.forEach((n, i) => void sendDesktopNotification({ title: n.title, body: withTown(n.body, lines[i]), urgency: n.urgency, silent: true }));
      });
      // Routine news gathered into one notification says so, and where to find it all.
      const gathered = sent.length < news.notices.length;
      const cue = gathered && news.cue?.level === "radar" ? { level: "radarUpdate" as const, voice: ["radar-several" as const] } : news.cue;
      if (!cue) return;
      const before = cueChainRef.current;
      cueChainRef.current = (async () => {
        await before.catch(() => {});
        await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
        await playAlertCue(services, cue.level, cue.voice).catch(() => {});
      })();
    });
  }, [services]);

  const [mnemonicDone, setMnemonicDone] = useState(false);

  // Safety net: the scene loop must never be permanently blocked by audio.
  //
  // `mnemonicDone` exists only to stop the first scene change from cutting
  // off the startup jingle, but it is set exclusively by the audio-unlock
  // path. If audio never unlocks — autoplay policy, a gesture the window
  // listeners didn't see, a clip that fails to load — the loop would sit on
  // "Loading" forever with no way out but pressing Tab. Weather on screen
  // matters more than a jingle, so release the gate after a bounded wait
  // once setup is out of the way.
  useEffect(() => {
    if (mnemonicDone || needsSetup) return;
    const t = setTimeout(() => {
      console.warn("[startup] audio never unlocked; starting the scene loop anyway");
      setMnemonicDone(true);
    }, 8000);
    return () => clearTimeout(t);
  }, [mnemonicDone, needsSetup]);

  // Start the loop on mount — but hold until the startup mnemonic has
  // finished playing. Otherwise the scheduler's first scene-change effect
  // calls sequencer.stop() mid-mnemonic and cuts off the three-bell jingle.
  useEffect(() => {
    if (startedRef.current) return;
    if (needsSetup) return;
    if (!mnemonicDone) return;
    startedRef.current = true;
    // When What's new opens over it, kept for when that closes, and short:
    // someone updating has heard the keys before, and has just read notes.
    const showNotes = whatsNewAtStart.current && whatsNew !== null;
    void services.announcer.announce(
      showNotes
        ? "Accessible Weather Center is ready. Press F1 for help."
        : "Accessible Weather Center is ready. Page Down and Page Up change scenes. " +
          "Space pauses or resumes. " +
          "Shift+F1 says the keys for where you are, wherever you are. F1 is help.",
      "polite",
      { keep: showNotes }
    );
    void services.scheduler.start();
    // The one unconditional focus in the app. Everything the startup
    // announcement just promised — Page Down, the arrows, M, N — only works once
    // focus is inside the application region.
    focusStage(stageRef.current);
    // What's new returns focus to the stage when it closes.
    if (showNotes) setWhatsNewOpen(true);
  }, [services, mnemonicDone, needsSetup, whatsNew]);

  // On every scene change: stop any playing clips and unduck music,
  // then announce via NVDA and optionally play AJ clips.
  //
  // "Scene change" means a real entry, not a live data refresh. The
  // scheduler re-prepares the on-screen scene every minute so the numbers
  // stay current, which hands us a new `scene` object each time — running
  // this effect on those would cut off the narration mid-sentence and start
  // it over once a minute, forever.
  const lastNarratedToken = useRef(-1);
  // Whether "Coming up, a look at your local radar" has been said since the
  // radar was last on: once a pass, on one scene, as the 4000's track did.
  const radarTeased = useRef(false);
  useEffect(() => {
    if (!event.scene) return;
    if (event.sceneToken === lastNarratedToken.current) return;
    lastNarratedToken.current = event.sceneToken;
    const scene = event.scene;
    const settings = services.settings.get();

    const narrate = (): Promise<void> | null => {
      // Always stop previous clips and restore music immediately.
      services.sequencer.stop();

      // Per-scene background swap for themes that rotated backgrounds per
      // scene authentically (WS4000, WSJr, Weatherscan Local). IS1/IS2/WSXL
      // and Weatherscan V1/V2 use a single theme-level background (rotating
      // pool or fixed) instead and return null here.
      // No per-scene art for this scene: fall back to the theme-level
      // background instead of leaving the previous scene's image up.
      setSceneBackdrop(getSceneBackground(settings.theme as ThemeId, scene.id));

      // A product this machine never had shows ProductUnavailable (SceneStage),
      // which says so itself. Reading and narrating the scene first, then
      // "not available", contradicted itself.
      if (productAvailability(settings.theme as ThemeId, scene.id as ProductId) === "absent") return null;

      // NVDA / announcer always reads the full scene text.
      void services.announcer.announce(scene.speech, "polite");

      // If voice is on, play clips in parallel (clips only, no TTS).
      // Narrator is either the user's explicit pick or the theme's default.
      // Closed to the tray, the scenes go on silently: alerts make their
      // own sound, and nothing else should be heard from a closed window.
      if (!settings.useAjVoice || backgroundRef.current) return null;
      let script = null;
      // The machine decides whether it speaks, then the user decides who with.
      // Resolving it here rather than reading settings.narrator directly is
      // what stops a saved preference from putting a voice on a WeatherStar
      // 3000, which never had one.
      const narrator: NarratorId = resolveNarrator(settings.theme, settings.narrator);
      // What the real unit's voice did on this product: read it, say only its
      // title, or stay quiet (devices/types.ts). The announcement above has
      // already given the screen reader the whole scene either way.
      const mode = narrationOf(settings.theme, scene.id);
      // Half the time, when the radar really is coming up later in this pass
      // and hasn't been promised yet; only Chandler has the lines.
      const teaseRadar = () => !radarTeased.current && services.scheduler.comesLater("radar") && Math.random() < 0.5;

      if (mode === "none") {
        script = null;
      } else if (mode === "title") {
        const era = scene.id === "extended"
          ? ((scene.data as ExtendedForecastData).style === "7-day" ? "7-day" : "5-day")
          : undefined;
        script = composeSceneIntro(scene.id, narrator, era);
      } else if (scene.id === "current") {
        const data = scene.data as CurrentConditionsData;
        if (data.observation) {
          script = composeCurrentConditions(data.observation, shortName(data.place), narrator, data.place.coord, teaseRadar());
          // Update the LDL section icon so it tracks the local condition.
          setLdlIconName(chooseIcon(data.observation.conditionText, true));
        }
      } else if (scene.id === "extended") {
        const data = scene.data as ExtendedForecastData;
        if (data.shownPeriods.length > 0) {
          // Narration era buckets: 3-day and 5-day share the "Extended
          // Forecast" phrasing pool; 7-day uses "7-Day Outlook" / "Week
          // Ahead" clips. Visual day count (data.style) is independent.
          const narrationEra = data.style === "7-day" ? "7-day" : "5-day";
          // What the columns show, not all fourteen periods NWS sends.
          script = composeExtendedForecast(data.shownPeriods, shortName(data.place), narrator, narrationEra, data.title);
        }
      } else if (scene.id === "hourly") {
        const data = scene.data as HourlyForecastData;
        if (data.hours.length > 0) {
          script = composeHourlyForecast(data.hours, shortName(data.place), narrator, data.place.timeZone);
        }
      } else if (scene.id === "radar") {
        radarTeased.current = false;
        script = composeRadar(narrator);
      } else if (scene.id === "alerts") {
        const data = scene.data as AlertsData;
        script = composeAlerts(data.alerts, shortName(data.place), narrator, data.place.timeZone, { narratorClips: settings.narratorAlertClips });
      } else if (scene.id === "localforecast") {
        const data = scene.data as LocalForecastData;
        if (data.periods.length > 0) {
          script = composeLocalForecast(data.periods, shortName(data.place), narrator, teaseRadar());
        }
      } else if (scene.id === "overnight") {
        const data = scene.data as OvernightForecastData;
        script = composeOvernightForecast(data.period ?? null, shortName(data.place), narrator);
      } else if (scene.id === "weekend") {
        const data = scene.data as WeekendForecastData;
        if (data.periods.length > 0) {
          script = composeWeekendForecast(data.periods, shortName(data.place), narrator);
        }
      } else {
        // All other scenes: play a scene intro clip if available
        script = composeSceneIntro(scene.id, narrator);
      }

      if (script?.some((s) => /^coming up\b/i.test(s.clip?.text ?? ""))) radarTeased.current = true;
      return script ? services.sequencer.play(script, settings.clipConfidence) : null;
    };
    // Every entry answers, "nothing" included: the scheduler waits for this
    // before it starts the hold (setNarrationGrace).
    services.scheduler.setNarrationPromise(narrate(), event.sceneToken);
  }, [event.scene, event.sceneToken, services]);

  // Tier 1 alerts: the AlertWatcher service owns polling, home-change
  // re-pointing, and fresh-alert dedupe (core/alerts/AlertWatcher.ts).
  // This effect is pure presentation: announce, tone, notify, ticker,
  // and the severe scene interrupt.
  //
  // Every alert id home has reported, so a warning covering home and a
  // favorite is told once, at home. And the sound in flight, so a favorite's
  // sound waits for home's instead of cutting it off.
  const homeSeenRef = useRef(new Set<string>());
  const cueChainRef = useRef<Promise<unknown>>(Promise.resolve());
  // Each warned storm's position, told once (MotionTeller.ts).
  const motionRef = useRef(new MotionTeller());

  // Updates (UpdateService.ts): checked soon after start and every six
  // hours while the setting is on. A newer version is told once a run, like
  // the app's other news: politely, kept through a dialog, toasted for the
  // tray, and its own chime. Never by raising the window.
  const updates = useMemo(() => new UpdateService(window.awc?.updates, {
    say: (text) => tellProgress(services, text),
    found: (status) => {
      void services.announcer.announce(
        `Accessible Weather Center version ${status.latest} is available. You have ${status.current}. To update, open Settings with comma and go to the Updates and media tab.`,
        "polite", { keep: true }
      );
      void sendDesktopNotification({
        title: "Accessible Weather Center update",
        body: `${availableText(status)} Update from Settings, on the Updates and media tab.`,
        urgency: "normal",
        silent: true
      });
      const before = cueChainRef.current;
      cueChainRef.current = (async () => {
        await before.catch(() => {});
        await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
        await playAlertCue(services, "update", ["app-update"]).catch(() => {});
      })();
    }
  }), [services]);
  useEffect(() => {
    const stop = updates.start(
      () => services.settings.get().checkForUpdates,
      () => services.settings.get().updateCheckMinutes * 60_000
    );
    let minutes = services.settings.get().updateCheckMinutes;
    const off = services.settings.subscribe((s) => {
      if (s.updateCheckMinutes === minutes) return;
      minutes = s.updateCheckMinutes;
      updates.rescheduled();
    });
    return () => { off(); stop(); };
  }, [updates, services]);
  // A media pack with a newer copy on the website (core/media/mediaNotice.ts):
  // looked for once a run, told politely and in a silent toast for the tray.
  // No chime and nothing downloaded; Settings does that when asked.
  useEffect(() => {
    const media = window.awc?.media;
    if (!media) return;
    const timer = setTimeout(() => {
      if (!services.settings.get().checkForUpdates) return;
      void media.status().then((status) => {
        const text = mediaUpdateText(status, packLabel);
        if (!text) return;
        void services.announcer.announce(`${text} ${MEDIA_UPDATE_HOW}`, "polite", { keep: true });
        void sendDesktopNotification({
          title: "Accessible Weather Center media update",
          body: `${text} Update from Settings, on the Updates and media tab.`,
          urgency: "normal",
          silent: true
        });
      }).catch(() => {});
    }, MEDIA_CHECK_MS);
    return () => clearTimeout(timer);
  }, [services]);
  useEffect(() => {
    return services.alertWatcher.subscribe((u: AlertUpdate) => {
      for (const a of u.alerts) homeSeenRef.current.add(a.id);
      setAlertCount(u.alerts.length);
      setAlertsList(u.alerts);

      // If the Alerts scene is what's on screen, re-prepare it so an alert
      // that expired or was upgraded isn't left standing there. Silent —
      // fresh alerts get their own announcement below.
      if (currentSceneIdRef.current === "alerts") {
        void services.scheduler.refreshCurrent();
      }

      // Screen reader first, and without waiting on any audio. It is the
      // primary channel for the users this application exists for, and a
      // sound must never delay the words.
      //
      // ONE short utterance for the whole batch, most severe first: just the
      // event names. NWS routinely issues a Tornado Warning and a Severe
      // Thunderstorm Warning in the same poll, and the alert channel is
      // assertive — announcing them separately means each one interrupts the
      // last, so the user hears the first few words of each and the whole of
      // none. Short, too, so it is done before the narrator speaks. The
      // headlines follow on the polite channel, where the screen reader
      // queues rather than cuts.
      const named = (a: import("./core/types").WeatherAlert) => (a.messageType === "Cancel" ? `${a.event}, cancelled` : a.event);
      const home = services.places.home();
      const now = new Date();
      const homeAt = home ? { coord: home.coord, timeZone: home.timeZone } : null;
      // Where the storm is, from the warning's own TIME...MOT...LOC.
      const homeMotion = new Map(u.fresh.map((a) => [a.id, motionRef.current.tell(a, homeAt, now)] as const));
      // The town the storm is near, for the notification under its motion (stormTown.ts).
      const town = townLookup((at) => services.weather.reverseGeocode(at));
      const stormAt = (a: import("./core/types").WeatherAlert) => (a.motion && home ? motionAt(a.motion, home.coord) : null);
      if (u.fresh.length > 0) {
        const bySeverity = [...u.fresh].sort(
          (a, b) => severityRank(b.severity) - severityRank(a.severity)
        );
        void services.announcer.announce(
          bySeverity.length === 1
            ? `${named(bySeverity[0])}.`
            : `${bySeverity.length} new weather alerts: ${bySeverity.map(named).join(", ")}.`,
          "alert"
        );
        for (const a of bySeverity) {
          const motion = homeMotion.get(a.id);
          void services.announcer.announce(withMotion(`${named(a)}. ${a.headline}`, motion), "polite");
        }
      }

      const where = home ? fullName(home) : null;
      // An update that changed nothing the user acts on: same event, no
      // rise in the threat, no later end. Said once, politely, with no sound,
      // so a warning reissued every half hour does not sound like a new one
      // each time. A new storm position is said with it; and when the storm
      // is coming for home, a quiet toast for the tray, at most one for
      // each kind of warning every five minutes.
      for (const a of u.continued) {
        const motion = motionRef.current.tell(a, homeAt, now);
        void services.announcer.announce(withMotion(continuedText(a, home?.timeZone), motion), "polite");
        if (motion && home && motionRef.current.toastUpdate(a, home.coord, now)) {
          void town(stormAt(a)).then((line) => sendDesktopNotification({ ...motionUpdateToast(a, motion, where, line), silent: true }));
        }
      }
      // Run out, rather than cancelled. Only a warning's end is worth a
      // sound and a toast; an advisory lapsing is said and nothing more.
      const endedWarnings = u.ended.filter((a) => interrupts(alertLevel(a)));
      for (const a of u.ended) {
        void services.announcer.announce(`${a.event} has ended.`, "polite");
      }

      // The OS notification, for a user with the window hidden in the tray,
      // where the announcer cannot reach. Most severe first, and silent: the
      // app's own sound below is the sound. Nothing is raised or focused.
      // Each waits for its storm's town, at most TOWN_WAIT_MS, and they go out in order.
      const freshBySeverity = [...u.fresh].sort((x, y) => severityRank(y.severity) - severityRank(x.severity));
      const shown = (a: import("./core/types").WeatherAlert) => homeMotion.get(a.id) && u.changes.get(a.id)?.kind !== "cancelled";
      void Promise.all(freshBySeverity.map((a) => (shown(a) ? town(stormAt(a)) : null))).then((lines) => {
        freshBySeverity.forEach((a, i) => {
          const t = alertToast(a, u.changes.get(a.id) ?? { kind: "new" }, home?.timeZone, where, now, homeMotion.get(a.id) ?? null, lines[i]);
          void sendDesktopNotification({ ...t, silent: true });
        });
        for (const a of endedWarnings) {
          void sendDesktopNotification({ ...alertToast(a, { kind: "ended" }, home?.timeZone, where), silent: true });
        }
      });
      void window.awc?.setTrayStatus?.(traySummary(u.alerts));

      // Severe ticker text.
      const severeAlerts = u.alerts.filter(isSevereAlert);
      setAlertTickerText(
        severeAlerts.length > 0
          ? severeAlerts.map((a) => `${a.event}: ${a.headline}`).join("  ///  ")
          : ""
      );

      // One sound for the batch, the most urgent, then the takeover.
      //
      // The sound plays on its own bus, whatever the voice setting; it used
      // to live in the alerts scene's narration, so with voice off a Tornado
      // Warning made no sound at all. It starts a quarter second after the
      // announcement is sent, so the screen reader's first word is not
      // masked. The scene change waits for it to finish: entering the scene
      // starts the narrator, who must follow the sound, not talk over it.
      //
      // Only Prepare and above take over, and only a new, upgraded or
      // replacing message: an extension or a cancellation changes nothing
      // the user has to do now.
      const freshCue = loudest(u.fresh.map((a) => cueFor(a, u.changes.get(a.id) ?? { kind: "new" })));
      const cue = loudest([freshCue, endedWarnings.length > 0 ? "allClear" : null]);
      const takeover = interrupts(freshCue);
      if (cue) {
        const voice = alertVoice([
          ...u.fresh.map((a) => ({ alert: a, change: u.changes.get(a.id) ?? { kind: "new" as const } })),
          ...endedWarnings.map((a) => ({ alert: a, change: { kind: "ended" as const } }))
        ], cue);
        cueChainRef.current = (async () => {
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, cue, voice).catch(() => {});
          if (takeover && !services.scheduler.isInterrupted()) void services.scheduler.interrupt("alerts");
        })();
      }

      // A new watch's chances are told once its table is found, below.
      // One that ends first is let go, so it's never told once gone.
      services.watchProbs.unwant([...u.ended, ...u.fresh.filter((a) => a.messageType === "Cancel")].map((a) => a.watchNumber));
      services.watchProbs.want(u.fresh.filter((a) => a.messageType !== "Cancel").map((a) => ({ number: a.watchNumber, over: "home" })));

      // Then the favorites switched on for warnings, polled now, after home,
      // so what home just reported is left out (FavoriteAlertWatcher.ts).
      // Said, toasted and sounded like home's, but never a takeover: the
      // scenes and the ticker stay about home.
      const favoritesDone = services.favoriteAlerts.poll(homeSeenRef.current).then((round) => {
        const gone = (f: (typeof round)[number]) => f.change.kind === "ended" || f.change.kind === "cancelled";
        services.watchProbs.unwant(round.filter(gone).map((f) => f.alert.watchNumber));
        services.watchProbs.want(round.filter((f) => !gone(f)).map((f) => ({ number: f.alert.watchNumber, over: placesText(f.places) })));
        if (round.length === 0) return;
        const said = favoriteAnnouncement(round);
        if (said) void services.announcer.announce(said, "alert");
        const town = townLookup((at) => services.weather.reverseGeocode(at));
        const toasts: Promise<DesktopNotification>[] = [];
        for (const f of round) {
          const text = favoriteAlertText(f);
          const fresh = f.change.kind !== "ended" && f.change.kind !== "cancelled";
          // Told at the place the storm is nearest, by name: the user isn't
          // there, and the warning may cover more than one favorite.
          const at = f.alert.motion ? nearestPlace(f.alert.motion, f.places) : undefined;
          const motion = fresh && at
            ? alertMotionText(f.alert, { coord: at.coord, timeZone: at.timeZone, name: fullName(at) }, new Date())
            : null;
          void services.announcer.announce(
            fresh ? withMotion(`${text}. ${f.alert.headline}`, motion) : `${text}.`, "polite", { keep: true });
          const stormAt = motion && at && f.alert.motion ? motionAt(f.alert.motion, at.coord) : null;
          toasts.push(town(stormAt).then((line) =>
            ({ ...alertToast(f.alert, f.change, f.places[0].timeZone, placesText(f.places), new Date(), motion, line), silent: true })));
        }
        // In order, each with its storm's town, waiting at most TOWN_WAIT_MS.
        void Promise.all(toasts).then((all) => { for (const t of all) void sendDesktopNotification(t); });
        const favCue = favoriteCue(round);
        if (favCue) {
          const before = cueChainRef.current;
          cueChainRef.current = (async () => {
            await before.catch(() => {});
            await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
            await playAlertCue(services, favCue, alertVoice(round, favCue)).catch(() => {});
          })();
        }
      }).catch(() => { /* a failed round is retried with the next home update */ });

      // Then mesoscale discussions covering home or a favorite switched on
      // for them (DiscussionWatcher.ts). Not warnings: forecasters saying
      // they are watching an area, often before a watch. So politely, in
      // one utterance each, with a soft chime after any warning's sound.
      // Kept: said once, so it waits out a dialog rather than being lost,
      // and Map Navigation's Discussions mode reads it again.
      // Then the Storm Prediction Center's chances for a new watch over home
      // or a favorite (WatchProbsWatcher.ts), once each, after the watch
      // itself: politely, with a quiet toast for the tray and no sound of
      // their own, since the watch had one.
      const watchProbsDone = favoritesDone.catch(() => {}).then(async () => {
        for (const { probs, over } of await services.watchProbs.poll()) {
          void services.announcer.announce(watchProbsBrief(probs, over), "polite", { keep: true });
          void sendDesktopNotification({ ...watchProbsToast(probs, over), silent: true });
        }
      });

      const discussionsDone = watchProbsDone.then(async () => {
        const round = await services.discussions.poll(services.places.list(), discussionPrefs(services.settings.get()));
        if (round.length === 0) return;
        for (const n of round) {
          void services.announcer.announce(discussionAnnouncement(n), "polite", { keep: true });
          void sendDesktopNotification({ ...discussionToast(n), silent: true });
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "discussion", ["discussion"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then the Storm Prediction Center's severe risk at home or a favorite
      // switched on for it (OutlookWatcher.ts): new, or changed. Days
      // ahead, so politely, one utterance a place, with a soft chord. Kept,
      // as discussions are.
      const outlooksDone = discussionsDone.then(async () => {
        const round = await services.outlooks.poll(services.places.list(), outlookPrefs(services.settings.get()));
        if (round.length === 0) return;
        const now = new Date();
        for (const n of round) {
          void services.announcer.announce(outlookAnnouncement(n, now), "polite", { keep: true });
          void sendDesktopNotification({ ...outlookToast(n, now), silent: true });
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "outlook", ["outlook-storm"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then the fire weather risk, today and tomorrow, at home or a
      // favorite with storm outlooks on (FireWatcher.ts). The same kind of
      // planning news from the same center, so the same soft chord; Red
      // Flag Warnings come as alerts.
      const fireDone = outlooksDone.then(async () => {
        const round = await services.fire.poll(services.places.list(), firePrefs(services.settings.get()));
        if (round.length === 0) return;
        const now = new Date();
        for (const n of round) {
          void services.announcer.announce(fireAnnouncement(n, now), "polite", { keep: true });
          void sendDesktopNotification({ ...fireToast(n, now), silent: true });
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "outlook", ["outlook-fire"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then hurricanes and tropical storms near home or a favorite switched
      // on for them (TropicalWatcher.ts): forecast within 500 miles, nearer,
      // or changed. Days off, and their watches and warnings come as
      // alerts, so politely, one utterance a storm and place, with a soft
      // swirl. Kept, as outlooks are.
      const tropicalDone = fireDone.then(async () => {
        const round = await services.tropical.poll(services.places.list(), tropicalPrefs(services.settings.get()));
        if (round.length === 0) return;
        const now = new Date();
        for (const n of round) {
          void services.announcer.announce(tropicalAnnouncement(n, now), "polite", { keep: true });
          void sendDesktopNotification({ ...tropicalToast(n, now), silent: true });
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "tropical", tropicalVoice(round)).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then earthquakes near home or a favorite switched on for them
      // (QuakeWatcher.ts). Told after the fact, so never as a warning:
      // politely, toasted, with their own soft falling chime. Kept, as
      // discussions are; Map Navigation's Earthquakes mode lists them.
      // Then flooding at river and tide gauges near home or a favorite
      // switched on for them (RiverWatcher.ts): flooding, forecast to, worse,
      // or over. The flood warnings come as alerts, so politely, one
      // utterance a gauge, with water rising. Kept, as hurricanes are.
      const riversDone = tropicalDone.then(async () => {
        const round = await services.rivers.poll(services.places.list(), riverPrefs(services.settings.get()));
        if (round.length === 0) return;
        const now = new Date();
        // A big flood can change many gauges at once: past a few, one
        // summary, as with a run of earthquakes.
        if (round.length > RIVER_NOTICES_SPOKEN) {
          void services.announcer.announce(riverSummary(round), "polite", { keep: true });
          void sendDesktopNotification({ ...riverSummaryToast(round), silent: true });
        } else {
          for (const n of round) {
            void services.announcer.announce(riverAnnouncement(n, now), "polite", { keep: true });
            void sendDesktopNotification({ ...riverToast(n, now), silent: true });
          }
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "river", ["river"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      const quakesDone = riversDone.then(async () => {
        const round = await services.quakes.poll(services.places.list(), quakePrefs(services.settings.get()));
        if (round.length === 0) return;
        const now = Date.now();
        if (round.length > QUAKE_NOTICES_SPOKEN) {
          void services.announcer.announce(quakeSummary(round, now), "polite", { keep: true });
          void sendDesktopNotification({ ...quakeSummaryToast(round), silent: true });
        } else {
          for (const n of round) {
            void services.announcer.announce(quakeAnnouncement(n, now), "polite", { keep: true });
            void sendDesktopNotification({ ...quakeToast(n), silent: true });
          }
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "earthquake", ["earthquake"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then storm reports near home and the favorites (radar/reports):
      // people on the ground, so news, never a warning. Polite and kept, a
      // silent notification each, and one sound for the round, a tornado
      // report's if there is one. Polled with the switch off too, so what
      // came in meanwhile counts as told and isn't caught up on later.
      const reportsDone = quakesDone.then(async () => {
        const places = narrationPlaces(services.places.list());
        const round = await services.stormReports.poll(places);
        if (round.length === 0 || !services.settings.get().stormReports) return;
        const now = Date.now();
        const { spoken, more } = reportRound(round);
        // The radar storm near each report, while the radars are watched.
        const radarNow = services.radarNarration.storms();
        const radarCtx = {
          wording: services.settings.get().radarWording, places, now: new Date(now),
          radarName: (site: string) => services.radarNarration.radarName(site)
        };
        for (const a of spoken) {
          void services.announcer.announce(reportAnnouncement(a, now, radarLinkNow(a.report, radarNow, radarCtx)), "polite", { keep: true });
          void sendDesktopNotification({ ...reportToast(a), silent: true });
        }
        if (more.length) {
          void services.announcer.announce(moreReportsText(more), "polite", { keep: true });
          void sendDesktopNotification({ ...moreReportsToast(more), silent: true });
        }
        const cue = reportCue(round);
        if (!cue) return;
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, cue, reportVoice(round)).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then the northern lights at home (SkyService.ts): at most once a
      // night, when the Kp is what it usually takes here, it's dark, and the
      // sky is mostly clear. Polite, toasted, with its own soft rising chime.
      const auroraDone = reportsDone.then(async () => {
        const n = await services.sky.pollAurora(services.places.list(), { home: services.settings.get().skyAuroraHome });
        if (!n) return;
        void services.announcer.announce(auroraAnnouncement(n), "polite", { keep: true });
        void sendDesktopNotification({ ...auroraToast(n, new Date()), silent: true });
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "aurora", ["aurora"]).catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      // Then new forecast discussions at the offices of places switched on
      // for them (AfdWatcher.ts). Routine, every few hours: said politely,
      // toasted, and one chime for the round, the quietest. Kept, so one
      // arriving during a dialog waits for it to close.
      void auroraDone.then(async () => {
        const round = await services.afdUpdates.poll(services.places.list());
        if (round.length === 0) return;
        for (const n of round) {
          void services.announcer.announce(afdAnnouncement(n), "polite", { keep: true });
          void sendDesktopNotification({ ...afdToast(n), silent: true });
        }
        const before = cueChainRef.current;
        cueChainRef.current = (async () => {
          await before.catch(() => {});
          await new Promise((r) => setTimeout(r, CUE_DELAY_MS));
          await playAlertCue(services, "forecastDiscussion").catch(() => {});
        })();
      }).catch(() => { /* retried with the next home update */ });

      const takeoverActive = u.alerts.some((a) => a.messageType !== "Cancel" && interrupts(alertLevel(a)));
      if (!takeoverActive && services.scheduler.isInterrupted()) {
        void services.scheduler.clearInterrupt();
      }
    });
  }, [services]);

  // A refused notification is told to the user where they will hear it: at
  // once if the window is open, else the next time they open it. A hidden
  // window has no accessibility tree, so saying it while hidden reaches no
  // one. Settings shows it too, beside the test button.
  useEffect(() => {
    let told: string | null = null;
    const tell = () => {
      const p = notificationProblem();
      if (!p || p === told || document.visibilityState !== "visible") return;
      told = p;
      void services.announcer.announce(`${p} Settings has a test button.`, "polite");
    };
    document.addEventListener("visibilitychange", tell);
    const off = onNotificationProblem((p) => {
      if (!p) told = null;
      tell();
    });
    return () => {
      document.removeEventListener("visibilitychange", tell);
      off();
    };
  }, [services]);

  usePauseWhileOpen(settingsOpen || helpOpen || whatsNewOpen, services);

  // Register keyboard shortcuts.
  useEffect(() => {
    const r = services.router;
    const detach = r.attach(window);
    /** What R says: the scene's text again, from the top. Arrows on a scene
     *  with nothing to step through say it too (sceneRepeat). */
    const sayScene = () => {
      const scene = services.scheduler.getCurrent();
      if (!scene) return;
      // The text, not the clips: a narrator still talking would speak
      // over the screen reader saying it again.
      services.sequencer.stop();
      services.scheduler.restartReading();
      // What the screen says, as it said it on entry: a product this
      // machine never had says that, not data that isn't on screen.
      const themeId = services.settings.get().theme as ThemeId;
      const text = productAvailability(themeId, scene.id as ProductId) === "absent"
        ? `${scene.title} is not available on the ${getDevice(themeId).label}. ${absentNote(themeId, scene.id as ProductId) ?? ""}`.trim()
        : scene.speech;
      void services.announcer.announce(text, "navigation");
    };
    /** Open a view, or close it to the scenes if it's the one open. From
     *  another view it goes straight there. */
    const openView = (view: View) => {
      const from = viewModeRef.current;
      const next = viewAfterKey(from, view);
      // Cancel any in-flight speech so the transition announcement is the
      // next thing the user hears, not queued behind a stale one.
      services.announcer.cancel();
      if (next === "scenes") {
        void services.scheduler.resume();
        void services.announcer.announce("Returning to scenes.", "ui");
        focusStage(stageRef.current);
      } else {
        if (from !== "scenes") services.sequencer.stop();
        services.scheduler.pause();
        if (next === "places") {
          const list = services.places.list();
          void services.announcer.announce(
            list.length === 0
              ? "Favorites. No places saved. Press Z to add a ZIP code. Press M to return to scenes."
              // The keys are Shift+F1's to say, not this: the list's own
              // description is said right after, on focus.
              : `Favorites. ${list.length} place${list.length === 1 ? "" : "s"} saved.`,
            "ui"
          );
        }
        // Map Navigation, the discussion, the sky and the outlooks say themselves on
        // arrival, with what they opened; a generic line first was heard
        // twice over.
      }
      viewModeRef.current = next;
      setViewMode(next);
    };
    const offs = [
      // Page Down / Page Up change scenes, with Ctrl+Right / Ctrl+Left for
      // keyboards without them (Alt+arrows are a browser's back and forward).
      // Tab used to, which took the one key everyone moves between controls
      // with and made it mean something else.
      //
      // `shouldHandle` rather than an early return in the handler: the router
      // cancels the browser default as soon as a spec matches, so a guard
      // inside the handler runs too late and the key is swallowed for
      // everyone. Claimed only on the stage, in the scene loop: in a dialog
      // Page Down scrolls, in a field Ctrl+arrows move by word, and Map
      // Navigation and Favorites have keys of their own.
      ...([["next-scene", "PageDown", "Next scene"], ["next-scene-alt", "ctrl+ArrowRight", "Next scene"],
           ["prev-scene", "PageUp", "Previous scene"], ["prev-scene-alt", "ctrl+ArrowLeft", "Previous scene"]] as const)
        .map(([id, keys, description]) => r.register({
          id, keys, group: "Scenes", description,
          shouldHandle: () => viewModeRef.current === "scenes" && stageHasFocus(stageRef.current),
          handler: () => {
            void (id.startsWith("next") ? services.scheduler.next() : services.scheduler.prev());
            focusStage(stageRef.current);
          }
        })),
      // Ctrl+Space too: Space is a single-key shortcut, and with those off
      // there would be no way left to pause the loop (WCAG 2.2.2).
      ...([["toggle-pause", " "], ["toggle-pause-alt", "ctrl+ "]] as const).map(([id, keys]) => r.register({
        id, keys, group: "Scenes",
        description: "Pause or resume the loop",
        // Decided before the router cancels the default, as with the scene keys above.
        // An early return in the handler left Space cancelled everywhere, so
        // no focused button could be pressed with it, and in the scene loop
        // Space on a button paused instead of pressing. Checkboxes, radios
        // and selects are inputs, which the router already leaves alone.
        shouldHandle: (e) => viewModeRef.current === "scenes" && !isActivatable(e.target),
        handler: () => {
          if (services.scheduler.getStatus() === "running") {
            services.scheduler.pause();
            services.sequencer.stop();
            void services.announcer.announce("Paused.", "ui");
          } else {
            services.scheduler.resume();
            void services.announcer.announce("Playing.", "ui");
          }
        }
      })),
      r.register({
        id: "repeat-scene", keys: "r", group: "Scenes",
        description: "Say the scene again",
        shouldHandle: () => viewModeRef.current === "scenes",
        handler: () => sayScene()
      }),
      setSceneRepeat(() => { if (viewModeRef.current === "scenes") sayScene(); }),
      // Scene-jump shortcuts on 1-5 retired in v0.9.4. Page Down / Page Up
      // walk every scene in order. The digit keys are reserved for instant audio
      // controls: 1 / Shift+1 = music vol, 2 / Shift+2 = NWR vol, 3 = read
      // active alerts on demand, 0 = toggle NWR.
      // The views, two ways. The letter works on the main screen, and in its
      // own view to go back; in any other view letters are that view's, so T
      // in Favorites no longer jumps to the discussion. Ctrl+number works
      // from anywhere, with single-key shortcuts off too, and goes straight
      // from one view to another. Only in the desktop app: in a browser,
      // Ctrl+number changes tabs before the page sees it.
      ...VIEW_KEYS.flatMap(({ view, letter, digit, group, description }) => [
        r.register({
          id: `toggle-${view}`, keys: letter, group, description,
          shouldHandle: () => letterApplies(viewModeRef.current, view),
          handler: () => openView(view)
        }),
        ...(window.awc
          ? [r.register({
              id: `toggle-${view}-ctrl`, keys: `ctrl+${digit}`, group, description,
              handler: () => openView(view)
            })]
          : [])
      ]),
      r.register({
        id: "toggle-music", keys: "ctrl+m", group: "Audio",
        description: "Mute or unmute background music",
        handler: () => {
          const cur = services.settings.get().musicEnabled;
          services.settings.update({ musicEnabled: !cur });
          void services.announcer.announce(cur ? "Music muted." : "Music on.", "ui");
        }
      }),
      r.register({
        id: "skip-music", keys: "ctrl+shift+ArrowRight", group: "Audio",
        description: "Skip to next music track",
        handler: () => {
          void services.music.skip();
          void services.announcer.announce("Skipping music track.", "polite");
        }
      }),
      r.register({
        id: "music-volume-up", keys: "1", group: "Audio",
        description: "Raise music volume by 5%",
        handler: () => { adjustVolume(services, "music", +0.05); }
      }),
      r.register({
        id: "music-volume-down", keys: "shift+1", group: "Audio",
        description: "Lower music volume by 5%",
        handler: () => { adjustVolume(services, "music", -0.05); }
      }),
      r.register({
        id: "nwr-volume-up", keys: "2", group: "Audio",
        description: "Raise Weather Radio volume by 5%",
        handler: () => { adjustVolume(services, "radio", +0.05); }
      }),
      r.register({
        id: "nwr-volume-down", keys: "shift+2", group: "Audio",
        description: "Lower Weather Radio volume by 5%",
        handler: () => { adjustVolume(services, "radio", -0.05); }
      }),
      r.register({
        id: "read-alerts", keys: "3", group: "Alerts",
        description: "Speak active weather alerts",
        handler: () => {
          const alerts = alertsListRef.current;
          if (alerts.length === 0) {
            void services.announcer.announce("No active weather alerts.", "ui");
            return;
          }
          // Build a concise announcement: count + each headline + area.
          // Severity goes first so the most urgent alert leads.
          const ordered = [...alerts].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
          const parts = [`${ordered.length} active weather alert${ordered.length === 1 ? "" : "s"}.`];
          for (const a of ordered) {
            const where = a.affectedAreaDescription ? ` for ${a.affectedAreaDescription}` : "";
            parts.push(`${a.event}${where}.`);
          }
          void services.announcer.announce(parts.join(" "), "ui");
        }
      }),
      r.register({
        id: "toggle-nwr", keys: "0", group: "Audio",
        description: "Toggle NOAA Weather Radio stream",
        handler: () => {
          const cur = services.settings.get().nwrEnabled;
          services.settings.update({ nwrEnabled: !cur });
          if (cur) {
            void services.announcer.announce("Weather Radio off.", "ui");
          } else {
            const s = services.settings.get();
            const home = services.places.home();
            const cs = s.nwrCallSign ?? (home ? suggestCallSignForPlace(home.name) : null);
            if (!cs) {
              void services.announcer.announce(
                "Weather Radio on, but no station configured. Open Settings with comma to choose a call sign.",
                "ui"
              );
            } else {
              const stn = findStation(cs);
              const where = stn ? `${cs}, ${stn.city} ${stn.state}` : cs;
              void services.announcer.announce(`Weather Radio on. ${where}.`, "ui");
            }
          }
        }
      }),
      r.register({
        id: "open-settings", keys: ",", group: "Settings",
        description: "Open settings panel",
        // In the Grid Explorer, comma steps the radar back a scan; Ctrl+comma still opens Settings.
        shouldHandle: () => !(viewModeRef.current === "mapnav" && (mapNavModeRef.current === "grid" || mapNavModeRef.current === "replay")),
        handler: () => setSettingsOpen(true)
      }),
      r.register({
        id: "open-help", keys: "?", group: "Help", description: "Open help dialog",
        handler: () => setHelpOpen(true)
      }),
      // The function keys work with single-key shortcuts off, and from a
      // text field, and are where Windows programs keep help.
      r.register({
        id: "open-help-f1", keys: "F1", group: "Help", description: "Open help dialog",
        handler: () => setHelpOpen(true)
      }),
      r.register({
        id: "keys-here", keys: "shift+F1", group: "Help",
        description: "Say the keys for where you are, and what each one does",
        handler: () => {
          const v = viewModeRef.current;
          services.announcer.cancel();
          void services.announcer.announce(
            keysHereSpeech(v === "mapnav" ? `mapnav-${mapNavModeRef.current}` : v, !!window.awc),
            "ui"
          );
        }
      }),
      r.register({
        id: "whats-new", keys: "F2", group: "Help", description: "What's new in this version",
        handler: () => setWhatsNewOpen(true)
      }),
      // Not single keys, so they still work with single-key shortcuts
      // turned off. Without them that setting could only be turned back on
      // by a key it had just turned off.
      r.register({
        id: "open-settings-alt", keys: "ctrl+,", group: "Settings",
        description: "Open settings panel",
        handler: () => setSettingsOpen(true)
      }),
      r.register({
        id: "open-help-alt", keys: "ctrl+/", group: "Help", description: "Open help dialog",
        handler: () => setHelpOpen(true)
      }),
      r.register({
        id: "stop-speech", keys: "Escape", group: "Speech",
        description: "Exit Favorites, Map Nav, the forecast discussion, tonight's sky or the outlooks, otherwise silence current speech",
        // A radar replay's Escape ends the replay first (MapNavView).
        shouldHandle: () => !(viewModeRef.current === "mapnav" && mapNavModeRef.current === "replay" && replayBusyRef.current),
        handler: () => {
          // Priority 1: if we're in a non-scene view mode, Escape exits it.
          // This matches the announced contract ("N or Escape to exit")
          // and matches user expectation for modal-like overlays.
          const mode = viewModeRef.current;
          if (mode !== "scenes") {
            services.announcer.cancel();
            services.sequencer.stop();
            setViewMode("scenes");
            void services.scheduler.resume();
            void services.announcer.announce("Returning to scenes.", "ui");
            focusStage(stageRef.current);
            return;
          }
          // Priority 2: in scene mode, Escape silences the current
          // announcement and any playing narration clip, and brings focus
          // back to the scenes if it had wandered off (the scene keys only
          // work there).
          services.announcer.cancel();
          services.sequencer.abort();
          focusStage(stageRef.current);
        }
      })
    ];
    return () => {
      offs.forEach((off) => off());
      detach();
    };
  }, [services]);

  // The music: after the mnemonic, once the weather for home has come in.
  // On a first run that's after the place is chosen, since nothing is
  // fetched before. MusicPlayer.start() is a no-op if it's already going.
  useEffect(() => {
    if (!mnemonicPlayed || !dataReady) return;
    void services.music.start();
  }, [services, mnemonicPlayed, dataReady]);

  // Closed to the tray (Electron tells us; see electron/main.ts): the app
  // keeps watching, and the alert sounds and notifications still come, but
  // the music fades out and the narration stops. The radio stops in its own
  // effect. Back on screen, they come back, but not at once: the screen
  // reader is saying the window's name and the focused control just then.
  useEffect(() => {
    let back: ReturnType<typeof setTimeout> | null = null;
    const off = window.awc?.onBackground?.((on) => {
      if (back) clearTimeout(back);
      back = null;
      if (on) {
        backgroundRef.current = true;
        setInBackground(true);
        services.alertTones.setLines(true);
        return;
      }
      // Open again, the scenes' narration says the alerts: the sounds'
      // recorded lines would only talk over it, so one playing stops now.
      services.alertTones.setLines(false);
      back = setTimeout(() => {
        back = null;
        backgroundRef.current = false;
        setInBackground(false);
      }, RESUME_AFTER_MS);
    });
    return () => {
      if (back) clearTimeout(back);
      off?.();
    };
  }, [services]);
  useEffect(() => {
    if (inBackground) {
      services.sequencer.stop();
      services.music.suspend();
    } else {
      services.music.resume();
    }
  }, [services, inBackground]);

  // Audio unlock: Try to start immediately (Electron allows autoplay).
  // If the AudioContext is suspended (browser), fall back to first gesture.
  useEffect(() => {
    if (audioStartedRef.current) return;
    const start = () => {
      // Synchronous ref guard. setAudioStarted is async — without this,
      // a race between ctx.resume().then(start) and the keydown/click
      // listener fires start() twice, and the second clips.play("mnemonic")
      // routes through PhraseSequencer.playOne which stops the first.
      if (audioStartedRef.current) return;
      audioStartedRef.current = true;
      const ctx = services.mixer.ensureStarted();
      setAudioStarted(true);
      // Mnemonic cutoff fix: await ctx.resume() before playing the clip.
      // If the AudioContext is still transitioning from suspended → running,
      // MediaElementSource produces silence and the perceived clip is
      // truncated. Awaiting ensures the graph is live before play() runs.
      //
      // Timeout guard: if the clip fails to load (404, network stall, audio
      // element error), we still need to release the scheduler. Race the
      // play against a 6-second timer so setMnemonicDone always fires.
      void (async () => {
        try {
          if (ctx.state === "suspended") await ctx.resume();
          // Music must start AFTER the context is actually running, or in
          // browsers its play() lands on a suspended graph and produces
          // nothing. It now waits for the mnemonic as well (setMnemonicPlayed
          // below), and for the weather (the music effect).

          const play = services.clips.play("mnemonic").catch((err) => {
            console.warn("[mnemonic] clip playback failed:", err);
          });
          const timeout = new Promise<void>((resolve) => setTimeout(resolve, 6000));
          await Promise.race([play, timeout]);
        } catch (err) {
          console.warn("[mnemonic] startup sequence failed:", err);
        } finally {
          setMnemonicDone(true);
          setMnemonicPlayed(true);
        }
      })();
    };
    unlockAudioRef.current = start;
    // Attempt immediate start — works in Electron where autoplay is allowed.
    const ctx = services.mixer.ensureStarted();
    if (ctx.state === "running") {
      start();
      return;
    }
    // The ref guard inside start() prevents double-firing if both the
    // ctx.resume() chain and a user gesture resolve close together.
    void ctx.resume().then(start).catch((err) => {
      // Autoplay blocked — wait for user gesture.
      console.warn("[audio] initial resume rejected, waiting for gesture:", err);
    });
    window.addEventListener("keydown", start, { once: true });
    window.addEventListener("click", start, { once: true });
    return () => {
      window.removeEventListener("keydown", start);
      window.removeEventListener("click", start);
    };
  }, [services]);

  // IntelliStar 2 severe takeover: the real LOT8s switched to a dedicated
  // severe background set, not a flat orange field. Swap the frame image
  // while interrupted; the theme's severe CSS lets --ws-bg-image show
  // through on this theme only.
  useEffect(() => {
    if (activeThemeId !== "intellistar2") return;
    const root = document.documentElement;
    if (event.interrupted) {
      const bg = pickBackground("intellistar2", true);
      if (bg) root.style.setProperty("--ws-bg-image", `url("${bg}")`);
    } else {
      root.style.setProperty("--ws-bg-image", "var(--ws-theme-bg-image, none)");
    }
  }, [event.interrupted, activeThemeId]);

  // NWR Weather Radio + volume sliders — reactive to settings changes.
  // Subscribes to the settings store; on every change syncs music + radio
  // volumes, and connects/disconnects the NWR stream as needed. The call
  // sign defaults to a fuzzy match against the home favorite location
  // when the user has not picked one explicitly.
  // The alert sound's volume applies from the start, before audio is
  // started or a home is set: an alert can arrive at any time.
  useEffect(() => services.settings.subscribe((s) => services.mixer.setAlertLevel(s.alertVolume)), [services]);

  useEffect(() => {
    if (!audioStarted) return;
    // Don't fuzzy-match a call sign against the setup placeholder — that
    // could tune the radio to an arbitrary transmitter before the user has
    // told us where they are.
    if (needsSetup) return;
    // Closed to the tray: the radio is off until the window is back. The
    // cleanup below has already disconnected it.
    if (inBackground) return;
    const off = services.settings.subscribe((s) => {
      services.mixer.setMusicLevel(s.musicVolume);
      services.mixer.setRadioLevel(s.nwrVolume);
      if (!s.nwrEnabled) {
        services.nwr.disconnect();
        return;
      }
      const home = services.places.home();
      const desired = s.nwrCallSign ?? (home ? suggestCallSignForPlace(home.name) : null);
      if (!desired) {
        services.nwr.disconnect();
        return;
      }
      // Reconnect on a call-sign change, and also retry when the player has
      // given up ("failed" after 5 straight failures). Without the second
      // condition the failed state was sticky: the failure announcement says
      // "choose another station", but re-picking the same station — or any
      // other settings change after the network recovered — was a no-op.
      if (services.nwr.getCallSign() !== desired || services.nwr.getStatus() === "failed") {
        services.nwr.connect(desired);
      }
    });
    return () => {
      off();
      services.nwr.disconnect();
    };
  }, [services, audioStarted, needsSetup, inBackground]);

  // NWR stream status announcements — tell the user when a stream starts,
  // fails, or is retrying. The player emits status changes; we translate
  // user-facing ones into aria-live announcements. Don't narrate every
  // reconnect attempt (too noisy) — just the final failure and recovery.
  useEffect(() => {
    let lastAnnouncedStatus: string | null = null;
    const off = services.nwr.subscribeStatus((status, info) => {
      const cs = info.callSign ?? "Weather Radio";
      if (status === lastAnnouncedStatus) return;
      if (status === "streaming") {
        services.announcer.announce(`Weather Radio streaming from ${cs}.`, "polite");
        lastAnnouncedStatus = status;
      } else if (status === "failed") {
        const reason = info.error ? ` (${info.error})` : "";
        // One sentence on the interrupting channel; the recovery instructions
        // follow politely. A 30-word assertive utterance is a denial of
        // service on the user's own screen reader.
        services.announcer.announce(`Weather Radio unavailable.`, "ui");
        services.announcer.announce(
          `Weather Radio stream for ${cs} is unavailable${reason}. Press comma to open settings and choose another station, or disable Weather Radio.`,
          "polite"
        );
        lastAnnouncedStatus = status;
      } else if (status === "idle" && !backgroundRef.current) {
        // Stopped for the background, it isn't news when it streams again
        // on reopening, so "streaming" isn't said twice.
        lastAnnouncedStatus = null;
      }
      // "connecting" and "reconnecting" are intentionally silent.
    });
    return off;
  }, [services]);

  return (
    <AnnouncerContext.Provider value={services.announcer}>
      <AnnouncementRegion queue={services.announcer} />
      <WeatherscanFrame
        stageRef={stageRef}
        sceneTitle={
          viewMode === "places" ? "Favorites"
          : viewMode === "mapnav" ? "Map Navigation"
          : viewMode === "reader" ? "Forecast Discussion"
          : viewMode === "sky" ? "Tonight's Sky"
          : viewMode === "outlooks" ? "Storm and Fire Outlooks"
          : event.scene?.title ?? "Loading"
        }
        scenePlace={viewMode === "scenes" ? sceneShortName(event.scene?.data) : undefined}
        alertCount={alertCount}
        statusHint={!audioStarted ? "Press any key to start audio" : undefined}
        severeInterrupt={event.interrupted}
        tickerText={alertTickerText}
        themeId={activeThemeId}
        faa={services.faa}
        ldlIconName={ldlIconName}
        lbar={
          // Weatherscan V2 only, and not over the two full-screen modes:
          // Favorites and Map Navigation take the whole frame and are
          // keyboard-driven, so a sidebar there is clutter with no scene to
          // sit beside.
          getDevice(activeThemeId).capabilities.lbar && viewMode === "scenes" ? (
            <WeatherscanLBar
              place={placesList.find((p) => p.isHome) ?? placesList[0] ?? null}
              observation={chromeObs}
              rainviewer={services.rainviewer}
              storms={chromeStorms}
              alerts={alertsList}
            />
          ) : undefined
        }
        cityTicker={
          // Weatherscan V2's bottom strip. Only when there is something to
          // show — an empty crawl reads as "no conditions anywhere" rather
          // than "still loading".
          getDevice(activeThemeId).capabilities.lbar &&
          viewMode === "scenes" &&
          tickerCities.length > 0
            ? <CityTicker cities={tickerCities} />
            : undefined
        }
        footer={
          // WeatherStar 4000 v2 only. Same exclusion as the L-bar: the two
          // full-screen modes own the whole frame.
          // Not on radar: the capture shows the v2 radar map running
          // full-bleed with no bar beneath it. Whether other full-map
          // products did the same is not settled, so only radar is excluded.
          getDevice(activeThemeId).capabilities.footer &&
          viewMode === "scenes" &&
          event.scene?.id !== "radar" ? (
            <Ws4000Footer
              observation={chromeObs}
              placeName={homeShortName(placesList)}
              monthToDatePrecipIn={monthPrecipIn}
            />
          ) : undefined
        }
        windowed={
          // IntelliStar 2 only. Recomputed per render so the rundown follows
          // the rotation; `event` changing is what drives that.
          getDevice(activeThemeId).capabilities.lot8s && viewMode === "scenes"
            ? (scene) => (
                <Lot8sFrame
                  placeName={homeShortName(placesList)}
                  rundown={services.scheduler.upcoming(2)}
                >
                  {scene}
                </Lot8sFrame>
              )
            : undefined
        }
        {...(getDevice(activeThemeId).capabilities.radarRedesign &&
             viewMode === "scenes" &&
             event.scene?.id === "radar"
          // The v2 radar swapped the orange parallelogram for a taller pink
          // one carrying the PRECIP ramp. Header chrome, not scene content —
          // the capture puts the ramp inside the band.
          ? { headerVariant: "radar" as const, headerExtra: <PrecipLegend /> }
          : {})}
      >
        {viewMode === "places" ? (
          <PlacesMode
            places={placesList}
            weather={services.weather}
            announcer={services.announcer}
            store={services.places}
            active
            homeDiscussions={() => services.settings.get().discussionsHome}
            homeOutlooks={() => services.settings.get().outlooksHome}
            homeTropical={() => services.settings.get().tropicalHome}
            homeRivers={() => services.settings.get().riversHome}
            homeQuakes={() => services.settings.get().quakesHome}
            onDrillIn={(place) => {
              services.places.setHome(place.id);
              services.announcer.cancel();
              void services.announcer.announce(
                `${fullName(place)} is now home. Returning to scenes.`,
                "ui"
              );
              setViewMode("scenes");
              void services.scheduler.resume();
              void services.scheduler.jumpToId("current");
              focusStage(stageRef.current);
            }}
          />
        ) : viewMode === "reader" ? (
          <ReaderView
            places={placesList}
            weather={services.weather}
            afds={services.afds}
            announcer={services.announcer}
            first={!readerIntroducedRef.current}
            onIntroduced={() => { readerIntroducedRef.current = true; }}
            active
          />
        ) : viewMode === "sky" ? (
          <SkyReader
            places={placesList}
            sky={services.sky}
            announcer={services.announcer}
            first={!skyIntroducedRef.current}
            onIntroduced={() => { skyIntroducedRef.current = true; }}
            active
          />
        ) : viewMode === "outlooks" ? (
          <OutlookReader
            places={placesList}
            outlooks={services.outlookReport}
            announcer={services.announcer}
            first={!outlooksIntroducedRef.current}
            onIntroduced={() => { outlooksIntroducedRef.current = true; }}
            active
          />
        ) : viewMode === "mapnav" ? (
          <MapNavView
            place={placesList.find((p) => p.isHome) ?? placesList[0]}
            stormScanner={services.stormScanner}
            rainviewer={services.rainviewer}
            weather={services.weather}
            announcer={services.announcer}
            settings={services.settings}
            radar={services.radarNarration}
            mosaic={services.mrms}
            lightning={services.glm}
            stormLightning={services.lightning}
            stormModel={services.probSevere}
            radarPlaces={() => narrationPlaces(services.places.list())}
            recentReports={() => services.stormReports.recentReports()}
            watchProbs={(n) => services.watchProbs.get(n)}
            discussions={() => services.discussions.inEffect(services.places.list(), discussionPrefs(services.settings.get()))}
            quakes={() => services.quakes.recent(services.places.list(), quakePrefs(services.settings.get()))}
            reports={() => services.stormReports.list(narrationPlaces(services.places.list()))}
            active
            onModeChange={(m) => { mapNavModeRef.current = m; }}
            onReplayBusy={(busy) => { replayBusyRef.current = busy; }}
          />
        ) : (
          <ErrorBoundary resetKey={`${event.scene?.id ?? "none"}:${event.index}`}>
            <SceneStage event={event} themeId={activeThemeId} rainviewer={services.rainviewer} alerts={alertsList} />
          </ErrorBoundary>
        )}
      </WeatherscanFrame>
      {/* The mnemonic gets a picture. Shown from audio unlock until the
          signature finishes, then fades as the first scene comes up.
          Deliberately not gated on data: the scheduler prepares Current
          Conditions while this plays, so it costs nothing in time to first
          forecast. */}
      <StartupSplash visible={audioStarted && !mnemonicDone && !needsSetup} themeId={activeThemeId} />
      <SettingsPanel
        store={services.settings}
        playAlertSound={(level) => playAlertCue(services, level)}
        announce={(text) => tellProgress(services, text)}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onEscape={silence}
        flavors={FLAVORS}
        updates={updates.supported ? updates : undefined}
        onWhatsNew={() => { setSettingsOpen(false); setWhatsNewOpen(true); }}
      />
      <WhatsNewDialog
        open={whatsNewOpen}
        notes={whatsNew}
        version={__APP_VERSION__}
        onClose={() => setWhatsNewOpen(false)}
      />
      <HelpDialog
        router={services.router}
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onEscape={silence}
      />
      <FirstRunSetup
        open={needsSetup}
        announcer={services.announcer}
        onComplete={(place) => {
          // Submitting this form is the most reliable user gesture the app
          // will ever get, so unlock audio here rather than trusting that
          // the window-level keydown/click listeners saw something while a
          // modal owned the keyboard. Idempotent — no-ops if already run.
          unlockAudioRef.current?.();
          // completeFirstRun notifies subscribers, which re-points the
          // scheduler, storm scanner and alert watcher at the new home.
          // Clearing needsSetup then releases the start effects.
          services.places.completeFirstRun(place);
          setNeedsSetup(false);
        }}
      />
    </AnnouncerContext.Provider>
  );
}

/** The scene's place as its header names it, for the scenes that have one. */
function sceneShortName(data: unknown): string | undefined {
  const place = (data as { place?: Place } | undefined)?.place;
  return place && shortName(place);
}

function homeShortName(places: readonly Place[]): string | null {
  const home = places.find((p) => p.isHome) ?? places[0];
  return home ? shortName(home) : null;
}

const CONTRAST_QUERIES = ["(prefers-contrast: more)", "(forced-colors: active)"];

/** The system asks for more contrast, whatever the app's own setting. */
function systemWantsContrast(): boolean {
  return CONTRAST_QUERIES.some((q) => !!window.matchMedia?.(q).matches);
}

/** The gap between sending an alert's announcement and its sound, so the
 *  screen reader's first word is not masked. */
const CUE_DELAY_MS = 250;

/** Play an alert sound: the machine's own recorded beep when the user asked
 *  for it and the machine's voice recorded one, else the synthesized one.
 *  Then `voice`, the recorded line that says what it's for (voiceLines.ts). */
function playAlertCue(services: ReturnType<typeof buildServices>, level: CueLevel, voice: readonly VoiceLine[] = []): Promise<void> {
  const s = services.settings.get();
  const machineSrc = s.machineAlertBeeps ? machineBeepSrc(getDevice(s.theme).voice, level) : null;
  return services.alertTones.playCue(level, { machineSrc, voice });
}

/** Apply a delta to the music or NWR volume and announce the new level.
 *  Clamps to [0, 1]. Used by the `1`/`Shift+1` and `2`/`Shift+2` shortcuts. */
function adjustVolume(
  services: ReturnType<typeof buildServices>,
  target: "music" | "radio",
  delta: number
): void {
  const s = services.settings.get();
  const cur = target === "music" ? s.musicVolume : s.nwrVolume;
  const next = Math.max(0, Math.min(1, cur + delta));
  if (target === "music") services.settings.update({ musicVolume: next });
  else services.settings.update({ nwrVolume: next });
  const label = target === "music" ? "Music" : "Weather Radio";
  void services.announcer.announce(`${label} volume ${Math.round(next * 100)} percent.`, "ui");
}

function SceneStage({
  event,
  themeId,
  rainviewer,
  alerts = []
}: {
  event: SchedulerEvent;
  themeId: ThemeId;
  rainviewer: RainViewerClient;
  alerts?: import("./core/types").WeatherAlert[];
}) {
  const scene = event.scene;
  if (!scene) return <p>Loading…</p>;
  // SceneScheduler's prepare-failure fallback keeps the real scene id but
  // substitutes `{ error }` for the data — the views would cast and crash
  // on it, so catch that shape before resolving a view.
  const maybeError = (scene.data as { error?: unknown } | null | undefined)?.error;
  if (typeof maybeError === "string") {
    return (
      <SceneUnavailable
        title={scene.title}
        reason="This scene could not load its data right now. It will retry on the next cycle."
      />
    );
  }
  // The selected machine may not have had this product at all — switching
  // from a 4000 to a 3000 while on the radar screen, for instance. Say so in
  // that unit's own typography rather than rendering a screen it never had.
  if (productAvailability(themeId, scene.id as ProductId) === "absent") {
    return (
      <ProductUnavailable
        title={scene.title}
        deviceLabel={getDevice(themeId).label}
        reason={absentNote(themeId, scene.id as ProductId)}
      />
    );
  }

  const render = resolveSceneView(themeId, scene.id);
  if (!render) return <p>{scene.title}</p>;
  return render({ data: scene.data, rainviewer, alerts });
}
