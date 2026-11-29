/**
 * The desktop app's updater, as the page sees it through window.awc.updates.
 * Mirrors electron/preload.ts.
 */
export interface UpdateStatus {
  /** False in the browser build and an unpackaged dev run. */
  supported: boolean;
  /** This version. */
  current: string;
  /** How this copy updates: installed over itself ("setup", "appimage"),
   *  saved beside itself ("portable"), or from the downloads page. */
  kind: "setup" | "portable" | "appimage" | "manual";
  reason?: string;
  /** The newest version on the server. */
  latest?: string;
  available?: boolean;
  /** The server couldn't be reached or read. */
  error?: string;
}

export type UpdateInstallResult =
  | { ok: true; version: string; then: "restart" | "portable"; path?: string }
  | { ok: false; reason: string; stopped?: boolean };

export interface UpdateProgress {
  done: number;
  total: number;
}

export interface UpdateBridge {
  check(): Promise<UpdateStatus>;
  install(): Promise<UpdateInstallResult>;
  cancel(): Promise<void>;
  openDownloads(): Promise<void>;
  onProgress(fn: (p: UpdateProgress) => void): () => void;
}
