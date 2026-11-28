import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Place } from "../../core/types";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import { isModalOpen } from "../../a11y/modality";
import type { Afd, AfdBlock, AfdSection } from "../../core/afd/afd";
import { sectionUnits } from "../../core/afd/afd";
import type { AfdStore } from "../../core/afd/AfdStore";
import {
  afdIntro, carriedOver, isStale, issuedText, sectionArrival, sectionHeading, sectionInFull, updatedText, ageText
} from "../../core/afd/afdSpeech";
import { formatLocalTime } from "../../core/time";
import { placesText } from "../../core/alerts/FavoriteAlertWatcher";

interface Props {
  places: readonly Place[];
  /** Fills in a place's forecast office when it isn't saved yet. */
  weather: { ensureGrid(place: Place): Promise<Place> };
  afds: Pick<AfdStore, "latest">;
  announcer: AnnouncementQueue;
  active: boolean;
  /** The first visit this session: the entry says the keys, and that the
   *  warnings are the authority. Later entries are short. */
  first: boolean;
  /** Called once the first entry's full introduction has been said. */
  onIntroduced?: () => void;
  now?: () => Date;
}

/** One forecast office and the places it covers. */
interface Office {
  id: string;
  places: Place[];
}

type Load =
  | { status: "loading" }
  | { status: "ready"; afd: Afd }
  | { status: "none" }
  | { status: "error" };

/** Where the reader is: a section, and a paragraph in it, -1 the heading. */
interface Cursor {
  s: number;
  u: number;
}

/** Home's office first, then each favorite's, once each. */
export async function officesFor(places: readonly Place[], weather: Props["weather"]): Promise<Office[]> {
  const ordered = [...places].sort((a, b) => Number(!!b.isHome) - Number(!!a.isHome));
  const ready = await Promise.all(ordered.map((p) => (p.nwsGrid ? p : weather.ensureGrid(p).catch(() => p))));
  const out: Office[] = [];
  for (const p of ready) {
    const id = p.nwsGrid?.office;
    if (!id) continue;
    const hit = out.find((o) => o.id === id);
    if (hit) hit.places.push(p);
    else out.push({ id, places: [p] });
  }
  return out;
}

const unitId = (s: number, u: number) => (u < 0 ? `afd-s${s}` : `afd-s${s}-u${u}`);

/**
 * The forecast-discussion reader, T from the scenes: the local office's
 * Area Forecast Discussion as sections and paragraphs.
 *
 * Up and Down move by section, Left and Right by paragraph, Home and End to
 * the first and last section, Enter reads a whole section, Page Down and Up
 * (or ] and [) to the next office among home's and the favorites'. Each
 * press is spoken on the navigation channel: focus stays on the reader and
 * the place it's at is marked and scrolled to, since a screen reader in
 * application mode may not read a plain paragraph that takes focus. The
 * text is real headings, paragraphs, lists and a table, so browse mode
 * (NVDA+Space, JAWS Insert+Z) reads it as a page.
 */
export function ReaderView({ places, weather, afds, announcer, active, first, onIntroduced, now = () => new Date() }: Props) {
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [officeIdx, setOfficeIdx] = useState(0);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [cursor, setCursor] = useState<Cursor>({ s: 0, u: -1 });
  const [retry, setRetry] = useState(0);
  const cursorRef = useRef(cursor);
  const loadRef = useRef(load);
  loadRef.current = load;
  const officesRef = useRef(offices);
  officesRef.current = offices;
  const officeIdxRef = useRef(officeIdx);
  officeIdxRef.current = officeIdx;
  const firstRef = useRef(first);
  // The entry says it's loading; a switch or retry names the office.
  const switchedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const office = offices?.[officeIdx] ?? null;
  const tz = office?.places[0]?.timeZone;

  const move = (c: Cursor) => {
    cursorRef.current = c;
    setCursor(c);
  };

  useEffect(() => {
    if (!active) return;
    rootRef.current?.focus();
    // Finding the offices and fetching can take a few seconds; say
    // something, or the key seems lost.
    announcer.announce("Loading the forecast discussion.", "ui");
    let live = true;
    void officesFor(places, weather).then((o) => {
      if (live) setOffices(o);
    });
    return () => {
      live = false;
    };
    // The places are read on entry; a favorite added meanwhile is there next time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Fetch the office's discussion, and say what it is.
  useEffect(() => {
    if (!active || !offices) return;
    const o = offices[officeIdx];
    if (!o) {
      setLoad({ status: "none" });
      announcer.announce(
        "No forecast office is known for your places yet. Check your connection, then press T twice to try again. T or Escape to return.",
        "ui"
      );
      return;
    }
    let live = true;
    setLoad({ status: "loading" });
    move({ s: 0, u: -1 });
    if (switchedRef.current) announcer.announce(`Loading the forecast discussion from the ${o.id} office.`, "ui");
    switchedRef.current = true;
    afds.latest(o.id).then(
      (afd) => {
        if (!live) return;
        if (!afd) {
          setLoad({ status: "none" });
          announcer.announce(`No forecast discussion from the ${o.id} office right now. Enter to try again.`, "ui");
          return;
        }
        setLoad({ status: "ready", afd });
        announcer.announce(afdIntro(afd, { timeZone: o.places[0]?.timeZone, now: now(), first: firstRef.current, places: o.places }), "ui");
        if (firstRef.current) onIntroduced?.();
        firstRef.current = false;
      },
      () => {
        if (!live) return;
        setLoad({ status: "error" });
        announcer.announce(`Couldn't load the forecast discussion from the ${o.id} office. Enter to try again.`, "ui");
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, offices, officeIdx, retry]);

  // The place the reader is at, in view.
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
      // A control that takes Enter and the arrows keeps them.
      if (target?.closest?.('button, a[href], [role="button"]')) return;
      // Left and Right scroll a wide table sideways once it has focus.
      const inTable = !!target?.closest?.(".ws-afd-table-wrap");
      if (inTable && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
      // Up, Down, Home and End leave the table for the reading, so Left and
      // Right step paragraphs again.
      if (inTable && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) rootRef.current?.focus();

      const os = officesRef.current ?? [];
      if (e.key === "PageDown" || e.key === "PageUp" || e.key === "]" || e.key === "[") {
        e.preventDefault();
        const dir = e.key === "PageDown" || e.key === "]" ? 1 : -1;
        const next = officeIdxRef.current + dir;
        if (os.length <= 1) {
          announcer.announce("Your places share one forecast office.", "navigation");
        } else if (next < 0 || next >= os.length) {
          const o = os[officeIdxRef.current];
          announcer.announce(`${o.id} office, ${officeIdxRef.current + 1} of ${os.length}.`, "navigation");
        } else {
          setOfficeIdx(next);
        }
        return;
      }

      const l = loadRef.current;
      if (l.status !== "ready") {
        if (e.key === "Enter" && (l.status === "error" || l.status === "none") && os.length > 0) {
          e.preventDefault();
          setRetry((n) => n + 1);
        }
        return;
      }
      const afd = l.afd;
      const tzNow = os[officeIdxRef.current]?.places[0]?.timeZone;
      const c = cursorRef.current;
      const sections = afd.sections;
      const sec = sections[c.s];
      if (!sec) return;
      const units = sectionUnits(sec);
      const say = (t: string) => announcer.announce(t, "navigation");

      switch (e.key) {
        case "ArrowDown":
        case "ArrowUp": {
          e.preventDefault();
          const to = c.s + (e.key === "ArrowDown" ? 1 : -1);
          if (to < 0 || to >= sections.length) {
            move({ s: c.s, u: -1 });
            say(`${to < 0 ? "First" : "Last"} section. ${sectionArrival(sec, afd, tzNow)}`);
          } else {
            move({ s: to, u: -1 });
            say(sectionArrival(sections[to], afd, tzNow));
          }
          return;
        }
        case "Home":
        case "End": {
          e.preventDefault();
          const to = e.key === "Home" ? 0 : sections.length - 1;
          move({ s: to, u: -1 });
          say(sectionArrival(sections[to], afd, tzNow));
          return;
        }
        case "ArrowRight": {
          e.preventDefault();
          if (c.u + 1 < units.length) {
            move({ s: c.s, u: c.u + 1 });
            say(units[c.u + 1]);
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
            say(units[c.u - 1]);
          } else {
            move({ s: c.s, u: -1 });
            say(sectionHeading(sec, afd, tzNow));
          }
          return;
        }
        case "Enter": {
          e.preventDefault();
          say(sectionInFull(sec, afd, tzNow));
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, announcer]);

  return (
    <div
      className="ws-afd"
      ref={rootRef}
      role="group"
      aria-label="Forecast discussion"
      aria-describedby="afd-hint"
      tabIndex={-1}
    >
      <p id="afd-hint" className="ws-afd-hint">
        Up and down arrows for sections, left and right for paragraphs, Enter reads a section.
        {offices && offices.length > 1 ? " Page Down and Page Up for the next office." : ""}
      </p>
      {offices && offices.length === 0 ? (
        <p className="ws-map-nav-empty">
          No forecast office is known for your places yet. Check your connection, then press T twice to try again.
        </p>
      ) : load.status === "loading" ? (
        <p className="ws-map-nav-empty">Loading the forecast discussion{office ? ` from the ${office.id} office` : ""}.</p>
      ) : load.status === "none" ? (
        <p className="ws-map-nav-empty">No forecast discussion from the {office?.id} office right now. Press Enter to try again.</p>
      ) : load.status === "error" ? (
        <p className="ws-map-nav-empty">Couldn't load the forecast discussion from the {office?.id} office. Press Enter to try again.</p>
      ) : (
        <AfdText afd={load.afd} cursor={cursor} tz={tz} now={now()} office={office} />
      )}
    </div>
  );
}

function AfdText({ afd, cursor, tz, now, office }: { afd: Afd; cursor: Cursor; tz: string | null | undefined; now: Date; office: Office | null }) {
  const upd = updatedText(afd);
  const stale = isStale(afd, now);
  return (
    <article className="ws-afd-text" aria-labelledby="afd-title">
      <header className="ws-afd-head">
        <h3 id="afd-title" className="ws-afd-title">
          {afd.title}, {afd.officeName}
        </h3>
        {office && office.places.length > 0 && (
          <p className="ws-afd-meta">For {placesText(office.places)}</p>
        )}
        <p className={`ws-afd-meta${stale ? " ws-afd-stale" : ""}`}>
          {stale ? `This discussion is ${ageText(afd.issued, now)} old. ` : ""}
          {issuedText(afd, tz, now, !stale)}
        </p>
        {upd && <p className="ws-afd-meta">Updated: {upd}{afd.note && !/^new\b/i.test(afd.note) ? ` (“${afd.note}”)` : ""}.</p>}
        <p className="ws-afd-meta">This is the forecaster's reasoning; the warnings are the authority.</p>
      </header>
      {afd.sections.map((s, i) => (
        <AfdSectionView key={i} s={s} i={i} afd={afd} cursor={cursor} tz={tz} />
      ))}
    </article>
  );
}

function AfdSectionView({ s, i, afd, cursor, tz }: { s: AfdSection; i: number; afd: Afd; cursor: Cursor; tz: string | null | undefined }) {
  // Number the units as sectionUnits does, so the keys and the marks agree.
  let u = 0;
  const mark = (id: number) => ({
    id: unitId(i, id),
    "data-focused": cursor.s === i && cursor.u === id ? ("true" as const) : undefined
  });
  const blocks: ReactNode[] = s.blocks.map((b: AfdBlock, k) => {
    if (b.kind === "paragraph") return <p key={k} className="ws-afd-unit" {...mark(u++)}>{b.text}</p>;
    if (b.kind === "subheading") return <h5 key={k} className="ws-afd-unit ws-afd-subheading" {...mark(u++)}>{b.text}</h5>;
    if (b.kind === "list") {
      return (
        <ul key={k} className="ws-afd-list">
          {b.items.map((item, j) => <li key={j} className="ws-afd-unit" {...mark(u++)}>{item}</li>)}
        </ul>
      );
    }
    const periods = Math.max(0, ...b.rows.map((r) => Math.max(r.temps.length, r.pops.length)));
    const label = (n: number) => (b.firstIsLow === null ? "" : (n % 2 === 0) === b.firstIsLow ? "Low " : "High ");
    return (
      <div key={k} className="ws-afd-table-wrap" tabIndex={0} role="group" aria-label={`${s.title}, table`}>
        <table className="ws-afd-table">
          <caption>{s.title}. Each period: temperature, then the chance of precipitation.</caption>
          <thead>
            <tr>
              <th scope="col">Place</th>
              {Array.from({ length: periods }, (_, n) => <th key={n} scope="col">Period {n + 1}</th>)}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, j) => (
              <tr key={j} className="ws-afd-unit" {...mark(u++)}>
                <th scope="row">{r.place}</th>
                {Array.from({ length: periods }, (_, n) => (
                  <td key={n}>
                    {r.temps[n] !== undefined ? `${label(n)}${r.temps[n]}°` : ""}
                    {r.pops[n] !== undefined ? `, ${r.pops[n]}%` : ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  });
  const carried = carriedOver(s, afd);
  return (
    <div className="ws-afd-section">
      <h4 className="ws-afd-unit ws-afd-heading" {...mark(-1)} aria-label={sectionHeading(s, afd, tz)}>
        {s.updated && <span className="ws-afd-badge">Updated</span>}
        {s.title}
        {s.period && <span className="ws-afd-period">{s.period}</span>}
        {carried && (
          <span className="ws-afd-carried">
            Written {formatLocalTime(s.written!, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}, carried over
          </span>
        )}
      </h4>
      {blocks}
      {s.author && <p className="ws-afd-author">{/^\d+$/.test(s.author) ? `Forecaster ${s.author}` : `By ${s.author}`}</p>}
    </div>
  );
}
