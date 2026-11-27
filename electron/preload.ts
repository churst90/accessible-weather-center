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
  }
};

contextBridge.exposeInMainWorld("awc", bridge);

export type AwcBridge = typeof bridge;

declare global {
  interface Window {
    awc: AwcBridge;
  }
}
