import { useEffect, useMemo, useRef, useState, useCallback, useSyncExternalStore } from "react";
import type { Place, WeatherAlert, LatLon, LocationInfo, PrecipBand, StormPrecipType } from "../../core/types";
import type { TrackedStorm } from "../../core/radar/StormTracker";
import type { StormScanner, RadarProbeResult } from "../../core/radar/StormScanner";
import type { RainViewerClient } from "../../core/weather/RainViewerClient";
import { radarCoverage, type RadarSite } from "../../core/radar/beam";
import type { WeatherService } from "../../core/weather/WeatherService";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import { GRID_STEP_PRESETS_MI, type SettingsStore } from "../../core/settings/SettingsStore";
import { pointInPolygon } from "../../core/radar/TileMath";
import { bandCode, bandColor, hasMeaningfulRate, precipLabel } from "../../core/radar/IntensityLegend";
import { alertLevel, LEVEL_WORD, type AlertLevel } from "../../core/alerts/alertLevel";
import { isModalOpen } from "../../a11y/modality";
import { isActivatable } from "../../a11y/KeyboardRouter";
import type { MapNavMode } from "../../a11y/keyHelp";
import { RadarMapCanvas } from "../scenes/RadarMapCanvas";
import { useReducedMotion } from "../useReducedMotion";
import { formatLocalTime, formatLocalDateTime } from "../../core/time";
import { SaidValue } from "../scenes/sceneSemantics";
import * as said from "../../core/said";
import { discussionBrief, discussionDetail, discussionName, type DiscussionNotice } from "../../core/discussions/DiscussionWatcher";
import { fromText, kindAndMag, quakeBrief, quakeDetail, whenText, type QuakeAt } from "../../core/quakes/quake";
import { LIST_DAYS, LIST_MIN_MAG, LIST_MIN_RADIUS_MI, type QuakeList } from "../../core/quakes/QuakeWatcher";
import { placesText } from "../../core/alerts/FavoriteAlertWatcher";
import { untilPhrase, untilText } from "../../core/alerts/alertToast";
import { alertMotionText, motionPlace, withMotion } from "../../core/alerts/warningMotion";
import { watchProbsDetail, type WatchProbs } from "../../core/spc/watchProbs";
import type { NarrationPlace } from "../../radar/level3/narrate";
import { RadarStormsPanel, useRadarStormList, type RadarStormSource } from "./RadarStormsMode";
import { ReplayPanel, replayDate, useReplayMode } from "./ReplayMode";
import type { ReplaySession } from "../../radar/level3/replay";
import { LAYER_NAME } from "../../radar/level3/layerWords";
import type { ArchiveIO } from "../../radar/level3/archive";
import { reportBrief, reportDetail, reportId, type ReportAt, type StormReport } from "../../radar/reports/stormReports";
import { radarLinkNow } from "../../radar/reports/radarLink";
import { RadarPictures } from "../../radar/level3/pictures";
import { RadarHistory } from "../../radar/level3/history";
import type { MrmsFields } from "../../radar/mrms/source";
import type { GlmSource } from "../../radar/glm/source";
import type { LightningCheck } from "../../radar/glm/lightningWatch";
import type { ProbSevereCheck } from "../../radar/probsevere/chances";
import { isMosaicLayer } from "../../radar/mrms/layerWords";
import { GridLayerReader, type LayerRows, type MapView, type ReadContext } from "./gridLayer";
import { layerWord, mapLayerFrom, mapLayerTime, type RadarMapLayer } from "../../radar/level3/mapLayer";
import {
  REPORTS_LOADING_TEXT, StormReportsPanel, reportsCountText, reportsEmptyText, reportsTroubleText
} from "./StormReportsMode";
import { fullName, shortName } from "../../core/places/placeName";

/**
 * Map Navigation view — a dedicated mode for spatially exploring weather
 * features on the radar map. Activated by pressing N.
 *
 * Sub-modes (switch with Page Down and Page Up):
 *   1. Storms  — the storms the radars see, with their rotation, hail and
 *              the rest, most urgent first (RadarStormsMode)
 *   2. Rain and snow — walk the areas of rain and snow on the map by
 *              distance/bearing from home
 *   3. Alerts  — walk active NWS alerts with area descriptions
 *   4. Discussions — the mesoscale discussions covering your places, the
 *              only way to hear one again after its announcement
 *   5. Earthquakes — the past week's quakes near home and the favorites
 *              switched on for them, newest first
 *   6. Storm reports — what people reported to the Weather Service near
 *              the places in the last 12 hours, newest first
 *   7. Grid    — pan a virtual cursor around the map with arrow keys
 *              — announces: location (city/county), precipitation,
 *                nearby storms, active alerts, and position from home
 *
 * Each mode renders a panel below the radar map canvas. Arrow keys
 * navigate items within the mode; all changes are announced via the
 * announcer for screen reader users.
 */

type NavMode = MapNavMode;
const NAV_MODES: NavMode[] = ["storms", "rain", "alerts", "discussions", "quakes", "reports", "replay", "grid"];
const MODE_LABELS: Record<NavMode, string> = {
  storms: "Storms",
  rain: "Rain and snow",
  alerts: "Alerts",
  discussions: "Discussions",
  quakes: "Earthquakes",
  reports: "Storm reports",
  grid: "Grid Explorer",
  replay: "Replay"
};

function cycleMode(m: NavMode, dir: 1 | -1): NavMode {
  const i = NAV_MODES.indexOf(m);
  return NAV_MODES[(i + dir + NAV_MODES.length) % NAV_MODES.length];
}

/** Snap an arbitrary mile value to the closest allowed grid-step preset. */
function nearestPreset(mi: number): number {
  let best: number = GRID_STEP_PRESETS_MI[0];
  for (const p of GRID_STEP_PRESETS_MI) {
    if (Math.abs(p - mi) < Math.abs(best - mi)) best = p;
  }
  return best;
}

/** Collected context about the grid cursor position. */
interface GridContext {
  location: LocationInfo | null;
  locationLoading: boolean;
  probe: RadarProbeResult;
  alertsAtCursor: WeatherAlert[];
}

interface Props {
  place: Place;
  stormScanner: StormScanner;
  rainviewer: RainViewerClient;
  weather: WeatherService;
  announcer: AnnouncementQueue;
  settings: SettingsStore;
  /** The radars' storms (RadarNarrationService), which App watches while
   *  Map Navigation is open. Without it, Storms mode waits. */
  radar?: RadarStormSource;
  /** Home, then favorites, as the radar narration places storms from. */
  radarPlaces?: () => NarrationPlace[];
  /** Storm reports to tie to the radar's storms (StormReportWatcher.recentReports). */
  recentReports?: () => readonly StormReport[];
  /** The Storm Prediction Center's chances for a watch, when read (WatchProbsWatcher.get). */
  watchProbs?: (watchNumber: number | null | undefined) => WatchProbs | null;
  /** The mesoscale discussions in effect over the user's places, newest
   *  first (DiscussionWatcher.inEffect). Asked for on entry and on each
   *  switch to the mode. */
  discussions?: () => DiscussionNotice[];
  /** The past week's earthquakes near home and the favorites switched on,
   *  newest first (QuakeWatcher.recent). Asked for on each switch to the
   *  mode; fetched, so it may take a moment. */
  quakes?: () => Promise<QuakeList>;
  /** The storm reports near the places over the last 12 hours, newest
   *  first (StormReportWatcher.list). Fetched on each switch to the mode. */
  reports?: () => Promise<ReportAt[]>;
  /** The radar's pictures, for the Grid Explorer's layers. One is made if not given. */
  pictures?: RadarPictures;
  /** The radar's past scans, for stepping back and the loop. One is made if not given. */
  history?: RadarHistory;
  /** NOAA's mosaic, for the Grid Explorer's hail and rotation layers; without it they aren't offered. */
  mosaic?: MrmsFields;
  /** The satellite's lightning files, for replays while lightning near places is on. */
  lightning?: GlmSource;
  /** The live narration's lightning, for Storms mode's L. */
  stormLightning?: LightningCheck;
  /** The live narration's storm model, for Storms mode's C. */
  stormModel?: ProbSevereCheck;
  active: boolean;
  /** Told the mode on each change, for Shift+F1 to say that mode's keys. */
  onModeChange?: (mode: NavMode) => void;
  /** The radar archive, for tests. */
  replayIO?: ArchiveIO;
  /** A replay is loading or running: Escape is Replay mode's then. */
  onReplayBusy?: (busy: boolean) => void;
}

const NO_DISCUSSIONS = (): DiscussionNotice[] => [];
const NO_QUAKES = async (): Promise<QuakeList> => ({ quakes: [], missed: [] });
const NO_REPORTS = async (): Promise<ReportAt[]> => [];
/** Each scan of the map's loop is shown this long, and the newest longer. */
const LOOP_FRAME_MS = 600;
const LOOP_LAST_MS = 1500;
/** Keys that stop the map's loop: those the grid answers, and Escape. */
const LOOP_STOP_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "Enter", "Escape", "l", "L", ",", ".", "<", ">", "[", "]"]);

export function MapNavView({
  place,
  stormScanner,
  rainviewer,
  weather,
  announcer,
  settings,
  radar,
  radarPlaces,
  recentReports,
  watchProbs,
  discussions = NO_DISCUSSIONS,
  quakes = NO_QUAKES,
  reports = NO_REPORTS,
  pictures,
  history,
  mosaic,
  lightning,
  stormLightning,
  stormModel,
  active,
  onModeChange,
  replayIO,
  onReplayBusy
}: Props) {
  const [mode, setMode] = useState<NavMode>("storms");
  useEffect(() => onModeChange?.(mode), [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const reducedMotion = useReducedMotion();
  /** Where focus goes after the next render: into the panel (a mode switch
   *  by Page Down, or entering Map Navigation) or onto the selected tab
   *  (arrows within the tabs). Done after commit so the target exists and
   *  already says it is selected. */
  const [focusReq, setFocusReq] = useState<{ to: "panel" | "tab"; n: number }>({ to: "panel", n: 0 });
  const panelRef = useRef<HTMLDivElement>(null);
  const radarStorms = useRadarStormList({
    source: radar, places: radarPlaces, reports: recentReports, settings, announcer, inMode: active && mode === "storms", panelRef,
    ...(mosaic ? { mosaic: { fields: mosaic } } : {}),
    lightning: { check: () => stormLightning ?? null, on: () => settings.get().lightningNearPlaces },
    model: { check: () => stormModel ?? null, on: () => settings.get().probSevere }
  });
  const radarStormsRef = useRef(radarStorms);
  radarStormsRef.current = radarStorms;
  const replay = useReplayMode({
    announcer, settings, active, inMode: active && mode === "replay", panelRef, io: replayIO, mosaic, lightning, onBusy: onReplayBusy,
    endNote: () => `The map is back on ${shortName(place)}, and the Grid Explorer on ${LAYER_NAME[layerReaderRef.current!.layer]}.`
  });
  const replayRef = useRef(replay);
  replayRef.current = replay;
  const [stormIdx, setStormIdx] = useState(0);
  const [alertIdx, setAlertIdx] = useState(0);
  const [alerts, setAlerts] = useState<WeatherAlert[]>([]);
  const [discussionIdx, setDiscussionIdx] = useState(0);
  const [discussionList, setDiscussionList] = useState<DiscussionNotice[]>(() => discussions());
  const [quakeIdx, setQuakeIdx] = useState(0);
  /** Null while the first list is being fetched. */
  const [quakeList, setQuakeList] = useState<QuakeAt[] | null>(null);
  const quakeListRef = useRef(quakeList);
  quakeListRef.current = quakeList;
  /** Why the list is short or old: the USGS couldn't be reached. Never
   *  said as "no earthquakes". */
  const [quakeTrouble, setQuakeTrouble] = useState<string | null>(null);
  const [reportIdx, setReportIdx] = useState(0);
  /** Null while the first list is being fetched. */
  const [reportList, setReportList] = useState<ReportAt[] | null>(null);
  const reportListRef = useRef(reportList);
  reportListRef.current = reportList;
  const reportsLoadedAtRef = useRef<number | null>(null);
  /** Why the list is empty or old: IEM couldn't be reached. */
  const [reportTrouble, setReportTrouble] = useState<string | null>(null);
  const [gridCursor, setGridCursor] = useState<LatLon>({ ...place.coord });
  // Miles moved per arrow press in grid mode. Snap the persisted value to
  // the nearest preset in case an old/edited settings blob has an odd one.
  const [gridStepMi, setGridStepMi] = useState<number>(() =>
    nearestPreset(settings.get().mapGridStepMi)
  );
  const [highlightCoord, setHighlightCoord] = useState<LatLon | null>(null);
  /** The layer the grid reads, kept while Map Navigation is mounted. */
  const layerReaderRef = useRef<GridLayerReader | null>(null);
  layerReaderRef.current ??= new GridLayerReader(pictures ?? new RadarPictures(), history ?? new RadarHistory(), { mosaic });
  const [layerRows, setLayerRows] = useState<LayerRows>(() => layerReaderRef.current!.rows);
  /**
   * A replay loaded, playing or paused: the map and the Grid Explorer read
   * its scans, through a reader of their own, centered on its town. The
   * live reader is left as it was, and is back when the replay ends.
   */
  const replaySession = replay.session;
  const replayReaderRef = useRef<{ session: ReplaySession; reader: GridLayerReader } | null>(null);
  if (!replaySession) replayReaderRef.current = null;
  else if (replayReaderRef.current?.session !== replaySession) {
    replayReaderRef.current = {
      session: replaySession,
      reader: new GridLayerReader(replaySession.pictures, replaySession.history, {
        replay: { name: replaySession.event.short, site: replaySession.event.site },
        layer: layerReaderRef.current.layer,
        mosaic
      })
    };
  }
  /** The reader the grid and the map use now. */
  const reader = replayReaderRef.current?.reader ?? layerReaderRef.current;
  const readerRef = useRef(reader);
  readerRef.current = reader;
  /** Where the map and the grid are centered, and Home goes: the replay's town, or the place. */
  const home: Place = useMemo(
    () =>
      replaySession
        ? { ...place, id: `replay-${replaySession.event.id}`, name: replaySession.event.place.name, label: undefined, coord: replaySession.event.place.coord, timeZone: replaySession.event.timeZone }
        : place,
    [place, replaySession]
  );
  const homeRef = useRef(home);
  homeRef.current = home;
  /** The map's words for a replay: its stamp's head and its description's. */
  const mapReplay = useMemo(() => {
    if (!replaySession) return null;
    const ev = replaySession.event;
    return {
      stamp: `Replay, ${formatLocalDateTime(new Date(ev.from), ev.timeZone, { month: "short", day: "numeric", year: "numeric" })}`,
      description: `Replay of ${ev.name}, ${replayDate(ev)}: radar map centered on ${ev.place.name}`
    };
  }, [replaySession]);
  /** The replay told as the Grid's own, once a replay: what L leaves out, and that live alerts still speak. */
  const replayGridToldRef = useRef<ReplaySession | null>(null);
  /** Where the map is centered, and a replay's time: what the mosaic is read for. */
  const mapView: MapView = { center: home.coord, name: shortName(home), ...(replaySession ? { time: replaySession.time } : {}) };
  /** The layer drawn on the map, in every mode: the reader's, as of this render. */
  const mapLayer = reader.picture(mapView);
  /** Why the map draws no mosaic layer, when it won't; kept the same object while its words are. */
  const missingNow = mapLayer ? null : reader.pictureMissing();
  const mapMissing = useMemo(
    () => (missingNow ? { stamp: missingNow.stamp, description: missingNow.description } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missingNow?.stamp, missingNow?.description]
  );
  /** The map's loop of past scans, and the one it's showing; null when not looping. */
  const [loop, setLoop] = useState<{ frames: RadarMapLayer[]; at: number } | null>(null);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const velocityColors = useSyncExternalStore(
    (fn) => settings.subscribe(fn),
    () => settings.get().radarVelocityColors
  );
  /** Bumped when the map's picture may have a newer scan. */
  const [, setPictureTick] = useState(0);
  /** The layer last said on leaving the grid, so it's said once, not at every mode; a replay's apart. */
  const layerToldRef = useRef<string | null>(null);
  /** Bumped by each grid key that reads: a scan landing after another
   *  press is for a box already left, and isn't said. */
  const gridGenRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [gridCtx, setGridCtx] = useState<GridContext>({
    location: null,
    locationLoading: false,
    probe: { cell: null, distanceMi: null, nearestStorm: null, stormDistanceMi: null },
    alertsAtCursor: []
  });

  const modeRef = useRef(mode);
  modeRef.current = mode;
  /**
   * The authoritative grid cursor.
   *
   * Not derived from state: the key handler both reads and writes it, and a
   * React state value read from the handler's closure is only as fresh as
   * the last committed render. Holding an arrow key fires far faster than
   * React commits, so successive presses all stepped off the same stale
   * origin — the cursor crawled while the announcements repeated the same
   * position ("at home, at home, at home" long after leaving home). The ref
   * moves synchronously with the keystroke; `gridCursor` state exists only
   * to re-render the panel and the map highlight.
   */
  const gridCursorRef = useRef<LatLon>({ ...place.coord });
  const gridCtxRef = useRef(gridCtx);
  gridCtxRef.current = gridCtx;
  const geoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Last location name spoken, so the geocode follow-up stays quiet when
   *  the cursor moved but is still in the same town. */
  const lastSpokenPlaceRef = useRef<string | null>(null);
  // Selection indices, same reasoning as the cursor: read and written from
  // the key handler, so they cannot live behind a render commit.
  const stormIdxRef = useRef(0);
  stormIdxRef.current = stormIdx;
  const alertIdxRef = useRef(0);
  alertIdxRef.current = alertIdx;
  const discussionIdxRef = useRef(0);
  discussionIdxRef.current = discussionIdx;
  const quakeIdxRef = useRef(0);
  quakeIdxRef.current = quakeIdx;
  const reportIdxRef = useRef(0);
  reportIdxRef.current = reportIdx;

  // Live storm list: subscribe to the scanner instead of reading a one-shot
  // snapshot at render — otherwise the list, canvas markers, and announced
  // data freeze at whatever the radar looked like when the mode opened.
  const [storms, setStorms] = useState<TrackedStorm[]>(() => stormScanner.getSnapshot().storms);
  useEffect(() => {
    if (!active) return;
    setStorms(stormScanner.getSnapshot().storms);
    return stormScanner.subscribe((e) => {
      if (e.kind === "updated" && e.all) setStorms(e.all);
    });
  }, [active, stormScanner]);

  // Keep the selection valid when the list shrinks between scans.
  useEffect(() => {
    setStormIdx((i) => (storms.length === 0 ? 0 : Math.min(i, storms.length - 1)));
  }, [storms.length]);

  // The radar sites, for how high the radar can see over the cursor. Once a
  // session; without them the readout leaves that line out.
  const radarSitesRef = useRef<RadarSite[]>([]);
  useEffect(() => {
    if (!active) return;
    weather.getRadarSites().then((s) => { radarSitesRef.current = s; }, () => {});
  }, [active, weather]);

  // Fetch alerts for the alert nav mode.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    weather.getActiveAlerts(place).then((a) => {
      if (!cancelled) setAlerts(a);
    });
    return () => { cancelled = true; };
  }, [active, place, weather]);

  // The discussions as they stand now, on entry and on each switch to them.
  useEffect(() => {
    if (active) setDiscussionList(discussions());
  }, [active, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // The earthquakes, fetched on each switch to them. The list already shown
  // stays up while the next is fetched; it is the same list but for a quake
  // or two, and blanking it would drop focus out of the listbox. The quake
  // selected stays selected when the new list lands.
  useEffect(() => {
    if (!active || mode !== "quakes") return;
    let cancelled = false;
    void quakes().then((list) => {
      if (cancelled) return;
      const was = quakeListRef.current?.[quakeIdxRef.current]?.quake.id;
      const at = was === undefined ? -1 : list.quakes.findIndex((a) => a.quake.id === was);
      setQuakeList(list.quakes);
      if (at >= 0) setQuakeIdx(at);
      setQuakeTrouble(list.missed.length > 0 ? missedText(list.missed) : null);
    }).catch(() => {
      if (cancelled) return;
      setQuakeTrouble(quakeListRef.current && quakeListRef.current.length > 0
        ? "Couldn't reach the US Geological Survey, so this list may be out of date."
        : "Couldn't reach the US Geological Survey, so the earthquakes can't be listed.");
      setQuakeList((l) => l ?? []);
    });
    return () => { cancelled = true; };
  }, [active, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // The storm reports, fetched on each switch to them, as the earthquakes
  // are: the list shown stays up while the next comes. Coming back starts at
  // the newest; a report arrowed to while the list was fetched stays
  // selected, found by what it is, so a new one at the top doesn't move it.
  useEffect(() => {
    if (!active || mode !== "reports") return;
    let cancelled = false;
    void reports().then((list) => {
      if (cancelled) return;
      const cur = reportIdxRef.current > 0 ? reportListRef.current?.[reportIdxRef.current] : undefined;
      const at = cur ? list.findIndex((a) => reportId(a.report) === reportId(cur.report)) : -1;
      reportsLoadedAtRef.current = Date.now();
      setReportList(list);
      setReportIdx(Math.max(at, 0));
      setReportTrouble(null);
    }).catch(() => {
      if (cancelled) return;
      setReportTrouble(reportsTroubleText(reportListRef.current?.length ?? 0, reportsLoadedAtRef.current, Date.now()));
      setReportList((l) => l ?? []);
    });
    return () => { cancelled = true; };
  }, [active, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset indices when mode changes.
  useEffect(() => {
    setStormIdx(0);
    setAlertIdx(0);
    setDiscussionIdx(0);
    setQuakeIdx(0);
    setReportIdx(0);
    gridCursorRef.current = { ...home.coord };
    lastSpokenPlaceRef.current = null;
    setGridCursor({ ...home.coord });
  }, [mode, home.coord]);

  // Update highlight when selection changes.
  useEffect(() => {
    if (!active) return;
    if (replaySession && mode !== "replay" && mode !== "grid") {
      // The other modes' lists are live; the map is the replay's.
      setHighlightCoord(null);
    } else if (mode === "storms") {
      setHighlightCoord(radarStorms.selectedCoord);
    } else if (mode === "replay") {
      setHighlightCoord(replay.storms.selectedCoord);
    } else if (mode === "rain" && storms[stormIdx]) {
      setHighlightCoord(storms[stormIdx].centroid);
    } else if (mode === "grid") {
      setHighlightCoord(gridCursor);
    } else if (mode === "alerts" && alerts[alertIdx]?.polygon) {
      const poly = alerts[alertIdx].polygon!;
      const centroid = polygonCentroid(poly);
      setHighlightCoord(centroid);
    } else if (mode === "discussions" && discussionList[discussionIdx]?.discussion.polygon.length) {
      setHighlightCoord(polygonCentroid(discussionList[discussionIdx].discussion.polygon.map((p) => [p.lon, p.lat])));
    } else if (mode === "quakes" && quakeList?.[quakeIdx]) {
      setHighlightCoord(quakeList[quakeIdx].quake.coord);
    } else if (mode === "reports" && reportList?.[reportIdx]) {
      setHighlightCoord(reportList[reportIdx].report.coord);
    } else {
      setHighlightCoord(null);
    }
  }, [active, mode, stormIdx, alertIdx, discussionIdx, quakeIdx, reportIdx, gridCursor, storms, alerts, discussionList, quakeList, reportList, radarStorms.selectedCoord, replay.storms.selectedCoord, replaySession]);

  /**
   * Probe the radar and check alert polygons at the current cursor.
   * This runs immediately on every cursor move (no API call needed).
   */
  const probeAtCursor = useCallback(
    (cursor: LatLon) => {
      if (replayRef.current.session) {
        // The rain cells and alerts are now's, not the replay's.
        setGridCtx((prev) => ({ ...prev, probe: NO_PROBE, alertsAtCursor: [] }));
        return { probe: NO_PROBE, alertsHere: [] as WeatherAlert[] };
      }
      const probe = stormScanner.probeAt(cursor);
      const alertsHere = alerts.filter(
        (a) => a.polygon && pointInPolygon(cursor, a.polygon)
      );
      setGridCtx((prev) => ({
        ...prev,
        probe,
        alertsAtCursor: alertsHere
      }));
      return { probe, alertsHere };
    },
    [stormScanner, alerts]
  );

  /**
   * Debounced reverse geocode. Fires 400ms after the last cursor move
   * to avoid hammering the NWS API on rapid arrow presses.
   *
   * This used to re-speak the ENTIRE context when the geocode landed —
   * position, precipitation and alerts a second time, on top of the brief
   * readout the keypress had already given. Every arrow press said
   * everything twice, 400ms apart. The lookup only ever adds one fact the
   * keypress couldn't know (which town the cursor is over), so that is the
   * only thing it announces now, and only when the town actually changed.
   * Enter still reads the complete picture on demand.
   */
  const scheduleGeocode = useCallback(
    (cursor: LatLon, { silent = false }: { silent?: boolean } = {}) => {
      if (geoTimerRef.current) clearTimeout(geoTimerRef.current);
      setGridCtx((prev) => ({ ...prev, locationLoading: true }));
      geoTimerRef.current = setTimeout(async () => {
        try {
          const loc = await weather.reverseGeocode(cursor);
          // Only apply if the cursor hasn't moved since we started.
          const current = gridCursorRef.current;
          if (
            Math.abs(current.lat - cursor.lat) >= 0.001 ||
            Math.abs(current.lon - cursor.lon) >= 0.001
          ) {
            return;
          }
          setGridCtx((p) => ({ ...p, location: loc, locationLoading: false }));
          const spoken = describeLocation(loc);
          if (!silent && spoken && spoken !== lastSpokenPlaceRef.current) {
            lastSpokenPlaceRef.current = spoken;
            announcer.announce(spoken, "navigation");
          } else if (spoken) {
            lastSpokenPlaceRef.current = spoken;
          }
        } catch {
          setGridCtx((prev) => ({ ...prev, locationLoading: false }));
        }
      }, 400);
    },
    [weather, announcer]
  );

  // Clean up geocode timer.
  useEffect(() => {
    return () => {
      if (geoTimerRef.current) clearTimeout(geoTimerRef.current);
    };
  }, []);

  /**
   * Change mode. From Page Down (or on entry) focus goes into the new
   * panel and the mode is announced; from the tabs focus stays on the tab,
   * which the screen reader reads itself, so only the grid's key hint is
   * said.
   */
  const switchMode = (next: NavMode, focusTo: "panel" | "tab") => {
    modeRef.current = next;
    setMode(next);
    setFocusReq((r) => ({ to: focusTo, n: r.n + 1 }));
    // Just the step: the grid's own description says the keys on focus.
    const gridHint = next === "grid" ? ` Each press moves ${gridStepMi} mile${gridStepMi === 1 ? "" : "s"}.` : "";
    // The grid reads a replay loaded, which is paused out of its mode.
    const rs = replayRef.current.session;
    let gridReplay = "";
    if (next === "grid" && rs) {
      gridReplay = ` Reading the ${rs.event.short} replay, paused at ${formatLocalTime(rs.time, rs.event.timeZone)}. Home goes to ${rs.event.place.name}.`;
      if (replayGridToldRef.current !== rs) {
        replayGridToldRef.current = rs;
        gridReplay += " Rain and snow isn't archived, so L leaves it out. Live alerts still speak. Escape in Replay mode goes back to live.";
      }
    }
    const loading =
      next === "quakes" && quakeListRef.current === null ? ` ${QUAKES_LOADING_TEXT}`
      : next === "reports" && reportListRef.current === null ? ` ${REPORTS_LOADING_TEXT}`
      : next === "replay" ? ` ${replayRef.current.entryText()}`
      : "";
    // Away from the grid, the map still shows the layer chosen there: said
    // once, the first mode after choosing it.
    // The grid names its own layer; the replay's mode is the map's replay.
    const shown = next === "grid" || (next === "replay" && rs) ? null : readerRef.current.picture();
    const toldKey = shown ? `${rs ? `${rs.event.id} ` : ""}${shown.kind}` : null;
    const told = shown && layerToldRef.current !== toldKey ? ` The map is showing ${rs ? `the ${rs.event.short} replay's ` : ""}${layerWord(shown.kind)}.` : "";
    if (shown) layerToldRef.current = toldKey;
    const more = `${gridHint}${gridReplay}${loading}${told}`;
    if (focusTo === "panel") void announcer.announce(`Map navigation: ${MODE_LABELS[next]} mode.${more}`, "ui");
    else if (more) void announcer.announce(more.trim(), "ui");
  };
  const switchModeRef = useRef(switchMode);
  switchModeRef.current = switchMode;

  useEffect(() => {
    if (focusReq.n === 0) return;
    if (focusReq.to === "tab") {
      document.getElementById(`mapnav-tab-${modeRef.current}`)?.focus();
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    (panel.querySelector<HTMLElement>('[tabindex="0"]') ?? panel).focus();
  }, [focusReq]);

  // The first earthquakes arrive after the switch to them, and focus went to
  // the panel while it said "Loading". If it is still there, move it into
  // the list, which the screen reader then reads. Either way say what came:
  // the count isn't in the list's description (see QuakeNavPanel), and words
  // changing on screen are not read. Later lists replace one already shown,
  // and aren't said.
  const quakesArrived = quakeList !== null;
  useEffect(() => {
    if (!quakesArrived || modeRef.current !== "quakes") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = quakeListRef.current ?? [];
    const list = panel.querySelector<HTMLElement>('[role="listbox"]');
    if (list && document.activeElement === panel) list.focus();
    if (items.length > 0) {
      void announcer.announce(`${quakeCountText(items.length)}${quakeTrouble ? ` ${quakeTrouble}` : ""}`, "ui");
    } else {
      void announcer.announce(quakeEmptyText(quakeRadiusMi(settings), quakeTrouble), "ui");
    }
  }, [quakesArrived]); // eslint-disable-line react-hooks/exhaustive-deps

  // The first storm reports arrive as the first earthquakes do; the same.
  const reportsArrived = reportList !== null;
  useEffect(() => {
    if (!reportsArrived || modeRef.current !== "reports") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = reportListRef.current ?? [];
    const list = panel.querySelector<HTMLElement>('[role="listbox"]');
    if (list && document.activeElement === panel) list.focus();
    void announcer.announce(items.length > 0 ? reportsCountText(items.length) : reportsEmptyText(reportTrouble), "ui");
  }, [reportsArrived]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard handler.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (isModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.matches?.("input, textarea, select"))) return;

      // Page Down / Page Up switch modes, as they switch scenes outside Map
      // Navigation; Ctrl+Right / Ctrl+Left for keyboards without them. Tab
      // is the browser's again: it moves between the tabs and the panel.
      const plain = !e.shiftKey && !e.altKey && !e.metaKey;
      const page = (e.key === "PageDown" || e.key === "PageUp") && !e.ctrlKey && plain;
      const ctrlArrow = e.ctrlKey && plain && (e.key === "ArrowRight" || e.key === "ArrowLeft");
      if (page || ctrlArrow) {
        e.preventDefault();
        switchModeRef.current(cycleMode(modeRef.current, e.key === "PageDown" || e.key === "ArrowRight" ? 1 : -1), "panel");
        return;
      }

      // A replay's Escape ends it, from the tabs too.
      if (e.key === "Escape" && modeRef.current === "replay") {
        replayRef.current.handleKey(e);
        return;
      }

      // On the tabs, arrows move between them; nothing else is theirs.
      if (target?.closest?.('[role="tablist"]')) {
        const to =
          e.key === "ArrowRight" ? cycleMode(modeRef.current, 1)
          : e.key === "ArrowLeft" ? cycleMode(modeRef.current, -1)
          : e.key === "Home" ? NAV_MODES[0]
          : e.key === "End" ? NAV_MODES[NAV_MODES.length - 1]
          : null;
        if (to && !e.ctrlKey) {
          e.preventDefault();
          switchModeRef.current(to, "tab");
        }
        return;
      }

      switch (modeRef.current) {
        case "storms":
          radarStormsRef.current.handleKey(e);
          break;
        case "rain":
          handleStormKeys(e);
          break;
        case "alerts":
          handleAlertKeys(e);
          break;
        case "discussions":
          walkList(
            e, discussionList, discussionIdxRef, setDiscussionIdx,
            discussionBrief, discussionDetail,
            NO_DISCUSSION_TEXT
          );
          break;
        case "quakes": {
          const now = Date.now();
          walkList(
            e, quakeList ?? [], quakeIdxRef, setQuakeIdx,
            (a) => quakeBrief(a, now), (a) => quakeDetail(a, now),
            quakeList === null ? QUAKES_LOADING_TEXT : quakeEmptyText(quakeRadiusMi(settings), quakeTrouble)
          );
          break;
        }
        case "reports": {
          const now = Date.now();
          walkList(
            e, reportList ?? [], reportIdxRef, setReportIdx,
            (a) => reportBrief(a, now),
            (a) => reportDetail(a, now, radar ? radarLinkNow(a.report, radar.storms(), {
              wording: settings.get().radarWording, places: radarPlaces?.() ?? [], now: new Date(now), radarName: (s) => radar.radarName(s)
            }) : ""),
            reportList === null ? REPORTS_LOADING_TEXT : reportsEmptyText(reportTrouble)
          );
          break;
        }
        case "grid":
          handleGridKeys(e);
          break;
        case "replay":
          replayRef.current.handleKey(e);
          break;
      }
    };

    /**
     * Walk a list and speak the landing item.
     *
     * The announcement deliberately happens HERE and not inside the
     * setState updater it used to live in. React may invoke an updater more
     * than once for a single call — StrictMode does so on every render in
     * development — which meant one arrow press queued the same sentence
     * twice, and the second copy replaced the first in the live region
     * before a screen reader had finished the first word.
     *
     * Readouts go to the `navigation` channel, which interrupts. On the
     * polite channel they queued behind scene narration and each other, so
     * walking four storms spoke storm one, then storm four.
     */
    const walkList = <T,>(
      e: KeyboardEvent,
      items: T[],
      idxRef: { current: number },
      setIdx: (i: number) => void,
      describeNav: (item: T, i: number, total: number) => string,
      describeDetail: (item: T, i: number) => string,
      emptyMessage: string
    ): void => {
      const nav = ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key);
      if (!nav && e.key !== "Enter") return;
      e.preventDefault();
      if (items.length === 0) {
        // Silence here is indistinguishable from a dropped keystroke.
        announcer.announce(emptyMessage, "navigation");
        return;
      }
      if (e.key === "Enter") {
        const i = Math.min(Math.max(idxRef.current, 0), items.length - 1);
        announcer.announce(describeDetail(items[i], i), "navigation");
        return;
      }
      const cur = Math.min(Math.max(idxRef.current, 0), items.length - 1);
      const next =
        e.key === "ArrowDown" ? Math.min(cur + 1, items.length - 1)
        : e.key === "ArrowUp" ? Math.max(cur - 1, 0)
        : e.key === "Home" ? 0
        : items.length - 1;
      idxRef.current = next;
      setIdx(next);
      // With the list focused, the screen reader reads the new option (and
      // its position) from aria-activedescendant; saying it here too would
      // read it twice. Otherwise, or when the press clamped at an end and
      // nothing changed, the readout is the only voice.
      const listFocused = (e.target as HTMLElement | null)?.getAttribute?.("role") === "listbox";
      if (listFocused && next !== cur) return;
      announcer.announce(`${describeNav(items[next], next, items.length)} ${next + 1} of ${items.length}.`, "navigation");
    };

    const handleStormKeys = (e: KeyboardEvent) => {
      walkList(
        e, storms, stormIdxRef, setStormIdx,
        describeStormNav, describeStormDetail,
        NO_RAIN_TEXT
      );
    };

    const handleAlertKeys = (e: KeyboardEvent) => {
      walkList(
        e, alerts, alertIdxRef, setAlertIdx,
        (a) => describeAlertNav(a, place.timeZone), (a) => describeAlertDetail(a, place.timeZone, alertMotionText(a, motionPlace(place), new Date()), watchProbs?.(a.watchNumber)),
        "No active weather alerts for this area."
      );
    };

    const handleGridKeys = (e: KeyboardEvent) => {
      // Read the cursor from the ref, never from render state — see the
      // gridCursorRef comment. `cursor` here is always where the previous
      // keystroke actually left us, even if React hasn't re-rendered yet.
      const cursor = gridCursorRef.current;
      const reader = readerRef.current;
      const here = homeRef.current;
      // A replay's reads are of its time and its radar, and each says it's the replay's.
      const rs = replayRef.current.session;
      const layerCtx = (): ReadContext =>
        rs
          ? { sites: [rs.event.site], wording: settings.get().radarWording, now: rs.time, timeZone: rs.event.timeZone, stepMi: gridStepMi }
          : { sites: radarSitesRef.current, wording: settings.get().radarWording, now: new Date(), timeZone: place.timeZone, stepMi: gridStepMi };
      const mark = rs ? "Replay: " : "";
      const marked = (later: Promise<string | null> | null) => (later && rs ? later.then((t) => (t ? mark + t : t)) : later);
      // A scan fetched for this press is said when it lands, unless a key
      // was pressed or Map Navigation left the grid meanwhile.
      const sayLater = (
        later: Promise<string | null> | null,
        gen: number,
        say: (text: string) => void = (text) => announcer.announce(text, "navigation")
      ) => {
        const current = () => gridGenRef.current === gen && activeRef.current && modeRef.current === "grid";
        later?.then(
          (text) => {
            // The rows and the map take the scan whenever it lands; the
            // reader keeps rows for an older press from overwriting.
            setLayerRows(reader.rows);
            if (!current()) return;
            if (text) say(text);
          },
          () => {
            // Never a silent wait after "getting the scan".
            if (current()) say("The radar's scan couldn't be loaded.");
          }
        );
      };
      // Convert the mile step to degrees at the cursor's latitude so a
      // "5 mile" press really moves ~5 miles east-west too (a fixed degree
      // step stretches with latitude).
      const latStep = gridStepMi / 69;
      const lonStep = gridStepMi / (69.172 * Math.max(0.2, Math.cos((cursor.lat * Math.PI) / 180)));
      let newCursor: LatLon | null = null;

      if ((e.key === "[" || e.key === "]") && loopRef.current) setLoop(null);
      if (e.key === "[" || e.key === "]") {
        // Cycle the step through the presets. Announced, persisted.
        e.preventDefault();
        const dir = e.key === "]" ? 1 : -1;
        const presets = GRID_STEP_PRESETS_MI;
        const idx = presets.indexOf(nearestPreset(gridStepMi) as (typeof presets)[number]);
        const next = presets[Math.min(presets.length - 1, Math.max(0, idx + dir))];
        if (next !== gridStepMi) {
          setGridStepMi(next);
          settings.update({ mapGridStepMi: next });
        }
        announcer.announce(
          `Grid step: ${next} mile${next === 1 ? "" : "s"} per press.`,
          "navigation"
        );
        return;
      }

      // Ctrl+Shift+Right skips the music track; a modified arrow is not a move.
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === " " && !e.shiftKey && !isActivatable(e.target)) {
        // The map loops the scans held; again stops it. Space on a button presses it.
        e.preventDefault();
        const gen = ++gridGenRef.current;
        if (loopRef.current) {
          setLoop(null);
          announcer.announce("Loop stopped.", "navigation");
          return;
        }
        if (reducedMotion) {
          announcer.announce("The loop is off while Reduce motion is on. Comma and period step through the scans.", "navigation");
          return;
        }
        const start = (): string => {
          const frames = reader.loopFrames();
          if (!frames) return "Past scans couldn't be loaded for a loop.";
          if (!activeRef.current || modeRef.current !== "grid") return "";
          setLoop({ frames, at: 0 });
          const { loop: l } = frames[0];
          const tz = layerCtx().timeZone;
          return (
            `${mark}Looping the last ${l!.count} ${layerWord(frames[0].kind)} scans from the ${frames[0].siteName} radar, ` +
            `${formatLocalTime(l!.first, tz)} to ${formatLocalTime(l!.last, tz)}. Space stops.`
          );
        };
        if (reader.layer === "rain") {
          announcer.announce("The loop is of the radar's own layers; L chooses one.", "navigation");
          return;
        }
        if (isMosaicLayer(reader.layer)) {
          announcer.announce("The mosaic layers have no loop; L chooses another.", "navigation");
          return;
        }
        if (reader.loopFrames()) {
          announcer.announce(start(), "navigation");
          return;
        }
        const load = reader.loadLoop();
        if (!load) {
          announcer.announce("No radar reaches here.", "navigation");
          return;
        }
        announcer.announce("Getting the radar's past scans.", "navigation");
        // Started only if nothing was pressed meanwhile.
        sayLater(load.then(() => (gridGenRef.current === gen ? start() || null : null)), gen);
        return;
      }
      // The grid's own keys stop the loop, and say what they do; Escape stops
      // it too. Shift, the screen reader's key and the rest leave it running.
      const shown = loopRef.current;
      if (shown && LOOP_STOP_KEYS.has(e.key)) setLoop(null);
      const timeMove = e.key === "," ? "older" : e.key === "." ? "newer" : e.key === "<" ? "oldest" : e.key === ">" ? "newest" : null;
      if (timeMove) {
        e.preventDefault();
        // From the scan the loop was showing, so a step pauses it there.
        if (shown && (timeMove === "older" || timeMove === "newer")) reader.hold(shown.frames[shown.at].field);
        const gen = ++gridGenRef.current;
        const r = reader.time(timeMove, cursor, layerCtx());
        setLayerRows(reader.rows);
        setPictureTick((n) => n + 1);
        announcer.announce(mark + r.now, "navigation");
        sayLater(marked(r.later), gen);
        return;
      }
      if (e.key === "l" || e.key === "L") {
        // The layer: the mosaic or one of the nearest radar's pictures.
        e.preventDefault();
        const gen = ++gridGenRef.current;
        const r = reader.step(e.shiftKey ? -1 : 1, cursor, layerCtx());
        setLayerRows(reader.rows);
        announcer.announce(r.now, "navigation");
        sayLater(r.later, gen);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        newCursor = { lat: cursor.lat + latStep, lon: cursor.lon };
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        newCursor = { lat: cursor.lat - latStep, lon: cursor.lon };
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        newCursor = { lat: cursor.lat, lon: cursor.lon - lonStep };
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        newCursor = { lat: cursor.lat, lon: cursor.lon + lonStep };
      } else if (e.key === "Home") {
        e.preventDefault();
        newCursor = { ...here.coord };
      } else if (e.key === "Enter") {
        // Re-announce full context at current position.
        e.preventDefault();
        const gen = ++gridGenRef.current;
        const { probe, alertsHere } = probeAtCursor(cursor);
        const layer = reader.full(cursor, layerCtx());
        // The step last: it's out of the grid's description, so this is
        // where it's heard again after a mode switch.
        const when = rs ? `Replay, ${formatLocalTime(rs.time, rs.event.timeZone)}. ` : "";
        const readout = (layerText: string | undefined) =>
          `${when}${buildFullGridAnnouncement(cursor, here, gridCtxRef.current.location, probe, alertsHere, radarSitesRef.current, layerText, !rs)} ` +
          `Each press moves ${gridStepMi} mile${gridStepMi === 1 ? "" : "s"}.`;
        announcer.announce(readout(layer?.now), "ui");
        // The scan landing is the whole readout again, on the same
        // latest-wins channel: inside the debounce it replaces the first,
        // never heard out of order; after it, nothing is lost.
        sayLater(layer?.later ?? null, gen, (text) => announcer.announce(readout(text), "ui"));
        return;
      }

      if (newCursor) {
        // Ref first, synchronously: the next keystroke may arrive before
        // React has committed this render.
        gridCursorRef.current = newCursor;
        setGridCursor(newCursor);
        // Immediate: probe radar + alerts (no API call, no debounce).
        const gen = ++gridGenRef.current;
        const { probe, alertsHere } = probeAtCursor(newCursor);
        const layer = reader.brief(newCursor, layerCtx());
        setLayerRows(reader.rows);
        // Exactly one readout per press. The geocode follow-up adds the
        // town name later, and only if it changed.
        announcer.announce(
          mark + buildBriefGridAnnouncement(newCursor, here, probe, alertsHere, layer),
          "navigation"
        );
        sayLater(marked(layer?.later ?? null), gen);
        scheduleGeocode(newCursor);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // The cursor and both selection indices are read from refs, so they are
    // deliberately absent from this list — re-attaching the listener on
    // every cursor move was churn, and the closure it captured was stale
    // for exactly as long as it took React to commit.
  }, [active, storms, alerts, discussionList, quakeList, quakeTrouble, reportList, reportTrouble, gridStepMi, settings, place, announcer, radar, radarPlaces, watchProbs, probeAtCursor, scheduleGeocode, reducedMotion]);

  // The loop runs only in the grid, while Map Navigation is shown, and not
  // under Reduce motion; leaving any of those stops it.
  useEffect(() => {
    if (loop && (!active || mode !== "grid" || reducedMotion)) setLoop(null);
  }, [loop, active, mode, reducedMotion]);
  const looping = loop !== null;
  const loopAt = loop?.at ?? 0;
  useEffect(() => {
    if (!looping) return;
    const l = loopRef.current!;
    // A pause on the newest, so the loop's end is seen.
    const t = setTimeout(
      () => setLoop((cur) => (cur ? { frames: cur.frames, at: (cur.at + 1) % cur.frames.length } : cur)),
      loopAt === l.frames.length - 1 ? LOOP_LAST_MS : LOOP_FRAME_MS
    );
    return () => clearTimeout(t);
  }, [looping, loopAt]);

  // Announce mode on activation. This is the ONLY entry announcement — App's
  // view keys (N, Ctrl+1) deliberately stay silent so the two don't stack.
  useEffect(() => {
    if (!active) return;
    const alertCount = alerts.length;
    const dCount = discussionList.length;
    // The storms are counted from the radars, and said to be waiting or old
    // when they are, never as if they were now.
    announcer.announce(
      `Map navigation for ${shortName(place)}. ${radarStormsRef.current.countText()} ` +
      `${alertCount} alert${alertCount === 1 ? "" : "s"}` +
      (dCount > 0 ? `, ${dCount} discussion${dCount === 1 ? "" : "s"}. ` : ". ") +
      `Currently in ${MODE_LABELS[mode]} mode. Page Down or Page Up to switch modes. ` +
      `Shift+F1 says the keys here.`,
      "ui"
    );
    setFocusReq((r) => ({ to: "panel", n: r.n + 1 }));
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  // Probe the initial cursor position when entering grid mode. Silent: the
  // Tab handler has just announced "Grid Explorer mode" and the cursor is
  // at home, which the user already knows — speaking the town name on top
  // of the mode change is the kind of pile-up that makes the mode sound
  // like it's repeating itself.
  useEffect(() => {
    if (mode === "grid" && active) {
      probeAtCursor(gridCursorRef.current);
      scheduleGeocode(gridCursorRef.current, { silent: true });
    }
  }, [mode, active]); // eslint-disable-line react-hooks/exhaustive-deps

  // The map's picture is kept current while it's shown: a scan every 4 to 10
  // minutes, asked for each minute (a 304 between them).
  const showsLayer = mapLayer !== null;
  useEffect(() => {
    // A replay's scans change only on its steps.
    if (!active || !showsLayer || replaySession) return;
    const t = setInterval(() => {
      void readerRef.current.refresh()?.then(() => setPictureTick((n) => n + 1));
    }, 60_000);
    return () => clearInterval(t);
  }, [active, showsLayer, replaySession]);

  // A mosaic layer chosen is read for the map's whole area, which the
  // grid's reads cover only while the cursor is in it.
  const chosenLayer = reader.layer;
  useEffect(() => {
    if (!isMosaicLayer(chosenLayer)) return;
    let live = true;
    void readerRef.current.refresh()?.then(() => {
      if (live) setPictureTick((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [chosenLayer, reader, home.coord.lat, home.coord.lon]);

  // A replay's scan on the map follows it, scan by scan, from wherever the
  // grid stepped back to; it ending puts the live rows back.
  const replayAt = replay.step?.index ?? 0;
  useEffect(() => {
    setLoop(null);
    const r = replayReaderRef.current?.reader;
    if (!r) {
      setLayerRows(layerReaderRef.current!.rows);
      return;
    }
    r.toNewest();
    setLayerRows(r.rows);
    void r.refresh()?.then(() => setPictureTick((n) => n + 1));
  }, [replaySession, replayAt]);

  const panelEmpty =
    (mode === "storms" && radarStorms.list.length === 0) ||
    (mode === "rain" && storms.length === 0) ||
    (mode === "alerts" && alerts.length === 0) ||
    (mode === "discussions" && discussionList.length === 0) ||
    (mode === "quakes" && (quakeList ?? []).length === 0) ||
    (mode === "reports" && (reportList ?? []).length === 0) ||
    (mode === "replay" && replay.panelEmpty);

  return (
    <section aria-label={`Map navigation for ${shortName(place)}`}>
      <RadarMapCanvas
        center={home.coord}
        storms={replaySession ? NO_STORMS : storms}
        rainviewer={rainviewer}
        alerts={replaySession ? NO_ALERTS : alerts}
        highlightCoord={highlightCoord}
        timeZone={home.timeZone}
        replay={mapReplay}
        animate={!reducedMotion}
        describe
        className="ws-radar-map-nav"
        layer={loop ? loop.frames[loop.at] : mapLayer}
        missing={loop ? null : mapMissing}
        velocityColors={velocityColors}
      />

      <div className="ws-map-nav-panel">
        <div className="ws-map-nav-tabs" role="tablist" aria-label="Map navigation modes">
          {NAV_MODES.map((m) => (
            <button
              type="button"
              key={m}
              id={`mapnav-tab-${m}`}
              role="tab"
              aria-selected={m === mode}
              aria-controls="mapnav-panel"
              tabIndex={m === mode ? 0 : -1}
              className={`ws-map-nav-tab ${m === mode ? "ws-map-nav-tab-active" : ""}`}
              onClick={() => { if (m !== mode) switchMode(m, "tab"); }}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>

        <div
          ref={panelRef}
          id="mapnav-panel"
          role="tabpanel"
          aria-labelledby={`mapnav-tab-${mode}`}
          // Focusable itself only when it holds nothing that is. Then its
          // words are its description, or NVDA says "property page" and
          // nothing else.
          aria-describedby={panelEmpty ? MAPNAV_EMPTY_ID : undefined}
          tabIndex={panelEmpty ? 0 : -1}
          className="ws-map-nav-tabpanel"
        >
          {mode === "storms" && (
            <RadarStormsPanel storms={radarStorms} emptyId={MAPNAV_EMPTY_ID} />
          )}
          {mode === "rain" && (
            <StormNavPanel storms={storms} focusIdx={stormIdx} />
          )}
          {mode === "alerts" && (
            <AlertNavPanel alerts={alerts} focusIdx={alertIdx} timeZone={place.timeZone} />
          )}
          {mode === "discussions" && (
            <DiscussionNavPanel items={discussionList} focusIdx={discussionIdx} />
          )}
          {mode === "quakes" && (
            <QuakeNavPanel items={quakeList} focusIdx={quakeIdx} radiusMi={quakeRadiusMi(settings)} trouble={quakeTrouble} />
          )}
          {mode === "reports" && (
            <StormReportsPanel items={reportList} focusIdx={reportIdx} trouble={reportTrouble} emptyId={MAPNAV_EMPTY_ID} />
          )}
          {mode === "replay" && (
            <ReplayPanel replay={replay} emptyId={MAPNAV_EMPTY_ID} />
          )}
          {mode === "grid" && (
            <GridNavPanel
              cursor={gridCursor}
              place={home}
              ctx={gridCtx}
              stepMi={gridStepMi}
              layerRows={layerRows}
              replay={replaySession ? `${replaySession.event.short}, paused at ${formatLocalTime(replaySession.time, replaySession.event.timeZone)}` : null}
            />
          )}
        </div>
        {/* The Grid Explorer's panel names its layer itself. */}
        {mode !== "grid" && mapLayer && (
          <p className="ws-map-nav-layer-note">
            {replaySession
              ? `The map is showing the ${replaySession.event.short} replay's ${layerWord(mapLayer.kind)} from ${mapLayerFrom(mapLayer)}, ` +
                `${formatLocalTime(mapLayerTime(mapLayer), replaySession.event.timeZone)}.`
              : `The map is showing ${layerWord(mapLayer.kind)} from ${mapLayerFrom(mapLayer)}.`}{" "}
            L in the Grid Explorer changes it.
          </p>
        )}
      </div>
    </section>
  );
}

// ─── Sub-panels ───

/** What a replay's grid and map have of now: nothing. */
const NO_PROBE: RadarProbeResult = { cell: null, distanceMi: null, nearestStorm: null, stormDistanceMi: null };
const NO_STORMS: TrackedStorm[] = [];
const NO_ALERTS: WeatherAlert[] = [];

/** The empty panel's words, which describe the panel. */
const MAPNAV_EMPTY_ID = "mapnav-empty";

const NO_RAIN_TEXT = "No rain or snow within radar range.";

function StormNavPanel({ storms, focusIdx }: { storms: TrackedStorm[]; focusIdx: number }) {
  if (storms.length === 0) {
    return (
      <p id={MAPNAV_EMPTY_ID} className="ws-map-nav-empty">
        {NO_RAIN_TEXT}
      </p>
    );
  }
  // DECISION, do not undo: this container gets NO keydown handler of its own.
  // Arrow handling stays in the window-level listener; a per-container
  // handler would double-fire against it. Focus and aria-activedescendant
  // are what let a screen reader read the selection and re-read it.
  const active = storms[Math.min(Math.max(focusIdx, 0), storms.length - 1)];
  return (
    <>
    {/* The count stays out of the list's description: NVDA reads a
        description again each time it changes, and the storms are tracked
        live, so a count there would be said over an arrow press as a storm
        came or went. NVDA's own "2 of 5" on each storm says it instead. */}
    <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {storms.length} area{storms.length === 1 ? "" : "s"} of rain or snow.{" "}
      <span id="mapnav-rain-hint">Up and down arrows walk the areas; Enter for details.</span>
    </p>
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Rain and snow"
      aria-describedby="mapnav-rain-hint"
      tabIndex={0}
      aria-activedescendant={optionId("storm", active.id)}
    >
      {storms.map((s, i) => (
        <div
          key={s.id}
          id={optionId("storm", s.id)}
          className="ws-map-nav-item"
          role="option"
          aria-selected={i === focusIdx}
          data-focused={i === focusIdx}
          // The visible text is telegraphic ("Heavy Rain — 12 mi NE"), which
          // is all a sighted user needs next to the map but leaves a screen
          // reader reading the list itself with nothing but the position
          // ("1 of 4"). The label carries the same sentence the arrow-key
          // readout speaks; the screen reader adds the position.
          aria-label={describeStormNav(s)}
        >
          {/* The visible text, here and in the other lists, is shorthand
              for the eye: the map key's letters, "mi NE", "ETA". The label
              says it all in words. Some screen readers read an option's
              inner text as well, which came out as a bare "VL", so it's
              hidden from them. */}
          <span className="ws-map-nav-item-primary" aria-hidden="true">
            <span className="ws-map-nav-dot" style={{ background: bandColor(s.band) }} />
            <span className="ws-map-nav-code">{bandCode(s.band)}</span>
            {intensityLabel(s)} — {Math.round(s.distanceFromHomeMi)} mi {bearingShort(s.bearingFromHomeDeg)}
          </span>
          <span className="ws-map-nav-item-secondary" aria-hidden="true">
            {s.movementMph != null && s.movementMph > 0 && s.movementDeg != null
              ? `Moving ${bearingShort(s.movementDeg)} at ${s.movementMph} mph`
              : s.movementMph === 0
              ? "Stationary"
              : ""}
            {s.etaMinutes != null ? ` · ETA ${s.etaMinutes} min` : ""}
          </span>
        </div>
      ))}
    </div>
    </>
  );
}

/** An id safe to point aria-activedescendant at: NWS alert ids are URLs. */
function optionId(kind: "storm" | "alert" | "discussion" | "quake", id: string): string {
  return `${kind}-opt-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

function AlertNavPanel({ alerts, focusIdx, timeZone }: { alerts: WeatherAlert[]; focusIdx: number; timeZone?: string }) {
  if (alerts.length === 0) {
    return (
      <p id={MAPNAV_EMPTY_ID} className="ws-map-nav-empty">
        No active weather alerts for this area.
      </p>
    );
  }
  // No keydown handler of its own either; see StormNavPanel.
  const active = alerts[Math.min(Math.max(focusIdx, 0), alerts.length - 1)];
  return (
    <>
    {/* The count can be in the description here: alerts are fetched once a
        visit, so it doesn't change under focus. See StormNavPanel. */}
    <p id="mapnav-alerts-hint" style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {alerts.length} active alert{alerts.length === 1 ? "" : "s"}. Up and down arrows walk the
      alerts; Enter for the full text.
    </p>
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Alerts"
      aria-describedby="mapnav-alerts-hint"
      tabIndex={0}
      aria-activedescendant={optionId("alert", active.id)}
    >
      {alerts.map((a, i) => (
        <div
          key={a.id}
          id={optionId("alert", a.id)}
          className="ws-map-nav-item"
          role="option"
          aria-selected={i === focusIdx}
          data-focused={i === focusIdx}
          aria-label={describeAlertNav(a, timeZone)}
        >
          <span className="ws-map-nav-item-primary" aria-hidden="true">
            {/* The level by shape and word, never colour alone. */}
            <span
              className={`ws-map-nav-level ws-level-${alertLevel(a)}`}
              style={{ color: levelColor(alertLevel(a)) }}
              aria-hidden="true"
            />
            <span className="ws-map-nav-code">{LEVEL_WORD[alertLevel(a)]}</span>
            {a.event}
          </span>
          <span className="ws-map-nav-item-secondary" aria-hidden="true">
            {a.affectedAreaDescription}
            {" · "}
            {untilText(a, timeZone)}
          </span>
        </div>
      ))}
    </div>
    </>
  );
}

const NO_DISCUSSION_TEXT =
  "No mesoscale discussions cover your places. Home's are told unless turned off in Settings; a favorite's once D in Favorites turns them on.";

function DiscussionNavPanel({ items, focusIdx }: { items: DiscussionNotice[]; focusIdx: number }) {
  if (items.length === 0) {
    return <p id={MAPNAV_EMPTY_ID} className="ws-map-nav-empty">{NO_DISCUSSION_TEXT}</p>;
  }
  // No keydown handler of its own either; see StormNavPanel.
  const active = items[Math.min(Math.max(focusIdx, 0), items.length - 1)];
  const id = (n: DiscussionNotice) => optionId("discussion", `${n.discussion.center}-${n.discussion.number}`);
  return (
    <>
    {/* The count can be in the description here: the list is taken on each
        switch to the mode, so it doesn't change under focus. See StormNavPanel. */}
    <p id="mapnav-discussions-hint" style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {items.length} discussion{items.length === 1 ? "" : "s"} in effect, newest first. Up and down
      arrows walk the discussions; Enter to hear one in full.
    </p>
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Discussions"
      aria-describedby="mapnav-discussions-hint"
      tabIndex={0}
      aria-activedescendant={id(active)}
    >
      {items.map((n, i) => (
        <div
          key={id(n)}
          id={id(n)}
          className="ws-map-nav-item"
          role="option"
          aria-selected={i === focusIdx}
          data-focused={i === focusIdx}
          aria-label={discussionBrief(n)}
        >
          <span className="ws-map-nav-item-primary" aria-hidden="true">
            <span className="ws-map-nav-code">{discussionName(n.discussion)}</span>
            {n.discussion.concerning}
          </span>
          <span className="ws-map-nav-item-secondary" aria-hidden="true">
            {`For ${placesText(n.places)}`}
            {n.discussion.watchChance !== null ? ` · ${n.discussion.watchChance}% chance of a watch` : ""}
          </span>
        </div>
      ))}
    </div>
    </>
  );
}

const QUAKES_LOADING_TEXT = "Loading earthquakes from the US Geological Survey.";

/** How far out the list reaches: the notice distance, and never under
 *  LIST_MIN_RADIUS_MI, so a short notice distance still lists the region. */
function quakeRadiusMi(settings: SettingsStore): number {
  return Math.max(LIST_MIN_RADIUS_MI, settings.get().quakesRadiusMi);
}

function noQuakesText(radiusMi: number): string {
  return `No earthquakes of magnitude ${LIST_MIN_MAG} or more within ${radiusMi} miles of your places in the past ${LIST_DAYS} days. ` +
    "Home is always listed; a favorite once E in Favorites turns its earthquakes on.";
}

/** "Couldn't reach the US Geological Survey for home and Moore, OK, so their
 *  earthquakes aren't listed." */
function missedText(missed: readonly Place[]): string {
  const names = missed.map((p) => (p.isHome ? "home" : fullName(p)));
  const list = names.length <= 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Couldn't reach the US Geological Survey for ${list}, so ${missed.length === 1 ? "its" : "their"} earthquakes aren't listed.`;
}

/** The empty panel: none found, or, when the USGS couldn't be reached,
 *  that, and never "no earthquakes". */
function quakeEmptyText(radiusMi: number, trouble: string | null): string {
  return trouble ? `${trouble} Switch to another mode and back to try again.` : noQuakesText(radiusMi);
}

function quakeCountText(n: number): string {
  return `${n} earthquake${n === 1 ? "" : "s"} in the past ${LIST_DAYS} days, magnitude ${LIST_MIN_MAG} and up, newest first.`;
}

function QuakeNavPanel({ items, focusIdx, radiusMi, trouble }: { items: QuakeAt[] | null; focusIdx: number; radiusMi: number; trouble: string | null }) {
  if (items === null) return <p id={MAPNAV_EMPTY_ID} className="ws-map-nav-empty">{QUAKES_LOADING_TEXT}</p>;
  if (items.length === 0) return <p id={MAPNAV_EMPTY_ID} className="ws-map-nav-empty">{quakeEmptyText(radiusMi, trouble)}</p>;
  // No keydown handler of its own either; see StormNavPanel.
  const active = items[Math.min(Math.max(focusIdx, 0), items.length - 1)];
  const now = Date.now();
  return (
    <>
    {/* The count stays out of the description, as the storms' does: the
        list is fetched again on each switch to it while the last one stays
        up, so a count there could change under focus and be said over again.
        The first list's count is announced as it arrives. */}
    <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {quakeCountText(items.length)}{trouble ? ` ${trouble}` : ""}{" "}
      <span id="mapnav-quakes-hint">Up and down arrows walk the earthquakes; Enter for details.</span>
    </p>
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Earthquakes"
      aria-describedby="mapnav-quakes-hint"
      tabIndex={0}
      aria-activedescendant={optionId("quake", active.quake.id)}
    >
      {items.map((a, i) => (
        <div
          key={a.quake.id}
          id={optionId("quake", a.quake.id)}
          className="ws-map-nav-item"
          role="option"
          aria-selected={i === focusIdx}
          data-focused={i === focusIdx}
          aria-label={quakeBrief(a, now)}
        >
          <span className="ws-map-nav-item-primary" aria-hidden="true">
            <span className="ws-map-nav-code">{kindAndMag(a.quake)}</span>
            {a.quake.near}
          </span>
          <span className="ws-map-nav-item-secondary" aria-hidden="true">
            {`${fromText(a)} · ${whenText(a.quake.time, now, a.place.timeZone)}`}
          </span>
        </div>
      ))}
    </div>
    </>
  );
}

function GridNavPanel({
  cursor,
  place,
  ctx,
  stepMi,
  layerRows,
  replay
}: {
  cursor: LatLon;
  place: Place;
  ctx: GridContext;
  stepMi: number;
  layerRows: LayerRows;
  /** "Mayfield, paused at 9:29 PM": the replay read, whose rain and alerts aren't held. */
  replay: string | null;
}) {
  const { location, locationLoading, probe, alertsAtCursor } = ctx;

  return (
    <div className="ws-map-nav-grid">
      {/* DECISION, do not undo: the group's description is this static
          hint and nothing else. NVDA reads a focused element's description
          again whenever it changes, so with the readout and the step in it,
          every arrow press said the hint and the whole readout, twice as
          the place name loaded. A move is said by the announcer; Enter says
          everything; the step is said when it changes and shown below. */}
      <p style={{ color: "var(--ws-text-dim)", margin: "0 0 12px" }}>
        <span id="mapnav-grid-hint">
          Arrow keys move the cursor; left and right bracket change how far.{" "}
          {replay ? `Home returns to ${shortName(place)}.` : "Home returns to your location."} L or Shift+L changes the radar
          layer. Enter says everything here.
        </span>{" "}
        Each press moves {stepMi} mile{stepMi === 1 ? "" : "s"}.
      </p>

      {/* Focusable so focus has somewhere to be in this mode, and so a
          screen reader can read the readout as label-value pairs in browse
          mode. Arrow keys stay with the window listener. */}
      <div role="group" aria-label="Grid explorer" aria-describedby="mapnav-grid-hint" tabIndex={0} className="ws-map-nav-grid-group">
      <dl id="mapnav-grid-readout" className="ws-map-nav-grid-rows">
        {replay && (
          <div className="ws-map-nav-grid-row">
            <dt className="ws-map-nav-grid-label">Replay</dt>
            <dd className="ws-map-nav-grid-value">{replay}</dd>
          </div>
        )}
        {/* Location */}
        <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">Location</dt>
          <dd className="ws-map-nav-grid-value">
            {locationLoading
              ? "Locating…"
              : location
              ? `Near ${location.city}, ${location.state}`
              : <SaidValue value={{ text: "—", speech: "unknown" }} />}
          </dd>
        </div>

        {/* County */}
        {location?.county && (
          <div className="ws-map-nav-grid-row">
            <dt className="ws-map-nav-grid-label">County</dt>
            <dd className="ws-map-nav-grid-value ws-map-nav-grid-value-sm">
              {location.county}
            </dd>
          </div>
        )}

        {/* From home */}
        <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">From {shortName(place)}</dt>
          <dd className="ws-map-nav-grid-value">
            {describeRelativePosition(cursor, place.coord)}
          </dd>
        </div>

        {/* The layer, and what it reads here when it's one radar's picture */}
        <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">Layer</dt>
          <dd className="ws-map-nav-grid-value ws-map-nav-grid-value-sm">{layerRows.layer}</dd>
        </div>
        {layerRows.value && (
          <div className="ws-map-nav-grid-row">
            <dt className="ws-map-nav-grid-label">On the layer</dt>
            <dd className="ws-map-nav-grid-value">{layerRows.value}</dd>
          </div>
        )}

        {/* Precipitation: the mosaic's, which a replay hasn't */}
        {!replay && <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">Precipitation</dt>
          <dd className="ws-map-nav-grid-value" style={{ color: probe.cell ? precipColor(probe.cell.band) : "var(--ws-text-dim)" }}>
            {probe.cell ? (
              <>
                {intensityLabel(probe.cell)}
                {hasMeaningfulRate(probe.cell.precipType) && <>, <SaidValue value={said.mmPerHour(probe.cell.mmPerHour)} /></>}
              </>
            ) : "Clear"}
          </dd>
        </div>}

        {/* Nearest storm */}
        {probe.nearestStorm && (
          <div className="ws-map-nav-grid-row">
            <dt className="ws-map-nav-grid-label">Nearest Storm</dt>
            <dd className="ws-map-nav-grid-value ws-map-nav-grid-value-sm">
              {intensityLabel(probe.nearestStorm)}, <SaidValue value={said.miles(probe.stormDistanceMi)} /> away
              {probe.nearestStorm.movementMph != null && probe.nearestStorm.movementMph > 0 && probe.nearestStorm.movementDeg != null
                ? <>, moving <SaidValue value={said.motion(probe.nearestStorm.movementMph, probe.nearestStorm.movementDeg)} /></>
                : ""}
            </dd>
          </div>
        )}

        {/* Alerts at cursor: now's, so not a replay's */}
        {!replay && <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">Alerts Here</dt>
          <dd
            className="ws-map-nav-grid-value"
            style={{ color: alertsAtCursor.length > 0 ? "var(--ws-alert)" : "var(--ws-text-dim)" }}
          >
            {alertsAtCursor.length === 0
              ? "None"
              : alertsAtCursor.map((a) => a.event).join(", ")}
          </dd>
        </div>}

        {/* Coordinates */}
        <div className="ws-map-nav-grid-row">
          <dt className="ws-map-nav-grid-label">Coordinates</dt>
          <dd className="ws-map-nav-grid-value ws-map-nav-grid-value-sm">
            {Math.abs(cursor.lat).toFixed(2)}°{cursor.lat >= 0 ? "N" : "S"},{" "}
            {Math.abs(cursor.lon).toFixed(2)}°{cursor.lon >= 0 ? "E" : "W"}
          </dd>
        </div>
      </dl>
      </div>
    </div>
  );
}

// ─── Grid announcements ───

/**
 * The one readout every arrow keypress produces. Immediate — no API call,
 * no debounce. Distance and direction from home, what's falling there, and
 * any alert covering the spot. The town name arrives separately once the
 * reverse geocode settles, and only when it changed.
 */
function buildBriefGridAnnouncement(
  cursor: LatLon,
  place: Place,
  probe: RadarProbeResult,
  alertsHere: WeatherAlert[],
  layer: { lead: string; value: string } | null = null
): string {
  const parts: string[] = [];
  // A change of radar first, so the value is heard knowing where it's from.
  if (layer?.lead) parts.push(layer.lead);
  parts.push(positionPhrase(cursor, place) + ".");

  if (layer) {
    parts.push(layer.value);
  } else if (probe.cell) {
    parts.push(`${intensityLabel(probe.cell)}.`);
  } else {
    parts.push("Clear.");
  }

  if (alertsHere.length > 0) {
    parts.push(alertsHere.map((a) => a.event).join(", ") + ".");
  }

  return parts.join(" ");
}

/**
 * Everything known about the cursor's position. Spoken only on demand
 * (Enter) — it is far too long to fire on every arrow press, which is what
 * it used to do on a 400ms delay, on top of the brief readout.
 */
function buildFullGridAnnouncement(
  cursor: LatLon,
  place: Place,
  location: LocationInfo | null,
  probe: RadarProbeResult,
  alertsHere: WeatherAlert[],
  radarSites: readonly RadarSite[] = [],
  /** A radar layer's readout, in place of the mosaic's rain and coverage. */
  layerText: string | null = null,
  /** False for a replay: the alerts are now's, so not said. */
  live = true
): string {
  const parts: string[] = [];

  // Location.
  const spokenLocation = describeLocation(location);
  if (spokenLocation) parts.push(spokenLocation);

  // Distance from home.
  parts.push(positionPhrase(cursor, place) + ".");

  // Precipitation, or the chosen radar layer.
  if (layerText) {
    parts.push(layerText);
  } else if (probe.cell) {
    parts.push(
      hasMeaningfulRate(probe.cell.precipType)
        ? `${intensityLabel(probe.cell)} at ${probe.cell.mmPerHour.toFixed(1)} millimeters per hour.`
        : `${intensityLabel(probe.cell)}.`
    );
  } else {
    // What the radar shows, not what is falling: far from a radar the beam
    // passes over low rain and snow, and the next line says how high.
    parts.push("Nothing on radar at this location.");
  }
  const coverage = layerText ? null : radarCoverage(radarSites, cursor, probe.cell != null);
  if (coverage) parts.push(coverage);

  // Nearest storm.
  if (probe.nearestStorm && probe.stormDistanceMi != null) {
    const s = probe.nearestStorm;
    let stormDesc = `Nearest storm: ${intensityLabel(s)}, ${probe.stormDistanceMi} miles away`;
    if (s.movementMph != null && s.movementMph > 0 && s.movementDeg != null) {
      stormDesc += `, moving ${bearingLong(s.movementDeg)} at ${s.movementMph} miles per hour`;
    } else if (s.movementMph === 0) {
      stormDesc += ", stationary";
    }
    parts.push(stormDesc + ".");
  }

  // Alerts: now's, so not said over a replay.
  if (live && alertsHere.length > 0) {
    const alertText = alertsHere
      .map((a) => `${a.event}: ${a.headline}`)
      .join(". ");
    parts.push(`Active alerts: ${alertText}.`);
  } else if (live) {
    parts.push("No active alerts at this location.");
  }

  return parts.join(" ");
}

// ─── Storm/Alert description helpers ───

/**
 * What a storm sounds like when you land on it.
 *
 * The position goes at the END, after the content. Leading with "Storm 2 of
 * 4" means a user walking the list hears the ordinal — the one part they
 * already know — before anything that distinguishes one storm from another,
 * and has to sit through it on every press.
 */
function describeStormNav(storm: TrackedStorm): string {
  const intensity = intensityLabel(storm);
  const distance = `${Math.round(storm.distanceFromHomeMi)} miles`;
  const direction = bearingLong(storm.bearingFromHomeDeg);
  let movement = "";
  if (storm.movementMph != null && storm.movementMph > 0 && storm.movementDeg != null) {
    movement = `, moving ${bearingLong(storm.movementDeg)} at ${storm.movementMph} miles per hour`;
  } else if (storm.movementMph === 0) {
    movement = ", stationary";
  }
  const eta = storm.etaMinutes != null ? `, ${storm.etaMinutes} minutes away` : "";
  return `${intensity}, ${distance} to the ${direction}${movement}${eta}.`;
}

function describeStormDetail(storm: TrackedStorm, i: number): string {
  const parts: string[] = [`Storm ${i + 1} details.`];
  parts.push(`${intensityLabel(storm)} at ${Math.round(storm.distanceFromHomeMi)} miles to the ${bearingLong(storm.bearingFromHomeDeg)}.`);
  if (storm.peakMmPerHour > 0 && hasMeaningfulRate(storm.precipType)) {
    parts.push(`Peak rate ${storm.peakMmPerHour.toFixed(1)} millimeters per hour.`);
  }
  if (storm.radiusMi > 0) {
    parts.push(`Radius approximately ${storm.radiusMi.toFixed(1)} miles.`);
  }
  if (storm.movementMph != null && storm.movementMph > 0 && storm.movementDeg != null) {
    parts.push(`Moving ${bearingLong(storm.movementDeg)} at ${storm.movementMph} miles per hour.`);
  } else if (storm.movementMph === 0) {
    parts.push("Stationary.");
  }
  if (storm.etaMinutes != null) {
    parts.push(`Estimated ${storm.etaMinutes} minutes to reach your location.`);
  }
  return parts.join(" ");
}

function describeAlertNav(alert: WeatherAlert, timeZone?: string): string {
  return `${LEVEL_WORD[alertLevel(alert)]}: ${alert.event}, ${untilPhrase(alert, timeZone)}. ${alert.headline.replace(/\.$/, "")}. Areas: ${alert.affectedAreaDescription}.`;
}

function describeAlertDetail(alert: WeatherAlert, timeZone?: string, motion?: string | null, probs?: WatchProbs | null): string {
  const parts: string[] = [];
  // A watch's number, which its chances were told by; the headline lacks it.
  parts.push(`${alert.event}${alert.watchNumber != null ? ` ${alert.watchNumber}` : ""}.`);
  // NWS headlines have no full stop, so the next sentence would run on.
  const head = withMotion(alert.headline, motion).trim();
  parts.push(/[.!?]$/.test(head) ? head : `${head}.`);
  // After the headline: whether storms could turn severe, then how likely.
  if (probs) parts.push(watchProbsDetail(probs));
  parts.push(`Severity: ${alert.severity}. Urgency: ${alert.urgency}. Certainty: ${alert.certainty}.`);
  parts.push(`Areas affected: ${alert.affectedAreaDescription}.`);
  parts.push(`Effective: ${formatLocalDateTime(alert.effective, timeZone)}.`);
  parts.push(`In effect ${untilPhrase(alert, timeZone)}.`);
  if (alert.instruction) {
    parts.push(`Instructions: ${alert.instruction}`);
  } else {
    parts.push(alert.description.slice(0, 300));
  }
  return parts.join(" ");
}

/**
 * Where the cursor is, relative to home.
 *
 * The "at home" answer used to cover everything inside two miles, which on
 * the 1-mile grid step meant the first press off home — and, going back and
 * forth, several presses in a row — all reported "at home". The cursor was
 * moving and the readout insisted it wasn't. Now only a cursor genuinely on
 * top of home says so; anything else gets a distance, rounded to a tenth of
 * a mile when it's under ten miles so small steps are visibly different.
 */
function describeRelativePosition(a: LatLon, b: LatLon): string {
  const dlat = a.lat - b.lat;
  const dlon = a.lon - b.lon;
  const nsMiles = Math.abs(dlat) * 69;
  const ewMiles = Math.abs(dlon) * 69 * Math.cos((b.lat * Math.PI) / 180);
  const totalMiles = Math.sqrt(nsMiles ** 2 + ewMiles ** 2);
  if (totalMiles < 0.3) return "At home";
  const ns = dlat > 0 ? "north" : "south";
  const ew = dlon > 0 ? "east" : "west";
  // Only name an axis the cursor has actually travelled along, so a purely
  // northward walk says "north", not "north-east" from float dust.
  const dir = [nsMiles >= 0.2 ? ns : "", ewMiles >= 0.2 ? ew : ""].filter(Boolean).join("-") || "nearby";
  const distance =
    totalMiles < 10
      ? `${totalMiles.toFixed(1)} mile${totalMiles.toFixed(1) === "1.0" ? "" : "s"}`
      : `${Math.round(totalMiles)} miles`;
  return `${distance} ${dir}`;
}

/**
 * The position phrase, with home named. Kept separate from
 * describeRelativePosition because "At home" needs to read as a state, not
 * as a distance with a preposition bolted on — the old wording produced
 * "At home of Springfield."
 */
function positionPhrase(cursor: LatLon, place: Place): string {
  const rel = describeRelativePosition(cursor, place.coord);
  return rel === "At home" ? `At ${shortName(place)}` : `${rel} of ${shortName(place)}`;
}

/** The one fact a reverse geocode adds that the keypress couldn't know. */
function describeLocation(loc: LocationInfo | null): string | null {
  if (!loc) return null;
  const county = loc.county ? `, ${loc.county} County` : "";
  return `Near ${loc.city}${county}, ${loc.state}.`;
}

function polygonCentroid(poly: number[][]): LatLon {
  let latSum = 0;
  let lonSum = 0;
  for (const pt of poly) {
    lonSum += pt[0];
    latSum += pt[1];
  }
  return { lat: latSum / poly.length, lon: lonSum / poly.length };
}

// ─── Formatting ───

function intensityLabel(p: { band: PrecipBand; precipType: StormPrecipType }): string {
  return precipLabel(p.band, p.precipType);
}

function bearingShort(deg: number): string {
  return said.compass(deg).text;
}

function bearingLong(deg: number): string {
  return said.compass(deg).speech;
}

function precipColor(band: string): string {
  return band === "none" ? "var(--ws-text-dim)" : bandColor(band);
}

function levelColor(level: AlertLevel): string {
  switch (level) {
    case "emergency": return "#ff3df0";
    case "actNow":    return "#ff3b30";
    case "prepare":   return "#ff8c00";
    case "watch":     return "#ffcc00";
    default:          return "#7fd4ff";
  }
}
