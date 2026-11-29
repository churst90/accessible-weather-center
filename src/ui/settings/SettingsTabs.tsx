export interface SettingsTab {
  id: string;
  label: string;
}

/** The ids a tab and its panel share, so each names the other. */
export const tabId = (id: string) => `awc-settings-tab-${id}`;
export const panelId = (id: string) => `awc-settings-panel-${id}`;

/**
 * Move focus to a tab, marked selected first. Focused before React marks it,
 * NVDA said the tab as not selected, then again a moment later as selected:
 * every tab change was heard twice. React's own render then writes the
 * same values.
 */
export function focusTab(id: string): void {
  const el = document.getElementById(tabId(id));
  if (!el) return;
  el.closest('[role="tablist"]')?.querySelectorAll('[role="tab"]').forEach((t) => {
    t.setAttribute("aria-selected", String(t === el));
  });
  el.focus();
}

interface Props {
  tabs: readonly SettingsTab[];
  selected: string;
  onSelect(id: string): void;
}

/**
 * Settings' tabs, as a screen reader knows them: one Tab stop, the arrows
 * (either pair) move between tabs and show each at once, Home and End go to
 * the first and last. Control+Tab and Control+Page Down from anywhere in
 * Settings are SettingsPanel's.
 *
 * The selected tab is where Settings opens (data-autofocus, ModalDialog), so
 * a screen reader starts with which section it's in and how many there are.
 */
export function SettingsTabs({ tabs, selected, onSelect }: Props) {
  function go(index: number) {
    const t = tabs[(index + tabs.length) % tabs.length];
    focusTab(t.id);
    onSelect(t.id);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === selected);
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1
      : e.key === "Home" ? 0
      : e.key === "End" ? tabs.length - 1
      : null;
    if (to === null || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    go(to);
  }

  return (
    <div
      role="tablist"
      aria-label="Settings sections"
      onKeyDown={onKeyDown}
      style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 16, borderBottom: "1px solid var(--ws-accent)" }}
    >
      {tabs.map((t) => {
        const on = t.id === selected;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={on}
            aria-controls={panelId(t.id)}
            tabIndex={on ? 0 : -1}
            {...(on ? { "data-autofocus": "" } : {})}
            onClick={() => onSelect(t.id)}
            style={{
              padding: "6px 12px",
              border: "1px solid var(--ws-accent)",
              borderBottom: on ? "3px solid var(--ws-text)" : "1px solid var(--ws-accent)",
              background: on ? "var(--ws-accent)" : "transparent",
              color: on ? "var(--ws-bg-mid)" : "var(--ws-text)",
              fontWeight: on ? "bold" : "normal"
            }}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
