import { useRef, useState } from "react";
import type { Place } from "../../core/types";
import { cleanLabel, LABEL_MAX, nameTaken, townName } from "../../core/places/placeName";
import { FieldError } from "../semantic/FieldError";
import { ModalDialog } from "../semantic/ModalDialog";

interface Props {
  place: Place;
  places: readonly Place[];
  /** The name to keep, or null to go back to the town's. */
  onSave: (label: string | null) => void;
  onCancel: () => void;
  /** Says why a name was refused; focus stays in the field. */
  onRefuse: (reason: string) => void;
}

/** N in Favorites: what to call a place. Mounted while it's open. */
export function NamePlaceDialog({ place, places, onSave, onCancel, onRefuse }: Props) {
  const [text, setText] = useState(place.label ?? "");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const town = townName(place);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const label = cleanLabel(text);
    const taken = label && nameTaken(places, place.id, label);
    if (taken) {
      const reason = taken.label?.toLowerCase() === label.toLowerCase()
        ? `You already call ${townName(taken)} ${taken.label}. Choose another name.`
        : `${townName(taken)} is another of your places. Choose another name.`;
      setError(reason);
      onRefuse(reason);
      inputRef.current?.focus();
      return;
    }
    onSave(label === town ? null : label);
  };

  return (
    <ModalDialog open onClose={onCancel} labelledBy="awc-name-title" minWidth={360}>
      <h2 id="awc-name-title" style={{ marginTop: 0 }}>Name {town}</h2>
      <form onSubmit={save} noValidate>
        <label htmlFor="awc-name-input" style={{ display: "block", marginBottom: 4 }}>Name:</label>
        <input
          id="awc-name-input"
          ref={inputRef}
          type="text"
          autoComplete="off"
          maxLength={LABEL_MAX}
          value={text}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "awc-name-error awc-name-help" : "awc-name-help"}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "6px 10px",
            background: "var(--ws-bg-mid)",
            color: "var(--ws-text)",
            border: error ? "2px solid var(--ws-alert, #ff6b6b)" : "1px solid var(--ws-accent)"
          }}
        />
        {error && <FieldError id="awc-name-error">{error}</FieldError>}
        <p id="awc-name-help" style={{ color: "var(--ws-text-dim)" }}>Leave empty to use {town}.</p>
        <button type="submit" style={{ padding: "6px 12px", marginRight: 8 }}>Save</button>
        <button type="button" onClick={onCancel} style={{ padding: "6px 12px" }}>Cancel</button>
      </form>
    </ModalDialog>
  );
}
