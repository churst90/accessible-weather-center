import { useEffect, useRef, useState } from "react";
import type { Place, Observation } from "../../core/types";
import type { WeatherService } from "../../core/weather/WeatherService";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import type { PlacesStore } from "../../core/places/PlacesStore";
import { isActivatable, isEditable } from "../../a11y/KeyboardRouter";
import { isModalOpen } from "../../a11y/modality";
import { withPosition } from "../../a11y/withPosition";
import { resolveZipToPlace } from "../../core/places/zipLookup";
import { FieldError } from "../semantic/FieldError";

interface Props {
  places: readonly Place[];
  weather: WeatherService;
  announcer: AnnouncementQueue;
  store: PlacesStore;
  active: boolean;
  /** Called when the user presses Enter to commit a place as the active
   *  location and return to the scene cycle. */
  onDrillIn: (place: Place) => void;
  /** Whether discussions are told at home (a setting), for D on home.
   *  A getter, so it's read when D is pressed, not when the list rendered. */
  homeDiscussions: () => boolean;
  /** Whether storm outlooks, hurricanes, river floods and earthquakes are
   *  told at home (settings), for O, H, R and E on home. */
  homeOutlooks: () => boolean;
  homeTropical: () => boolean;
  homeRivers: () => boolean;
  homeQuakes: () => boolean;
}

/**
 * Favorites mode: a flat focusable list of saved places. Up/Down walks the
 * list and announces conditions at the focused place. A ZIP entry field at
 * the top adds new places. Enter drills into the focused place — setting it
 * as home and switching back to the scene cycle so the full app reflects the
 * new location. A turns warnings on or off for the focused favorite (off
 * until turned on; home always has them, see FavoriteAlertWatcher), and D
 * mesoscale discussions (off until turned on; home's are a setting, see
 * DiscussionWatcher), O storm outlooks (the same, see OutlookWatcher), and
 * E earthquakes (the same, see QuakeWatcher).
 *
 * The entry/exit announcement is handled by the toggle shortcut in App.tsx,
 * not here — that way the user hears the transition immediately on M press,
 * even if this component is still mounting.
 */
export function PlacesMode({ places, weather, announcer, store, active, onDrillIn, homeDiscussions, homeOutlooks, homeTropical, homeRivers, homeQuakes }: Props) {
  const [focusIdx, setFocusIdx] = useState(0);
  const [obs, setObs] = useState<Record<string, Observation | null>>({});
  const obsRef = useRef(obs);
  obsRef.current = obs;
  const [zipInput, setZipInput] = useState("");
  const [adding, setAdding] = useState(false);
  // Shown under the field as well as spoken: a sighted user, or a screen
  // reader user who missed the announcement, had no other way to find it.
  const [zipError, setZipError] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const spokenIdRef = useRef<string | null>(null);

  // Focus the list on entry, so the screen reader reads the selected place
  // from aria-activedescendant and can read it again. Before the announce
  // effect below, which checks where focus is.
  useEffect(() => {
    if (active) listRef.current?.focus();
  }, [active]);

  // Clamp focus into range on activation or when the list shrinks.
  useEffect(() => {
    if (!active) return;
    setFocusIdx((i) => Math.min(Math.max(0, i), Math.max(0, places.length - 1)));
  }, [active, places.length]);

  // Announce the focused place, then fill in its conditions.
  //
  // This used to announce nothing until getObservation() resolved, so every
  // arrow press was answered by silence for as long as the network took —
  // and on a cold list, by several places' worth of readouts arriving at
  // once in whatever order the requests happened to finish. Name first,
  // immediately, on the interrupting navigation channel; the temperature
  // follows only if we didn't already have it cached and the user is still
  // sitting on that place.
  useEffect(() => {
    if (!active) {
      spokenIdRef.current = null;
      return;
    }
    const place = places[focusIdx];
    if (!place) return;
    const known = obsRef.current[place.id];
    // With the list focused the screen reader reads the option itself;
    // saying it here as well read every place twice.
    // Nor when the list changed but not the place: adding a ZIP or turning
    // warnings on re-ran this, and the place's name cut off the confirmation.
    if (document.activeElement !== listRef.current && spokenIdRef.current !== place.id) {
      announcer.announce(describePlace(place, known ?? null), "navigation");
    }
    spokenIdRef.current = place.id;
    if (known !== undefined) return;
    let cancelled = false;
    void weather.getObservation(place).then((o) => {
      if (cancelled) return;
      setObs((prev) => ({ ...prev, [place.id]: o }));
      announcer.announce(describePlace(place, o), "navigation");
    }).catch(() => { /* the name was already spoken; nothing to add */ });
    return () => {
      cancelled = true;
    };
    // `obs` is read through a ref on purpose: including it would re-run this
    // effect (and re-announce) the moment its own fetch stored a result.
    // Reading through the ref is why no disable directive is needed here —
    // the rule cannot see a dependency, and there genuinely isn't one.
  }, [focusIdx, active, places, weather, announcer]);

  // Arrow key handling — only while this mode is active. Bail out when the
  // ZIP input is focused so the user can type digits without hijacking.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (isModalOpen()) return;
      if (isEditable(e.target)) return;
      // The letter keys and Delete only bare and once: Ctrl+A is select-all
      // and Alt+letter belongs to the menu or the screen reader, and a held A
      // flipped the setting and spoke on every repeat, a held Delete removed
      // place after place.
      const bare = !e.ctrlKey && !e.altKey && !e.metaKey;
      const once = bare && !e.repeat;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const last = places.length - 1;
        const next =
          e.key === "ArrowDown" ? Math.min(focusIdx + 1, last)
          : e.key === "ArrowUp" ? Math.max(focusIdx - 1, 0)
          : e.key === "Home" ? 0
          : last;
        if (e.repeat && next === focusIdx) {
          // A held arrow stopped at an end: said once, on the press.
        } else if (places.length === 0) {
          void announcer.announce("No places saved. Press Z to add a ZIP code.", "navigation");
        } else if (next === focusIdx) {
          // At an end, or with one place, nothing moves, so the screen
          // reader has nothing new to read: say the place again, or the
          // press sounds dropped.
          const p = places[next];
          void announcer.announce(withPosition(describePlace(p, obsRef.current[p.id] ?? null), next, places.length), "navigation");
        } else {
          setFocusIdx(next);
        }
      } else if ((e.key === "z" || e.key === "Z") && bare) {
        e.preventDefault();
        zipInputRef.current?.focus();
      } else if (e.key === "Enter") {
        // Enter on the Add button is the button's click. Taking it here
        // cancelled the click and opened the highlighted place instead.
        if (isActivatable(e.target)) return;
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        onDrillIn(p);
      } else if ((e.key === "a" || e.key === "A") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(`${p.name}, ${p.state} is home. Home always gets warnings.`, "ui");
          return;
        }
        const on = !p.watchAlerts;
        store.setWatchAlerts(p.id, on);
        void announcer.announce(
          on
            ? `Warnings on for ${p.name}, ${p.state}. You'll hear warnings there as well as at home.`
            : `Warnings off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "d" || e.key === "D") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(
            `${p.name}, ${p.state} is home. Discussions at home are ${homeDiscussions() ? "on" : "off"}. Change that in Settings, under Discussions.`,
            "ui"
          );
          return;
        }
        const on = !p.watchDiscussions;
        store.setWatchDiscussions(p.id, on);
        void announcer.announce(
          on
            ? `Discussions on for ${p.name}, ${p.state}. You'll hear mesoscale discussions that cover it.`
            : `Discussions off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "f" || e.key === "F") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        const on = !p.watchAfd;
        store.setWatchAfd(p.id, on);
        void announcer.announce(
          on
            ? `Forecast discussions on for ${p.name}, ${p.state}. While the app is running, you'll hear when its office issues a new one, and which sections changed. T reads them.`
            : `Forecast discussions off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "e" || e.key === "E") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(
            `${p.name}, ${p.state} is home. Earthquakes at home are ${homeQuakes() ? "on" : "off"}. Change that in Settings, under Earthquakes.`,
            "ui"
          );
          return;
        }
        const on = !p.watchQuakes;
        store.setWatchQuakes(p.id, on);
        void announcer.announce(
          on
            ? `Earthquakes on for ${p.name}, ${p.state}. You'll hear of earthquakes near it, at the size and distance set in Settings.`
            : `Earthquakes off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "o" || e.key === "O") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(
            `${p.name}, ${p.state} is home. Storm outlooks at home are ${homeOutlooks() ? "on" : "off"}. Change that, and fire weather outlooks, in Settings, under Storm and fire outlooks.`,
            "ui"
          );
          return;
        }
        const on = !p.watchOutlooks;
        store.setWatchOutlooks(p.id, on);
        void announcer.announce(
          on
            ? `Storm outlooks on for ${p.name}, ${p.state}. You'll hear the Storm Prediction Center's severe risk there for the next three days, its fire weather risk for the next two, and each change. Nothing is said while there's no risk.`
            : `Storm outlooks off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "h" || e.key === "H") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(
            `${p.name}, ${p.state} is home. Hurricanes at home are ${homeTropical() ? "on" : "off"}. Change that in Settings, under Hurricanes.`,
            "ui"
          );
          return;
        }
        const on = !p.watchTropical;
        store.setWatchTropical(p.id, on);
        void announcer.announce(
          on
            ? `Hurricanes on for ${p.name}, ${p.state}. You'll hear of a hurricane or tropical storm forecast to come within 500 miles, and as it nears or changes. Nothing is said while none is near.`
            : `Hurricanes off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "r" || e.key === "R") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        if (p.isHome) {
          void announcer.announce(
            `${p.name}, ${p.state} is home. River floods at home are ${homeRivers() ? "on" : "off"}. Change that in Settings, under River and coastal floods.`,
            "ui"
          );
          return;
        }
        const on = !p.watchRivers;
        store.setWatchRivers(p.id, on);
        void announcer.announce(
          on
            ? `River floods on for ${p.name}, ${p.state}. You'll hear when a river or tide gauge within 15 miles floods or is forecast to, when that worsens, and when it's over. Nothing is said while none is.`
            : `River floods off for ${p.name}, ${p.state}.`,
          "ui"
        );
      } else if ((e.key === "Delete" || e.key === "Backspace") && once) {
        e.preventDefault();
        const p = places[focusIdx];
        if (!p) return;
        store.remove(p.id);
        void announcer.announce(`${p.name} removed.`, "ui");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, places, focusIdx, store, announcer, onDrillIn, homeDiscussions, homeOutlooks, homeTropical, homeRivers, homeQuakes]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding) return;
    const zip = zipInput.trim();
    if (zip.length !== 5) {
      setZipError("Enter all five digits of the ZIP code.");
      void announcer.announce("Enter all five digits of the ZIP code.", "ui");
      return;
    }
    setZipError(null);
    setAdding(true);
    try {
      const place = await resolveZipToPlace(zip);
      // Avoid clobbering a matching manual entry with the same id.
      store.upsert(place);
      setZipInput("");
      void announcer.announce(
        `Added ${place.name}, ${place.state} for ZIP ${zip}.`,
        "ui"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error.";
      setZipError(`Could not add ZIP ${zip}. ${msg}`);
      void announcer.announce(`Could not add ZIP ${zip}. ${msg}`, "ui");
    } finally {
      setAdding(false);
    }
  };

  return (
    <section aria-label="Favorites">
      {/* The list's description is the short, unchanging part: NVDA reads a
          description again when it changes, and the whole key list on every
          focus was too much. Shift+F1 says every key; the count is for the eye. */}
      <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>
        {places.length} favorite{places.length === 1 ? "" : "s"}.{" "}
        <span id="awc-places-help">
          Up and down arrows walk your places; Enter makes one home. Shift+F1 says every key here.
        </span>
      </p>
      {/* noValidate: the field's pattern would otherwise make Enter on a short
          ZIP show the browser's own tooltip and never reach handleAdd. */}
      <form
        onSubmit={handleAdd}
        noValidate
        style={{ display: "flex", gap: 8, marginBottom: 16, alignItems: "center" }}
      >
        <label htmlFor="awc-zip-input" style={{ color: "var(--ws-text)" }}>
          Add by ZIP:
        </label>
        <input
          id="awc-zip-input"
          ref={zipInputRef}
          type="text"
          inputMode="numeric"
          pattern="\d{5}"
          maxLength={5}
          value={zipInput}
          onChange={(e) => {
            setZipInput(e.target.value.replace(/\D/g, "").slice(0, 5));
            setZipError(null);
          }}
          // Not `disabled`, which would drop focus to <body> mid-lookup.
          // handleAdd refuses a second submit while one is in flight.
          readOnly={adding}
          placeholder="12345"
          style={{
            padding: "6px 10px",
            background: "var(--ws-bg-mid)",
            color: "var(--ws-text)",
            border: zipError ? "2px solid var(--ws-alert, #ff6b6b)" : "1px solid var(--ws-accent)",
            width: 100
          }}
          aria-invalid={zipError ? true : undefined}
          aria-describedby={zipError ? "awc-zip-help awc-zip-error" : "awc-zip-help"}
        />
        <button type="submit" aria-disabled={adding || zipInput.length !== 5} style={{ padding: "6px 12px", opacity: adding || zipInput.length !== 5 ? 0.6 : 1 }}>
          {adding ? "Adding…" : "Add"}
        </button>
        <span id="awc-zip-help" className="sr-only">
          Enter a five digit US ZIP code and press Add to save the location.
        </span>
      </form>
      {zipError && (
        <FieldError id="awc-zip-error">{zipError}</FieldError>
      )}
      {/* DECISION, do not undo: this container must get NO keydown handler of
          its own. Arrow handling stays in the window-level listener above; a
          per-container handler would double-fire against it. */}
      <ul
        ref={listRef}
        className="ws-list"
        role="listbox"
        aria-label="Favorite places"
        aria-describedby="awc-places-help"
        tabIndex={0}
        aria-activedescendant={places[focusIdx] ? `place-${places[focusIdx].id}` : undefined}
      >
        {places.map((p, i) => (
          <li
            key={p.id}
            id={`place-${p.id}`}
            className="ws-list-row"
            role="option"
            aria-selected={i === focusIdx}
            data-focused={i === focusIdx}
          >
            <span className="ws-list-row-name">
              {p.isHome ? <><span aria-hidden="true">★ </span><span className="sr-only">Home: </span></> : ""}
              {p.name}, {p.state}
              {switchesText(p) ? <span className="ws-list-row-tag">{switchesText(p)}</span> : null}
            </span>
            <span className="ws-list-row-detail">
              {obs[p.id]?.temperatureF != null ? `${obs[p.id]!.temperatureF}°F` : "…"}
              {obs[p.id]?.conditionText ? ` · ${obs[p.id]!.conditionText}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a place has switched on, after its name: ", warnings on",
 *  ", warnings and mesoscale discussions on", ", warnings, mesoscale
 *  discussions and forecast discussions on". Each says its own kind, so the
 *  two discussions are told apart. Home shows only forecast discussions:
 *  its warnings are always on, and its mesoscale discussions, storm
 *  outlooks, hurricanes and earthquakes are settings. */
export function switchesText(place: Place): string {
  // Home always gets warnings, and its discussions are a setting.
  const on = [
    !place.isHome && place.watchAlerts && "warnings",
    !place.isHome && place.watchDiscussions && "mesoscale discussions",
    place.watchAfd && "forecast discussions",
    !place.isHome && place.watchOutlooks && "storm outlooks",
    !place.isHome && place.watchTropical && "hurricanes",
    !place.isHome && place.watchRivers && "river floods",
    !place.isHome && place.watchQuakes && "earthquakes"
  ].filter((x): x is string => !!x);
  if (on.length === 0) return "";
  return `, ${on.length === 1 ? on[0] : `${on.slice(0, -1).join(", ")} and ${on[on.length - 1]}`} on`;
}

function describePlace(place: Place, obs: Observation | null): string {
  const name = `${place.name}, ${place.state}${switchesText(place)}`;
  if (!obs) return `${name}. Loading.`;
  const temp = obs.temperatureF != null ? `${obs.temperatureF} degrees` : "temperature unavailable";
  const cond = obs.conditionText ?? "conditions unavailable";
  return `${name}. ${cond}. ${temp}.`;
}
