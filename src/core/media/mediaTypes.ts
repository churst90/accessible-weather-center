/**
 * The desktop app's media library downloader, as the page sees it through
 * window.awc.media. Mirrors electron/preload.ts.
 */
export type MediaPackState =
  /** Not on this computer. */
  | "missing"
  /** Installed by the app, and the newest. */
  | "current"
  /** Installed by the app, and the server has a newer one. */
  | "update"
  /** Put there by hand, so its version is unknown. */
  | "present";

export interface MediaProgress {
  category: string;
  /** 1-based. */
  index: number;
  count: number;
  phase: "download" | "check" | "unpack";
  done: number;
  total: number;
}

export interface MediaStatus {
  supported: boolean;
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

export interface MediaBridge {
  status(): Promise<MediaStatus>;
  install(categories: string[]): Promise<MediaInstallResult>;
  cancel(): Promise<void>;
  restart(): Promise<void>;
  onProgress(fn: (p: MediaProgress) => void): () => void;
}
