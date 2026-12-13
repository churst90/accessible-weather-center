import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { THEMES } from "../../core/settings/themes";
import type { MediaPackState, MediaProgress, MediaStatus } from "../../core/media/mediaTypes";

/**
 * Settings' Media library: download the music, voices, fonts and pictures
 * from weather.codyhurst.com and install them, in the desktop app. The work
 * is done in the main process (electron/mediaLibrary.ts) and goes on with
 * Settings closed, so the hook lives in the always-mounted SettingsPanel and
 * says how it's going through the app's announcer, not a live region in the
 * dialog. The web build has no window.awc.media and shows nothing.
 */

const SHARED: Record<string, string> = {
  "shared/music": "Music",
  "shared/narration": "Narrators' voices",
  "shared/icons": "Weather icons",
  "shared/fonts": "Fonts",
  "shared/backgrounds": "Background pictures",
  "shared/sfx": "Sound effects",
  "shared/sounds": "Station sounds",
  "shared/logos": "Logos",
  data: "City lists"
};

/** "devices/intellistar2" -> "intellistar2", the theme it belongs to. */
export const packTheme = (category: string): string | null => (category.startsWith("devices/") ? category.slice("devices/".length) : null);

export function packLabel(category: string): string {
  const theme = packTheme(category);
  // The theme menu's name, less its years, which are a mouthful in every
  // progress report: "IntelliStar 2 / 2 Jr HD theme".
  if (theme) return `${(THEMES.find((t) => t.id === theme)?.label ?? theme).replace(/\s*\([^)]*\)$/, "")} theme`;
  return SHARED[category] ?? category;
}

/** "504 MB", "1.3 GB", "under 1 MB". */
export function sizeText(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1) return "under 1 MB";
  if (mb >= 1000) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

const STATE_TEXT: Record<MediaPackState, string> = {
  missing: "not installed",
  current: "installed",
  update: "update available",
  present: "installed"
};

type Pack = NonNullable<MediaStatus["packs"]>[number];

/** Ticked to begin with: what's missing or out of date that every theme
 *  uses, and the theme in use; another theme's pack only to update it. */
export function defaultChoice(packs: readonly Pack[], theme: string, staged: readonly string[]): Set<string> {
  return new Set(
    packs
      .filter((p) => !staged.includes(p.category))
      .filter((p) => p.state === "update" || (p.state === "missing" && (packTheme(p.category) ?? theme) === theme))
      .map((p) => p.category)
  );
}

export interface MediaLibrary {
  status: MediaStatus | null;
  progress: MediaProgress | null;
  busy: boolean;
  /** Stop was chosen, and the download is winding down. */
  stopping: boolean;
  /** The last outcome, shown under the buttons. */
  note: string;
  chosen: Set<string>;
  toggle(category: string, on: boolean): void;
  /** Tick every pack not already waiting for a restart, or none. */
  chooseAll(on: boolean): void;
  install(): void;
  stop(): void;
  restart(): void;
  /** Fetch the list of packs again. */
  retry(): void;
}

export function useMediaLibrary(open: boolean, theme: string, announce: (text: string) => void): MediaLibrary | null {
  const api = typeof window === "undefined" ? undefined : window.awc?.media;
  const [status, setStatus] = useState<MediaStatus | null>(null);
  const [progress, setProgress] = useState<MediaProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [note, setNote] = useState("");
  // Whether this renderer started the download running now and awaits its
  // outcome. Not, after a reload partway through: then status is polled.
  const ownJob = useRef(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const said = useRef({ index: 0, quarter: 0 });
  const announceRef = useRef(announce);
  announceRef.current = announce;

  const refresh = useCallback(async () => {
    if (!api) return;
    try {
      const s = await api.status();
      setStatus(s);
      if (s.progress) {
        // Found running after a reload: its pack was said already.
        if (!ownJob.current && said.current.index === 0) said.current = { index: s.progress.index, quarter: Math.floor((s.progress.done / Math.max(1, s.progress.total)) * 4) };
        setBusy(true);
        setProgress(s.progress);
      } else if (!ownJob.current) {
        setBusy(false);
        setStopping(false);
        setProgress(null);
      }
    } catch { /* stays as it was */ }
  }, [api]);

  useEffect(() => { if (open) void refresh(); }, [open, refresh]);

  // A download this renderer didn't start, found running after a reload:
  // watch for its end, since its outcome comes to no one here.
  useEffect(() => {
    if (!busy || ownJob.current) return;
    const t = setInterval(() => { void refresh(); }, 3000);
    return () => clearInterval(t);
  }, [busy, refresh]);

  // A pack's start and each quarter of the whole, no more: a 500 MB
  // download takes minutes, and the progress bar is there to ask.
  useEffect(() => api?.onProgress((p) => {
    setProgress(p);
    const quarter = Math.floor((p.done / Math.max(1, p.total)) * 4);
    if (p.index !== said.current.index) {
      announceRef.current(`Downloading ${packLabel(p.category)}, ${p.index} of ${p.count}.`);
      said.current = { index: p.index, quarter };
    } else if (quarter > said.current.quarter && quarter < 4) {
      said.current.quarter = quarter;
      announceRef.current(`Media library download, ${quarter * 25} percent.`);
    }
  }), [api]);

  if (!api) return null;

  const packs = status?.packs ?? [];
  const staged = status?.staged ?? [];
  const chosen = picked ?? defaultChoice(packs, theme, staged);

  return {
    status,
    progress,
    busy,
    stopping,
    note,
    chosen,
    toggle(category, on) {
      if (busy) {
        announceRef.current("Already downloading, the choice can't change.");
        return;
      }
      setNote("");
      const next = new Set(chosen);
      if (on) next.add(category);
      else next.delete(category);
      setPicked(next);
    },
    chooseAll(on) {
      if (busy) {
        announceRef.current("Already downloading, the choice can't change.");
        return;
      }
      setNote("");
      // All that would change anything: not one already installed and up to
      // date, or downloaded and waiting for a restart.
      const next = new Set(on ? packs.filter((p) => (p.state === "missing" || p.state === "update") && !staged.includes(p.category)).map((p) => p.category) : []);
      setPicked(next);
      const bytes = packs.filter((p) => next.has(p.category)).reduce((s, p) => s + p.bytes, 0);
      const left = next.size < packs.length ? " Installed ones are left out." : "";
      announceRef.current(!on ? "None chosen." : next.size === 0 ? "Everything is installed already." : `${next.size} chosen, ${sizeText(bytes)}.${left}`);
    },
    install() {
      if (busy) {
        announceRef.current("Already downloading.");
        return;
      }
      const list = packs.filter((p) => chosen.has(p.category));
      if (list.length === 0) {
        setNote("Choose at least one pack first.");
        announceRef.current("Choose at least one pack first.");
        return;
      }
      setBusy(true);
      setNote("");
      ownJob.current = true;
      said.current = { index: 0, quarter: 0 };
      const bytes = list.reduce((n, p) => n + p.bytes, 0);
      announceRef.current(`Download started: ${list.length === 1 ? "1 item" : `${list.length} items`}, ${sizeText(bytes)}.`);
      void api.install(list.map((p) => p.category)).then(
        (r) => {
          let text: string;
          if (r.ok) {
            text = "Media library downloaded. Restart the app to start using it: choose Restart now in Settings, or quit and open it again.";
            setPicked(null);
          } else if (r.stopped) {
            text = "Download stopped. Choose Download and install again to carry on where it stopped.";
          } else {
            text = `The media library couldn't be installed. ${r.reason} Choose Download and install to try again.`;
          }
          setNote(text);
          announceRef.current(text);
        },
        (e: unknown) => {
          const text = `The media library couldn't be installed. ${e instanceof Error ? e.message : String(e)} Choose Download and install to try again.`;
          setNote(text);
          announceRef.current(text);
        }
      ).finally(() => {
        ownJob.current = false;
        setBusy(false);
        setStopping(false);
        setProgress(null);
        void refresh();
      });
    },
    stop() {
      if (stopping) return;
      setStopping(true);
      announceRef.current("Stopping the download.");
      void api.cancel();
    },
    restart() {
      void api.restart();
    },
    retry() {
      setStatus(null);
      void refresh();
    }
  };
}

const BOX = { border: "1px solid var(--ws-accent)", padding: 12, marginBottom: 16 } as const;
const GROUP = { border: "none", padding: 0, margin: "8px 0 0" } as const;
const GROUP_LEGEND = { padding: 0, marginBottom: 4, fontWeight: "bold" } as const;
const HINT = { margin: "2px 0 10px", fontSize: "0.75rem", color: "var(--ws-text-dim)" } as const;

const PHASE: Record<MediaProgress["phase"], string> = { download: "Downloading", check: "Checking", unpack: "Unpacking" };

export function MediaLibrarySection({ m, theme }: { m: MediaLibrary; theme: string }) {
  const { status } = m;
  const goRef = useRef<HTMLButtonElement>(null);
  const wasBusy = useRef(false);
  // Stop download goes when the download ends; if it had focus, focus would
  // fall out of the dialog. Give it to Download and install instead, not to
  // Restart now, which shuts the app.
  useLayoutEffect(() => {
    if (wasBusy.current && !m.busy) {
      const a = document.activeElement;
      if (!a || a === document.body) goRef.current?.focus();
    }
    wasBusy.current = m.busy;
  }, [m.busy]);
  if (status && !status.supported) return null;
  const packs = status?.packs ?? [];
  const staged = status?.staged ?? [];
  const shared = packs.filter((p) => !packTheme(p.category));
  const themes = packs.filter((p) => packTheme(p.category));
  const chosenBytes = packs.filter((p) => m.chosen.has(p.category)).reduce((s, p) => s + p.bytes, 0);
  const percent = m.progress ? Math.floor((m.progress.done / Math.max(1, m.progress.total)) * 100) : 0;

  const box = (p: Pack) => {
    const extra = staged.includes(p.category) ? "downloaded, ready after a restart" : STATE_TEXT[p.state];
    const mine = packTheme(p.category) === theme ? ", the theme you're using" : "";
    return (
      <label key={p.category} style={{ display: "block" }}>
        <input
          type="checkbox"
          checked={m.chosen.has(p.category)}
          aria-disabled={m.busy}
          onChange={(e) => m.toggle(p.category, e.target.checked)}
        />{" "}
        {packLabel(p.category)}, {sizeText(p.bytes)}, {extra}{mine}
      </label>
    );
  };

  return (
    <fieldset style={BOX}>
      <legend>Media library</legend>
      <p style={{ ...HINT, marginTop: 0 }}>
        Music, the narrators&apos; voices, fonts and pictures, from weather.codyhurst.com. The app works without
        them, and your screen reader says everything either way.
      </p>
      {!status && <p style={HINT}>Checking which packs there are.</p>}
      {status?.error && (
        <p style={HINT}>
          The list of packs couldn&apos;t be fetched. {status.error}{" "}
          <button type="button" onClick={m.retry}>Try again</button>
        </p>
      )}
      {packs.length > 0 && (
        <>
          <fieldset style={GROUP}>
            <legend style={GROUP_LEGEND}>For every theme</legend>
            {shared.map(box)}
          </fieldset>
          {themes.length > 0 && (
            <fieldset style={GROUP}>
              <legend style={GROUP_LEGEND}>Each theme&apos;s own pictures and sounds</legend>
              {themes.map(box)}
            </fieldset>
          )}
          <div style={{ marginTop: 12 }}>
            {/* aria-disabled rather than disabled, so focus stays on the
                button while the download runs. */}
            {/* What the button will fetch is in its name, so it never says a
                size with nothing ticked that the user can see. */}
            <button type="button" aria-disabled={m.busy} onClick={() => m.chooseAll(true)}>Choose all not installed</button>{" "}
            <button type="button" aria-disabled={m.busy} onClick={() => m.chooseAll(false)}>Choose none</button>{" "}
            <button ref={goRef} type="button" aria-disabled={m.busy} onClick={m.install}>
              Download and install{m.chosen.size > 0 ? `, ${m.chosen.size} chosen, ${sizeText(chosenBytes)}` : ", nothing chosen"}
            </button>{" "}
            {m.busy && <button type="button" aria-disabled={m.stopping} onClick={m.stop}>Stop download</button>}
          </div>
        </>
      )}
      {m.busy && m.progress && (
        <p style={{ marginBottom: 0 }}>
          <progress value={m.progress.done} max={m.progress.total} aria-label="Media library download" style={{ display: "block", width: "100%" }} />
          {PHASE[m.progress.phase]} {packLabel(m.progress.category)}, {m.progress.index} of {m.progress.count}. {percent} percent done overall.
        </p>
      )}
      {m.note && <p style={{ marginBottom: 0, fontSize: "0.75rem" }}>{m.note}</p>}
      {staged.length > 0 && !m.busy && (
        <p style={{ marginBottom: 0 }}>
          <button type="button" aria-describedby="awc-media-restart-desc" onClick={m.restart}>Restart now</button>
          <span id="awc-media-restart-desc" style={{ ...HINT, display: "block" }}>
            Puts the downloaded packs in place. The app opens again by itself.
          </span>
        </p>
      )}
    </fieldset>
  );
}

/** Under the theme menu: the theme in use has its own pack, not installed. */
export function themePackMissing(m: MediaLibrary | null, theme: string): boolean {
  const p = m?.status?.packs?.find((k) => k.category === `devices/${theme}`);
  return !!p && p.state === "missing" && !(m?.status?.staged ?? []).includes(p.category);
}
