import { useEffect, useRef, useState } from "react";
import { FieldError } from "./FieldError";
import { ModalDialog } from "./ModalDialog";
import { placeFromCoordinates, resolveZipToPlace, type CoordinateField } from "../../core/places/zipLookup";
import type { Place } from "../../core/types";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";

interface Props {
  open: boolean;
  announcer: AnnouncementQueue;
  /** Called with the resolved place once the user commits a ZIP. The caller
   *  persists it (PlacesStore.completeFirstRun) and starts the app. */
  onComplete: (place: Place) => void;
}

/**
 * First-run location setup.
 *
 * Shown once, on a fresh install (or a browser profile that has never used
 * the app), before the scene cycle starts. Until the user picks a home
 * location there is nothing meaningful to forecast, so this dialog is
 * deliberately NOT dismissable — Escape and backdrop clicks re-state the
 * requirement instead of closing. That is the difference between this and
 * every other modal in the app.
 *
 * Blind-first details:
 *   - The prompt is announced through the assertive channel on open, so the
 *     user hears what is being asked without hunting for it.
 *   - ModalDialog moves focus to the ZIP field (first focusable child) and
 *     marks the rest of the app inert.
 *   - A failure is shown under the form and tied to the field at fault with
 *     aria-invalid and aria-describedby. It is spoken once: by the announcer
 *     when focus is already on that field, or by the screen reader reading
 *     the field when focus moves to it. (It used to be role="alert" as well
 *     as announced, so it was heard twice.)
 *   - Not a trap when offline: the ZIP lookup is a web service, so the
 *     dialog also takes coordinates typed by hand, and in the desktop app
 *     it has a Quit button.
 *   - The resolved city/state is spoken back on success, so a mistyped ZIP
 *     that still resolves is caught by ear.
 */
export function FirstRunSetup({ open, announcer, onComplete }: Props) {
  const [mode, setMode] = useState<"zip" | "coords">("zip");
  const [zip, setZip] = useState("");
  const [coords, setCoords] = useState({ lat: "", lon: "", city: "", state: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "zip" | CoordinateField; message: string } | null>(null);
  const announcedRef = useRef(false);
  const fieldRefs = useRef<Partial<Record<"zip" | CoordinateField, HTMLInputElement | null>>>({});
  // Focus goes to the new form's first field after the mode switch renders.
  const focusAfterRender = useRef<"zip" | CoordinateField | null>(null);
  const canQuit = typeof window !== "undefined" && typeof window.awc?.quit === "function";

  useEffect(() => {
    if (!open) {
      announcedRef.current = false;
      return;
    }
    if (announcedRef.current) return;
    announcedRef.current = true;
    void announcer.announce(
      "Welcome to Accessible Weather Center. Before we start, enter your five digit ZIP code " +
        "to set your home location, then press Enter. You can change it later by pressing M for favorites.",
      "ui"
    );
  }, [open, announcer]);

  useEffect(() => {
    const f = focusAfterRender.current;
    if (!f) return;
    focusAfterRender.current = null;
    fieldRefs.current[f]?.focus();
  });

  /** Show the error against its field and say it once. Moving focus to the
   *  field makes the screen reader read it with the field; if focus is
   *  already there, nothing would, so the announcer does. */
  const fail = (field: "zip" | CoordinateField, message: string) => {
    setError({ field, message });
    const el = fieldRefs.current[field];
    if (el && document.activeElement !== el) focusAfterRender.current = field;
    else void announcer.announce(message, "ui");
  };

  const submitZip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = zip.trim();
    if (trimmed.length !== 5) {
      fail("zip", "Enter all five digits of your ZIP code.");
      return;
    }
    setBusy(true);
    setError(null);
    void announcer.announce(`Looking up ZIP ${trimmed}.`, "polite");
    try {
      const place = await resolveZipToPlace(trimmed);
      void announcer.announce(
        `Home set to ${place.name}, ${place.state}. Loading your forecast.`,
        "ui"
      );
      onComplete(place);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Lookup failed.";
      setBusy(false);
      fail("zip", `${msg} Try another ZIP code, or choose Enter coordinates instead.`);
    }
  };

  const submitCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const r = placeFromCoordinates(coords);
    if ("field" in r) {
      fail(r.field, r.message);
      return;
    }
    setError(null);
    void announcer.announce(`Home set to ${r.place.name}, ${r.place.state}. Loading your forecast.`, "ui");
    onComplete(r.place);
  };

  const switchTo = (next: "zip" | "coords") => {
    // Not mid-lookup: its answer would land on a form that's gone.
    if (busy) return;
    setMode(next);
    setError(null);
    focusAfterRender.current = next === "zip" ? "zip" : "lat";
  };

  /** Escape / backdrop: restate the requirement rather than closing. There
   *  is no usable app state behind this dialog on a fresh install. */
  const refuseClose = () => {
    void announcer.announce(
      `A home location is required. Enter a ZIP code, or choose Enter coordinates instead.${canQuit ? " To leave, choose Quit." : ""}`,
      "ui"
    );
  };

  const ERROR_ID = "awc-firstrun-error";
  const fieldProps = (field: "zip" | CoordinateField, help?: string) => ({
    ref: (el: HTMLInputElement | null) => { fieldRefs.current[field] = el; },
    "aria-invalid": error?.field === field ? true : undefined,
    "aria-describedby": [help, error?.field === field ? ERROR_ID : null].filter(Boolean).join(" ") || undefined,
  });
  const inputStyle = {
    padding: "8px 12px",
    fontSize: "1.1rem",
    background: "var(--ws-bg-mid)",
    color: "var(--ws-text)",
    border: "1px solid var(--ws-accent)"
  };
  const invalidStyle = (field: "zip" | CoordinateField) =>
    error?.field === field ? { border: "2px solid var(--ws-alert, #ff6b6b)" } : {};
  const setCoord = (k: CoordinateField) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setCoords({ ...coords, [k]: e.target.value });
    if (error?.field === k) setError(null);
  };

  return (
    <ModalDialog open={open} onClose={refuseClose} labelledBy="awc-firstrun-heading" minWidth={520}>
      <h2 id="awc-firstrun-heading" style={{ marginTop: 0 }}>
        Welcome to Accessible Weather Center
      </h2>
      <p style={{ color: "var(--ws-text-dim)" }}>
        Enter your US ZIP code, or the coordinates of where you are, to set your home location. Everything the app reports —
        conditions, forecasts, radar, and alerts — is based on this location. You can change
        it at any time by pressing <kbd>M</kbd> for favorites.
      </p>
      {/* noValidate on both forms: the ZIP field's pattern would otherwise make
          Enter on a short ZIP show Chromium's own tooltip, which screen readers
          barely reach, and never run submitZip to say what's wrong. */}
      {mode === "zip" ? (
        <form onSubmit={submitZip} noValidate style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
          <label htmlFor="awc-firstrun-zip">ZIP code:</label>
          <input
            id="awc-firstrun-zip"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            pattern="\d{5}"
            maxLength={5}
            value={zip}
            // Not `disabled`: disabling the focused field drops focus to
            // <body>, and the screen reader goes with it. readOnly keeps focus
            // here; `submit` already refuses a second lookup while busy.
            readOnly={busy}
            onChange={(e) => {
              setZip(e.target.value.replace(/\D/g, "").slice(0, 5));
              if (error) setError(null);
            }}
            placeholder="12345"
            {...fieldProps("zip", "awc-firstrun-help")}
            style={{ ...inputStyle, width: 120, ...invalidStyle("zip") }}
          />
          <button type="submit" aria-disabled={busy || zip.length !== 5} style={{ padding: "8px 16px", opacity: busy || zip.length !== 5 ? 0.6 : 1 }}>
            {busy ? "Looking up…" : "Continue"}
          </button>
        </form>
      ) : (
        <form onSubmit={submitCoords} noValidate style={{ marginTop: 16 }}>
          {/* The legend is read as focus enters, so the switch from the ZIP
              form is said along with the first field. */}
          <fieldset style={{ border: "1px solid var(--ws-accent)", padding: 12, margin: 0 }}>
          <legend>Home location by coordinates</legend>
          <p id="awc-firstrun-coords-help" style={{ marginTop: 0 }}>
            All four are needed. Decimal degrees; west of Greenwich is negative, so all of the US is.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "max-content 14em", gap: 8, alignItems: "center" }}>
            <label htmlFor="awc-firstrun-lat">Latitude:</label>
            <input id="awc-firstrun-lat" type="text" required inputMode="decimal" value={coords.lat} onChange={setCoord("lat")}
              placeholder="39.74" {...fieldProps("lat", "awc-firstrun-coords-help")} style={{ ...inputStyle, ...invalidStyle("lat") }} />
            <label htmlFor="awc-firstrun-lon">Longitude:</label>
            <input id="awc-firstrun-lon" type="text" required inputMode="decimal" value={coords.lon} onChange={setCoord("lon")}
              placeholder="-104.99" {...fieldProps("lon", "awc-firstrun-coords-help")} style={{ ...inputStyle, ...invalidStyle("lon") }} />
            <label htmlFor="awc-firstrun-city">City:</label>
            <input id="awc-firstrun-city" type="text" required autoComplete="address-level2" value={coords.city} onChange={setCoord("city")}
              {...fieldProps("city")} style={{ ...inputStyle, ...invalidStyle("city") }} />
            <label htmlFor="awc-firstrun-state">State:</label>
            <input id="awc-firstrun-state" type="text" required autoComplete="address-level1" maxLength={2} value={coords.state} onChange={setCoord("state")}
              placeholder="CO" {...fieldProps("state")} style={{ ...inputStyle, width: 80, ...invalidStyle("state") }} />
          </div>
          </fieldset>
          <button type="submit" style={{ padding: "8px 16px", marginTop: 12 }}>Continue</button>
        </form>
      )}
      {mode === "zip" && (
        <span id="awc-firstrun-help" className="sr-only">
          Enter a five digit United States ZIP code and press Enter to set your home location.
        </span>
      )}
      {error ? (
        <FieldError id={ERROR_ID}>{error.message}</FieldError>
      ) : null}
      <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
        <button type="button" aria-disabled={busy || undefined} onClick={() => switchTo(mode === "zip" ? "coords" : "zip")} style={{ padding: "6px 12px", opacity: busy ? 0.6 : 1 }}>
          {mode === "zip" ? "Enter coordinates instead" : "Use a ZIP code instead"}
        </button>
        {canQuit && (
          <button type="button" onClick={() => void window.awc?.quit()} style={{ padding: "6px 12px" }}>
            Quit
          </button>
        )}
      </div>
    </ModalDialog>
  );
}
