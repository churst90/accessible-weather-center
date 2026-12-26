import type { KeyboardRouter, Shortcut } from "../../a11y/KeyboardRouter";
import { ModalDialog } from "./ModalDialog";
import { CUE_GUIDE } from "../../audio/alertCues";
import { KEY_LISTS, RADAR_STORM_ROWS, SCENE_ROWS, VIEW_ROWS, mapNavListRows, type KeyRow } from "../../a11y/keyHelp";

/** A row of keys and what it does, capitalized for the table. */
const row = (r: KeyRow): string[] => [r.keys, r.does[0].toUpperCase() + r.does.slice(1)];

/** A view's rows without the Ctrl+number one: the router's list above has
 *  those, one by one, where they work. */
const own = (rows: KeyRow[]): string[][] => rows.filter((r) => !VIEW_ROWS.includes(r)).map(row);

interface Props {
  router: KeyboardRouter;
  open: boolean;
  onClose: () => void;
  /** Escape closes the dialog; this silences speech first. */
  onEscape?: () => void;
}

/**
 * Modal listing every keyboard shortcut, grouped. Reachable by F1, `?`
 * or the help button. Focus, Escape, Tab trap, portal, and
 * background inert live in ModalDialog.
 */
export function HelpDialog({ router, open, onClose, onEscape }: Props) {
  const groups = open ? groupBy(router.list(), (s) => s.group) : {};
  return (
    <ModalDialog open={open} onClose={onClose} onEscape={onEscape} labelledBy="awc-help-title" minWidth={520}>
      <h2 id="awc-help-title" style={{ marginTop: 0 }}>Keyboard shortcuts</h2>
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        Shift+F1 says just the keys for where you are, without opening this. If arrow
        keys don't move anything, your screen reader is in browse mode and is consuming
        them: press Tab to go back to the weather display, or switch to focus mode (NVDA
        and JAWS: Insert+Space), and they'll reach the app.
      </p>
      {Object.entries(groups).map(([group, items]) => (
        <section key={group} style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 8, color: "var(--ws-accent)" }}>{group}</h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {items.map((s) => (
              <li
                key={s.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "6px 0",
                  borderBottom: "1px solid rgba(255,255,255,0.1)"
                }}
              >
                <span style={{ fontFamily: "var(--ws-font-led)", color: "var(--ws-led)" }}>
                  {prettyKey(s.keys)}
                </span>
                <span>{s.description}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <KeyTable title="Inside a scene" rows={SCENE_ROWS.map(row)} />
      <KeyTable title="Inside Favorites (M)" rows={own(KEY_LISTS.places.rows)} />
      <KeyTable title="Inside Map Navigation (N): Storms, Rain and snow, Alerts, Discussions, Earthquakes, Storm reports" rows={own(mapNavListRows("item", "hear that one in full"))} />
      <KeyTable title="Inside Map Navigation: Storms" rows={own(RADAR_STORM_ROWS)} />
      <KeyTable title="Inside Map Navigation: Grid Explorer" rows={own(KEY_LISTS["mapnav-grid"].rows)} />
      <KeyTable title="Inside the forecasters' discussion (T)" rows={own(KEY_LISTS.reader.rows)} />
      <KeyTable title="Inside tonight's sky (S)" rows={own(KEY_LISTS.sky.rows)} />
      <KeyTable title="Inside the storm and fire outlooks (O)" rows={own(KEY_LISTS.outlooks.rows)} />
      {/* Not keys, but where people look to learn what the app's sounds
          mean. Settings has a button to hear each one. */}
      <KeyTable
        title="Alert sounds (hear each one in Settings)"
        rows={CUE_GUIDE.map((g) => [g.name, `${g.sound}. ${g.meaning}.`])}
      />
      <KeyTable
        title="Application"
        rows={[
          // Handled in the main process, so it works even with a dialog open.
          [/Mac/.test(navigator.platform) ? "Command+Q" : "Ctrl+Q", "Quit. Closing the window only hides the app to the system tray"]
        ]}
      />
      <button onClick={onClose} style={{ padding: "8px 16px", marginTop: 8 }}>
        Close (Esc)
      </button>
    </ModalDialog>
  );
}

/** A section of keys the KeyboardRouter doesn't know about: the mode- and
 *  scene-local ones handled by their own window listeners (keyHelp.ts). */
function KeyTable({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <section style={{ marginBottom: 16 }}>
      <h3 style={{ marginBottom: 8, color: "var(--ws-accent)" }}>{title}</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {rows.map(([k, d]) => (
          <li
            key={k}
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 0",
              borderBottom: "1px solid rgba(255,255,255,0.1)"
            }}
          >
            <span style={{ fontFamily: "var(--ws-font-led)", color: "var(--ws-led)" }}>{k}</span>
            <span>{d}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function groupBy<T>(items: T[], key: (t: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const item of items) {
    const k = key(item);
    if (!out[k]) out[k] = [];
    out[k].push(item);
  }
  return out;
}

function prettyKey(keys: string): string {
  return keys
    .split("+")
    .map((p) => KEY_NAMES[p.toLowerCase()] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)))
    .join(" + ");
}

/** Names as they are printed on a keyboard, and as a screen reader should say them. */
const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  pagedown: "Page Down",
  pageup: "Page Up",
  arrowright: "Right Arrow",
  arrowleft: "Left Arrow",
  arrowup: "Up Arrow",
  arrowdown: "Down Arrow",
  // Screen readers at their default punctuation level say nothing for a
  // bare comma or slash.
  ",": "Comma",
  "/": "Slash"
};

export type { Shortcut };
