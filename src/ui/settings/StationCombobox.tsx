import { useEffect, useMemo, useRef, useState } from "react";
import type { NwrStation } from "../../audio/nwrStations";
import { stateName } from "../../core/states";
import { FieldError } from "../semantic/FieldError";

/**
 * The Weather Radio call-sign field: an editable combobox with a list of
 * stations, after the WAI-ARIA APG's "list autocomplete" pattern.
 *
 * It replaces a <datalist>, which Chromium draws as a popup screen readers
 * can't reliably reach, never says how many stations match, and filters by
 * the call sign alone. Here:
 *
 *   - Typing filters by call sign or by city and state, "KEC" or "Denver".
 *   - Down and Up walk the matches; the focused one is aria-activedescendant,
 *     so focus never leaves the text field. Enter chooses it, Escape closes
 *     the list (and only a second Escape closes Settings).
 *   - The match count is said in a polite status, after a pause in typing
 *     so it doesn't talk over each letter.
 *   - What's typed becomes the call sign only when it is one: a station in
 *     the list, or something shaped like a call sign (KEC49, WNG676,
 *     KEC55_2). Typing "Denver" and leaving filters, it doesn't save
 *     "DENVER", and the field says so and is marked invalid. The refusal is
 *     also said: Enter leaves focus in the field, where a changed
 *     description isn't re-read, and a blur has already moved on.
 */

/** NWR call signs: K or W, two or three letters, two or three digits, and
 *  a weatherUSA suffix for a second mount at one transmitter. */
const CALL_SIGN = /^[KW][A-Z]{2,3}\d{2,3}(_[A-Z0-9]+)?$/;

interface Props {
  id: string;
  value: string | null;
  stations: NwrStation[];
  onChange: (callSign: string | null) => void;
  /** Ids of help text the field also reads. */
  describedBy?: string;
}

/** "El Paso, TX, Spanish". */
function placeOf(s: NwrStation): string {
  return [s.city || "place not known", s.state, s.only].filter(Boolean).join(", ");
}

export function StationCombobox({ id, value, stations, onChange, describedBy }: Props) {
  const [text, setText] = useState(value ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The refusal, said once through a status of its own. The count's status
  // empties when the list closes, which Enter and blur both do.
  const [refusal, setRefusal] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${id}-list`;
  const errorId = `${id}-error`;
  const optionId = (i: number) => `${id}-opt-${i}`;

  // A change from elsewhere (a reset, another window) shows here, unless
  // the user is mid-edit in this field.
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(value ?? "");
  }, [value]);

  const query = text.trim().toUpperCase();
  // Collapsed when nothing matches: "expanded" with no list to reach is a
  // promise the field can't keep. The count still says why.
  // Call signs that start with what's typed, then places with a word that
  // does: "KE" is KEB98 and KEC49, not WaKEfield.
  const matches = useMemo(() => {
    if (!query) return stations;
    const bySign = stations.filter((s) => s.callSign.toUpperCase().startsWith(query));
    const word = new RegExp(`(^|[\\s,])${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
    const byPlace = stations.filter((s) => !bySign.includes(s) && word.test(`${placeOf(s)} ${stateName(s.state)}`.toUpperCase()));
    return [...bySign, ...byPlace];
  }, [query, stations]);
  const expanded = open && matches.length > 0;

  // The count waits for a pause in typing, so it is said once, not per key.
  useEffect(() => {
    if (!open) {
      setStatus("");
      return;
    }
    const t = setTimeout(() => {
      const n = matches.length;
      setStatus(
        n === 0
          ? "No stations match. You can still type a call sign."
          : `${n} ${n === 1 ? "station matches" : "stations match"}. Use the arrow keys to choose.`
      );
    }, 600);
    return () => clearTimeout(t);
  }, [open, matches.length]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [id, open, active]);

  const choose = (s: NwrStation) => {
    setText(s.callSign);
    setOpen(false);
    setActive(-1);
    setError(null);
    onChange(s.callSign.toUpperCase());
  };

  /** Save what's typed if it is a call sign; otherwise show and say why not. */
  const commitTyped = () => {
    const t = text.trim().toUpperCase();
    if (!t) {
      setError(null);
      if (value !== null) onChange(null);
      return;
    }
    if (stations.some((s) => s.callSign.toUpperCase() === t) || CALL_SIGN.test(t)) {
      setError(null);
      setText(t);
      if (t !== value) onChange(t);
      return;
    }
    const msg = `${text.trim()} isn't a call sign, so it wasn't saved. Choose a station from the list, or type one such as KEC49.`;
    setError(msg);
    // Empty first, so the same refusal twice is said twice.
    setRefusal("");
    setTimeout(() => setRefusal(msg), 50);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const last = matches.length - 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(e.altKey || last < 0 ? -1 : 0);
      } else if (last >= 0) {
        setActive(Math.min(active + 1, last));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(last);
      } else if (last >= 0) {
        setActive(Math.max(active - 1, 0));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (expanded && active >= 0 && matches[active]) choose(matches[active]);
      else {
        setOpen(false);
        commitTyped();
      }
    } else if (e.key === "Escape" && expanded) {
      // ModalDialog lets an open combobox have this Escape (it checks
      // aria-expanded), so stop it here before the app's own Escape.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div style={{ position: "relative", display: "inline-block", verticalAlign: "top", width: 320, maxWidth: "100%" }}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={[describedBy, error ? errorId : null].filter(Boolean).join(" ") || undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder="Blank for the nearest to home"
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(-1);
          setError(null);
          setRefusal("");
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
          commitTyped();
        }}
        style={{ width: "100%", boxSizing: "border-box", ...(error ? { border: "2px solid var(--ws-alert, #ff6b6b)" } : {}) }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Weather Radio stations"
        hidden={!expanded}
        // Clicking the list's scrollbar or padding would blur the field and
        // save what's half typed.
        onMouseDown={(e) => e.preventDefault()}
        style={{
          position: "absolute",
          zIndex: 1,
          left: 0,
          right: 0,
          maxHeight: 220,
          overflowY: "auto",
          margin: 0,
          padding: 0,
          listStyle: "none",
          background: "var(--ws-bg-mid)",
          color: "var(--ws-text)",
          border: "1px solid var(--ws-accent)"
        }}
      >
        {expanded &&
          matches.map((s, i) => (
            <li
              key={s.callSign}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              // mousedown would blur the field and commit what's typed
              // before the click chooses the station.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(s)}
              style={{
                padding: "4px 8px",
                cursor: "pointer",
                // The panel's own pair, inverted, so it holds the theme's
                // contrast; the accent was a light cyan under white text. The
                // outline is for forced colours, which drop the fill.
                outline: i === active ? "2px solid var(--ws-text)" : undefined,
                outlineOffset: -2,
                background: i === active ? "var(--ws-text)" : undefined,
                color: i === active ? "var(--ws-bg-mid)" : undefined
              }}
            >
              <strong>{s.callSign}</strong>, {placeOf(s)}
            </li>
          ))}
      </ul>
      <span role="status" className="sr-only">{status}</span>
      <span role="status" className="sr-only">{refusal}</span>
      {error && (
        <FieldError id={errorId}>{error}</FieldError>
      )}
    </div>
  );
}
