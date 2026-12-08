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
 */
import type { LatLon } from "../../core/types";
import { beamHeightFt, roundBeamFt, type RadarSite } from "../../core/radar/beam";
import { haversineMiles } from "../../core/radar/TileMath";
import { formatLocalTime } from "../../core/time";
import * as said from "../../core/said";
import { ageWords, OLD_SCAN_MS } from "../../radar/level3/stormList";
import { sampleField } from "../../radar/level3/radial";
import type { RadarWording } from "../../radar/level3/narrate";
import type { PictureKind, PictureState, RadarPictures, StormMotion } from "../../radar/level3/pictures";
import { boxWords, GRID_LAYERS, LAYER_NAME, mphWords, scanAgeWords, type GridLayer } from "../../radar/level3/layerWords";
import type { MapLayer } from "../../radar/level3/mapLayer";

/** Another radar must be this much nearer before the cursor changes to it. */
export const SWITCH_MARGIN_MI = 10;
/** Past this from every radar, none is read: velocity reaches 186 miles. */
export const REACH_MI = 186;

export interface ReadContext {
  sites: readonly RadarSite[];
  wording: RadarWording;
  now: Date;
  /** The place's zone, for scan times. */
  timeZone: string | null | undefined;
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

/** "the Paducah radar's 9:42 PM scan" */
const scanOf = (site: RadarSite, state: PictureState, ctx: ReadContext) =>
  state.state === "ready" ? `the ${site.name} radar's ${formatLocalTime(state.field.scanTime, ctx.timeZone)} scan` : `the ${site.name} radar`;

/** Said when a scan asked for still isn't held, rather than nothing at all. */
const notReady = (site: RadarSite, kind: PictureKind) =>
  `The ${site.name} radar's ${lower(kind)} scan isn't ready yet; press again in a moment.`;

function motionWords(motion: StormMotion | "none" | "unknown" | undefined): string {
  if (motion === undefined) return "";
  if (motion === "none") return " No storm is moving on that radar, so this is the velocity as measured.";
  if (motion === "unknown") return " The storms' motion couldn't be had, so this is the velocity as measured.";
  return ` The storms' motion is taken off: toward the ${said.compass(motion.towardDeg).speech} at ${Math.round(motion.kt)} knots.`;
}

export class GridLayerReader {
  private readonly pictures: RadarPictures;
  private chosen: GridLayer = "rain";
  private site: RadarSite | null = null;
  /** Set by a layer change: the next move names the layer once. */
  private fresh = false;
  /** Counts the reads, so a scan landing for an earlier one leaves the rows alone. */
  private asked = 0;
  rows: LayerRows = { layer: `${LAYER_NAME.rain}, from the radar mosaic`, value: null };
  /** The picture last handed to the map, handed again while it's the same. */
  private shown: MapLayer | null = null;

  constructor(pictures: RadarPictures) {
    this.pictures = pictures;
  }

  get layer(): GridLayer {
    return this.chosen;
  }

  /** What the map draws: the layer from the cursor's radar, once its scan is held. Null for the mosaic. */
  picture(): MapLayer | null {
    if (this.chosen === "rain" || !this.site) return (this.shown = null);
    const state = this.pictures.peek(this.site.id, this.chosen);
    if (state.state !== "ready") return (this.shown = null);
    const s = this.shown;
    if (s && s.kind === this.chosen && s.field === state.field && s.siteName === this.site.name) return s;
    return (this.shown = { kind: this.chosen, field: state.field, siteName: this.site.name });
  }

  /** Asks for the newest scan of what the map shows; null when it shows the mosaic. */
  refresh(): Promise<unknown> | null {
    return this.chosen === "rain" || !this.site ? null : this.pictures.load(this.site.id, this.chosen);
  }

  /** The value under `at` as a sentence, with the scan's age when it's old, or null while it's fetched. */
  private valueAt(kind: PictureKind, site: RadarSite, state: PictureState, at: LatLon, ctx: ReadContext): string | null {
    if (state.state === "loading") return null;
    if (state.state === "failed") return `No ${lower(kind)} scan from the ${site.name} radar.`;
    const s = sampleField(state.field, at);
    if (!s) return `Out of the ${site.name} radar's range.`;
    const age = ctx.now.getTime() - state.field.scanTime.getTime();
    const old = age >= OLD_SCAN_MS ? ` Scan ${ageWords(age)} old.` : "";
    return `${boxWords(kind, s.box, ctx.wording)}.${old}`;
  }

  private setRows(kind: PictureKind | null, site: RadarSite | null, state: PictureState | null, value: string | null, ctx: ReadContext): void {
    if (!kind) {
      this.rows = { layer: `${LAYER_NAME.rain}, from the radar mosaic`, value: null };
      return;
    }
    const from = !site ? "no radar reaches here" : state?.state === "ready" ? scanOf(site, state, ctx) : state?.state === "failed" ? `no scan from the ${site.name} radar` : `getting the ${site.name} radar's scan`;
    // Always a value for a radar layer, so the panel's rows don't come and go.
    this.rows = { layer: `${LAYER_NAME[kind]}, ${from}`, value: value ?? (site && state?.state === "loading" ? "Not yet" : "None") };
  }

  /** The words once `kind` has loaded, if it wasn't held. */
  private whenLoaded(kind: PictureKind, site: RadarSite, at: LatLon, ctx: ReadContext, say: (state: PictureState, value: string) => string): Promise<string | null> {
    const asked = this.asked;
    return this.pictures.load(site.id, kind).then((state) => {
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
    const i = GRID_LAYERS.indexOf(this.chosen);
    this.chosen = GRID_LAYERS[(i + dir + GRID_LAYERS.length) % GRID_LAYERS.length];
    const name = `${LAYER_NAME[this.chosen]}, ${GRID_LAYERS.indexOf(this.chosen) + 1} of ${GRID_LAYERS.length}`;
    const kind = this.chosen;
    if (kind === "rain") {
      this.site = null;
      this.setRows(null, null, null, null, ctx);
      return { now: `${name}, from the radar mosaic.`, later: null };
    }
    this.fresh = true;
    if (ctx.sites.length === 0) {
      this.setRows(kind, null, null, null, ctx);
      return { now: `${name}. The list of radars hasn't loaded yet.`, later: null };
    }
    const site = (this.site = chooseRadar(ctx.sites, at, null));
    if (!site) {
      this.setRows(kind, null, null, null, ctx);
      return { now: `${name}. No radar reaches here.`, later: null };
    }
    const state = this.pictures.peek(site.id, kind);
    const value = this.valueAt(kind, site, state, at, ctx);
    this.setRows(kind, site, state, value, ctx);
    const motion = (s: PictureState) => (s.state === "ready" ? motionWords(s.motion) : "");
    if (state.state === "ready") {
      // The name was just said with the value, so the next move needn't.
      this.fresh = false;
      void this.pictures.load(site.id, kind);
      return { now: `${name}, ${scanOf(site, state, ctx)}.${motion(state)} Here: ${value}`, later: null };
    }
    const now = state.state === "failed" ? `${name}. ${value}` : `${name}: getting the ${site.name} radar's scan.`;
    return {
      now,
      later: this.whenLoaded(kind, site, at, ctx, (s, v) => `Here: ${v} From ${scanOf(site, s, ctx)}.${motion(s)}`)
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
    const site = (this.site = chooseRadar(ctx.sites, at, before));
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
    const state = this.pictures.peek(site.id, kind);
    const value = this.valueAt(kind, site, state, at, ctx);
    this.setRows(kind, site, state, value, ctx);
    if (value != null) {
      void this.pictures.load(site.id, kind);
      return { lead, value: state.state === "ready" ? named(value) : value, later: null };
    }
    return { lead, value: `Getting the ${site.name} radar's scan.`, later: this.whenLoaded(kind, site, at, ctx, (_s, v) => named(v)) };
  }

  /** Enter: the value first, then where it's from. Null for the mosaic. */
  full(at: LatLon, ctx: ReadContext): Readout | null {
    const kind = this.chosen;
    if (kind === "rain") return null;
    this.asked += 1;
    const site = (this.site = chooseRadar(ctx.sites, at, this.site));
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
      const motion =
        typeof state.motion === "object"
          ? ` Less the storms' motion, toward the ${said.compass(state.motion.towardDeg).speech} at ${Math.round(state.motion.kt)} knots, the mean of the storms that radar tracks.`
          : motionWords(state.motion);
      return (
        `${LAYER_NAME[kind]}: ${head} From the ${site.name} radar, ${Math.round(s.rangeMi)} miles ${said.compass(s.azimuthDeg).speech} of it, ` +
        `its lowest beam roughly ${ft} feet up there. The ${time} scan, ${scanAgeWords(state.field.scanTime, ctx.now)}.${motion}`
      );
    };
    const state = this.pictures.peek(site.id, kind);
    if (state.state === "loading") {
      return {
        now: `${LAYER_NAME[kind]}: getting the ${site.name} radar's scan.`,
        later: this.pictures.load(site.id, kind).then((s) => (s.state === "loading" ? `${LAYER_NAME[kind]}: ${notReady(site, kind)}` : words(s)))
      };
    }
    void this.pictures.load(site.id, kind);
    return { now: words(state), later: null };
  }
}
