import { useEffect, useRef, useState } from "react";
import type { AnnouncementQueue } from "../../a11y/AnnouncementQueue";
import { isActivatable } from "../../a11y/KeyboardRouter";
import type { SettingsStore } from "../../core/settings/SettingsStore";
import { formatLocalDateTime, formatLocalTime } from "../../core/time";
import type { ArchiveIO } from "../../radar/level3/archive";
import { MosaicWatch } from "../../radar/mrms/mosaicWatch";
import { LightningWatch } from "../../radar/glm/lightningWatch";
import { glmBucket, type GlmSource } from "../../radar/glm/source";
import type { MrmsFields } from "../../radar/mrms/source";
import { NOT_ARCHIVED, REPLAY_EVENTS, ReplaySession, type ReplayEvent, type ReplayStep } from "../../radar/level3/replay";
import { RadarStormsPanel, useRadarStormList, type RadarStormList, type RadarStormSource } from "./RadarStormsMode";

/**
 * Map Navigation's Replay mode: a past storm from the radar archive, heard
 * scan by scan as the radar's narration would have said it then, with its
 * storms to walk and ask about as in Storms mode.
 *
 * A replay is never news. What it says goes on the polite channel, droppable,
 * as a group of its own that ending the replay drops; never on the alert
 * channel, never as a notification or a sound. Each scan's speech starts
 * "Replay," and so does each readout asked for by key.
 *
 * There's no telling when a screen reader has finished speaking, so the next
 * scan waits for the longer of the speed's least wait and the time its words
 * take at that speed's reading rate. Space pauses; stepping by hand pauses.
 *
 * Nothing starts but by Enter. Leaving Map Navigation ends the replay;
 * another mode, or the window hidden, pauses it.
 */

export type ReplaySpeed = "slow" | "normal" | "fast";
const SPEEDS: ReplaySpeed[] = ["slow", "normal", "fast"];
/** Characters a second, and the least wait. */
const PACE: Record<ReplaySpeed, { cps: number; minMs: number }> = {
  slow: { cps: 12, minMs: 15_000 },
  normal: { cps: 18, minMs: 8_000 },
  fast: { cps: 30, minMs: 4_000 }
};
/** The announcement group of a replay's narration. */
export const REPLAY_GROUP = "radar-replay";
const STILL_LOADING_MS = 8_000;

/** Kept for the session, as the storm order is. */
let sessionSpeed: ReplaySpeed = "normal";

export const replayWaitMs = (text: string, speed: ReplaySpeed): number =>
  Math.max(PACE[speed].minMs, Math.round((text.length / PACE[speed].cps) * 1000));

export const speedText = (speed: ReplaySpeed): string =>
  `${speed[0].toUpperCase()}${speed.slice(1)} speed: the next scan after ${PACE[speed].minMs / 1000} seconds, or longer when there's more to say.`;

export const replayDate = (ev: ReplayEvent): string =>
  formatLocalDateTime(new Date(ev.from), ev.timeZone, { month: "long", day: "numeric", year: "numeric" });

const time = (ev: ReplayEvent, t: Date | number) => formatLocalTime(new Date(t), ev.timeZone);

export const eventLabel = (ev: ReplayEvent): string =>
  `${ev.name}, ${replayDate(ev)}, from the ${ev.site.name} radar.${ev.lacks ? ` ${ev.lacks}` : ""}`;

/** The keys, in the list's description and the ready state's. */
export const REPLAY_LIST_HINT = "Up and down arrows choose a storm; Enter starts its replay.";
export const REPLAY_KEYS_HINT =
  "Space plays or pauses, comma and period step a scan, less than starts again, greater than goes back to the furthest heard, " +
  "brackets change the speed, W says where the replay is, Escape goes back to live.";

export interface ReplayMode {
  phase: "idle" | "loading" | "ready";
  /** The event loading or replayed. */
  event: ReplayEvent | null;
  /** The list's selection: an event, or the last row, why some aren't here. */
  idx: number;
  step: ReplayStep | null;
  /** The replay loaded, playing or not; the map and the Grid Explorer follow it. */
  session: ReplaySession | null;
  playing: boolean;
  speed: ReplaySpeed;
  storms: RadarStormList;
  /** Nothing focusable in the panel. */
  panelEmpty: boolean;
  /** "Replay, no replay running.", for the mode's entry. */
  entryText(): string;
  handleKey(e: KeyboardEvent): void;
}

interface Running {
  session: ReplaySession;
  source: RadarStormSource;
  /** The replay's lightning, while its switch was on at the start. */
  lightning?: LightningWatch;
  notify(): void;
}

function runningFor(session: ReplaySession): Running {
  const fns = new Set<() => void>();
  return {
    session,
    source: {
      storms: () => session.storms(),
      subscribeStorms: (fn) => {
        fns.add(fn);
        return () => fns.delete(fn);
      },
      radarName: () => session.event.site.name
    },
    notify: () => {
      for (const fn of fns) fn();
    }
  };
}

export function useReplayMode({
  announcer,
  settings,
  active,
  inMode,
  panelRef,
  io,
  mosaic,
  lightning,
  onBusy,
  endNote
}: {
  announcer: AnnouncementQueue;
  settings: SettingsStore;
  /** Map Navigation is open. */
  active: boolean;
  /** Open, in this mode. */
  inMode: boolean;
  panelRef: { current: HTMLElement | null };
  /** The archive, for tests. */
  io?: ArchiveIO;
  /** NOAA's mosaic: what it showed near the town is told at each scan. */
  mosaic?: MrmsFields;
  /** The satellite's lightning: told near the town while lightning near places is on. */
  lightning?: GlmSource;
  /** Loading or replaying: Escape is the replay's then. */
  onBusy?: (busy: boolean) => void;
  /** Said after "Back to live.": what the map and the Grid Explorer are back on. */
  endNote?: () => string;
}): ReplayMode {
  const [phase, setPhase] = useState<ReplayMode["phase"]>("idle");
  const [event, setEvent] = useState<ReplayEvent | null>(null);
  const [idx, setIdx] = useState(0);
  const [step, setStep] = useState<ReplayStep | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(sessionSpeed);
  const [running, setRunning] = useState<Running | null>(null);
  // Read and written from the key handler, faster than React commits.
  const phaseRef = useRef(phase);
  const idxRef = useRef(idx);
  const runningRef = useRef(running);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  /** Bumped by each start, end and step: an answer for an older one is dropped. */
  const genRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inModeRef = useRef(inMode);
  /** The opening words, held when a replay loaded while away from the mode. */
  const introRef = useRef("");
  /** One step at a time: each waits for the one before. */
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());
  /** Where focus goes once drawn: the event list. */
  const [focusList, setFocusList] = useState(0);

  const session = running?.session ?? null;
  const storms = useRadarStormList({
    source: running?.source,
    places: () => (session ? [session.event.place] : []),
    settings,
    announcer,
    inMode: inMode && phase === "ready",
    panelRef,
    clock: () => session?.time ?? new Date(),
    prefix: () => (session ? `Replay, ${time(session.event, session.time)}: ` : ""),
    quiet: true,
    ...(mosaic ? { mosaic: { fields: mosaic, at: () => session?.time.getTime() } } : {}),
    lightning: { check: () => running?.lightning ?? null, on: () => !!running?.lightning },
    model: "replay"
  });

  const say = (text: string) => void announcer.announce(text, "navigation");
  const narrate = (text: string) => void announcer.announce(text, "polite", { group: REPLAY_GROUP });

  const setPhaseNow = (p: ReplayMode["phase"]) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const setPlayingNow = (p: boolean) => {
    playingRef.current = p;
    setPlaying(p);
    if (!p && timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  /** Off the replay, back to the list; quietly, unless `said`. */
  const end = (said: string | null) => {
    genRef.current++;
    introRef.current = "";
    setPlayingNow(false);
    announcer.drop(REPLAY_GROUP);
    runningRef.current?.session.stop();
    runningRef.current = null;
    setRunning(null);
    setStep(null);
    setPhaseNow("idle");
    if (said) say(said);
    setFocusList((n) => n + 1);
  };

  const words = (st: ReplayStep, ev: ReplayEvent) =>
    st.spoken.length ? `Replay, ${time(ev, st.time)}. ${st.spoken.join(" ")}` : `Replay, ${time(ev, st.time)}, nothing new.`;
  const endWords = (ev: ReplayEvent, t: Date) =>
    `End of the replay, ${time(ev, t)}. Space or less than to run it again, Escape to go back to live.`;
  const stateWords = (s: ReplaySession) => `Replay, scan ${s.index} of ${s.count}. ${s.stateText()}`;

  /** Goes to a scan, after any step already under way. */
  const go = (to: (s: ReplaySession) => number, after: (st: ReplayStep, s: ReplaySession, fresh: boolean) => void) => {
    const gen = genRef.current;
    chainRef.current = chainRef.current.then(async () => {
      const r = runningRef.current;
      if (!r || gen !== genRef.current) return;
      const before = r.session.heardTo;
      const st = await r.session.step(to(r.session));
      if (gen !== genRef.current) return;
      setStep(st);
      r.notify();
      after(st, r.session, r.session.heardTo > before);
    });
  };

  /** The next scan while playing, and the one after that once it's said;
   *  from the first, heard again, if `again`. */
  const playNext = (intro = "", again = false) => {
    intro = intro || introRef.current;
    introRef.current = "";
    go(
      (s) => {
        if (again) s.restart();
        return s.index + 1;
      },
      (st, s) => {
        const text = `${intro}${words(st, s.event)}${s.atEnd ? ` ${endWords(s.event, st.time)}` : ""}`;
        narrate(text);
        if (s.atEnd) return setPlayingNow(false);
        if (!playingRef.current) return;
        const gen = genRef.current;
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (gen === genRef.current && playingRef.current) playNext();
        }, replayWaitMs(text, speedRef.current));
      }
    );
  };

  const start = async (ev: ReplayEvent) => {
    const gen = ++genRef.current;
    setEvent(ev);
    setPhaseNow("loading");
    const about = Math.max(1, Math.round((ev.to - ev.from) / 300_000));
    say(`Getting the archived scans for ${ev.short}, about ${about} of them.`);
    const still = setTimeout(() => {
      if (gen === genRef.current) say("Still getting them.");
    }, STILL_LOADING_MS);
    // Lightning, read as the live one is, only while its switch is on: its files are large.
    const withLightning = lightning && settings.get().lightningNearPlaces ? lightning : null;
    const archived = glmBucket(ev.place.coord.lon, ev.from) !== null;
    const watch = withLightning ? new LightningWatch(withLightning) : null;
    const s = new ReplaySession(ev, {
      io,
      settings: () => ({ wording: settings.get().radarWording, maxTier: settings.get().radarMaxTier }),
      ...(mosaic ? { mosaic: new MosaicWatch(mosaic) } : {}),
      ...(watch ? { lightning: watch } : {})
    });
    const loaded = await s.load();
    clearTimeout(still);
    if (gen !== genRef.current) return s.stop();
    if (!loaded.ok) {
      setPhaseNow("idle");
      say(`The ${ev.short} replay couldn't be loaded: ${loaded.error}.`);
      setFocusList((n) => n + 1);
      return;
    }
    const r = runningFor(s);
    if (watch) r.lightning = watch;
    runningRef.current = r;
    setRunning(r);
    setPhaseNow("ready");
    const intro =
      `Replay of ${ev.short}, ${replayDate(ev)}, from ${time(ev, s.time)}, ${loaded.scans} scans from the ${ev.site.name} radar.` +
      `${ev.lacks ? ` ${ev.lacks}` : ""}` +
      `${withLightning ? (archived ? " Lightning from the weather satellite is included." : " The weather satellite's lightning isn't archived this far back.") : ""}` +
      " Space pauses. ";
    // Left for another mode, or hidden, while it loaded: it waits, quiet,
    // for Space, and coming back says so (entryText).
    if (!inModeRef.current || document.visibilityState === "hidden") {
      introRef.current = intro;
      return;
    }
    // The panel holds nothing to focus until the storms are drawn; they
    // take focus from it then (useRadarStormList).
    panelRef.current?.focus();
    setPlayingNow(true);
    playNext(intro);
  };

  const handleKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const p = phaseRef.current;
    if (p === "loading") {
      // Keys don't queue behind the load; Escape cancels it.
      if (e.key === "Escape") {
        e.preventDefault();
        end("Cancelled.");
      }
      return;
    }
    if (p === "idle") {
      const rows = REPLAY_EVENTS.length + 1;
      const nav = ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key);
      if (!nav && e.key !== "Enter") return;
      e.preventDefault();
      const cur = Math.min(Math.max(idxRef.current, 0), rows - 1);
      if (e.key === "Enter") {
        const ev = REPLAY_EVENTS[cur];
        if (!ev) return say(NOT_ARCHIVED);
        void start(ev);
        return;
      }
      const next =
        e.key === "ArrowDown" ? Math.min(cur + 1, rows - 1)
        : e.key === "ArrowUp" ? Math.max(cur - 1, 0)
        : e.key === "Home" ? 0
        : rows - 1;
      idxRef.current = next;
      setIdx(next);
      // See MapNavView's walkList: a focused list reads its own option.
      const listFocused = (e.target as HTMLElement | null)?.getAttribute?.("role") === "listbox";
      if (listFocused && next !== cur) return;
      const ev = REPLAY_EVENTS[next];
      say(`${ev ? eventLabel(ev) : NOT_ARCHIVED} ${next + 1} of ${rows}.`);
      return;
    }

    const r = runningRef.current;
    if (!r) return;
    const s = r.session;
    const paused = () => {
      const was = playingRef.current;
      setPlayingNow(false);
      return was ? "Paused. " : "";
    };
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        end(`Replay ended. Back to live.${endNote ? ` ${endNote()}` : ""}`);
        return;
      case " ":
        if (e.shiftKey || isActivatable(e.target)) return;
        e.preventDefault();
        if (playingRef.current) {
          setPlayingNow(false);
          return say(`Paused at ${time(s.event, s.time)}.`);
        }
        setPlayingNow(true);
        if (!s.atEnd) return playNext();
        say("From the start.");
        return playNext("", true);
      case ".":
      case ",": {
        e.preventDefault();
        introRef.current = "";
        const was = paused();
        const dir = e.key === "." ? 1 : -1;
        if ((dir === 1 && s.atEnd) || (dir === -1 && s.index <= 1)) {
          return say(`${was}${dir === 1 ? "The last scan" : "The first scan"}. ${stateWords(s)}`);
        }
        go(
          (x) => x.index + dir,
          (st, x, fresh) => {
            say(was + (fresh ? `Scan ${st.index} of ${st.count}. ${words(st, x.event)}` : stateWords(x)) +
              (fresh && x.atEnd ? ` ${endWords(x.event, st.time)}` : ""));
          }
        );
        return;
      }
      case "<": {
        e.preventDefault();
        // Whatever was under way is dropped; the start waits for it to finish.
        announcer.drop(REPLAY_GROUP);
        genRef.current++;
        setPlayingNow(false);
        setPlayingNow(true);
        say("From the start.");
        return playNext("", true);
      }
      case ">": {
        e.preventDefault();
        introRef.current = "";
        const was = paused();
        go((x) => x.heardTo, (_st, x) => say(`${was}${stateWords(x)}`));
        return;
      }
      case "[":
      case "]": {
        e.preventDefault();
        const i = SPEEDS.indexOf(speedRef.current);
        const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + (e.key === "]" ? 1 : -1)))];
        sessionSpeed = next;
        speedRef.current = next;
        setSpeed(next);
        return say(speedText(next));
      }
      case "w":
      case "W":
        e.preventDefault();
        return say(
          `Replay of ${s.event.name}, ${replayDate(s.event)}: scan ${s.index} of ${s.count}, ${time(s.event, s.time)}, ` +
          `${playingRef.current ? "playing" : "paused"}, ${speedRef.current} speed.`
        );
    }
    storms.handleKey(e);
  };

  // Out of the mode, or the window hidden: paused. Out of Map Navigation: ended.
  useEffect(() => {
    inModeRef.current = inMode;
    if (!inMode && playingRef.current) setPlayingNow(false);
  }, [inMode]);
  useEffect(() => {
    if (!active && phaseRef.current !== "idle") end(null);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") setPlayingNow(false);
    };
    document.addEventListener("visibilitychange", hide);
    // Refs of the hook's own, not of nodes: read at unmount on purpose.
    const gen = genRef;
    const timer = timerRef;
    const run = runningRef;
    return () => {
      document.removeEventListener("visibilitychange", hide);
      if (run.current) announcer.drop(REPLAY_GROUP);
      gen.current++;
      if (timer.current) clearTimeout(timer.current);
      run.current?.session.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, at unmount
  useEffect(() => {
    onBusy?.(phase !== "idle");
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back on the list, on the event, once it's drawn.
  useEffect(() => {
    if (focusList === 0) return;
    panelRef.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus();
  }, [focusList]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    phase,
    event,
    idx,
    step,
    session: phase === "ready" ? session : null,
    playing,
    speed,
    storms,
    panelEmpty: phase === "loading" || (phase === "ready" && storms.list.length === 0),
    entryText: () => {
      const s = runningRef.current?.session;
      if (phaseRef.current === "loading") return `Getting the archived scans for ${event?.short ?? "the replay"}.`;
      if (!s) return "No replay running.";
      if (s.index === 0) return `Replay of ${s.event.short}, ready: ${s.count} scans from the ${s.event.site.name} radar. Space plays it.`;
      return `Replay of ${s.event.short}, paused at ${time(s.event, s.time)}, scan ${s.index} of ${s.count}.`;
    },
    handleKey
  };
}

const replayOptionId = (i: number) => `replay-opt-${i}`;

export function ReplayPanel({ replay, emptyId }: { replay: ReplayMode; emptyId: string }) {
  const { phase, event, idx, step, playing, speed } = replay;
  if (phase === "loading" && event) {
    return (
      <p id={emptyId} className="ws-map-nav-empty">
        Getting the archived scans for {event.short}. Escape cancels.
      </p>
    );
  }
  if (phase === "ready" && event) {
    return (
      <>
        <h3 style={{ margin: "0 0 4px", fontSize: "1rem" }}>
          Replay of {event.name}
          {step ? `: scan ${step.index} of ${step.count}, ${time(event, step.time)}` : ""}, {playing ? "playing" : "paused"}, {speed} speed
        </h3>
        <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>{REPLAY_KEYS_HINT}</p>
        <RadarStormsPanel storms={replay.storms} emptyId={emptyId} />
      </>
    );
  }
  const rows = [...REPLAY_EVENTS.map(eventLabel), NOT_ARCHIVED];
  const at = Math.min(Math.max(idx, 0), rows.length - 1);
  return (
    <>
      <p style={{ color: "var(--ws-text-dim)", margin: "0 0 8px" }}>
        Past storms from the radar archive, heard scan by scan as the radar would have narrated them. No replay running.{" "}
        <span id="mapnav-replay-hint">{REPLAY_LIST_HINT}</span>
      </p>
      {/* No keydown handler here; see MapNavView's StormNavPanel. */}
      <div
        className="ws-map-nav-list"
        role="listbox"
        aria-label="Past storms"
        aria-describedby="mapnav-replay-hint"
        tabIndex={0}
        aria-activedescendant={replayOptionId(at)}
      >
        {rows.map((label, i) => (
          <div
            key={i}
            id={replayOptionId(i)}
            className="ws-map-nav-item"
            role="option"
            aria-selected={i === at}
            data-focused={i === at}
            aria-label={label}
          >
            <span className="ws-map-nav-item-primary" aria-hidden="true">
              {REPLAY_EVENTS[i]?.name ?? "Why Joplin and Moore aren't here"}
            </span>
            <span className="ws-map-nav-item-secondary" aria-hidden="true">
              {REPLAY_EVENTS[i] ? `${replayDate(REPLAY_EVENTS[i])}, ${REPLAY_EVENTS[i].site.name} radar` : ""}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
