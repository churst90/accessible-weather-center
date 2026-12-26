import { useEffect, useRef, useState } from "react";
import type { Place } from "../../core/types";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import { isModalOpen } from "../../a11y/modality";
import { fullName } from "../../core/places/placeName";

export interface ReportSection {
  title: string;
  paragraphs: string[];
  /** Too long to read in one go: Enter reads a paragraph of it. */
  long?: boolean;
}

export interface Report {
  place: Place;
  sections: ReportSection[];
}

/** What one report is called, and what it says of itself. */
export interface ReportText {
  /** Starts the elements' ids: "sky" gives "sky-title". */
  id: string;
  /** "Tonight's sky", the view's name and the start of its title. */
  title: string;
  /** The same inside a sentence: "tonight's sky". */
  name: string;
  /** "Couldn't work out tonight's sky", before "for Moore, OK." */
  failed: string;
  /** With no places saved, without how to leave. */
  noPlaces: string;
  /** "S or Escape to return." */
  leave: string;
  /** What Enter does: "Enter reads a section". */
  enter: string;
  /** Where the report comes from, shown under the title. */
  sources: string;
  /** On arrival, read the first section's first paragraph too. */
  readFirst?: boolean;
}

export interface ReportReaderProps {
  places: readonly Place[];
  announcer: AnnouncementQueue;
  active: boolean;
  /** The first visit this session: the entry says the keys. */
  first: boolean;
  onIntroduced?: () => void;
}

interface Props extends ReportReaderProps {
  source: { report(place: Place): Promise<Report> };
  text: ReportText;
}

type Load =
  | { status: "loading" }
  | { status: "ready"; report: Report }
  | { status: "error" };

/** A section, and a paragraph in it, -1 the heading. */
interface Cursor {
  s: number;
  u: number;
}

/** Home first, then the favorites. */
function inOrder(places: readonly Place[]): Place[] {
  return [...places.filter((p) => p.isHome), ...places.filter((p) => !p.isHome)];
}

/** The keys, as said on the first visit. */
export function reportKeys(t: ReportText): string {
  return `Up and down arrows for sections, left and right for paragraphs, ${t.enter}, Page Down and Page Up for the next place. ${t.leave}`;
}

/** A title inside a sentence: only its first letter drops, so "Storms on
 *  Monday" keeps its Monday. */
const lower = (title: string) => title.charAt(0).toLowerCase() + title.slice(1);

const READER_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "PageUp", "PageDown", "[", "]"]);

function arrival(sec: ReportSection, i: number, count: number): string {
  const n = sec.paragraphs.length;
  return `${sec.title}, section ${i + 1} of ${count}, ${n} paragraph${n === 1 ? "" : "s"}.`;
}

/**
 * A report for each place, home and then the favorites, as sections of
 * paragraphs: tonight's sky (S) and the storm and fire outlooks (O).
 *
 * The keys are the forecast discussion's: Up and Down by section, Left and
 * Right by paragraph, Home and End, Enter for a whole section, Page Down
 * and Up (or ] and [) for the next place. Each press is spoken on the
 * navigation channel while focus stays on the reader, the place it's at
 * marked and scrolled to; the text is headings and paragraphs, so browse
 * mode reads it as a page.
 */
export function ReportReader({ places, source, text, announcer, active, first, onIntroduced }: Props) {
  const unitId = (s: number, u: number) => `${text.id}-s${s}${u < 0 ? "" : `-u${u}`}`;
  const noPlaces = `${text.noPlaces} ${text.leave}`;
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
    const l = inOrder(places);
    setList(l);
    setPlaceIdx(0);
    if (l.length === 0) {
      announcer.announce(noPlaces, "ui");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const place = list[placeIdx] ?? null;

  useEffect(() => {
    if (!active || !place) return;
    let live = true;
    setLoad({ status: "loading" });
    move({ s: 0, u: -1 });
    announcer.announce(`Loading ${text.name} for ${fullName(place)}.`, "ui");
    source.report(place).then(
      (report) => {
        if (!live) return;
        setLoad({ status: "ready", report });
        const keys = firstRef.current ? ` ${reportKeys(text)}` : "";
        const where = listRef.current.length > 1 ? `, ${placeIdxRef.current + 1} of ${listRef.current.length}` : "";
        const s0 = report.sections[0];
        const opening = s0 && text.readFirst && s0.paragraphs.length > 0 ? ` ${s0.paragraphs[0]}` : "";
        announcer.announce(`${text.title} for ${fullName(place)}${where}.${keys} ${s0 ? arrival(s0, 0, report.sections.length) : ""}${opening}`.trim(), "ui");
        if (firstRef.current) onIntroduced?.();
        firstRef.current = false;
      },
      () => {
        if (!live) return;
        setLoad({ status: "error" });
        announcer.announce(`${text.failed} for ${fullName(place)}. Enter to try again.`, "ui");
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, place, retry]);

  useEffect(() => {
    document.getElementById(unitId(cursor.s, cursor.u))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          say(noPlaces);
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
            say(`End of ${lower(sec.title)}.${next ? ` Down arrow for ${lower(next.title)}.` : " That's the last section."}`);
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
          if (sec.long && sec.paragraphs.length > 0) {
            const u = Math.max(c.u, 0);
            move({ s: c.s, u });
            say(sec.paragraphs[u]);
          } else {
            say(`${sec.title}. ${sec.paragraphs.join(" ")}`);
          }
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, announcer]);

  return (
    <div className="ws-afd" ref={rootRef} role="group" aria-label={text.title} aria-describedby={`${text.id}-hint`} tabIndex={-1}>
      <p id={`${text.id}-hint`} className="ws-afd-hint">
        Up and down arrows for sections, left and right for paragraphs, {text.enter}.
        {list.length > 1 ? " Page Down and Page Up for the next place." : ""}
      </p>
      {list.length === 0 ? (
        <p className="ws-map-nav-empty">{text.noPlaces}</p>
      ) : load.status === "loading" ? (
        <p className="ws-map-nav-empty">Loading {text.name}{place ? ` for ${fullName(place)}` : ""}.</p>
      ) : load.status === "error" ? (
        <p className="ws-map-nav-empty">{text.failed}{place ? ` for ${fullName(place)}` : ""}. Press Enter to try again.</p>
      ) : (
        <article className="ws-afd-text" aria-labelledby={`${text.id}-title`}>
          <header className="ws-afd-head">
            <h3 id={`${text.id}-title`} className="ws-afd-title">{text.title}, {fullName(load.report.place)}</h3>
            <p className="ws-afd-meta">{text.sources}</p>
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
