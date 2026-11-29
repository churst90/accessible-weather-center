import { contextBridge, ipcRenderer } from "electron";

export interface NwrActiveStation {
  callSign: string;
  description: string;
  name: string;
}

export type NotifyResult =
  | { ok: true; confirmed: boolean }
  | { ok: false; reason: string };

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
