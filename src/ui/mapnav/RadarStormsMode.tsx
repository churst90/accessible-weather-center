import { useEffect, useRef, useState } from "react";
import type { LightningCheck } from "../../radar/glm/lightningWatch";
import { rateText } from "../../radar/glm/stormLightning";
import { chancesText, type ProbSevereCheck } from "../../radar/probsevere/chances";
import { boxAround } from "../../core/radar/TileMath";
import type { LatLon } from "../../core/types";
import { largestNear } from "../../radar/mrms/near";
import type { MrmsFields } from "../../radar/mrms/source";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import type { SettingsStore } from "../../core/settings/SettingsStore";
import { formatLocalTime } from "../../core/time";
import type { NarrationPlace } from "../../radar/level3/narrate";
import type { RadarStormsNow } from "../../radar/level3/service";
import type { StormReport } from "../../radar/reports/stormReports";
import {
  MOSAIC_HAIL_MI, PAST_PAGE, hailText, keepOrder, listStorms, oldScanText, pastText, resort, rotationText, sameStorm,
  stormBrief, stormCountText, stormDetail, stormName, stormTag, structureText, trendText, viewText,
  type ListedStorm, type StormListContext, type StormOrder
} from "../../radar/level3/stormList";

/**
 * Map Navigation's Storms mode: the storms the radars themselves see, with
 * what they find in each (src/radar/level3), to walk and ask about.
 *
 * The order holds while the list is open: a new scan updates each storm in
 * place, new storms go at the end, and a storm no longer tracked stays,
 * marked, until the list is sorted again (on entering the mode, or O). A
 * position that moved under an arrow press would sound like a bug. The one
 * exception is a new tornado signature in the most-urgent order: the list
 * is sorted again so it's first, and the selection stays on its storm.
 */

/** What the mode reads: RadarNarrationService, or a stand-in. */
export interface RadarStormSource {
  storms(): RadarStormsNow;
  subscribeStorms(fn: () => void): () => void;
  radarName(site: string): string;
}

const NOT_WATCHING: RadarStormSource = {
  storms: () => ({ state: "off", storms: [], radars: [], newest: null }),
  subscribeStorms: () => () => {},
  radarName: (site) => site
};

const NO_PLACES = (): NarrationPlace[] => [];
const NO_REPORTS = (): StormReport[] => [];

/** Kept for the session: the order someone chose is the one they get back. */
let sessionOrder: StormOrder = "urgent";

const ORDER_WORDS: Record<StormOrder, string> = { urgent: "Most urgent first", nearest: "Nearest first" };

/** The hint the list's description says; the count stays out of it, as it changes under focus. */
export const RADAR_STORMS_HINT =
  "R rotation, H hail, S structure, T trend, P past, V view, O order. Enter for everything, storm reports too.";

const latestCoord = (item: ListedStorm): LatLon =>
  item.view.storm.history[item.view.storm.history.length - 1].cell.position.coord;

export interface RadarStormList {
  list: ListedStorm[];
  idx: number;
  status: RadarStormsNow;
  order: StormOrder;
  /** Built at each render, for the labels. */
  ctx: StormListContext;
  /** Where the selected storm is, for the map's crosshair. */
  selectedCoord: LatLon | null;
  /** What the panel and the keys say when the list is empty. */
  emptyText: string;
  /** "4 storms on radar.", for the entry announcement. */
  countText(): string;
  /** The window key handler's share; ignores what isn't its key. */
  handleKey(e: KeyboardEvent): void;
}

/** The storms' area, padded and rounded out to whole degrees, as a key; null with none. */
function areaKey(coords: readonly LatLon[]): string | null {
  if (!coords.length) return null;
  const boxes = coords.map((c) => boxAround(c, MOSAIC_HAIL_MI + 1));
  return JSON.stringify({
    north: Math.ceil(Math.max(...boxes.map((b) => b.north))),
    south: Math.floor(Math.min(...boxes.map((b) => b.south))),
    east: Math.ceil(Math.max(...boxes.map((b) => b.east))),
    west: Math.floor(Math.min(...boxes.map((b) => b.west)))
  });
}

/** NOAA's hail size near a storm, from what's held. */
function mosaicHailNear(mosaic: { fields: MrmsFields; at?: () => number | undefined }, coord: LatLon) {
  const s = mosaic.fields.peek("hail", boxAround(coord, MOSAIC_HAIL_MI + 1), mosaic.at?.());
  return s.state === "ready" ? { read: largestNear("hail", s.field, coord, MOSAIC_HAIL_MI), time: s.field.time } : null;
}

export function useRadarStormList({
  source = NOT_WATCHING,
  places = NO_PLACES,
  reports = NO_REPORTS,
  settings,
  announcer,
  inMode,
  panelRef,
  clock = () => new Date(),
  prefix,
  quiet = false,
  mosaic,
  lightning,
  model
}: {
  source?: RadarStormSource;
  places?: () => NarrationPlace[];
  /** Storm reports to tie to the storms (StormReportWatcher.recentReports). */
  reports?: () => readonly StormReport[];
  settings: SettingsStore;
  announcer: AnnouncementQueue;
  /** Map Navigation is open, in this mode. */
  inMode: boolean;
  panelRef: { current: HTMLElement | null };
  /** The time the scans are read against: a replay's, or now. */
  clock?: () => Date;
  /** Before each readout: "Replay, 7:58 PM: ". */
  prefix?: () => string;
  /** Says nothing of storms coming and going; a replay's narration does. */
  quiet?: boolean;
  /**
   * NOAA's mosaic, so H can say its hail size where it differs from the
   * radar's; `at` is a replay's time, or undefined for the newest file.
   */
  mosaic?: { fields: MrmsFields; at?: () => number | undefined };
  /** The satellite's lightning in the storms, for L; read only while `on`. */
  lightning?: { check: () => LightningCheck | null; on: () => boolean };
  /** NOAA's storm model's chances, for C; "replay" says a replay hasn't them. */
  model?: { check: () => ProbSevereCheck | null; on: () => boolean } | "replay";
}): RadarStormList {
  const [status, setStatus] = useState<RadarStormsNow>(() => source.storms());
  const [list, setList] = useState<ListedStorm[]>([]);
  const [idx, setIdx] = useState(0);
  const [order, setOrder] = useState<StormOrder>(sessionOrder);
  // Read and written from the key handler, faster than React commits.
  const listRef = useRef(list);
  const idxRef = useRef(idx);
  const orderRef = useRef(order);
  /** P's place: which storm, and the scan it says from next. */
  const pastRef = useRef<{ key: string; from: number } | null>(null);
  // Ticks the "scan is old" line along while nothing else re-renders.
  const [, setTick] = useState(0);

  const context = (): StormListContext => ({
    wording: settings.get().radarWording,
    places: places(),
    now: clock(),
    radarName: (site) => source.radarName(site),
    ...(mosaic ? { mosaicHail: (coord: LatLon) => mosaicHailNear(mosaic, coord) } : {})
  });

  const put = (next: ListedStorm[], at: number) => {
    listRef.current = next;
    idxRef.current = at;
    setList(next);
    setIdx(at);
  };

  // Sorted afresh on entering the mode; held while in it.
  // NOAA's hail field held for the listed storms' area, rounded out to
  // whole degrees so a storm's move doesn't read a new window each scan.
  const mosaicAt = mosaic?.at?.();
  const stormArea = mosaic && inMode ? areaKey(list.filter((s) => !s.gone).map(latestCoord)) : null;
  useEffect(() => {
    if (!mosaic || !stormArea) return;
    const box = JSON.parse(stormArea) as ReturnType<typeof boxAround>;
    void (mosaicAt === undefined ? mosaic.fields.load("hail", box) : mosaic.fields.loadAt("hail", box, mosaicAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stormArea, mosaicAt]);

  useEffect(() => {
    if (!inMode) return;
    const first = source.storms();
    setStatus(first);
    const entered = listStorms(first.storms, places(), orderRef.current, { reports: reports() });
    put(entered, 0);
    pastRef.current = null;
    // Focus goes to the panel before the list is drawn; into the list once
    // it is. The entry announcement has already said the count.
    focusListRef.current = entered.length > 0;
    const tick = setInterval(() => setTick((n) => n + 1), 60_000);
    const off = source.subscribeStorms(() => {
      const now = source.storms();
      setStatus(now);
      if (now.state !== "ready") return;
      const held = listRef.current;
      const selected = held[idxRef.current];
      let next = keepOrder(held, listStorms(now.storms, places(), orderRef.current, { reports: reports() }));
      const newTornado = next.some((n) => !n.gone && n.urgency === 1 && !held.some((h) => h.urgency === 1 && sameStorm(h, n)));
      if (newTornado && orderRef.current === "urgent") next = resort(next, "urgent", true);
      const at = selected ? next.findIndex((n) => sameStorm(n, selected)) : -1;
      put(next, Math.max(0, at));
      if (!quiet && selected && !selected.gone && next[at]?.gone) {
        void announcer.announce(`${stormName(selected.view.storm, context())} is no longer tracked.`, "ui");
      }
      if (held.length === 0 && next.length > 0) {
        // The first storms came in after the mode opened, with focus on the
        // empty panel. Move it into the list, which the screen reader reads,
        // and say how many: words changing on screen aren't read.
        // The list isn't drawn yet; focus moves after it is.
        focusListRef.current = !!panelRef.current && document.activeElement === panelRef.current;
        if (!quiet) void announcer.announce(stormCountText(now, next.length, clock()), "ui");
      }
    });
    return () => {
      off();
      clearInterval(tick);
      // Drawn again from the newest on the way back in, never the old list
      // first: focus would land in a list about to be replaced.
      put([], 0);
    };
  }, [inMode, source]); // eslint-disable-line react-hooks/exhaustive-deps

  // The first storms, drawn: into the list, if focus is still on the empty panel.
  const focusListRef = useRef(false);
  useEffect(() => {
    if (!focusListRef.current) return;
    focusListRef.current = false;
    const panel = panelRef.current;
    if (panel && document.activeElement === panel) panel.querySelector<HTMLElement>('[role="listbox"]')?.focus();
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text: string) => void announcer.announce(`${prefix?.() ?? ""}${text}`, "navigation");

  const handleKey = (e: KeyboardEvent) => {
    const items = listRef.current;
    const nav = ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key);
    const letter = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && /^[rhstlcpvo]$/i.test(e.key) ? e.key.toLowerCase() : null;
    if (!nav && e.key !== "Enter" && !letter) return;
    if (nav && (e.ctrlKey || e.altKey || e.metaKey)) return;
    if (items.length === 0) {
      // Only for keys meant for the list: Enter on anything else is its own.
      if (!(e.target instanceof Node) || !panelRef.current?.contains(e.target)) return;
      e.preventDefault();
      say(emptyText(source.storms(), clock()));
      return;
    }
    e.preventDefault();
    const ctx = context();
    const cur = Math.min(Math.max(idxRef.current, 0), items.length - 1);
    const item = items[cur];
    if (nav) {
      const next =
        e.key === "ArrowDown" ? Math.min(cur + 1, items.length - 1)
        : e.key === "ArrowUp" ? Math.max(cur - 1, 0)
        : e.key === "Home" ? 0
        : items.length - 1;
      idxRef.current = next;
      setIdx(next);
      // With the list focused the screen reader reads the option itself;
      // see MapNavView's walkList.
      const listFocused = (e.target as HTMLElement | null)?.getAttribute?.("role") === "listbox";
      if (listFocused && next !== cur) return;
      say(`${stormBrief(items[next], ctx)} ${next + 1} of ${items.length}.`);
      return;
    }
    // A radar gone quiet is said on V and Enter: the storm's own first, then
    // any other, as the storms it would have seen are now another radar's.
    const quiet = () => {
      const sites = new Set(item.keys.map((k) => k.split(" ")[0]));
      const all = source.storms().quiet ?? [];
      return [...all.filter((q) => sites.has(q.site)), ...all.filter((q) => !sites.has(q.site))].map((q) => ` ${q.text}`).join("");
    };
    if (e.key === "Enter") return say(stormDetail(item, ctx) + quiet());
    if (letter === "o") {
      const to: StormOrder = orderRef.current === "urgent" ? "nearest" : "urgent";
      sessionOrder = to;
      orderRef.current = to;
      setOrder(to);
      const sorted = resort(items, to);
      const at = Math.max(0, sorted.findIndex((s) => sameStorm(s, item)));
      put(sorted, at);
      if (sorted.length === 0) return say(`${ORDER_WORDS[to]}. ${emptyText(source.storms(), clock())}`);
      return say(`${ORDER_WORDS[to]}. ${stormName(sorted[at].view.storm, ctx)}, ${at + 1} of ${sorted.length}.`);
    }
    // A storm gone from the radar has nothing newer to say than its brief.
    if (item.gone) return say(stormBrief(item, ctx));
    switch (letter) {
      case "r": return say(rotationText(item, ctx));
      case "h": return say(hailText(item, ctx));
      case "s": return say(structureText(item, ctx));
      case "t": return say(trendText(item, ctx));
      case "l": {
        const check = lightning?.on() ? lightning.check() : null;
        const now = ctx.now.getTime();
        return say(rateText(check ? check.stormRate?.(item.view.storm, now) ?? null : "off", now));
      }
      case "c": {
        const now = ctx.now.getTime();
        const wording = settings.get().radarWording;
        if (model === "replay") return say(chancesText("replay", wording, now));
        const check = model?.on() ? model.check() : null;
        return say(chancesText(check ? check.chances(item.view.storm, now) : "off", wording, now));
      }
      case "v": {
        const old = oldScanText(source.storms().newest, ctx.now);
        return say((old ? `${viewText(item, ctx)} ${old}` : viewText(item, ctx)) + quiet());
      }
      case "p": {
        const key = item.keys[0];
        const from = pastRef.current?.key === key ? pastRef.current.from : 0;
        const page = pastText(item, ctx, from);
        // After the first scan, P starts over from the newest.
        pastRef.current = { key, from: page.more ? from + PAST_PAGE : 0 };
        return say(page.text);
      }
    }
  };

  const selected = list[Math.min(idx, list.length - 1)];
  return {
    list,
    idx,
    status,
    order,
    ctx: context(),
    selectedCoord: selected ? latestCoord(selected) : null,
    emptyText: emptyText(status, clock()),
    countText: () => {
      const now = source.storms();
      return stormCountText(now, listStorms(now.storms, places(), "nearest").length, clock());
    },
    handleKey
  };
}

function emptyText(status: RadarStormsNow, now: Date): string {
  return stormCountText(status, 0, now);
}

const radarOptionId = (item: ListedStorm) => `radar-opt-${item.keys[0].replace(/[^A-Za-z0-9_-]/g, "_")}`;

export function RadarStormsPanel({ storms, emptyId }: { storms: RadarStormList; emptyId: string }) {
  const { list, idx, ctx, status, order } = storms;
  if (list.length === 0) {
    return (
      <p id={emptyId} className="ws-map-nav-empty">
        {storms.emptyText}
      </p>
    );
  }
  const active = list[Math.min(Math.max(idx, 0), list.length - 1)];
  const old = oldScanText(status.newest, ctx.now);
  const tracked = list.filter((s) => !s.gone).length;
  return (
    <>
    {/* As in the other lists, the count stays out of the description: the
        storms change under focus, and NVDA reads a changed description again. */}
    <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
      {tracked} storm{tracked === 1 ? "" : "s"} on radar, {ORDER_WORDS[order].toLowerCase()}.
      {status.newest ? ` Newest scan ${formatLocalTime(status.newest, ctx.places[0]?.timeZone)}.` : ""}
      {old ? ` ${old}` : ""}
      {status.quiet?.length ? ` ${status.quiet.map((q) => q.text).join(" ")}` : ""}
      {status.state === "unreachable" || status.state === "waiting" ? ` ${stormCountText(status, 0, ctx.now)}` : ""}{" "}
      <span id="mapnav-radar-hint">{RADAR_STORMS_HINT}</span>
    </p>
    {/* No keydown handler here either; see MapNavView's StormNavPanel. */}
    <div
      className="ws-map-nav-list"
      role="listbox"
      aria-label="Storms"
      aria-describedby="mapnav-radar-hint"
      tabIndex={0}
      aria-activedescendant={radarOptionId(active)}
    >
      {list.map((item, i) => {
        const brief = stormBrief(item, ctx);
        return (
          <div
            key={item.keys[0]}
            id={radarOptionId(item)}
            className="ws-map-nav-item"
            role="option"
            aria-selected={i === idx}
            data-focused={i === idx}
            data-gone={item.gone || undefined}
            // The same words the arrow keys say; updated in place as scans
            // land, and never announced for it.
            aria-label={brief}
          >
            <span className="ws-map-nav-item-primary" aria-hidden="true">
              <span className="ws-map-nav-code">{stormTag(item)}</span>
              {stormName(item.view.storm, ctx)}
            </span>
            <span className="ws-map-nav-item-secondary" aria-hidden="true">
              {brief.replace(/^[^:,]*[:,]\s*/, "")}
            </span>
          </div>
        );
      })}
    </div>
    </>
  );
}
