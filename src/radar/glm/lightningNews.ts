/**
 * What the GOES satellite's lightning says about the user's places:
 * lightning within `NEAR_MI` of a place, and again once when it's within
 * `CLOSE_MI`, then once when none has been seen within `NEAR_MI` for
 * `CLEAR_MS`.
 *
 * The satellite sees flashes, in cloud and to the ground alike, and places
 * each one to within about 5 miles, so distances are "about". "Ended" is
 * said only for `CLEAR_MS` the satellite's files cover without a gap: a
 * missing file is no lightning seen, not none there. An episode whose end
 * can't be said that way is forgotten quietly after `FORGET_MS`.
 *
 * Lightning starting is a quiet notice, as is its end; within `CLOSE_MI`
 * gets the radar's sound. This is the satellite's own data; nothing here is
 * a warning or advice.
 */
import * as said from "../../core/said";
import { bearingDeg, haversineMiles } from "../../core/radar/TileMath";
import { formatLocalTime } from "../../core/time";
import type { NarrationPlace, RadarWording } from "../level3/narrate";
import type { PlaceAnnouncement } from "../mrms/placeNews";
import type { Flash } from "./glmFile";
import { GLM_FILE_MS, type GlmRead } from "./source";

export const NEAR_MI = 10;
export const CLOSE_MI = 3;
/** Flashes are counted over this long. */
export const WINDOW_MS = 5 * 60_000;
/** No flash within NEAR_MI, seen this long without a gap, has ended. */
export const CLEAR_MS = 30 * 60_000;
/** An episode with no flash this long is forgotten, said ended or not. */
export const FORGET_MS = 2 * 3_600_000;
/** The newest flash is given a time when it's older than this at the news. */
const LATE_MS = 2 * 60_000;
const MINUTE = 60_000;

interface Near {
  flash: Flash;
  mi: number;
  deg: number;
}

interface PlaceState {
  recent: Near[];
  /** The satellite's files run on without a gap from here to `through`. */
  coveredFrom: number;
  through: number;
  open: boolean;
  closeSaid: boolean;
  lastFlashAt: number;
  /** Flashes within NEAR_MI a minute, by the minute's start, for the episode's peak. */
  minutes: Map<number, number>;
  peak: number;
  peakAt: number;
}

const placeKey = (p: NarrationPlace) => `${p.coord.lat.toFixed(4)},${p.coord.lon.toFixed(4)}`;
const flashes = (n: number) => (n === 1 ? "1 flash" : `${n} flashes`);

/** "about 6 miles northwest", or "within about a mile". */
function about(n: Near): string {
  const mi = Math.round(n.mi);
  return n.mi < 1 ? "within about a mile" : `about ${mi} ${mi === 1 ? "mile" : "miles"} ${said.compass(n.deg).speech}`;
}

export class LightningNews {
  private readonly states = new Map<string, PlaceState>();
  /** "Flashes include in-cloud lightning" goes with the first lightning told. */
  private explained = false;

  keep(places: readonly NarrationPlace[]): void {
    const keys = new Set(places.map(placeKey));
    for (const k of this.states.keys()) if (!keys.has(k)) this.states.delete(k);
  }

  forget(): void {
    this.states.clear();
  }

  /** Any place with lightning told and not yet ended: the files are worth reading while so. */
  get busy(): boolean {
    for (const st of this.states.values()) if (st.open) return true;
    return false;
  }

  /** What's new at `place` from the files just read. A read of no files changes nothing. */
  check(place: NarrationPlace, read: GlmRead, now: number, wording: RadarWording): PlaceAnnouncement[] {
    if (read.from === null || read.through === null) return [];
    const k = placeKey(place);
    let st = this.states.get(k);
    if (!st) {
      st = { recent: [], coveredFrom: read.from, through: read.through, open: false, closeSaid: false, lastFlashAt: -Infinity, minutes: new Map(), peak: 0, peakAt: 0 };
      this.states.set(k, st);
    } else {
      // Files missing since the last read, or among these: covered only from after the gap.
      if (read.gap || read.from > st.through + GLM_FILE_MS / 2) st.coveredFrom = read.from;
      st.through = Math.max(st.through, read.through);
    }

    for (const flash of read.flashes) {
      const mi = haversineMiles(place.coord, flash);
      if (mi > NEAR_MI || st.recent.some((r) => r.flash === flash)) continue;
      st.recent.push({ flash, mi, deg: bearingDeg(place.coord, flash) });
      st.lastFlashAt = Math.max(st.lastFlashAt, flash.time);
      const m = Math.floor(flash.time / MINUTE) * MINUTE;
      const c = (st.minutes.get(m) ?? 0) + 1;
      st.minutes.set(m, c);
      if (c > st.peak) {
        st.peak = c;
        st.peakAt = m;
      }
    }
    st.recent = st.recent.filter((r) => r.flash.time > now - WINDOW_MS);
    for (const m of st.minutes.keys()) if (m < now - 2 * WINDOW_MS) st.minutes.delete(m);

    const who = place.isHome ? "you" : place.name;
    const time = (t: number) => formatLocalTime(new Date(t), place.timeZone);
    const out: PlaceAnnouncement[] = [];
    const inWindow = st.recent.filter((r) => r.flash.time <= now + MINUTE);
    if (inWindow.length) {
      const close = inWindow.filter((r) => r.mi <= CLOSE_MI);
      const newest = Math.max(...inWindow.map((r) => r.flash.time));
      const late = now - newest > LATE_MS ? newest : null;
      const opening = !st.open;
      st.open = true;
      if (close.length && !st.closeSaid) {
        st.closeSaid = true;
        out.push(this.told("lightning-close", place, wording, CLOSE_MI, close, late, time));
      } else if (opening) {
        out.push(this.told("lightning-started", place, wording, NEAR_MI, inWindow, late, time));
      }
    } else if (st.open) {
      const clearFrom = Math.max(st.lastFlashAt, st.coveredFrom);
      if (now - clearFrom >= CLEAR_MS && st.through >= now - LATE_MS) {
        const peak = st.peak > 0 ? { n: st.peak, at: time(st.peakAt) } : null;
        const mins = Math.round(CLEAR_MS / MINUTE);
        const plain = (sat: string) =>
          `No lightning within ${NEAR_MI} miles of ${who} seen by ${sat} for ${mins} minutes.` +
          (peak ? ` The most was ${flashes(peak.n)} a minute, at ${peak.at}.` : "");
        const text =
          wording === "plain" ? plain("the weather satellite")
          : wording === "radar" ? `GLM: no flashes within ${NEAR_MI} miles of ${who} in ${mins} minutes.${peak ? ` Peak ${peak.n} a minute, ${peak.at}.` : ""}`
          : plain("the weather satellite (GOES GLM)");
        out.push({ kind: "lightning-ended", place, tier: 3, text, title: `No lightning near ${who} for ${mins} minutes`, quiet: true });
        this.close(st);
      } else if (now - st.lastFlashAt >= FORGET_MS) {
        this.close(st);
      }
    }
    return out;
  }

  private told(
    kind: "lightning-started" | "lightning-close",
    place: NarrationPlace,
    wording: RadarWording,
    within: number,
    near: Near[],
    late: number | null,
    time: (t: number) => string
  ): PlaceAnnouncement {
    const who = place.isHome ? "you" : place.name;
    const nearest = near.reduce((a, b) => (b.mi < a.mi ? b : a));
    const mins = Math.round(WINDOW_MS / MINUTE);
    const when = late === null ? "" : wording === "radar" ? `, latest ${time(late)}` : `, the latest at ${time(late)}`;
    const plain = `Lightning within ${within} miles of ${who}, the nearest ${about(nearest)}: ${flashes(near.length)} in the last ${mins} minutes.`;
    let text =
      wording === "plain" ? `${plain} Seen by a weather satellite${when}.`
      : wording === "radar" ? `GLM: ${flashes(near.length)} within ${within} miles of ${who} in the last ${mins} minutes, nearest ${about(nearest)}${when}.`
      : `${plain} Seen by a weather satellite (GOES GLM)${when}.`;
    if (!this.explained && wording !== "radar") text += " Flashes include in-cloud lightning.";
    this.explained = true;
    return {
      kind,
      place,
      tier: kind === "lightning-close" ? 2 : 3,
      text,
      title: `Lightning within ${within} miles of ${who}`,
      quiet: kind === "lightning-started"
    };
  }

  private close(st: PlaceState): void {
    st.open = false;
    st.closeSaid = false;
    st.minutes.clear();
    st.peak = 0;
    st.peakAt = 0;
  }
}
