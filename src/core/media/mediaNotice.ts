/**
 * The media library's news at start: a pack installed here has a newer copy
 * on the website. Checked once a run, a little after the app update check so
 * the two aren't said over each other, and only while Check for updates is
 * on. Told, never downloaded: Settings → Updates and media does that when
 * asked. A pack never installed isn't news; whoever runs without it chose to.
 */
import { FIRST_CHECK_MS } from "../update/UpdateService";
import type { MediaStatus } from "./mediaTypes";

export const MEDIA_CHECK_MS = FIRST_CHECK_MS + 15_000;

export const MEDIA_UPDATE_HOW = "To get it, open Settings with comma and go to the Updates and media tab.";

/** "Music", "Music and Fonts", "Music, Fonts and Logos". */
function list(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * "A media update is available: Station sounds.", or null when there's
 * nothing to tell: no packs with an update, the list couldn't be fetched,
 * or the update is already downloaded and waiting for a restart.
 */
export function mediaUpdateText(status: MediaStatus, label: (category: string) => string): string | null {
  if (!status.supported || status.error || status.progress) return null;
  const staged = status.staged ?? [];
  const names = (status.packs ?? [])
    .filter((p) => p.state === "update" && !staged.includes(p.category))
    .map((p) => label(p.category));
  if (!names.length) return null;
  return names.length === 1
    ? `A media update is available: ${names[0]}.`
    : `Media updates are available: ${list(names)}.`;
}
