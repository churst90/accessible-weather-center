import { isModalOpen } from "./modality";

/**
 * Put DOM focus on the role="application" stage.
 *
 * Why this exists at all: role="application" does nothing until focus is
 * inside the element carrying it. Nothing in this app was focusable outside
 * the dialogs and the ZIP input, so focus sat on <body> for the whole session,
 * NVDA never left browse mode, and the app's own shortcuts were being eaten by
 * the screen reader — `n` ran skip-block, the digits ran heading quick-nav,
 * and the arrows drove the virtual cursor instead of useArrowList/useArrowGrid.
 * The app half-worked, which is worse than failing outright, because the cause
 * is invisible.
 *
 * Why it is NOT called on every scene change: <main> and the application
 * wrapper are one stable DOM node for the whole session — the frame is
 * reconciled, never remounted — so focus placed here SURVIVES an auto-advance
 * unaided. Re-focusing on each advance would buy nothing and cost a spoken
 * focus event every 8-18 seconds on top of the narration the same commit
 * already emits. Worse, scheduler.interrupt() bumps the scene token from the
 * alert watcher regardless of view mode, so a severe-weather interrupt would
 * rip the caret out of the ZIP field mid-entry.
 *
 * So: on user-initiated navigation, unconditionally. On a scene token change,
 * only to RECOVER focus that was actually lost.
 */
export function focusStage(el: HTMLElement | null, opts: { onlyIfLost?: boolean } = {}): void {
  if (!el) return;
  // A dialog owns the keyboard. Checked explicitly rather than relying on
  // `inert`, because the rotation keeps running behind Settings and Help.
  if (isModalOpen()) return;

  const active = document.activeElement as HTMLElement | null;
  const lost = !active || active === document.body || !active.isConnected;
  if (!lost) {
    if (opts.onlyIfLost) return;
    if (active!.closest('[role="dialog"]')) return;
    // Never steal a caret.
    if (active!.matches("input, textarea, select") || active!.isContentEditable) return;
  }
  // preventScroll: .ws-stage is overflow:auto in the L-bar layout, and
  // focusing must not scroll the scene out from under the user.
  el.focus({ preventScroll: true });
}

/**
 * Tab means "next scene" only while the stage itself holds focus.
 *
 * The router cancels the browser default as soon as a registered spec matches,
 * so this has to be decided BEFORE the handler runs — see Shortcut.shouldHandle.
 * Anywhere other than the stage, Tab has to keep meaning "next control", or
 * focus is trapped.
 */
export function tabBelongsToScenes(stage: HTMLElement | null): boolean {
  return !!stage && document.activeElement === stage;
}
