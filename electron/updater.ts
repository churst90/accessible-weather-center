/**
 * Updates: which version is newest on weather.codyhurst.com, and which of its
 * files this copy of the app would install.
 *
 * The list comes from the SHA256SUMS file every release already adds its
 * installers to, so a release needs no extra step, and each download is
 * checked against the sum it's listed with.
 *
 * Plain Node, no Electron, so it can be tested. main.ts does the rest.
 */

export const UPDATE_BASE = "https://weather.codyhurst.com/files";
export const DOWNLOADS_PAGE = "https://weather.codyhurst.com/downloads";

/**
 * How this copy was installed, so which file replaces it.
 * - "setup": the Windows installer, run quietly over the old one.
 * - "portable": the Windows portable, saved next to the old one.
 * - "appimage": the Linux AppImage, swapped for the old one in place.
 * - "manual": the rest (a .deb, the tar.gz, macOS), which the user installs
 *   from the downloads page.
 */
export type InstallKind = "setup" | "portable" | "appimage" | "manual";

export function installKind(platform: string, env: Record<string, string | undefined>): InstallKind {
  if (platform === "win32") return env.PORTABLE_EXECUTABLE_FILE ? "portable" : "setup";
  if (platform === "linux" && env.APPIMAGE) return "appimage";
  return "manual";
}

/** The end of each kind's file name, after the version. */
const SUFFIX: Record<Exclude<InstallKind, "manual">, string> = {
  setup: "-windows-x64-setup.exe",
  portable: "-windows-x64-portable.exe",
  appimage: "-linux-x86_64.AppImage"
};

export interface SumLine {
  file: string;
  sha256: string;
}

/** SHA256SUMS as `sha256sum` writes it: hash, two spaces (or a space and
 *  "*"), file name. Anything else on a line is skipped. */
export function parseSums(text: string): SumLine[] {
  const out: SumLine[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim());
    if (m && !m[2].includes("/") && !m[2].includes("\\")) out.push({ sha256: m[1], file: m[2] });
  }
  return out;
}

/** "0.18.0" -> [0, 18, 0]; null for anything that isn't three numbers. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Above zero when `a` is newer than `b`. Unreadable versions sort lowest. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The app's files in the list, by version: "Accessible.Weather.Center-0.18.0-windows-x64-setup.exe". */
const APP_FILE = /^Accessible[. ]Weather[. ]Center-(\d+\.\d+\.\d+)(-.+)$/;

export interface UpdateFound {
  /** The newest version on the server, whether or not it's newer than this one. */
  latest: string;
  /** This kind's file of that version, when there is one. */
  file?: SumLine;
}

/**
 * The newest version listed, and the file of it that `kind` installs. A
 * version whose file for this kind isn't up yet (a release still being
 * uploaded) doesn't count as newest for an installing kind, so the app never
 * offers an update it can't fetch.
 */
export function newest(sums: SumLine[], kind: InstallKind): UpdateFound | null {
  let best: UpdateFound | null = null;
  for (const s of sums) {
    const m = APP_FILE.exec(s.file);
    if (!m) continue;
    const [, version, rest] = m;
    const mine = kind !== "manual" && rest === SUFFIX[kind];
    if (kind !== "manual" && !mine) continue;
    if (!best || compareVersions(version, best.latest) > 0) best = { latest: version, ...(mine ? { file: s } : {}) };
  }
  return best;
}
