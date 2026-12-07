/// <reference types="vite/client" />

/**
 * Environment variables this app reads via `import.meta.env`. Vite only
 * exposes VITE_-prefixed keys to the client bundle.
 */
interface ImportMetaEnv {
  /**
   * Base URL of the basemap tile proxy (see MapTileCache). Optional; the
   * production proxy on weather.codyhurst.com is the default.
   */
  readonly VITE_TILE_BASE?: string;
}

/**
 * Global type declarations for the renderer process.
 * The `window.awc` bridge is injected by the Electron preload script
 * via `contextBridge.exposeInMainWorld`. It's only available in
 * Electron — in a plain browser it will be undefined.
 */

interface NwrActiveStation {
  callSign: string;
  description: string;
  name: string;
}

type NwrFetchResult =
  | { ok: true; stations: NwrActiveStation[] }
  | { ok: false; error: string };

interface AwcBridge {
  notify(n: import("./core/alerts/desktopNotify").DesktopNotification): Promise<import("./core/alerts/desktopNotify").NotifyResult>;
  /** The tray's tooltip and the first line of its menu. */
  setTrayStatus(s: { tooltip: string; status: string }): Promise<void>;
  fetchActiveNwrStations(): Promise<NwrFetchResult>;
  quit(): Promise<void>;
  /** True when the window is closed to the tray, false when it's back.
   *  Returns the unsubscribe. Absent in a build older than the page. */
  onBackground?(fn: (on: boolean) => void): () => void;
  /** Start at login, into the tray. Absent in a build older than the page. */
  getStartAtLogin?(): Promise<{ supported: boolean; on: boolean }>;
  setStartAtLogin?(on: boolean): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** The media library downloader. Absent in a build older than the page. */
  media?: import("./core/media/mediaTypes").MediaBridge;
  /** The radar's own detections from the NWS gateway. Absent in a build older than the page. */
  radar?: import("./radar/level3/fetch").RadarBridge;
  /** Updates from weather.codyhurst.com. Absent in a build older than the page. */
  updates?: import("./core/update/updateTypes").UpdateBridge;
}

interface Window {
  awc?: AwcBridge;
}

/**
 * The version string from package.json, substituted at build time by the
 * `define` in vite.config.ts (and by the matching one in
 * scripts/run-tests.mjs, so test bundles resolve it too). Declared as a bare
 * global rather than read from package.json at runtime because the renderer
 * ships without one.
 */
declare const __APP_VERSION__: string;
/** WHATS-NEW.md, built in (vite.config.ts). */
declare const __WHATS_NEW__: string;
