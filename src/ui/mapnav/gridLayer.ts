/**
 * The Grid Explorer's layers: which of the radar's pictures the cursor
 * reads, from which radar, and the words for it.
 *
 * "Rain and snow" is the mosaic the explorer always read. The others are one
 * radar's lowest sweep, from the nearest radar to the cursor. Moving on, the
 * cursor keeps its radar until another is clearly nearer (`SWITCH_MARGIN_MI`),
 * so wobbling over the line between two radars doesn't say the change on
 * every press; when it does change, the press says so first.
 *
 * A scan not yet held is fetched, and its words are handed back as `later`:
 * the caller says them only if no key was pressed meanwhile, as a value for
 * a box already left would be heard as the box now under the cursor.
 *
 * Past scans: `time` steps back through the radar's last `PAST_SCANS`, and
 * everything the cursor and the map read is then that scan, for every radar
 * layer, until it steps back to the newest. While stepped back the radar is
 * held, so the scans stepped through stay one radar's.
 *
 * A replay's reader reads the replay's pictures, from the event's radar
 * only, at the replay's time: its newest scan is the replay's latest so far,
 * and the mosaic, which isn't archived, isn't among its layers.
 */
import type { LatLon } from "../../core/types";
import { beamHeightFt, roundBeamFt, type RadarSite } from "../../core/radar/beam";
import { haversineMiles } from "../../core/radar/TileMath";
import { formatLocalTime } from "../../core/time";
import * as said from "../../core/said";
import { ageWords, OLD_SCAN_MS } from "../../radar/level3/stormList";
import { sampleField, stormRelative, type RadialField } from "../../radar/level3/radial";
import type { RadarWording } from "../../radar/level3/narrate";
import { PRODUCT, type PictureKind, type PictureState, type RadarPictures, type StormMotion } from "../../radar/level3/pictures";
import { RadarHistory } from "../../radar/level3/history";
import { boxWords, GRID_LAYERS, LAYER_NAME, mphWords, scanAgeWords, type GridLayer } from "../../radar/level3/layerWords";
import type { MapLayer } from "../../radar/level3/mapLayer";

/** Another radar must be this much nearer before the cursor changes to it. */
export const SWITCH_MARGIN_MI = 10;
/** Past this from every radar, none is read: velocity reaches 186 miles. */
export const REACH_MI = 186;
/** Another layer's scan within this of the one stepped back to is the same moment. */
export const SAME_SCAN_MS = 4 * 60_000;

export type TimeMove = "older" | "newer" | "oldest" | "newest";

export interface ReadContext {
  sites: readonly RadarSite[];
  wording: RadarWording;
  now: Date;
  /** The place's zone, for scan times. */
  timeZone: string | null | undefined;
}

/** What a replay's reader is of. */
export interface ReplayRead {
  /** "Mayfield" */
  name: string;
  site: RadarSite;
}

export interface Readout {
  /** Said now. */
  now: string;
  /** The words for when a scan being fetched lands; null when there's nothing more to say. */
  later: Promise<string | null> | null;
}

/** What the panel shows: the layer and its source, and the value under the cursor. */
export interface LayerRows {
  layer: string;
  value: string | null;
}

/** The nearest radar within reach, keeping `current` until another is `SWITCH_MARGIN_MI` nearer. */
export function chooseRadar(sites: readonly RadarSite[], at: LatLon, current: RadarSite | null): RadarSite | null {
  let best: RadarSite | null = null;
  let bestMi = Infinity;
  for (const s of sites) {
    const d = haversineMiles(at, s.coord);
    if (d < bestMi) {
      best = s;
      bestMi = d;
    }
  }
  if (!best || bestMi > REACH_MI) return null;
  if (current && current.id !== best.id) {
    const d = haversineMiles(at, current.coord);
    if (d <= REACH_MI && d - bestMi < SWITCH_MARGIN_MI) return current;
  }
  return best;
}

const lower = (layer: GridLayer) => (layer === "srv" ? "storm-relative velocity" : LAYER_NAME[layer].toLowerCase());

/** Said when a scan asked for still isn't held, rather than nothing at all. */
const notReady = (site: RadarSite, kind: PictureKind) =>
  `The ${site.name} radar's ${lower(kind)} scan isn't ready yet; press again in a moment.`;

function motionWords(motion: StormMotion | "none" | "unknown" | undefined): string {
  if (motion === undefined) return "";
  if (motion === "none") return " No storm is moving on that radar, so this is the velocity as measured.";
  if (motion === "unknown") return " The storms' motion couldn't be had, so this is the velocity as measured.";
  return ` The storms' motion is taken off: toward the ${said.compass(motion.towardDeg).speech} at ${Math.round(motion.kt)} knots.`;
}

/** The scan nearest `time`, within `SAME_SCAN_MS`, or -1. */
function nearest(frames: readonly RadialField[], time: number): number {
  let best = -1;
  let bestMs = SAME_SCAN_MS + 1;
  frames.forEach((f, i) => {
    const d = Math.abs(f.scanTime.getTime() - time);
    if (d < bestMs) {
      best = i;
      bestMs = d;
    }
  });
  return best;
}

export class GridLayerReader {
  private readonly pictures: RadarPictures;
  private readonly history: RadarHistory;
  /** The scan stepped back to, by its time; null for the newest. */
  private back: number | null = null;
  /** Storm-relative past scans, made once each. */
  private readonly srvMade = new WeakMap<RadialField, { motion: StormMotion; field: RadialField }>();
  private chosen: GridLayer = "rain";
  private site: RadarSite | null = null;
  /** Set by a layer change: the next move names the layer once. */
  private fresh = false;
  /** Counts the reads, so a scan landing for an earlier one leaves the rows alone. */
  private asked = 0;
  rows: LayerRows = { layer: `${LAYER_NAME.rain}, from the radar mosaic`, value: null };
  /** The picture last handed to the map, handed again while it's the same. */
  private shown: MapLayer | null = null;
  private readonly replay: ReplayRead | null;
  /** The layers L steps through. */
  private readonly layers: readonly GridLayer[];

  constructor(pictures: RadarPictures, history: RadarHistory = new RadarHistory(), opts: { replay?: ReplayRead; layer?: GridLayer } = {}) {
    this.pictures = pictures;
    this.history = history;
    this.replay = opts.replay ?? null;
    this.layers = this.replay ? GRID_LAYERS.filter((l) => l !== "rain") : GRID_LAYERS;
    const layer = opts.layer ?? this.layers[0];
    this.chosen = this.layers.includes(layer) ? layer : this.layers[0];
    if (this.replay) {
      this.site = this.replay.site;
      this.rows = { layer: `${LAYER_NAME[this.chosen]}, the ${this.replay.name} replay`, value: null };
    }
  }

  /** The radar read at `at`: the nearest, or the replay's own. */
  private radarFor(sites: readonly RadarSite[], at: LatLon, current: RadarSite | null): RadarSite | null {
    return this.replay ? this.replay.site : chooseRadar(sites, at, current);
  }

  /** Back to the newest scan: a replay's, when it moves on. */
  toNewest(): void {
    this.back = null;
  }

  /** "The newest scan", or a replay's latest so far. */
  private get newestWords(): string {
    return this.replay ? "the replay's latest scan" : "the newest scan";
  }

  /** Holds the scan `field` is of, as the one stepped to: the loop's frame, when a step pauses it. */
  hold(field: RadialField): void {
    const kind = this.chosen;
    const frames = this.site && kind !== "rain" ? this.timeline(this.site, kind) : null;
    if (!frames) return;
    const t = field.scanTime.getTime();
    this.back = t === frames[frames.length - 1].scanTime.getTime() ? null : t;
  }

  /** Stepped back from the newest scan. */
  get stepped(): boolean {
    return this.back != null;
  }

  /**
   * The radar's scans of `kind`, oldest first, as measured (storm-relative
   * is made from velocity): the past ones held, and the newest if it's newer
   * than those. Null until the past ones are held.
   */
  private timeline(site: RadarSite, kind: PictureKind): RadialField[] | null {
    const h = this.history.peek(site.id, PRODUCT[kind]);
    if (h.state !== "ready") return null;
    const frames = [...h.frames];
    const live = this.pictures.peek(site.id, kind === "srv" ? "velocity" : kind);
    if (live.state === "ready" && live.field.scanTime > frames[frames.length - 1].scanTime) frames.push(live.field);
    return frames;
  }

  /** What's read now: the newest scan, or the one stepped back to. */
  private current(site: RadarSite, kind: PictureKind): PictureState {
    if (this.back == null) return this.pictures.peek(site.id, kind);
    const h = this.history.peek(site.id, PRODUCT[kind]);
    if (h.state === "failed") return h;
    const frames = this.timeline(site, kind);
    if (!frames) return { state: "loading" };
    const i = nearest(frames, this.back);
    if (i < 0) return { state: "failed", error: "none at that time" };
    const field = frames[i];
    if (kind !== "srv") return { state: "ready", field };
    // The storms' motion now, as the radar's past storm tracking isn't held.
    const live = this.pictures.peek(site.id, "srv");
    if (live.state === "loading") return live;
    const motion = live.state === "ready" ? live.motion : "unknown";
    if (typeof motion !== "object") return { state: "ready", field, motion };
    let made = this.srvMade.get(field);
    if (made?.motion !== motion) this.srvMade.set(field, (made = { motion, field: stormRelative(field, motion) }));
    return { state: "ready", field: made.field, motion };
  }

  /** Fetches what `current` needs, then says it. */
  private loadCurrent(site: RadarSite, kind: PictureKind): Promise<PictureState> {
    if (this.back == null) return this.pictures.load(site.id, kind);
    return Promise.all([
      this.history.load(site.id, PRODUCT[kind]),
      this.pictures.load(site.id, kind === "srv" ? "srv" : kind)
    ]).then(() => this.current(site, kind));
  }

  /** "4 of 12" for a scan stepped back to; null for the newest. */
  private stepOf(site: RadarSite, kind: PictureKind, field: RadialField): { index: number; count: number } | null {
    if (this.back == null) return null;
    const frames = this.timeline(site, kind);
    const i = frames ? frames.findIndex((f) => f.scanTime.getTime() === field.scanTime.getTime()) : -1;
    return frames && i >= 0 ? { index: i + 1, count: frames.length } : null;
  }

  /** "the Paducah radar's 9:42 PM scan", with ", 4 of 12" when stepped back. */
  private scanOf(site: RadarSite, kind: PictureKind, state: PictureState, ctx: ReadContext): string {
    if (state.state !== "ready") return this.replay ? `the ${this.replay.name} replay` : `the ${site.name} radar`;
    const step = this.stepOf(site, kind, state.field);
    const time = formatLocalTime(state.field.scanTime, ctx.timeZone);
    const of = this.replay ? `the ${this.replay.name} replay's ${time} scan from the ${site.name} radar` : `the ${site.name} radar's ${time} scan`;
    return `${of}${step ? `, ${step.index} of ${step.count}` : ""}`;
  }

  get layer(): GridLayer {
    return this.chosen;
  }

  /** What the map draws: the layer from the cursor's radar, once its scan is held. Null for the mosaic. */
  picture(): MapLayer | null {
    if (this.chosen === "rain" || !this.site) return (this.shown = null);
    const state = this.current(this.site, this.chosen);
    if (state.state !== "ready") return (this.shown = null);
    const step = this.stepOf(this.site, this.chosen, state.field);
    const s = this.shown;
    if (s && s.kind === this.chosen && s.field === state.field && s.siteName === this.site.name && s.step?.index === step?.index && s.step?.count === step?.count) return s;
    return (this.shown = { kind: this.chosen, field: state.field, siteName: this.site.name, ...(step ? { step } : {}) });
  }

  /** Asks for the newest scan of what the map shows; null when it shows the mosaic. */
  refresh(): Promise<unknown> | null {
    return this.chosen === "rain" || !this.site ? null : this.loadCurrent(this.site, this.chosen);
  }

  /**
   * The map's loop: each scan held, oldest first, for the layer and radar
   * the cursor reads. Null for the mosaic or while they're fetched; `load`
   * fetches them.
   */
  loopFrames(): MapLayer[] | null {
    const site = this.site;
    const kind = this.chosen;
    if (kind === "rain" || !site) return null;
    const frames = this.timeline(site, kind);
    if (!frames || frames.length < 2) return null;
    const live = kind === "srv" ? this.pictures.peek(site.id, "srv") : null;
    const motion = live?.state === "ready" && typeof live.motion === "object" ? live.motion : null;
    const loop = { count: frames.length, first: frames[0].scanTime, last: frames[frames.length - 1].scanTime };
    return frames.map((f, i) => {
      let field = f;
      if (motion) {
        let made = this.srvMade.get(f);
        if (made?.motion !== motion) this.srvMade.set(f, (made = { motion, field: stormRelative(f, motion) }));
        field = made.field;
      }
      return { kind, field, siteName: site.name, step: { index: i + 1, count: frames.length }, loop };
    });
  }

  /** Fetches the scans `loopFrames` needs; null for the mosaic or no radar. */
  loadLoop(): Promise<unknown> | null {
    const site = this.site;
    const kind = this.chosen;
    if (kind === "rain" || !site) return null;
    return Promise.all([this.history.load(site.id, PRODUCT[kind]), this.pictures.load(site.id, kind)]);
  }

  /** ",", ".", "<", ">": a scan older or newer, or the oldest or newest held, and what it reads here. */
  time(move: TimeMove, at: LatLon, ctx: ReadContext): Readout {
    this.asked += 1;
    const asked = this.asked;
    const kind = this.chosen;
    if (kind === "rain") return { now: "Past scans are of the radar's own layers; L chooses one.", later: null };
    if (move === "newest" && this.back == null) {
      return { now: `Already ${this.newestWords}.`, later: null };
    }
    const site = this.site ?? (this.site = this.radarFor(ctx.sites, at, null));
    if (!site) return { now: "No radar reaches here.", later: null };
    const go = (): string => {
      const frames = this.timeline(site, kind);
      if (!frames) {
        const h = this.history.peek(site.id, PRODUCT[kind]);
        return h.state === "failed" ? `The ${site.name} radar's past scans couldn't be loaded.` : `The ${site.name} radar's past scans aren't ready yet; press again in a moment.`;
      }
      const n = frames.length;
      const was = this.current(site, kind);
      let cur = this.back == null ? n - 1 : nearest(frames, this.back);
      if (cur < 0) cur = n - 1;
      const to = move === "older" ? cur - 1 : move === "newer" ? cur + 1 : move === "oldest" ? 0 : n - 1;
      const edge = to < 0 ? (this.replay ? "No earlier scan in the replay. " : "No earlier scan is held. ") : "";
      const i = Math.max(0, Math.min(n - 1, to));
      this.back = i === n - 1 ? null : frames[i].scanTime.getTime();
      const state = this.current(site, kind);
      const value = this.valueAt(kind, site, state, at, ctx) ?? "";
      this.setRows(kind, site, state, value, ctx);
      const time = formatLocalTime(frames[i].scanTime, ctx.timeZone);
      const newest = this.newestWords;
      const head = `${edge}${i === n - 1 ? `${newest[0].toUpperCase()}${newest.slice(1)}, ` : "Scan "}${i + 1} of ${n}, ${time}.`;
      // What changed here since the scan before, said after the value.
      let change = "";
      if (was.state === "ready" && state.state === "ready" && was.field !== state.field) {
        const a = sampleField(was.field, at);
        const b = sampleField(state.field, at);
        if (a && b) {
          const before = boxWords(kind, a.box, ctx.wording);
          const wasTime = formatLocalTime(was.field.scanTime, ctx.timeZone);
          change = before === boxWords(kind, b.box, ctx.wording) ? ` The same at ${wasTime}.` : ` At ${wasTime}: ${before}.`;
        }
      }
      return `${head} Here: ${value}${change}`;
    };
    if (this.timeline(site, kind) && (kind !== "srv" || this.pictures.peek(site.id, "srv").state !== "loading")) {
      void this.history.load(site.id, PRODUCT[kind]);
      return { now: go(), later: null };
    }
    return {
      now: `Getting the ${site.name} radar's past scans.`,
      // Stepped only if nothing was pressed meanwhile, as then it wasn't heard.
      later: Promise.all([this.history.load(site.id, PRODUCT[kind]), this.pictures.load(site.id, kind)]).then(() => (asked === this.asked ? go() : null))
    };
  }

  /** The value under `at` as a sentence, with the scan's age when it's old, or null while it's fetched. */
  private valueAt(kind: PictureKind, site: RadarSite, state: PictureState, at: LatLon, ctx: ReadContext): string | null {
    if (state.state === "loading") return null;
    if (state.state === "failed") {
      return this.back == null
        ? `No ${lower(kind)} scan from the ${site.name} radar.`
        : `No ${lower(kind)} scan from the ${site.name} radar near ${formatLocalTime(new Date(this.back), ctx.timeZone)}.`;
    }
    const s = sampleField(state.field, at);
    if (!s) return `Out of the ${site.name} radar's range.`;
    const age = ctx.now.getTime() - state.field.scanTime.getTime();
    // A scan stepped back to is old by choice, not news.
    const old = this.back == null && !this.replay && age >= OLD_SCAN_MS ? ` Scan ${ageWords(age)} old.` : "";
    return `${boxWords(kind, s.box, ctx.wording)}.${old}`;
  }

  private setRows(kind: PictureKind | null, site: RadarSite | null, state: PictureState | null, value: string | null, ctx: ReadContext): void {
    if (!kind) {
      this.rows = { layer: `${LAYER_NAME.rain}, from the radar mosaic`, value: null };
      return;
    }
    const from = !site ? "no radar reaches here" : state?.state === "ready" ? this.scanOf(site, kind, state, ctx) : state?.state === "failed" ? `no scan from the ${site.name} radar` : `getting the ${site.name} radar's scan`;
    // Always a value for a radar layer, so the panel's rows don't come and go.
    this.rows = { layer: `${LAYER_NAME[kind]}, ${from}`, value: value ?? (site && state?.state === "loading" ? "Not yet" : "None") };
  }

  /** The words once `kind` has loaded, if it wasn't held. */
  private whenLoaded(kind: PictureKind, site: RadarSite, at: LatLon, ctx: ReadContext, say: (state: PictureState, value: string) => string): Promise<string | null> {
    const asked = this.asked;
    return this.loadCurrent(site, kind).then((state) => {
      if (state.state === "loading") return notReady(site, kind);
      const value = this.valueAt(kind, site, state, at, ctx)!;
      if (asked === this.asked) this.setRows(kind, site, state, value, ctx);
      if (state.state === "failed") return `The ${site.name} radar's ${lower(kind)} scan couldn't be loaded.`;
      return say(state, value);
    });
  }

  /** L or Shift+L: the next or previous layer, and what it reads here. */
  step(dir: 1 | -1, at: LatLon, ctx: ReadContext): Readout {
    this.asked += 1;
    const layers = this.layers;
    const i = layers.indexOf(this.chosen);
    this.chosen = layers[(i + dir + layers.length) % layers.length];
    const name = `${LAYER_NAME[this.chosen]}, ${layers.indexOf(this.chosen) + 1} of ${layers.length}`;
    const kind = this.chosen;
    if (kind === "rain") {
      this.site = null;
      // The mosaic has no past here; another layer starts at the newest.
      this.back = null;
      this.setRows(null, null, null, null, ctx);
      return { now: `${name}, from the radar mosaic.`, later: null };
    }
    this.fresh = true;
    if (!this.replay && ctx.sites.length === 0) {
      this.setRows(kind, null, null, null, ctx);
      return { now: `${name}. The list of radars hasn't loaded yet.`, later: null };
    }
    // Stepped back, the radar is held with the time.
    const site = (this.site = this.back != null && this.site ? this.site : this.radarFor(ctx.sites, at, null));
    if (!site) {
      this.setRows(kind, null, null, null, ctx);
      return { now: `${name}. No radar reaches here.`, later: null };
    }
    const state = this.current(site, kind);
    const value = this.valueAt(kind, site, state, at, ctx);
    this.setRows(kind, site, state, value, ctx);
    const motion = (s: PictureState) => (s.state === "ready" ? motionWords(s.motion) : "");
    if (state.state === "ready") {
      // The name was just said with the value, so the next move needn't.
      this.fresh = false;
      void this.loadCurrent(site, kind);
      return { now: `${name}, ${this.scanOf(site, kind, state, ctx)}.${motion(state)} Here: ${value}`, later: null };
    }
    const now = state.state === "failed" ? `${name}. ${value}` : `${name}: getting the ${site.name} radar's scan.`;
    return {
      now,
      later: this.whenLoaded(kind, site, at, ctx, (s, v) => `Here: ${v} From ${this.scanOf(site, kind, s, ctx)}.${motion(s)}`)
    };
  }

  /**
   * A move's words for the layer: `lead` before the position (the radar
   * changed), `value` after it. Null for the mosaic, which the caller reads.
   */
  brief(at: LatLon, ctx: ReadContext): { lead: string; value: string; later: Promise<string | null> | null } | null {
    const kind = this.chosen;
    if (kind === "rain") return null;
    this.asked += 1;
    const before = this.site;
    const site = (this.site = this.back != null && before ? before : this.radarFor(ctx.sites, at, before));
    if (!site) {
      this.setRows(kind, null, null, null, ctx);
      return { lead: "", value: "No radar reaches here.", later: null };
    }
    const lead = before && before.id !== site.id ? `Now from the ${site.name} radar.` : "";
    // Correlation names itself ("Correlation 0.97", "CC 0.97"); velocity
    // and storm-relative read alike, so they're told apart here.
    const named = (v: string) => {
      if (!this.fresh) return v;
      this.fresh = false;
      return kind === "cc" ? v : `${LAYER_NAME[kind]}: ${v}`;
    };
    const state = this.current(site, kind);
    const value = this.valueAt(kind, site, state, at, ctx);
    this.setRows(kind, site, state, value, ctx);
    if (value != null) {
      void this.loadCurrent(site, kind);
      return { lead, value: state.state === "ready" ? named(value) : value, later: null };
    }
    return { lead, value: `Getting the ${site.name} radar's scan.`, later: this.whenLoaded(kind, site, at, ctx, (_s, v) => named(v)) };
  }

  /** Enter: the value first, then where it's from. Null for the mosaic. */
  full(at: LatLon, ctx: ReadContext): Readout | null {
    const kind = this.chosen;
    if (kind === "rain") return null;
    this.asked += 1;
    const site = (this.site = this.back != null && this.site ? this.site : this.radarFor(ctx.sites, at, this.site));
    if (!site) return { now: `${LAYER_NAME[kind]}: no radar reaches here.`, later: null };
    const words = (state: PictureState): string => {
      const value = this.valueAt(kind, site, state, at, ctx)!;
      if (state.state !== "ready") return `${LAYER_NAME[kind]}: ${value}`;
      const s = sampleField(state.field, at);
      if (!s) return `${LAYER_NAME[kind]}: ${value}`;
      // The age is said with the time below, so not here as well.
      const mph = mphWords(kind, s.box);
      const head = `${boxWords(kind, s.box, ctx.wording)}${mph ? `, ${mph}` : ""}.`;
      const ft = roundBeamFt(beamHeightFt(s.rangeMi)).toLocaleString("en-US");
      const time = formatLocalTime(state.field.scanTime, ctx.timeZone);
      const step = this.stepOf(site, kind, state.field);
      const motion =
        typeof state.motion === "object"
          ? ` Less the storms' motion, toward the ${said.compass(state.motion.towardDeg).speech} at ${Math.round(state.motion.kt)} knots, the mean of the storms that radar tracks.`
          : motionWords(state.motion);
      return (
        `${LAYER_NAME[kind]}: ${head} From the ${site.name} radar, ${Math.round(s.rangeMi)} miles ${said.compass(s.azimuthDeg).speech} of it, ` +
        // A replay's scan is of its time, so it has no age.
        `its lowest beam roughly ${ft} feet up there. The ${time} scan${this.replay ? "" : `, ${scanAgeWords(state.field.scanTime, ctx.now)}`}` +
        `${step ? `, ${step.index} of the ${step.count} held` : ""}.${motion}`
      );
    };
    const state = this.current(site, kind);
    if (state.state === "loading") {
      return {
        now: `${LAYER_NAME[kind]}: getting the ${site.name} radar's scan.`,
        later: this.loadCurrent(site, kind).then((s) => (s.state === "loading" ? `${LAYER_NAME[kind]}: ${notReady(site, kind)}` : words(s)))
      };
    }
    void this.loadCurrent(site, kind);
    return { now: words(state), later: null };
  }
}
