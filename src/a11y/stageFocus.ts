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
 * Focus the stage again even when it already has focus, so the screen reader
 * hears a fresh focus event. NVDA ignores one from a window that isn't in
 * front, and until it hears one it stays in browse mode, with the arrows and
 * Page Down its own while the page says the stage has focus. Only for a key
 * the user pressed to get back in (Tab), never on a scene change.
 */
export function refocusStage(el: HTMLElement | null): void {
  if (!el || isModalOpen()) return;
  if (document.activeElement === el) el.blur();
  el.focus({ preventScroll: true });
}

/**
 * The scene keys (Page Down / Page Up, Ctrl+Right / Ctrl+Left) change scene
 * only while the stage itself holds focus.
 *
 * The router cancels the browser default as soon as a registered spec matches,
 * so this has to be decided BEFORE the handler runs — see Shortcut.shouldHandle.
 * Anywhere else those keys keep their own meanings: Page Down scrolls a
 * dialog, and Ctrl+arrows move a word at a time in a field.
 */
export function stageHasFocus(stage: HTMLElement | null): boolean {
  return !!stage && document.activeElement === stage;
}

/**
 * True when nothing but the stage can take focus from Tab. In the scene loop
 * that is the normal case: the L-bar and the tickers are deliberately not tab
 * stops. Tab there would leave focus on <body>, which drops a screen reader
 * out of the application silently.
 */
export function stageIsOnlyTabStop(stage: HTMLElement): boolean {
  const others = document.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  return [...others].every((el) => el === stage || el.closest("[inert]") !== null);
}
