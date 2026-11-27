/**
 * Desktop notifications through the Electron bridge, and whether they are
 * getting through.
 *
 * A tray user's only warning is the toast and the app's tone, so a toast the
 * system drops has to be noticed somewhere. Main reports each one: shown,
 * refused, or no word either way (some Linux daemons never confirm). A
 * refusal is kept here until a later toast is confirmed shown, and the window
 * shows it the next time the user opens it. Nothing is raised or focused.
 */

export interface DesktopNotification {
  title: string;
  body: string;
  urgency: "critical" | "normal";
  /** True for alerts: the app plays its own tone, and the OS chime would double it. */
  silent: boolean;
}

export type NotifyResult =
  | { ok: true; confirmed: boolean }
  | { ok: false; reason: string };

let problem: string | null = null;
const listeners = new Set<(p: string | null) => void>();

/** The last refusal, in words for the user, or null. */
export function notificationProblem(): string | null {
  return problem;
}

export function onNotificationProblem(fn: (p: string | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setProblem(p: string | null): void {
  if (p === problem) return;
  problem = p;
  for (const fn of listeners) fn(p);
}

/** Forget the current problem without proof it is fixed: the user dismissed it. */
export function dismissNotificationProblem(): void {
  setProblem(null);
}

/** True when there is a desktop to notify: Electron, not the browser build. */
export function canNotify(): boolean {
  return typeof window !== "undefined" && typeof window.awc?.notify === "function";
}

/**
 * Show one notification. Resolves to null when there is no bridge (the web
 * build), which is not a failure: a browser tab has no tray to hide in.
 */
export async function sendDesktopNotification(n: DesktopNotification): Promise<NotifyResult | null> {
  if (!canNotify()) return null;
  let result: NotifyResult;
  try {
    result = await window.awc!.notify(n);
  } catch {
    result = { ok: false, reason: "the app could not reach its notification service" };
  }
  if (!result.ok) setProblem(`Desktop notifications may not be working. Last problem: ${result.reason}.`);
  else if (result.confirmed) setProblem(null);
  return result;
}
