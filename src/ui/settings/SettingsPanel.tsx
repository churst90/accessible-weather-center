import { useEffect, useRef, useState } from "react";
import { GRID_STEP_PRESETS_MI, QUAKE_MAGNITUDE_PRESETS, QUAKE_RADIUS_PRESETS_MI, SCENE_LENGTH_PRESETS, type SettingsStore, type Settings } from "../../core/settings/SettingsStore";
// Narrator questions now go to the device profile rather than the theme —
// the theme is a rendering of the machine, and the machine is what had (or
// did not have) a voice.
import { THEMES, type ThemeId } from "../../core/settings/themes";
import { getDevice, absentNote, canNarrate, isAuthenticVoice, type ProductId } from "../../devices";
import { NARRATORS } from "../../audio/manifests/narratorSchema";
import { BUNDLED_STATIONS, fetchActiveNwrStations, type NwrStation } from "../../audio/nwrStations";
import { StationCombobox } from "./StationCombobox";
import { ModalDialog } from "../semantic/ModalDialog";
import { CUE_GUIDE, type CueLevel } from "../../audio/alertCues";
import { canNotify, notificationProblem, sendDesktopNotification } from "../../core/alerts/desktopNotify";
import { MediaLibrarySection, themePackMissing, useMediaLibrary } from "./MediaLibrarySection";
import { UpdatesSection } from "./UpdatesSection";
import { STORM_NEAR_MI } from "../../core/radar/stormNotices";
import { FUNNEL_MI, REPORT_MI } from "../../radar/reports/stormReports";
import { SettingsTabs, focusTab, panelId, tabId, type SettingsTab } from "./SettingsTabs";
import type { UpdateService } from "../../core/update/UpdateService";

interface Props {
  store: SettingsStore;
  open: boolean;
  onClose: () => void;
  /** Escape closes the panel; this silences speech first. */
  onEscape?: () => void;
  flavors: ReadonlyArray<{ id: string; title: string }>;
  /** Play one alert sound as an alert would, honouring the settings. */
  playAlertSound: (level: CueLevel) => Promise<void>;
  /** Say something politely, Settings open or not: how a media library
   *  download is going. */
  announce?: (text: string) => void;
  /** Updates, in the desktop app. */
  updates?: UpdateService;
  /** Close Settings and open What's new. */
  onWhatsNew?: () => void;
}

/**
 * Modal settings panel. Reachable via the , (comma) shortcut.
 *
 * Focus management, Tab trap, Escape handling, portal, and inert-on-root
 * all live in ModalDialog. This component is just the content.
 */
/** A control's description, under it. */
const GROUP = { border: "none", padding: 0, margin: "8px 0 0" } as const;
const GROUP_LEGEND = { padding: 0, marginBottom: 4, fontWeight: "bold" } as const;

const HINT = { margin: "2px 0 10px", fontSize: "0.75rem", color: "var(--ws-text-dim)" } as const;

/** The detections' switch, also quoted by the groups that depend on it. */
const DETECTIONS_LABEL = "Announce what the radars detect in storms";
const LIGHTNING_LABEL = "Announce lightning near your places";
const PROBSEVERE_LABEL = "Announce NOAA's storm chances (ProbSevere)";

/** The radar's own detections in plain words, radar terms, or both. */
const RADAR_WORDINGS: ReadonlyArray<[Settings["radarWording"], string]> = [
  ["plain", "Plain words"],
  ["radar", "Radar terms (TVS, mesocyclone, delta-V)"],
  ["both", "Both: plain words, then radar terms in brackets"]
];

/** One radar's velocity on the map. */
const VELOCITY_COLORS: ReadonlyArray<[Settings["radarVelocityColors"], string]> = [
  ["red-green", "Green toward the radar, red away (the usual)"],
  ["blue-orange", "Blue toward the radar, orange away (colour-blind friendly)"]
];

/** How much of the radar's news is told; each includes those above it. */
const RADAR_TIERS: ReadonlyArray<[Settings["radarMaxTier"], string]> = [
  [1, "Tornado signatures only"],
  [2, "Strong rotation and large hail too"],
  [3, "Routine changes too"],
  [4, "Everything, including every new storm"]
];

/** Settings' sections, by what they're for. The last only in the desktop app. */
const TABS: readonly SettingsTab[] = [
  { id: "general", label: "General" },
  { id: "sound", label: "Sound" },
  { id: "tell", label: "What to tell me" },
  { id: "scenes", label: "Scenes" },
  { id: "app", label: "Updates and media" }
];

export function SettingsPanel({ store, open, onClose, onEscape, flavors, playAlertSound, announce, updates, onWhatsNew }: Props) {
  const [settings, setSettings] = useState<Settings>(store.get());
  // Here, not in the section: a download goes on with Settings closed.
  const media = useMediaLibrary(open, settings.theme, announce ?? (() => {}));
  const [stations, setStations] = useState<NwrStation[]>(BUNDLED_STATIONS);
  const [stationFetchError, setStationFetchError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState("");
  const [testing, setTesting] = useState(false);
  const [cueNote, setCueNote] = useState("");
  // Start at login is the system's, not a stored setting: the login item
  // or autostart file is the only record, read fresh each time the panel opens.
  const [login, setLogin] = useState<{ supported: boolean; on: boolean } | null>(null);
  const [loginNote, setLoginNote] = useState("");
  const loginBusy = useRef(false);
  // The section shown, kept from one opening to the next while the app runs.
  const [chosenTab, setTab] = useState("general");
  const hasApp = !!updates || !!media;
  const tabs = hasApp ? TABS : TABS.filter((t) => t.id !== "app");
  const tab = tabs.some((t) => t.id === chosenTab) ? chosenTab : "general";
  // `hidden` is what keeps a panel's controls out of Tab order and the
  // focus trap (ModalDialog), so a panel gets no inline display of its own.
  const panelProps = (id: string) => ({
    role: "tabpanel",
    id: panelId(id),
    "aria-labelledby": tabId(id),
    hidden: tab !== id
  });

  // Control+Tab and Control+Page Down: the next section, from anywhere in
  // Settings, as in a Windows settings window; with Shift, or Page Up, the
  // one before. Focus goes to that section's tab, which says where it is.
  function onSectionKey(e: React.KeyboardEvent) {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const step = e.key === "Tab" ? (e.shiftKey ? -1 : 1) : e.key === "PageDown" ? 1 : e.key === "PageUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === tab);
    const next = tabs[(i + step + tabs.length) % tabs.length].id;
    // The tab first, then the panel: hiding the panel that holds focus
    // first would drop it on the page in between.
    focusTab(next);
    setTab(next);
  }

  useEffect(() => store.subscribe(setSettings), [store]);

  useEffect(() => {
    if (!open) return;
    setLoginNote("");
    let live = true;
    void window.awc?.getStartAtLogin?.().then((l) => { if (live) setLogin(l); }).catch(() => {});
    return () => { live = false; };
  }, [open]);

  // The box takes the new state at once, so the screen reader hears it, and
  // goes back with a note if the system refuses. A second press while the
  // first is on its way is ignored rather than sent twice.
  async function changeStartAtLogin(on: boolean) {
    if (loginBusy.current) return;
    loginBusy.current = true;
    setLoginNote("");
    setLogin((l) => (l ? { ...l, on } : l));
    let reason: string | null = null;
    try {
      const r = await window.awc?.setStartAtLogin?.(on);
      if (r && !r.ok) reason = r.reason;
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
    }
    loginBusy.current = false;
    if (reason !== null) {
      setLogin((l) => (l ? { ...l, on: !on } : l));
      setLoginNote(`Couldn't turn ${on ? "on" : "off"} start at login. ${reason}`);
    }
  }

  // On modal open: pull the live weatherUSA mount list so the call-sign
  // autocomplete reflects actually-streaming stations, not the (shorter)
  // bundled snapshot. The bundled list stays as the initial render and
  // as the fallback if the IPC fetch fails (e.g. when running in the
  // Vite browser preview with no Electron bridge).
  useEffect(() => {
    if (open) setTestResult(notificationProblem() ?? "");
  }, [open]);

  async function sendTest() {
    setTesting(true);
    setTestResult("Sending.");
    const r = await sendDesktopNotification({
      title: "Test notification",
      body: "Weather alerts will appear like this while the window is hidden.",
      urgency: "normal",
      silent: false
    });
    setTesting(false);
    setTestResult(
      !r ? "This build has no desktop notifications."
      : !r.ok ? `Desktop notifications may not be working. Last problem: ${r.reason}.`
      : r.confirmed ? "Sent. The system reports it was shown."
      : "Sent. The system did not say whether it was shown, so check that it appeared."
    );
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      const result = await fetchActiveNwrStations();
      if (cancelled || !result) return;
      if (result.ok) {
        // updateLiveStations mutated the internal array; mirror it to
        // React state so the station list re-renders with the live list.
        // Rebuild from the (now-updated) bundled+live merged order.
        const merged = [...BUNDLED_STATIONS];
        const bundledCs = new Set(BUNDLED_STATIONS.map((s) => s.callSign.toUpperCase()));
        for (const live of result.stations) {
          const cs = live.callSign.toUpperCase();
          if (bundledCs.has(cs)) continue;
          merged.push({ callSign: live.callSign, city: live.name || live.description || live.callSign, state: "" });
        }
        merged.sort((a, b) => (a.state + a.city).localeCompare(b.state + b.city));
        setStations(merged);
        setStationFetchError(null);
      } else {
        setStationFetchError(result.error);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  const machineVoice = getDevice(settings.theme).voice;
  const voices = NARRATORS.filter((n) => n.id !== "silent");
  const authenticVoices = voices.filter((n) => isAuthenticVoice(settings.theme, n.id));
  const otherVoices = voices.filter((n) => !isAuthenticVoice(settings.theme, n.id));

  return (
    <ModalDialog open={open} onClose={onClose} onEscape={onEscape} labelledBy="awc-settings-title">
      <div onKeyDown={onSectionKey}>
      <h2 id="awc-settings-title" style={{ marginTop: 0 }}>Settings</h2>

        <SettingsTabs tabs={tabs} selected={tab} onSelect={setTab} />

        <div {...panelProps("general")}>
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Accessibility</legend>
            <p style={{ marginTop: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Everything is said by your screen reader; the app&apos;s only voices of its own are the recorded narrators.
            </p>
            <label style={{ display: "block", marginTop: 8 }}>
              <input
                type="checkbox"
                checked={settings.singleKeyShortcuts}
                onChange={(e) => store.update({ singleKeyShortcuts: e.target.checked })}
                aria-describedby="awc-single-key-help"
              />{" "}
              Single-key shortcuts (M, N, R, Space, digits, comma, question mark)
            </label>
            <p id="awc-single-key-help" style={{ marginTop: 4, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Turn off if you use speech recognition or press keys by accident. Keys with Ctrl, the arrows,
              Page Up and Page Down, and Escape keep working: Ctrl+comma opens settings, Ctrl+slash opens help,
              Ctrl+Space pauses.
            </p>
            <label style={{ display: "block", marginTop: 8 }}>
              Map grid step:{" "}
              <select
                value={String(settings.mapGridStepMi)}
                onChange={(e) => store.update({ mapGridStepMi: Number(e.target.value) })}
              >
                {GRID_STEP_PRESETS_MI.map((mi) => (
                  <option key={mi} value={String(mi)}>{mi} mile{mi === 1 ? "" : "s"} per arrow press</option>
                ))}
              </select>
            </label>
            <p style={{ marginTop: 4, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              How far the cursor moves per arrow press in Map Navigation's grid explorer (N, then Page Down to
              Grid Explorer). You can also change it live with the left and right bracket keys.
            </p>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Theme</legend>
            <label style={{ display: "block" }}>
              Visual theme:{" "}
              <select
                value={settings.theme}
                onChange={(e) => store.update({ theme: e.target.value as ThemeId })}
                aria-describedby={themePackMissing(media, settings.theme) ? "awc-theme-pack-desc" : undefined}
              >
                {THEMES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
            {themePackMissing(media, settings.theme) && (
              <p id="awc-theme-pack-desc" style={{ ...HINT, marginBottom: 0 }}>
                This theme&apos;s own pictures and sounds aren&apos;t installed. Get them on the Updates and media tab.
              </p>
            )}
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Display</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.highContrast}
                onChange={(e) => store.update({ highContrast: e.target.checked })}
                aria-describedby="awc-contrast-help"
              />{" "}
              High contrast theme
            </label>
            <p id="awc-contrast-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Also on whenever your system asks for more contrast, such as Windows High Contrast.
            </p>
            <label style={{ display: "block", marginTop: 12 }}>
              <input
                type="checkbox"
                checked={settings.reduceMotion}
                onChange={(e) => store.update({ reduceMotion: e.target.checked })}
                aria-describedby="awc-motion-help"
              />{" "}
              Reduce motion
            </label>
            <p id="awc-motion-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Weather and alert icons stand still, the radar shows its latest picture instead of a loop, the crawls stop, and the WeatherStar 4000's conditions bar shows every reading at once instead of rotating.
              Also on whenever your system asks for reduced motion.
            </p>
            <fieldset style={{ ...GROUP, marginTop: 12 }} aria-describedby="awc-velocity-colors-help">
              <legend style={GROUP_LEGEND}>Velocity colours</legend>
              {VELOCITY_COLORS.map(([value, label], i) => (
                <label key={value} style={{ display: "block" }}>
                  <input
                    type="radio"
                    name="awc-velocity-colors"
                    value={value}
                    checked={settings.radarVelocityColors === value}
                    onChange={() => store.update({ radarVelocityColors: value })}
                    aria-describedby={i === 0 ? "awc-velocity-colors-help" : undefined}
                  />{" "}
                  {label}
                </label>
              ))}
              <p id="awc-velocity-colors-help" style={{ ...HINT, marginBottom: 0 }}>
                For the radar&apos;s velocity on Map Navigation&apos;s map, chosen with L in the Grid Explorer. Either
                way, toward the radar is the lighter colour.
              </p>
            </fieldset>
          </fieldset>

          {login?.supported && (
            <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
              <legend>Startup</legend>
              <label style={{ display: "block" }}>
                <input
                  type="checkbox"
                  checked={login.on}
                  aria-describedby="awc-login-desc"
                  onChange={(e) => void changeStartAtLogin(e.target.checked)}
                />{" "}
                Start when I log in
              </label>
              <p id="awc-login-desc" style={HINT}>
                Starts in the background with no window and no music, only alerts. Open it from the tray
                or the taskbar when you want it.
              </p>
              <p role="status" style={{ marginBottom: 0, fontSize: "0.75rem" }}>{loginNote}</p>
            </fieldset>
          )}
        </div>

        <div {...panelProps("sound")}>
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Audio</legend>
            <label style={{ display: "block", marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={settings.musicEnabled}
                onChange={(e) => store.update({ musicEnabled: e.target.checked })}
              />{" "}
              Play background music
            </label>
            <label style={{ display: "block", marginBottom: 8 }}>
              Music volume<span aria-hidden="true">: {Math.round(settings.musicVolume * 100)}%</span>{" "}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.musicVolume * 100)}
                aria-valuetext={`${Math.round(settings.musicVolume * 100)} percent`}
                onChange={(e) => store.update({ musicVolume: Number(e.target.value) / 100 })}
                style={{ verticalAlign: "middle" }}
              />
            </label>
            {/* Voice settings only exist for machines that had a voice. The
                WeatherStar 3000 shipped with a warning tone and no narration at
                all, so offering it a narrator dropdown is the same category of
                error as offering it a radar screen. */}
            {!canNarrate(settings.theme) ? (
              <p style={{ margin: "0 0 12px", color: "var(--ws-text-dim)" }}>
                The {getDevice(settings.theme).label} had no voice track — narration
                settings do not apply. Scene text is still read by your screen reader.
              </p>
            ) : (
              <>
                <label style={{ display: "block", marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={settings.useAjVoice}
                    aria-describedby="awc-voice-clips-desc"
                    onChange={(e) => store.update({ useAjVoice: e.target.checked })}
                  />{" "}
                  Use voice clips for narration
                </label>
                <p id="awc-voice-clips-desc" style={HINT}>
                  Your screen reader says everything either way; clips only add a recorded voice.
                </p>
                <label style={{ display: "block", marginBottom: 8 }}>
                  Voice narrator:{" "}
                  <select
                    value={settings.narrator ?? ""}
                    onChange={(e) => store.update({ narrator: e.target.value || null })}
                  >
                    <option value="">
                      This machine&apos;s voice ({machineVoice === "silent" ? "none on record" : machineVoice.replace(/-/g, " ")})
                    </option>
                    {/* Grouped rather than filtered. Hearing Jim Cantore on a
                        WeatherStar 4000 is ahistorical, not harmful, and someone
                        may want it — but it must not sit in the list looking
                        equally correct, because a list that treats every voice as
                        interchangeable is how the IntelliStar spent months
                        assigned to a narrator who never recorded for it. */}
                    {/* A machine whose own voice is silent has no authentic
                        voice to offer, and an empty group is still announced
                        by some screen readers as if it held one. */}
                    {authenticVoices.length > 0 && (
                      <optgroup label="Authentic for this machine">
                        {authenticVoices.map((n) => (
                          <option key={n.id} value={n.id}>{n.label}</option>
                        ))}
                      </optgroup>
                    )}
                    {otherVoices.length > 0 && (
                      <optgroup label="Other voices — not historically accurate">
                        {otherVoices.map((n) => (
                          <option key={n.id} value={n.id}>{n.label}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <label style={{ display: "block", marginBottom: 8 }}>
                  Clip confidence threshold:{" "}
                  <select
                    value={settings.clipConfidence}
                    onChange={(e) => store.update({ clipConfidence: e.target.value as Settings["clipConfidence"] })}
                  >
                    <option value="confirmed">Confirmed only (fewest clips)</option>
                    <option value="likely">Likely or better (recommended)</option>
                    <option value="guess">Any clip available (most clips)</option>
                  </select>
                </label>
              </>
            )}
            <label style={{ display: "block" }}>
              Post-narration delay<span aria-hidden="true">: {settings.postNarrationDelay}s</span>{" "}
              <input
                type="range"
                min={0}
                max={10}
                step={1}
                value={settings.postNarrationDelay}
                aria-valuetext={`${settings.postNarrationDelay} second${settings.postNarrationDelay === 1 ? "" : "s"}`}
                onChange={(e) => store.update({ postNarrationDelay: Number(e.target.value) })}
                style={{ verticalAlign: "middle" }}
              />
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Alert sounds</legend>
            <p style={{ marginTop: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Which notices you&apos;re told is on the What to tell me tab.
            </p>
            <label style={{ display: "block" }}>
              {/* The value is shown, not said: aria-valuetext says it once. */}
              Alert sound volume<span aria-hidden="true">: {Math.round(settings.alertVolume * 100)}%</span>{" "}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.alertVolume * 100)}
                aria-valuetext={`${Math.round(settings.alertVolume * 100)} percent`}
                aria-describedby="awc-alert-volume-desc"
                onChange={(e) => store.update({ alertVolume: Number(e.target.value) / 100 })}
                style={{ verticalAlign: "middle" }}
              />
            </label>
            <p id="awc-alert-volume-desc" style={HINT}>
              Loudness of alert cues. Not affected by music volume. At 0, alerts are announced by your
              screen reader and shown as notifications only.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.machineAlertBeeps}
                aria-describedby="awc-machine-beeps-desc"
                onChange={(e) => store.update({ machineAlertBeeps: e.target.checked })}
              />{" "}
              Use the weather machine&apos;s own alert beeps
            </label>
            <p id="awc-machine-beeps-desc" style={HINT}>
              Plays the selected theme&apos;s recorded alert beep, such as the NWS four-beep, instead of
              the standard alert sounds. Themes without a recorded beep use the standard sounds.
            </p>
            {/* A machine with no voice has no narrator to say the warning. */}
            {canNarrate(settings.theme) && (
              <>
                <label style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={settings.narratorAlertClips}
                    aria-describedby="awc-narrator-clips-desc"
                    onChange={(e) => store.update({ narratorAlertClips: e.target.checked })}
                  />{" "}
                  Spoken narrator alert clips
                </label>
                <p id="awc-narrator-clips-desc" style={HINT}>
                  After an Act now or Emergency sound, the narrator says the warning, such as
                  &ldquo;A tornado warning has been issued for our area.&rdquo; Needs &ldquo;Use voice
                  clips for narration&rdquo; on.
                </p>
              </>
            )}
            <h3 style={{ fontSize: "1em", margin: "12px 0 4px" }}>Hear each sound</h3>
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {CUE_GUIDE.map((g) => (
                <li key={g.level} style={{ marginBottom: 6 }}>
                  <button
                    type="button"
                    aria-describedby={`awc-cue-${g.level}`}
                    onClick={() => {
                      // The sound is its own feedback. Speak only when there
                      // will be none, so a press is never met with silence.
                      if (settings.alertVolume === 0) {
                        setCueNote("Alert sound volume is 0, so nothing will play.");
                        return;
                      }
                      setCueNote("");
                      void playAlertSound(g.level).catch(() => setCueNote("Couldn't play the sound."));
                    }}
                  >
                    Play {g.name} sound
                  </button>{" "}
                  <span id={`awc-cue-${g.level}`}>{g.meaning}.</span>
                </li>
              ))}
            </ul>
            <p role="status" style={{ ...HINT, marginBottom: 0 }}>{cueNote}</p>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>NOAA Weather Radio</legend>
            <p style={{ marginTop: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Live NWR transmitter stream from weatherUSA. Plays in the background regardless of the active scene.
              May contain EAS Attention Signals — pass-through only, this app is not an EAS originator.
            </p>
            <label style={{ display: "block", marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={settings.nwrEnabled}
                onChange={(e) => store.update({ nwrEnabled: e.target.checked })}
              />{" "}
              Enable Weather Radio stream
            </label>
            <div style={{ marginBottom: 8 }}>
              <label htmlFor="awc-nwr-callsign">Call sign:</label>{" "}
              <StationCombobox
                id="awc-nwr-callsign"
                value={settings.nwrCallSign}
                stations={stations}
                onChange={(cs) => store.update({ nwrCallSign: cs })}
                describedBy="awc-nwr-list-note"
              />
            </div>
            {/* Read with the call-sign field, so a failed refresh reaches the
                one person it matters to, at the moment it matters. */}
            <p
              id="awc-nwr-list-note"
              style={{ marginTop: 0, marginBottom: 8, fontSize: "0.75rem", color: stationFetchError ? "var(--ws-text)" : "var(--ws-text-dim)" }}
            >
              {stationFetchError
                ? `Couldn't refresh the live station list (${stationFetchError}), so this is the list that came with the app. Some of these stations may be off the air.`
                : `${stations.length} stations listed, refreshed from weatherUSA when Settings opens. You can also type a call sign that isn't listed.`}
            </p>
            <label style={{ display: "block" }}>
              Weather Radio volume<span aria-hidden="true">: {Math.round(settings.nwrVolume * 100)}%</span>{" "}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.nwrVolume * 100)}
                aria-valuetext={`${Math.round(settings.nwrVolume * 100)} percent`}
                onChange={(e) => store.update({ nwrVolume: Number(e.target.value) / 100 })}
                style={{ verticalAlign: "middle" }}
              />
            </label>
          </fieldset>

        </div>

        <div {...panelProps("tell")}>
          <p style={{ marginTop: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
            What you&apos;re told about, at home and at favorites. Weather Service warnings are always announced
            and aren&apos;t affected by these settings. How each one sounds is on the Sound tab, under Alert sounds.
          </p>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Rain and snow on radar</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.radarNowcasts}
                onChange={(e) => store.update({ radarNowcasts: e.target.checked })}
                aria-describedby="awc-nowcast-help"
              />{" "}
              Announce rain and snow found on the radar map
            </label>
            <p id="awc-nowcast-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              New, approaching and strengthening rain and snow the app finds in the radar picture. One heading
              for home or within {STORM_NEAR_MI} miles also gets a soft ping and a desktop notification.
            </p>
          </fieldset>

          {/* A second source, so a second switch: a storm can be told by both,
              and either can be heard without the other. */}
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>What the radars detect</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.radarDetections}
                onChange={(e) => store.update({ radarDetections: e.target.checked })}
                aria-describedby="awc-detections-help"
              />{" "}
              {DETECTIONS_LABEL}
            </label>
            <p id="awc-detections-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Rotation, tornado signatures and large hail, from the Weather Service radars near your places. A
              tornado signature, strong rotation or large hail also gets a sound and a desktop notification. Map
              Navigation&apos;s Storms mode lists these storms whether this is on or not.
            </p>

            {/* After the switch they depend on, and disabled, not hidden, while it's
                off: still read in browse mode, with the help saying why. The
                help is on the first radio too: NVDA often drops a group's
                description when Tab lands in it; not on every radio, which
                would repeat it at each arrow press. */}
            <fieldset
              disabled={!settings.radarDetections && !settings.lightningNearPlaces && !settings.probSevere}
              aria-describedby="awc-radar-wording-help"
              style={{ border: "none", padding: 0, margin: "12px 0 0" }}
            >
              <legend>Radar words</legend>
              {RADAR_WORDINGS.map(([value, label], i) => (
                <label key={value} style={{ display: "block" }}>
                  <input
                    type="radio"
                    name="awc-radar-wording"
                    value={value}
                    checked={settings.radarWording === value}
                    onChange={() => store.update({ radarWording: value })}
                    aria-describedby={i === 0 ? "awc-radar-wording-help" : undefined}
                  />{" "}
                  {label}
                </label>
              ))}
              <p id="awc-radar-wording-help" style={HINT}>
                Both is the longest to listen to. Lightning and the storm model are told in these words too.
                Available when &quot;{DETECTIONS_LABEL}&quot;, &quot;{LIGHTNING_LABEL}&quot; or
                &quot;{PROBSEVERE_LABEL}&quot; is on.
              </p>
            </fieldset>

            <fieldset
              disabled={!settings.radarDetections && !settings.probSevere}
              aria-describedby="awc-radar-tier-help"
              style={{ border: "none", padding: 0, margin: "4px 0 0" }}
            >
              <legend>How much to tell</legend>
              {RADAR_TIERS.map(([value, label], i) => (
                <label key={value} style={{ display: "block" }}>
                  <input
                    type="radio"
                    name="awc-radar-tier"
                    value={value}
                    checked={settings.radarMaxTier === value}
                    onChange={() => store.update({ radarMaxTier: value })}
                    aria-describedby={i === 0 ? "awc-radar-tier-help" : undefined}
                  />{" "}
                  {label}
                </label>
              ))}
              <p id="awc-radar-tier-help" style={{ ...HINT, marginBottom: 0 }}>
                Each choice includes the ones above it. Available when &quot;{DETECTIONS_LABEL}&quot; or
                &quot;{PROBSEVERE_LABEL}&quot; is on. The storm model&apos;s tornado chance of 50 percent or more is
                told from &quot;Strong rotation and large hail too&quot;, its other chances from &quot;Routine changes
                too&quot;.
              </p>
            </fieldset>
          </fieldset>

          {/* The satellite, not the radars: its own switch, and its own cost. */}
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Lightning</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.lightningNearPlaces}
                onChange={(e) => store.update({ lightningNearPlaces: e.target.checked })}
                aria-describedby="awc-lightning-help"
              />{" "}
              {LIGHTNING_LABEL}
            </label>
            <p id="awc-lightning-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Lightning flashes within 10 miles of home or a favorite, seen by a weather satellite (GOES), and
              when none has been seen there for 30 minutes. Each gets a desktop notification, also while the app
              is in the tray; lightning within 3 miles also gets a sound. Lightning jumps in a storm are told as
              storm news, under How much to tell. Uses about 80 megabytes an hour, only while the radars track a
              storm within 50 miles of one of your places. Replays include lightning while this is on.
            </p>
          </fieldset>

          {/* A model's estimate, not the radars' own: its own switch. */}
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Storm model</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.probSevere}
                onChange={(e) => store.update({ probSevere: e.target.checked })}
                aria-describedby="awc-probsevere-help"
              />{" "}
              {PROBSEVERE_LABEL}
            </label>
            <p id="awc-probsevere-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              NOAA&apos;s computer estimate of each storm&apos;s chance of a tornado, hail an inch or larger, or wind
              of 58 miles an hour or more in the next hour, for storms within 50 miles of home or a favorite. Told
              when a chance reaches 30, 50 or 70 percent, as storm news under How much to tell. It speaks and
              notifies in the tray, as other storm news does. An estimate, not a warning: it does not replace NWS
              warnings. Uses under 1 megabyte an hour.
            </p>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Storm reports</legend>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.stormReports}
                onChange={(e) => store.update({ stormReports: e.target.checked })}
                aria-describedby="awc-reports-help"
              />{" "}
              Announce storm reports near your places
            </label>
            <p id="awc-reports-help" style={{ marginTop: 4, marginBottom: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Tornadoes, hail, damaging wind and flash flooding reported to the Weather Service by spotters,
              emergency managers and others. Told with a sound and a desktop notification when within{" "}
              {REPORT_MI} miles of home or a favorite, or {FUNNEL_MI} for a tornado or funnel cloud. Warnings are told
              whether this is on or not.
            </p>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Discussions</legend>
            {/* Only the first sentence describes the checkbox: it is read on
                every visit to it, so it says what a discussion is and no more. */}
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-discussions-desc">
                Forecasters saying they are watching an area for the next few hours, often before a watch.
              </span>{" "}
              You hear one when its area covers your place, with a soft chime; Map Navigation's
              Discussions mode reads them again. Favorites have their own switch: press D in
              Favorites. Kinds not listed below are always told.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.discussionsHome}
                aria-describedby="awc-discussions-desc"
                onChange={(e) => store.update({ discussionsHome: e.target.checked })}
              />{" "}
              Tell discussions covering home
            </label>
            <fieldset style={GROUP}>
              <legend style={GROUP_LEGEND}>Kinds to tell, at home and favorites</legend>
              {([
                ["discussionsSevere", "Severe storms and tornadoes"],
                ["discussionsWinter", "Winter weather: snow, freezing rain and ice"],
                ["discussionsRain", "Heavy rain and flash flooding"]
              ] as const).map(([key, label]) => (
                <label key={key} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(e) => store.update({ [key]: e.target.checked })}
                  />{" "}
                  {label}
                </label>
              ))}
            </fieldset>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Storm and fire outlooks</legend>
            {/* As with Discussions, only the first sentence describes the
                checkbox. */}
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-outlooks-desc">
                The Storm Prediction Center's severe storm risk for today and the next two days, rated 1 to 5.
              </span>{" "}
              You hear it when your place first has a risk, from Marginal, level 1, to High, level 5, and
              again only when that day's risk is raised, lowered or gone, with a soft chord. Nothing is said
              while there's no risk.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.outlooksHome}
                aria-describedby="awc-outlooks-desc"
                onChange={(e) => store.update({ outlooksHome: e.target.checked })}
              />{" "}
              Tell storm outlooks for home
            </label>
            <p style={HINT}>
              <span id="awc-fire-desc">
                The Storm Prediction Center's fire weather risk for today and tomorrow, rated 1 to 3, and dry
                thunderstorms, whose lightning can start fires with little rain.
              </span>{" "}
              Told the same way, with the same chord. Elevated is level 1, Critical is 2, Extremely Critical
              is 3. Red Flag Warnings still come as alerts. For a favorite, press O in Favorites to turn on
              storm and fire outlooks together.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.fireHome}
                aria-describedby="awc-fire-desc"
                onChange={(e) => store.update({ fireHome: e.target.checked })}
              />{" "}
              Tell fire weather outlooks for home
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Hurricanes</legend>
            {/* As with Discussions, only the first sentence describes the
                checkbox. */}
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-tropical-desc">
                Hurricanes and tropical storms the National Hurricane Center forecasts to come within 500 miles.
              </span>{" "}
              You hear one with a soft swirl of notes when it first does, again as it is forecast within 250
              and then 100 miles, when it strengthens or weakens, and when it no longer comes near. Nothing
              is said while none is near. Hurricane and tropical storm watches and warnings still come as
              alerts. Favorites have their own switch: press H in Favorites.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.tropicalHome}
                aria-describedby="awc-tropical-desc"
                onChange={(e) => store.update({ tropicalHome: e.target.checked })}
              />{" "}
              Tell hurricanes for home
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>River and coastal floods</legend>
            {/* As with Discussions, only the first sentence describes the
                checkbox. */}
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-rivers-desc">
                Flooding at river and tide gauges within 15 miles, measured and forecast by the National Water
                Prediction Service.
              </span>{" "}
              You hear a gauge with three soft rising notes when it floods or is forecast to, again when that
              worsens, and when it's over. Nothing is said while none is. Flood warnings still come as alerts.
              Favorites have their own switch: press R in Favorites.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.riversHome}
                aria-describedby="awc-rivers-desc"
                onChange={(e) => store.update({ riversHome: e.target.checked })}
              />{" "}
              Tell river and coastal floods for home
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Earthquakes</legend>
            {/* As with Discussions, the first sentence describes the checkbox,
                and so does the last: what the app cannot do, which matters
                more than any setting here, so Tab reaches it too. */}
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-quakes-desc">
                Earthquakes the US Geological Survey has located, told a few minutes after they happen.
              </span>{" "}
              You hear one with a soft falling chime when it is at least the size below and within the
              distance below of your place; Map Navigation's Earthquakes mode lists the past week's.
              Favorites have their own switch: press E in Favorites.{" "}
              <span id="awc-quakes-warn">
                This is not an earthquake warning: a warning before the shaking comes from ShakeAlert,
                through Wireless Emergency Alerts, Android's own earthquake alerts, or the MyShake app.
              </span>
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.quakesHome}
                aria-describedby="awc-quakes-desc awc-quakes-warn"
                onChange={(e) => store.update({ quakesHome: e.target.checked })}
              />{" "}
              Tell earthquakes near home
            </label>
            <label style={{ display: "block", marginTop: 8 }}>
              Smallest to tell, at home and favorites:{" "}
              <select
                value={String(settings.quakesMinMagnitude)}
                onChange={(e) => store.update({ quakesMinMagnitude: Number(e.target.value) })}
                aria-describedby="awc-quakes-mag-help"
              >
                {QUAKE_MAGNITUDE_PRESETS.map((m) => (
                  <option key={m} value={String(m)}>Magnitude {m.toFixed(1)}</option>
                ))}
              </select>
            </label>
            <p id="awc-quakes-mag-help" style={HINT}>
              Around magnitude 2.5 is the smallest most people feel. Each whole step is about 30 times the energy.
            </p>
            <label style={{ display: "block" }}>
              Farthest to tell, at home and favorites:{" "}
              <select
                value={String(settings.quakesRadiusMi)}
                onChange={(e) => store.update({ quakesRadiusMi: Number(e.target.value) })}
              >
                {QUAKE_RADIUS_PRESETS_MI.map((mi) => (
                  <option key={mi} value={String(mi)}>Within {mi} miles</option>
                ))}
              </select>
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Night sky</legend>
            <p style={{ ...HINT, marginTop: 0 }}>
              <span id="awc-aurora-desc">
                Told at most once a night, with a soft rising chime, when NOAA's geomagnetic activity reaches what
                usually brings the northern lights to home's latitude, it is dark, and the sky is clear or mostly clear.
              </span>{" "}
              Press S from the scenes for tonight's sky: the moon, planets, meteor showers, the aurora forecast and
              space station passes.
            </p>
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={settings.skyAuroraHome}
                aria-describedby="awc-aurora-desc"
                onChange={(e) => store.update({ skyAuroraHome: e.target.checked })}
              />{" "}
              Tell when the northern lights may be visible from home
            </label>
          </fieldset>

          {canNotify() && (
            <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
              <legend>Notifications</legend>
              <p style={{ marginTop: 0, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
                New and upgraded alerts appear as desktop notifications, so they reach you while the window is hidden in the tray.
              </p>
              {/* aria-disabled rather than disabled, so focus stays on the
                  button while it sends. */}
              <button type="button" aria-disabled={testing} onClick={() => { if (!testing) void sendTest(); }}>
                Send test notification
              </button>
              <p role="status" style={{ marginBottom: 0, fontSize: "0.75rem" }}>{testResult}</p>
            </fieldset>
          )}
        </div>

        <div {...panelProps("scenes")}>
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 }}>
            <legend>Scene Cycle</legend>
            <label style={{ display: "block", marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={settings.autoCycle}
                onChange={(e) => store.update({ autoCycle: e.target.checked })}
              />{" "}
              Automatically advance scenes (uncheck to step manually with Page Down and Page Up)
            </label>
            <label style={{ display: "block", marginBottom: 4 }}>
              Scene length:{" "}
              <select
                value={String(settings.sceneLength)}
                onChange={(e) => store.update({ sceneLength: Number(e.target.value) })}
                aria-describedby="awc-scene-length-help"
              >
                {SCENE_LENGTH_PRESETS.map((x) => (
                  <option key={x} value={String(x)}>{sceneLengthLabel(x)}</option>
                ))}
              </select>
            </label>
            <p id="awc-scene-length-help" style={{ marginTop: 0, marginBottom: 8, fontSize: "0.75rem", color: "var(--ws-text-dim)" }}>
              Each scene stays up at least long enough for its text to be read at a steady screen reader pace,
              even when set shorter. Arrowing through a scene restarts its time, and R (a single-key shortcut)
              says it again.
            </p>

            {/* Core loop — scenes authentic to the current theme's era */}
            {(() => {
              const themeId = settings.theme as ThemeId;
              const device = getDevice(themeId);
              const flavorMap = new Map(flavors.map((f) => [f.id, f]));
              // Core loop, optional packages and never-existed products all come
              // from the device profile, so Settings shows what THIS machine
              // could actually do. A WeatherStar 3000 offers no radar checkbox.
              const coreScenes = device.rundown
                .filter((id) => id !== "alerts")
                .map((id) => flavorMap.get(id))
                .filter(Boolean) as { id: string; title: string }[];
              const optionalIds = (Object.keys(device.products) as ProductId[])
                .filter((id) => device.products[id]?.availability === "optional")
                .filter((id) => !device.rundown.includes(id));
              const valueAddScenes = optionalIds
                .map((id) => flavorMap.get(id))
                .filter(Boolean) as { id: string; title: string }[];
              const absentScenes = (Object.keys(device.products) as ProductId[])
                .filter((id) => device.products[id]?.availability === "absent")
                .map((id) => ({ id, title: flavorMap.get(id)?.title ?? id, note: absentNote(themeId, id) }));
              // Alerts is always available but separate
              const alertsFlavor = flavorMap.get("alerts");
              return (
                <>
                  {/* Real groups, so a screen reader names the group on entry. */}
                  <fieldset style={GROUP}>
                  <legend style={{ ...GROUP_LEGEND, color: "var(--ws-accent)" }}>Core Loop</legend>
                  {coreScenes.map((f) => {
                    const enabled = settings.enabledFlavors[f.id] ?? true;
                    return (
                      <label key={f.id} style={{ display: "block", marginBottom: 4 }}>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => store.setFlavorEnabled(f.id, e.target.checked)}
                        />{" "}
                        {f.title}
                      </label>
                    );
                  })}
                  </fieldset>

                  {valueAddScenes.length > 0 && (
                  <fieldset style={GROUP}>
                  <legend style={{ ...GROUP_LEGEND, color: "var(--ws-accent-warm, var(--ws-accent))" }}>Value-Add Scenes</legend>
                  {valueAddScenes.map((f) => {
                    const enabled = settings.enabledFlavors[f.id] ?? false;
                    return (
                      <label key={f.id} style={{ display: "block", marginBottom: 4 }}>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => store.setFlavorEnabled(f.id, e.target.checked)}
                        />{" "}
                        {f.title}
                      </label>
                    );
                  })}
                  </fieldset>
                  )}

                  {alertsFlavor && (
                    <>
                      {/* One checkbox, already called Alerts: a group around
                          it would only say the word twice. */}
                      <div aria-hidden="true" style={{ marginTop: 12, marginBottom: 4, fontWeight: "bold", color: "var(--ws-alert)" }}>
                        Alerts
                      </div>
                      <label style={{ display: "block", marginBottom: 4 }}>
                        <input
                          type="checkbox"
                          checked={settings.enabledFlavors[alertsFlavor.id] ?? true}
                          onChange={(e) => store.setFlavorEnabled(alertsFlavor.id, e.target.checked)}
                        />{" "}
                        {alertsFlavor.title}
                      </label>
                    </>
                  )}

                  {absentScenes.length > 0 && (
                    <>
                      <h3 style={{ fontSize: "1em", marginTop: 12, marginBottom: 4, color: "var(--ws-text-dim)" }}>
                        Not available on this unit
                      </h3>
                      {/* Listed rather than hidden: part of the point of an
                          emulator is knowing what the hardware could not do.
                          Read by screen readers as a plain list, not controls. */}
                      <ul style={{ margin: "0 0 4px 0", paddingLeft: 20, color: "var(--ws-text-dim)" }}>
                        {absentScenes.map((f) => (
                          <li key={f.id} style={{ marginBottom: 2 }}>
                            {f.title}
                            {f.note ? <span> — {f.note}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              );
            })()}
          </fieldset>
        </div>

        {hasApp && (
          <div {...panelProps("app")}>
            {updates && (
              <UpdatesSection
                updates={updates}
                version={__APP_VERSION__}
                checkForUpdates={settings.checkForUpdates}
                onCheckForUpdates={(on) => store.update({ checkForUpdates: on })}
                checkEveryMinutes={settings.updateCheckMinutes}
                onCheckEvery={(min) => store.update({ updateCheckMinutes: min })}
                onWhatsNew={() => onWhatsNew?.()}
              />
            )}

            {media && <MediaLibrarySection m={media} theme={settings.theme} />}
          </div>
        )}

      <button onClick={onClose} style={{ padding: "8px 16px" }}>
        Close (Esc)
      </button>
      </div>
    </ModalDialog>
  );
}

/** Words, not "0.5×": a screen reader says "0.5 times" as "zero point five times". */
function sceneLengthLabel(x: number): string {
  const named: Record<number, string> = { 0.5: "Half as long", 0.75: "Three quarters as long", 1: "Normal length", 1.5: "One and a half times as long", 2: "Twice as long" };
  return named[x] ?? `${x} times as long`;
}
