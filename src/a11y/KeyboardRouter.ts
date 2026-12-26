import { isModalOpen } from "./modality";

/**
 * Centralized keyboard shortcut registry. Components register intent (e.g.
 * "next scene") with a key spec; the router resolves what fires on a given
 * keydown. Centralizing this lets us:
 *   - Show one help dialog listing every shortcut.
 *   - Detect conflicts at registration time.
 *   - Cleanly disable shortcuts when a modal opens.
 */

export interface Shortcut {
  id: string;
  description: string;
  keys: string;
  group: string;
  handler: () => void;
  /**
   * Consulted BEFORE preventDefault. Return false to let the browser have the
   * key untouched.
   *
   * This exists because the router used to preventDefault every registered
   * spec the moment it matched, and `Tab` is a registered spec. The handler's
   * own `if (viewMode !== "scenes") return;` guard ran too late to matter: the
   * default was already cancelled. `isEditable` exempted the ZIP input, so the
   * bug hid until focus reached the Add button next to it — at which point Tab
   * and Shift+Tab were both swallowed and focus was stuck on that button with
   * Escape (which leaves the mode entirely) the only way out. That is a WCAG
   * 2.1.2 keyboard trap, and it gets worse the moment anything else in the app
   * becomes focusable.
   */
  shouldHandle?: (e: KeyboardEvent) => boolean;
}

export class KeyboardRouter {
  private shortcuts = new Map<string, Shortcut>();
  private enabled = true;

  register(s: Shortcut): () => void {
    const key = normalizeKeySpec(s.keys);
    if (this.shortcuts.has(key)) {
      throw new Error(`Keyboard conflict: '${s.keys}' already bound to ${this.shortcuts.get(key)!.id}`);
    }
    this.shortcuts.set(key, s);
    return () => {
      this.shortcuts.delete(key);
    };
  }

  list(): Shortcut[] {
    return [...this.shortcuts.values()];
  }

  /**
   * Turn the single-character shortcuts off (WCAG 2.1.4's "turn off" bullet).
   *
   * Scoped to CHARACTER shortcuts on purpose. Disabling everything would also
   * kill Tab, Shift+Tab and Escape — none of which are in 2.1.4's scope, and
   * Escape is the app's only "stop talking" key. An off-switch that makes the
   * app less operable fails 2.1.1 to satisfy 2.1.4.
   */
  setEnabled(on: boolean): void {
    this.enabled = on;
  }

  attach(target: Window | HTMLElement = window): () => void {
    const onKey = (raw: Event) => {
      // A modal owns the keyboard: shortcuts must not fire while focus sits
      // on modal buttons/checkboxes. (The modal consumes Escape itself in
      // capture phase before this listener ever sees it.)
      if (isModalOpen()) return;
      const e = raw as KeyboardEvent;
      // When the user is typing in an editable field (ZIP input, settings
      // inputs, etc.), do not consume keystrokes. Only Escape bubbles
      // through so the user can still close modals, and the keys that type
      // nothing: the function keys (Shift+F1 says the keys from the ZIP field
      // too) and Ctrl with the number row (Ctrl+1 leaves Favorites from it).
      if (
        isEditable(e.target) && e.key !== "Escape" && !/^F\d{1,2}$/.test(e.key)
        && !(e.ctrlKey && !e.altKey && !e.metaKey && /^Digit[0-9]$/.test(e.code))
      ) return;
      const spec = specFromEvent(e);
      if (!this.enabled && isCharacterShortcut(spec)) return;
      const hit = this.shortcuts.get(spec);
      if (!hit) return;
      if (hit.shouldHandle && !hit.shouldHandle(e)) return;
      e.preventDefault();
      hit.handler();
    };
    target.addEventListener("keydown", onKey);
    return () => target.removeEventListener("keydown", onKey);
  }
}

/** A single printable character with no ctrl/alt/meta — the scope of WCAG
 *  2.1.4. "shift+1" and " " count; "Tab", "Escape" and "ctrl+m" do not. */
function isCharacterShortcut(spec: string): boolean {
  if (/^(ctrl|alt|meta)\+/.test(spec)) return false;
  const key = spec.split("+").pop()!;
  return key.length === 1;
}

export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

/** A control whose own Enter is a click. A window-level Enter handler must
 *  leave these alone, or it cancels the click and does something else. */
export function isActivatable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "BUTTON" || el.tagName === "A" || el.getAttribute("role") === "button";
}

function normalizeKeySpec(spec: string): string {
  return spec
    .toLowerCase()
    .split("+")
    // `|| p` keeps Space: " " is a key, and trimming it to "" made the
    // off-switch miss it (isCharacterShortcut saw a zero-length key).
    .map((p) => p.trim() || p)
    .sort((a, b) => weight(a) - weight(b))
    .join("+");
}

function weight(token: string): number {
  if (token === "ctrl") return 0;
  if (token === "alt") return 1;
  if (token === "shift") return 2;
  if (token === "meta") return 3;
  return 10;
}

function specFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  const keyName = eventKeyName(e);
  // Shifted punctuation (?, !, ~, …) already encodes the shift in the
  // character itself — "?" IS Shift+/ on a US layout. Including "shift"
  // in the spec made such shortcuts unmatchable: "?" registered as "?"
  // but the event built "shift+?". Letters and digits keep the modifier
  // (shift+a and shift+1 are distinct, deliberate specs).
  const shiftedSymbol =
    e.shiftKey && keyName.length === 1 && !/[a-z0-9 ]/.test(keyName);
  if (e.ctrlKey) parts.push("ctrl");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey && !shiftedSymbol) parts.push("shift");
  if (e.metaKey) parts.push("meta");
  parts.push(keyName);
  return normalizeKeySpec(parts.join("+"));
}

/** Resolve the key name for a KeyboardEvent. Shift+digit on US layouts
 *  produces symbols (!@#$%^&*()) via `e.key`; we normalize those back to
 *  the underlying digit by reading `e.code` so callers can register
 *  predictable specs like "shift+1". */
function eventKeyName(e: KeyboardEvent): string {
  if (e.shiftKey && /^(Digit|Numpad)[0-9]$/.test(e.code)) {
    return e.code.replace(/^(Digit|Numpad)/, "");
  }
  // Unshifted and with Ctrl by the key too: on a French keyboard the number
  // row types "&" and "é" unshifted. The number row only: with Num Lock off
  // the keypad's 1 is End, and Ctrl+End must stay Ctrl+End.
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  return e.key.toLowerCase();
}
