import { useEffect, useRef, useState } from "react";
import type { Place } from "../../core/types";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import { isModalOpen } from "../../a11y/modality";
import type { SkyReport, SkySection } from "../../core/sky/SkyService";
import { fullName } from "../../core/places/placeName";

interface Props {
  places: readonly Place[];
  sky: { report(place: Place): Promise<SkyReport> };
  announcer: AnnouncementQueue;
  active: boolean;
  /** The first visit this session: the entry says the keys. */
  first: boolean;
  onIntroduced?: () => void;
}

type Load =
  | { status: "loading" }
  | { status: "ready"; report: SkyReport }
  | { status: "error" };

/** A section, and a paragraph in it, -1 the heading. */
interface Cursor {
  s: number;
  u: number;
}

const unitId = (s: number, u: number) => (u < 0 ? `sky-s${s}` : `sky-s${s}-u${u}`);

/** Home first, then the favorites. */
function skyPlaces(places: readonly Place[]): Place[] {
  return [...places.filter((p) => p.isHome), ...places.filter((p) => !p.isHome)];
}

export const SKY_KEYS =
  "Up and down arrows for sections, left and right for paragraphs, Enter reads a section, Page Down and Page Up for the next place. S or Escape to return.";

const NO_PLACES = "Set a home location first: tonight's sky is worked out for your places. S or Escape to return.";
const READER_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "PageUp", "PageDown", "[", "]"]);

function arrival(sec: SkySection, i: number, count: number): string {
  const n = sec.paragraphs.length;
  return `${sec.title}, section ${i + 1} of ${count}, ${n} paragraph${n === 1 ? "" : "s"}.`;
}

/**
 * Tonight's sky, S from the scenes: the night, the moon and clouds, the
 * planets, what's coming up, the aurora and the space station, for home
 * and then each favorite.
 *
 * The keys are the forecast discussion's: Up and Down by section, Left and
 * Right by paragraph, Home and End, Enter for a whole section, Page Down
 * and Up (or ] and [) for the next place. Each press is spoken on the
 * navigation channel while focus stays on the reader, the place it's at
 * marked and scrolled to; the text is headings and paragraphs, so browse
 * mode reads it as a page.
 */
export function SkyReader({ places, sky, announcer, active, first, onIntroduced }: Props) {
  const [list, setList] = useState<Place[]>([]);
  const [placeIdx, setPlaceIdx] = useState(0);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [cursor, setCursor] = useState<Cursor>({ s: 0, u: -1 });
  const [retry, setRetry] = useState(0);
  const cursorRef = useRef(cursor);
  const loadRef = useRef(load);
  loadRef.current = load;
  const listRef = useRef(list);
  listRef.current = list;
  const placeIdxRef = useRef(placeIdx);
  placeIdxRef.current = placeIdx;
  const firstRef = useRef(first);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const move = (c: Cursor) => {
    cursorRef.current = c;
    setCursor(c);
  };

  // On entry: the places, read once; a favorite added meanwhile is there next time.
  useEffect(() => {
    if (!active) return;
    rootRef.current?.focus();
    const l = skyPlaces(places);
    setList(l);
    setPlaceIdx(0);
    if (l.length === 0) {
      announcer.announce(NO_PLACES, "ui");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const place = list[placeIdx] ?? null;

  useEffect(() => {
    if (!active || !place) return;
    let live = true;
    setLoad({ status: "loading" });
    move({ s: 0, u: -1 });
    announcer.announce(`Loading tonight's sky for ${fullName(place)}.`, "ui");
    sky.report(place).then(
      (report) => {
        if (!live) return;
        setLoad({ status: "ready", report });
        const keys = firstRef.current ? ` ${SKY_KEYS}` : "";
        const where = listRef.current.length > 1 ? `, ${placeIdxRef.current + 1} of ${listRef.current.length}` : "";
        const s0 = report.sections[0];
        announcer.announce(`Tonight's sky for ${fullName(place)}${where}.${keys} ${s0 ? arrival(s0, 0, report.sections.length) : ""}`.trim(), "ui");
        if (firstRef.current) onIntroduced?.();
        firstRef.current = false;
      },
      () => {
        if (!live) return;
        setLoad({ status: "error" });
        announcer.announce(`Couldn't work out tonight's sky for ${fullName(place)}. Enter to try again.`, "ui");
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, place, retry]);

  useEffect(() => {
    document.getElementById(unitId(cursor.s, cursor.u))?.scrollIntoView?.({ block: "nearest" });
  }, [cursor]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (isModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.matches?.("input, textarea, select"))) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (target?.closest?.('button, a[href], [role="button"]')) return;
      const say = (t: string) => announcer.announce(t, "navigation");

      const ps = listRef.current;
      if (ps.length === 0) {
        if (READER_KEYS.has(e.key)) {
          e.preventDefault();
          say(NO_PLACES);
        }
        return;
      }
      if (e.key === "PageDown" || e.key === "PageUp" || e.key === "]" || e.key === "[") {
        e.preventDefault();
        const next = placeIdxRef.current + (e.key === "PageDown" || e.key === "]" ? 1 : -1);
        if (ps.length <= 1) {
          say(`Only ${fullName(ps[0])} is listed. To add places, press M from the scenes for Favorites.`);
        } else if (next < 0 || next >= ps.length) {
          say(`${fullName(ps[placeIdxRef.current])}, ${placeIdxRef.current + 1} of ${ps.length}.`);
        } else {
          setPlaceIdx(next);
        }
        return;
      }

      const l = loadRef.current;
      if (l.status !== "ready") {
        if (e.key === "Enter" && l.status === "error") {
          e.preventDefault();
          setRetry((n) => n + 1);
        }
        return;
      }
      const sections = l.report.sections;
      const c = cursorRef.current;
      const sec = sections[c.s];
      if (!sec) return;

      switch (e.key) {
        case "ArrowDown":
        case "ArrowUp": {
          e.preventDefault();
          const to = c.s + (e.key === "ArrowDown" ? 1 : -1);
          if (to < 0 || to >= sections.length) {
            move({ s: c.s, u: -1 });
            say(`${to < 0 ? "First" : "Last"} section. ${arrival(sec, c.s, sections.length)}`);
          } else {
            move({ s: to, u: -1 });
            say(arrival(sections[to], to, sections.length));
          }
          return;
        }
        case "Home":
        case "End": {
          e.preventDefault();
          const to = e.key === "Home" ? 0 : sections.length - 1;
          move({ s: to, u: -1 });
          say(arrival(sections[to], to, sections.length));
          return;
        }
        case "ArrowRight": {
          e.preventDefault();
          if (c.u + 1 < sec.paragraphs.length) {
            move({ s: c.s, u: c.u + 1 });
            say(sec.paragraphs[c.u + 1]);
          } else {
            const next = sections[c.s + 1];
            say(`End of ${sec.title.toLowerCase()}.${next ? ` Down arrow for ${next.title.toLowerCase()}.` : " That's the last section."}`);
          }
          return;
        }
        case "ArrowLeft": {
          e.preventDefault();
          if (c.u > 0) {
            move({ s: c.s, u: c.u - 1 });
            say(sec.paragraphs[c.u - 1]);
          } else {
            move({ s: c.s, u: -1 });
            say(arrival(sec, c.s, sections.length));
          }
          return;
        }
        case "Enter": {
          e.preventDefault();
          say(`${sec.title}. ${sec.paragraphs.join(" ")}`);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, announcer]);

  return (
    <div className="ws-afd ws-sky" ref={rootRef} role="group" aria-label="Tonight's sky" aria-describedby="sky-hint" tabIndex={-1}>
      <p id="sky-hint" className="ws-afd-hint">
        Up and down arrows for sections, left and right for paragraphs, Enter reads a section.
        {list.length > 1 ? " Page Down and Page Up for the next place." : ""}
      </p>
      {list.length === 0 ? (
        <p className="ws-map-nav-empty">Set a home location first: tonight's sky is worked out for your places.</p>
      ) : load.status === "loading" ? (
        <p className="ws-map-nav-empty">Loading tonight's sky{place ? ` for ${fullName(place)}` : ""}.</p>
      ) : load.status === "error" ? (
        <p className="ws-map-nav-empty">Couldn't work out tonight's sky{place ? ` for ${fullName(place)}` : ""}. Press Enter to try again.</p>
      ) : (
        <article className="ws-afd-text" aria-labelledby="sky-title">
          <header className="ws-afd-head">
            <h3 id="sky-title" className="ws-afd-title">Tonight's sky, {fullName(load.report.place)}</h3>
            <p className="ws-afd-meta">
              Worked out for this place's latitude and longitude. Clouds from the National Weather Service, the aurora
              forecast from NOAA's Space Weather Prediction Center, the space station's orbit from CelesTrak.
            </p>
          </header>
          {load.report.sections.map((sec, i) => (
            <section key={i} className="ws-afd-section" aria-labelledby={unitId(i, -1)}>
              <h4 id={unitId(i, -1)} className="ws-afd-unit ws-afd-heading" data-focused={cursor.s === i && cursor.u === -1 ? "true" : undefined}>
                {sec.title}
              </h4>
              {sec.paragraphs.map((p, u) => (
                <p key={u} id={unitId(i, u)} className="ws-afd-unit" data-focused={cursor.s === i && cursor.u === u ? "true" : undefined}>
                  {p}
                </p>
              ))}
            </section>
          ))}
        </article>
      )}
    </div>
  );
}
