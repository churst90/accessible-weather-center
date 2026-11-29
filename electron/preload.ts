import { contextBridge, ipcRenderer } from "electron";

export interface NwrActiveStation {
  callSign: string;
  description: string;
  name: string;
}

export type NotifyResult =
  | { ok: true; confirmed: boolean }
  | { ok: false; reason: string };

export type MediaPackState = "missing" | "current" | "update" | "present";

export interface MediaProgress {
  category: string;
  index: number;
  count: number;
  phase: "download" | "check" | "unpack";
  done: number;
  total: number;
}

export interface MediaStatus {
  supported: boolean;
  /** Why not, when not supported. */
  reason?: string;
  packs?: Array<{ category: string; bytes: number; rawBytes: number; state: MediaPackState }>;
  /** The list of packs couldn't be fetched. */
  error?: string;
  /** Unpacked, and moved in at the next start. */
  staged?: string[];
  /** A download running now. */
  progress?: MediaProgress | null;
}

export type MediaInstallResult =
  | { ok: true; staged: string[] }
  | { ok: false; reason: string; stopped?: boolean };

export type NwrFetchResult =
  | { ok: true; stations: NwrActiveStation[] }
  | { ok: false; error: string };

const bridge = {
  notify(n: { title: string; body: string; urgency: "critical" | "normal"; silent: boolean }): Promise<NotifyResult> {
    return ipcRenderer.invoke("notify", n);
  },
  setTrayStatus(s: { tooltip: string; status: string }): Promise<void> {
    return ipcRenderer.invoke("tray:status", s);
  },
  /** Fetch the list of currently-streaming NWR mount points from
   *  weatherUSA's Icecast status endpoint. Done in main to bypass CORS
   *  (the Icecast server doesn't send Access-Control-Allow-Origin). */
  fetchActiveNwrStations(): Promise<NwrFetchResult> {
    return ipcRenderer.invoke("nwr:fetchActiveStations");
  },
  /** Called with true when the window is closed to the tray, and false
   *  when it's back. Returns the unsubscribe. */
  onBackground(fn: (on: boolean) => void): () => void {
    const listener = (_e: Electron.IpcRendererEvent, on: boolean) => fn(on === true);
    ipcRenderer.on("window:background", listener);
    return () => { ipcRenderer.removeListener("window:background", listener); };
  },
  /** Whether this install can start at login, and whether it does. */
  getStartAtLogin(): Promise<{ supported: boolean; on: boolean }> {
    return ipcRenderer.invoke("login:get");
  },
  /** Start at login, into the tray, or stop. */
  setStartAtLogin(on: boolean): Promise<{ ok: true } | { ok: false; reason: string }> {
    return ipcRenderer.invoke("login:set", on === true);
  },
  /** The media library: the packs on the server, and which are here. */
  media: {
    status(): Promise<MediaStatus> {
      return ipcRenderer.invoke("media:status");
    },
    /** Download, check and unpack these packs. Resolves when done. */
    install(categories: string[]): Promise<MediaInstallResult> {
      return ipcRenderer.invoke("media:install", categories);
    },
    cancel(): Promise<void> {
      return ipcRenderer.invoke("media:cancel");
    },
    /** Start again, to put the unpacked packs in place. */
    restart(): Promise<void> {
      return ipcRenderer.invoke("media:restart");
    },
    onProgress(fn: (p: MediaProgress) => void): () => void {
      const listener = (_e: Electron.IpcRendererEvent, p: MediaProgress) => fn(p);
      ipcRenderer.on("media:progress", listener);
      return () => { ipcRenderer.removeListener("media:progress", listener); };
    }
  },
  /** Quit outright, for a dialog that offers it as a button. */
  quit(): Promise<void> {
    return ipcRenderer.invoke("app:quit");
  }
};

contextBridge.exposeInMainWorld("awc", bridge);

export type AwcBridge = typeof bridge;

declare global {
  interface Window {
    awc: AwcBridge;
  }
}
