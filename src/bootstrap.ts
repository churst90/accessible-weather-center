import { NwsClient } from "./core/weather/NwsClient";
import { RainViewerClient } from "./core/weather/RainViewerClient";
import { FaaClient } from "./core/weather/FaaClient";
import { WeatherService } from "./core/weather/WeatherService";
import { StormScanner } from "./core/radar/StormScanner";
import { RadarNarrationService } from "./radar/level3/service";
import { MrmsFields } from "./radar/mrms/source";
import { MosaicWatch } from "./radar/mrms/mosaicWatch";
import { LightningWatch } from "./radar/glm/lightningWatch";
import { ProbSevereWatch } from "./radar/probsevere/chances";
import { GlmSource } from "./radar/glm/source";
import { RadarMessageWatcher } from "./radar/outages/RadarMessageWatcher";
import { AlertWatcher } from "./core/alerts/AlertWatcher";
import { FavoriteAlertWatcher } from "./core/alerts/FavoriteAlertWatcher";
import { DiscussionWatcher } from "./core/discussions/DiscussionWatcher";
import { QuakeWatcher, UsgsQuakeSource } from "./core/quakes/QuakeWatcher";
import { IemStormReportSource, StormReportWatcher } from "./radar/reports/StormReportWatcher";
import { WatchProbsWatcher } from "./core/spc/WatchProbsWatcher";
import { OutlookWatcher, WebOutlookSource } from "./core/spc/OutlookWatcher";
import { FireWatcher } from "./core/spc/FireWatcher";
import { OutlookReporter } from "./core/spc/OutlookReport";
import { TropicalWatcher, WebTropicalSource } from "./core/tropical/TropicalWatcher";
import { RiverWatcher, WebRiverSource } from "./core/rivers/RiverWatcher";
import { SkyService, WebSkySource } from "./core/sky/SkyService";
import { AfdStore } from "./core/afd/AfdStore";
import { AfdWatcher } from "./core/afd/AfdWatcher";
import { PlacesStore, defaultPlaces } from "./core/places/PlacesStore";
import { SettingsStore } from "./core/settings/SettingsStore";
import { getSceneOrder, type ThemeId } from "./core/settings/themes";
import { SceneScheduler } from "./core/scenes/SceneScheduler";
import { CurrentConditionsScene } from "./core/scenes/scenes/CurrentConditionsScene";
import { HourlyForecastScene } from "./core/scenes/scenes/HourlyForecastScene";
import { ExtendedForecastScene } from "./core/scenes/scenes/ExtendedForecastScene";
import { AlertsScene } from "./core/scenes/scenes/AlertsScene";
import { LocalRadarScene } from "./core/scenes/scenes/LocalRadarScene";
import { LocalForecastScene } from "./core/scenes/scenes/LocalForecastScene";
import { DetailedConditionsScene } from "./core/scenes/scenes/DetailedConditionsScene";
import { FeelsLikeScene } from "./core/scenes/scenes/FeelsLikeScene";
import { UpNextScene } from "./core/scenes/scenes/UpNextScene";
import { PrecipOutlookScene } from "./core/scenes/scenes/PrecipOutlookScene";
import { WeekendForecastScene } from "./core/scenes/scenes/WeekendForecastScene";
import { OvernightForecastScene } from "./core/scenes/scenes/OvernightForecastScene";
import { AlmanacScene } from "./core/scenes/scenes/AlmanacScene";
import { TravelCitiesScene } from "./core/scenes/scenes/TravelCitiesScene";
import { TemperatureTrendScene } from "./core/scenes/scenes/TemperatureTrendScene";
import { TrafficScene } from "./core/scenes/scenes/TrafficScene";
import { AirportDelaysScene } from "./core/scenes/scenes/AirportDelaysScene";
import { MarineScene } from "./core/scenes/scenes/MarineScene";
import { LocalZoneStore, MarineService, WebTideSource } from "./core/marine/MarineService";
import type { Scene } from "./core/scenes/Scene";
import { AnnouncementQueue } from "./a11y/AnnouncementQueue";
import { KeyboardRouter } from "./a11y/KeyboardRouter";
import { AudioMixer } from "./audio/AudioMixer";
import { MusicPlayer } from "./audio/MusicPlayer";
import { ClipLibrary } from "./audio/ClipLibrary";
import { AlertTones } from "./audio/AlertTones";
import { PhraseSequencer } from "./audio/PhraseSequencer";
import { NwrPlayer } from "./audio/NwrPlayer";
import { WeatherRadio } from "./audio/WeatherRadio";
import { systemReducesMotion } from "./ui/useReducedMotion";

/**
 * The pace scene speech is assumed to be read at. Around a screen reader's
 * default rate; someone who listens faster or slower changes Scene length.
 */
const SCREEN_READER_WPM = 180;

/**
 * Constructs every service the application uses, wired together, exactly
 * once. Pure construction — no DOM access, no subscriptions, no timers
 * started (services start when App's effects call start()). Extracted from
 * App.tsx so the component file is wiring/UI only.
 */

/** All known flavors — order doesn't matter here, the theme determines display order. */
export const FLAVORS: ReadonlyArray<{ id: string; title: string }> = [
  { id: "current",      title: "Current Conditions" },
  { id: "localforecast", title: "Local Forecast" },
  { id: "radar",        title: "Local Radar" },
  { id: "extended",     title: "Extended Forecast" },
  { id: "hourly",       title: "Hourly Forecast" },
  { id: "travel",       title: "Travel Cities" },
  { id: "almanac",      title: "Almanac" },
  { id: "detailed",     title: "Detailed Conditions" },
  { id: "feelslike",    title: "Feels Like" },
  { id: "overnight",    title: "Overnight Forecast" },
  { id: "weekend",      title: "Weekend Forecast" },
  { id: "precip",       title: "Precipitation Outlook" },
  { id: "temptrend",    title: "Temperature Trend" },
  { id: "traffic",      title: "Traffic" },
  { id: "airport",      title: "Airport Delays" },
  { id: "marine",       title: "Marine Forecast" },
  { id: "upnext",       title: "Up Next" },
  { id: "alerts",       title: "Alerts" }
];

export type Services = ReturnType<typeof buildServices>;

export function buildServices() {
  const settings = new SettingsStore();
  // The saved Reduce motion, on the body before any scene renders: App's
  // layout effect keeps it current, but runs after its children's first
  // render, which would otherwise start the radar loop for a frame.
  if (typeof document !== "undefined" && document.body) {
    document.body.dataset.motion = settings.get().reduceMotion || systemReducesMotion() ? "reduce" : "full";
  }
  // No built-in TTS by design: announcements reach the user through the
  // aria-live regions (their screen reader speaks them), and the only
  // app-generated speech is the recorded narrator clips.
  const announcer = new AnnouncementQueue();
  const router = new KeyboardRouter();

  const mixer = new AudioMixer();
  const music = new MusicPlayer(mixer);
  music.setEnabled(settings.get().musicEnabled);
  const sequencer = new PhraseSequencer(mixer);
  const clips = new ClipLibrary(sequencer);
  const alertTones = new AlertTones(mixer);

  const nws = new NwsClient(`AccessibleWeatherCenter/${__APP_VERSION__} (contact: codythurst@gmail.com)`);
  const faa = new FaaClient();
  const rainviewer = new RainViewerClient();
  const weather = new WeatherService(nws);
  const places = new PlacesStore(defaultPlaces());
  const radio = new WeatherRadio({
    player: new NwrPlayer(mixer), settings, places,
    announce: (text, channel) => announcer.announce(text, channel)
  });
  const stormScanner = new StormScanner(rainviewer);
  // NOAA's multi-radar mosaic: hail size and rotation tracks.
  const mrms = new MrmsFields();
  // The GOES satellites' lightning files.
  const glm = new GlmSource();
  // Lightning near the places and in the storms, read while switched on.
  const lightning = new LightningWatch(glm);
  // NOAA's storm model's chances for the storms near the places.
  const probSevere = new ProbSevereWatch();
  // The radars' own detections in the storms: rotation, tornado signatures,
  // hail. Alongside the storm scanner, which follows rain on the map.
  const radarNarration = new RadarNarrationService({
    messages: new RadarMessageWatcher(weather),
    mosaic: new MosaicWatch(mrms),
    // The GOES satellite's lightning near the places, while switched on.
    lightning,
    probSevere,
    settings: () => {
      const s = settings.get();
      return { wording: s.radarWording, maxTier: s.radarMaxTier, lightning: s.lightningNearPlaces, probSevere: s.probSevere };
    }
  });
  const alertWatcher = new AlertWatcher(weather);
  const favoriteAlerts = new FavoriteAlertWatcher(weather);
  const discussions = new DiscussionWatcher(weather);
  const outlooks = new OutlookWatcher(new WebOutlookSource());
  const fire = new FireWatcher(new WebOutlookSource("https://www.spc.noaa.gov/products/fire_wx"));
  const outlookReport = new OutlookReporter({ storms: outlooks, fire }, weather);
  const tropical = new TropicalWatcher(new WebTropicalSource());
  const rivers = new RiverWatcher(new WebRiverSource());
  const quakes = new QuakeWatcher(new UsgsQuakeSource());
  const stormReports = new StormReportWatcher(new IemStormReportSource());
  const watchProbs = new WatchProbsWatcher(weather);
  const sky = new SkyService(new WebSkySource(), (p) => weather.getSkyCover(p));
  const afds = new AfdStore(weather);
  const afdUpdates = new AfdWatcher(afds, weather);

  const home = places.home()!;
  const sceneList: Scene[] = [
    new CurrentConditionsScene(),
    new LocalForecastScene(),
    new LocalRadarScene(stormScanner, () => {
      const s = settings.get();
      if (!s.radarDetections) return null;
      const now = radarNarration.storms();
      return now.state === "ready" ? { storms: now.storms, wording: s.radarWording } : null;
    }),
    new ExtendedForecastScene(),
    new HourlyForecastScene(),
    new TravelCitiesScene(() => places.list()),
    new AlmanacScene(),
    new DetailedConditionsScene(),
    new FeelsLikeScene(),
    new OvernightForecastScene(),
    new WeekendForecastScene(),
    new PrecipOutlookScene(),
    new TemperatureTrendScene(),
    new TrafficScene(),
    new AirportDelaysScene(faa),
    new MarineScene(new MarineService(nws, new WebTideSource(), new LocalZoneStore())),
    new UpNextScene(),
    new AlertsScene()
  ];
  const scheduler = new SceneScheduler(
    sceneList,
    { place: home, weather },
    (id) => settings.isFlavorEnabled(id)
  );
  // Hold each scene long enough for its text to be read at a steady
  // screen-reader pace, scaled by the Scene length setting, and wait for App
  // to say whether narration is playing before the hold starts.
  scheduler.setReadingRate(SCREEN_READER_WPM);
  scheduler.setNarrationGrace(2000);
  // Apply the initial theme's authentic scene order
  const initialTheme = settings.get().theme as ThemeId;
  scheduler.setSceneOrder(getSceneOrder(initialTheme));

  return {
    settings, announcer, router,
    mixer, music, clips, alertTones, sequencer, radio,
    nws, faa, rainviewer, weather, places, scheduler, stormScanner, radarNarration, mrms, glm, lightning, probSevere, alertWatcher, favoriteAlerts, discussions, outlooks, fire, outlookReport, tropical, rivers, quakes, stormReports, watchProbs, sky, afds, afdUpdates
  };
}
