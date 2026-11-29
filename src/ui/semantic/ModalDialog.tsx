import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pushModal, popModal } from "../../a11y/modality";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Runs on Escape, before onClose. The capture handler below keeps Escape
   *  from the app's own "stop talking" key, so the caller silences speech
   *  here instead. */
  onEscape?: () => void;
  /** The `aria-labelledby` id on the dialog's heading. */
  labelledBy: string;
  children: ReactNode;
  /** Minimum width of the inner card. Default 480. */
  minWidth?: number;
  /** Opacity of the backdrop. Default 0.75. */
  backdropOpacity?: number;
}

/**
 * Accessible modal shell used by the Settings panel and Help dialog.
 *
 * Responsibilities:
 *   1. Render to a React Portal attached to document.body so the dialog is
 *      a DOM sibling of `#root`, not a descendant of the `role="application"`
 *      scene region. NVDA's dialog context switch relies on this — when a
 *      dialog opens inside an application region, the screen reader may
 *      not realize it needs to leave focus mode on the scene.
 *   2. Move keyboard focus into the dialog on open, then restore it to the
 *      previously-focused element on close. Without this, NVDA remains on
 *      the scene and pressing Enter/Tab talks to the scene, not the dialog.
 *   3. Mark `#root` inert while the dialog is open so background controls
 *      can't be Tab-reached or activated by assistive tech.
 *   4. Trap Tab / Shift+Tab within the dialog: Tab from the last focusable
 *      wraps to the first; Shift+Tab from the first wraps to the last.
 *   5. Handle Escape with capture + stopImmediatePropagation so the global
 *      KeyboardRouter doesn't ALSO fire its Escape handler and exit a
 *      Favorites / Map Nav view mode that happens to be active underneath.
 *
 * Callers render their own heading (with id === labelledBy) and form
 * controls as children. First interactive control gets initial focus.
 */
export function ModalDialog({
  open,
  onClose,
  onEscape,
  labelledBy,
  children,
  minWidth = 480,
  backdropOpacity = 0.75,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  // Callers pass inline arrows, so onClose changes on every App render. Keyed
  // on it, the effect re-ran on each scene advance and yanked focus back to
  // the first control mid-typing.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!open) return;

    // Tell window-level key listeners (KeyboardRouter, arrow-nav hooks)
    // that a modal owns the keyboard — `inert` blocks focus but not their
    // window keydown handlers.
    pushModal();

    // Remember what was focused before the dialog opened so we can restore it.
    previousFocusRef.current = (document.activeElement as HTMLElement) ?? null;

    // Move focus into the dialog. Prefer what the dialog marks
    // data-autofocus (a heading, so reading starts at the top), then the
    // first interactive control (button, input, select, textarea,
    // [tabindex]); fall back to the dialog container itself with a
    // programmatic tabindex of -1.
    const dialog = dialogRef.current;
    if (dialog) {
      const firstFocusable = dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog.querySelector<HTMLElement>(
        FOCUSABLE_SELECTOR
      );
      if (firstFocusable) {
        firstFocusable.focus();
      } else {
        dialog.tabIndex = -1;
        dialog.focus();
      }
    }

    // Mark the main app inert so background controls aren't reachable by
    // Tab or screen-reader navigation while the dialog is open. `inert` is
    // supported natively in Chromium (Electron) without any polyfill.
    // Inert after focus has moved, never before. Made inert while it holds
    // focus, the stage loses it to <body> first, and a screen reader hears
    // two focus changes: Settings and its first control were read twice.
    const root = document.getElementById("root");
    if (root) root.setAttribute("inert", "");

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // An open combobox list takes the first Escape to close itself; it
        // stops the event there. Closing Settings with its list open lost
        // what was being typed.
        const t = e.target as HTMLElement | null;
        if (t?.getAttribute?.("role") === "combobox" && t.getAttribute("aria-expanded") === "true") return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onEscapeRef.current?.();
        onCloseRef.current();
        return;
      }
      // Control+Tab is a dialog's own (Settings' sections), not a move.
      if (e.key === "Tab" && !e.ctrlKey) {
        trapTab(e, dialog);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });

    return () => {
      popModal();
      window.removeEventListener("keydown", onKey, { capture: true });
      if (root) root.removeAttribute("inert");
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === "function") {
        try { prev.focus(); } catch { /* element may have been unmounted */ }
      }
      previousFocusRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  const markup = (
    <div
      role="dialog"
      // NO aria-modal="true", deliberately. Blink implements it by pruning
      // the accessibility tree outside the dialog's subtree — which would
      // prune the aria-live regions along with everything else, and those
      // now live outside #root precisely so a dialog cannot silence them.
      // `inert` on #root (below) already delivers what aria-modal was here
      // for: nothing outside the dialog is focusable, clickable or reachable
      // by AT navigation. Unlike aria-modal, it is scoped to a subtree we
      // choose, so #awc-live stays exposed. See AnnouncementRegion.
      aria-labelledby={labelledBy}
      ref={dialogRef}
      style={{
        position: "fixed",
        inset: 0,
        background: `rgba(0,0,0,${backdropOpacity})`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
      onClick={(e) => {
        // Click on the backdrop (not the card) closes the dialog, matching
        // the behavior of most native modal implementations.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "var(--ws-bg-mid)",
          border: "2px solid var(--ws-accent)",
          padding: "24px 32px",
          minWidth,
          maxHeight: "85vh",
          overflow: "auto",
          color: "var(--ws-text)",
        }}
      >
        {children}
      </div>
    </div>
  );

  return createPortal(markup, document.body);
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), ' +
  'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapTab(e: KeyboardEvent, dialog: HTMLDivElement | null): void {
  if (!dialog) return;
  const focusables = Array.from(
    dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0 && el.offsetParent !== null);
  if (focusables.length === 0) {
    e.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (e.shiftKey) {
    if (active === first || !dialog.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else {
    if (active === last || !dialog.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }
}
