import { useEffect, useRef, useSyncExternalStore } from "react";
import type { UpdateService } from "../../core/update/UpdateService";
import { availableText } from "../../core/update/UpdateService";
import { UPDATE_CHECK_PRESETS_MIN } from "../../core/settings/SettingsStore";

const BOX = { border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 } as const;
const HINT = { margin: "2px 0 10px", fontSize: "0.75rem", color: "var(--ws-text-dim)" } as const;

interface Props {
  updates: UpdateService;
  /** This version, from the build. */
  version: string;
  checkForUpdates: boolean;
  onCheckForUpdates(on: boolean): void;
  checkEveryMinutes: number;
  onCheckEvery(minutes: number): void;
  /** Open What's new for this version. */
  onWhatsNew(): void;
}

/**
 * Settings → Updates and media: this version, whether there's a newer one, and the
 * button to get it. What happens is said through the app's announcer
 * (UpdateService), so it's heard with Settings closed too, and the last of
 * it stays written here.
 */
export function UpdatesSection({ updates, version, checkForUpdates, onCheckForUpdates, checkEveryMinutes, onCheckEvery, onWhatsNew }: Props) {
  const s = useSyncExternalStore((fn) => updates.subscribe(fn), () => updates.get());
  const status = s.status;
  const busy = s.checking || s.downloading;
  const latest = status?.available ? status.latest : undefined;
  const percent = s.progress && s.progress.total > 0 ? Math.floor((s.progress.done / s.progress.total) * 100) : null;

  // Stop download goes when the download ends. If it had focus, focus goes
  // to the update button beside it rather than being dropped on the page.
  const goRef = useRef<HTMLButtonElement>(null);
  const stopHadFocus = useRef(false);
  useEffect(() => {
    if (s.downloading) return;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (stopHadFocus.current && lost) goRef.current?.focus();
    stopHadFocus.current = false;
  }, [s.downloading]);

  return (
    <fieldset style={BOX}>
      <legend>Updates</legend>
      <p style={{ marginTop: 0 }}>This is version {version}.</p>
      <label style={{ display: "block" }}>
        <input
          type="checkbox"
          checked={checkForUpdates}
          aria-describedby="awc-updates-desc"
          onChange={(e) => onCheckForUpdates(e.target.checked)}
        />{" "}
        Check for updates automatically
      </label>
      <p id="awc-updates-desc" style={HINT}>
        From weather.codyhurst.com, when the app starts and then as often as you choose below. A new
        version is told once, with a chime, and installs from here.
      </p>
      {/* Left enabled with the checks off, so it's never a control that
          can't be reached or explained; it just has nothing to time. */}
      <label style={{ display: "block", marginBottom: 10 }}>
        How often to check:{" "}
        <select value={String(checkEveryMinutes)} onChange={(e) => onCheckEvery(Number(e.target.value))}>
          {UPDATE_CHECK_PRESETS_MIN.map((m) => (
            <option key={m} value={String(m)}>{checkEveryLabel(m)}</option>
          ))}
        </select>
      </label>
      {/* aria-disabled rather than disabled, so focus stays on a button
          while it works. */}
      <button type="button" aria-disabled={busy} onClick={() => { if (!busy) void updates.check(true); }}>
        Check for updates now
      </button>{" "}
      <button type="button" onClick={onWhatsNew}>What&apos;s new in {version}</button>
      {latest && status && (
        <div style={{ marginTop: 12 }}>
          {!s.note && <p style={{ marginTop: 0 }}>{availableText(status)}</p>}
          {status.kind === "manual" ? (
            <>
              <button type="button" aria-describedby="awc-update-desc" onClick={() => updates.openDownloads()}>
                Open the downloads page in your browser
              </button>
              <span id="awc-update-desc" style={{ ...HINT, display: "block" }}>
                This copy of the app updates from the downloads page, in your web browser.
              </span>
            </>
          ) : (
            <>
              <button
                ref={goRef}
                type="button"
                aria-disabled={s.downloading}
                aria-describedby="awc-update-desc"
                onClick={() => void updates.install()}
              >
                {status.kind === "portable" ? `Download version ${latest}` : `Update to version ${latest}`}
              </button>{" "}
              {s.downloading && (
                <button
                  type="button"
                  aria-disabled={s.stopping}
                  onFocus={() => { stopHadFocus.current = true; }}
                  // A blur to nowhere is the button being removed: keep the mark.
                  onBlur={(e) => { if (e.relatedTarget) stopHadFocus.current = false; }}
                  onClick={() => updates.stop()}
                >
                  Stop download
                </button>
              )}
              <span id="awc-update-desc" style={{ ...HINT, display: "block" }}>
                {status.kind === "portable"
                  ? "Saved next to this copy. Then quit this one and start the new one."
                  : "Downloads it, then the app closes, installs it and opens again by itself, with What's new."}
              </span>
            </>
          )}
        </div>
      )}
      {/* From the start of the download, with no value (busy) until the size
          is known. The words beside it are for the eye; the bar says them. */}
      {s.downloading && (
        <p style={{ marginBottom: 0 }}>
          <progress
            max={100}
            {...(percent !== null ? { value: percent, "aria-valuetext": `${percent} percent` } : {})}
            aria-label="Update download progress"
            style={{ display: "block", width: "100%" }}
          />
          {percent !== null && <span aria-hidden="true">{percent} percent downloaded.</span>}
        </p>
      )}
      {s.note && <p style={{ marginBottom: 0, fontSize: "0.75rem" }}>{s.note}</p>}
    </fieldset>
  );
}

function checkEveryLabel(minutes: number): string {
  const named: Record<number, string> = { 10: "Every 10 minutes", 60: "Every hour", 360: "Every 6 hours", 1440: "Once a day" };
  return named[minutes] ?? `Every ${minutes} minutes`;
}
