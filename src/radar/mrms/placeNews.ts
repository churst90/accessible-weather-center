/**
 * What NOAA's multi-radar mosaic says about the user's places: hail near a
 * place now, and rotation that passed near one in the last hour.
 *
 * Near is within `NEAR_PLACE_MI`, which is where the hail or the spin was,
 * not where a storm may go. Hail is said when it starts (0.75 inches or
 * more estimated), again only when it reaches a larger named size, and once
 * when it's been under that for `HAIL_END_MS`, only after its start was
 * said. Rotation is said when a low-level track of moderate or stronger
 * first passes near a place, and again only when it's a band stronger; a
 * place forgets it after an hour with no track near it, so the same track
 * sliding out of the hour and back isn't said twice.
 *
 * The mosaic's hail size is an estimate from the radars, and a rotation
 * track is spin the radars saw, not a tornado, and the plain words say so.
 * This is the radar's own data; nothing here is a warning.
 */
import * as said from "../../core/said";
import type { StormAt } from "../../core/alerts/stormTown";
import { formatLocalTime } from "../../core/time";
import { hailName, type NarrationPlace, type RadarWording } from "../level3/narrate";
import type { NearRead } from "./near";

/** Hail or rotation this close to a place is near it. */
export const NEAR_PLACE_MI = 3;
/** Hail under the start size this long has ended. */
export const HAIL_END_MS = 10 * 60_000;
/** A place with no rotation track near it this long forgets the last one said. */
export const ROTATION_FORGET_MS = 60 * 60_000;
/** Hail this large or larger is urgent (tier 2), as giant hail is in the storm narration. */
const GIANT_IN = 2;
const START_IN = 0.75;

export type RotationBand = "weak" | "moderate" | "strong" | "very strong";
const BANDS: readonly RotationBand[] = ["weak", "moderate", "strong", "very strong"];

/**
 * Where the plain words for a rotation track's strength begin, in the
 * mosaic's thousandths of a second. These are AWC's choice, not NOAA's,
 * kept here to tune; mid-level spin runs stronger than low-level, so it
 * has its own.
 */
export const ROTATION_BANDS: Record<"low" | "mid", readonly number[]> = {
  low: [10, 15, 20, 30],
  mid: [12, 18, 25, 35]
};

/** The plain word for a track's strength, or null under weak. */
export function rotationBand(level: "low" | "mid", value: number): RotationBand | null {
  let band: RotationBand | null = null;
  ROTATION_BANDS[level].forEach((from, i) => {
    if (value >= from) band = BANDS[i];
  });
  return band;
}

/** Millimetres to inches, to the nearest quarter. */
export const hailInches = (mm: number) => Math.round(mm / 25.4 / 0.25) * 0.25;

export const inchWords = (n: number) => (n === 1 ? "1 inch" : `${n} inches`);

/** "Hail up to 1.5 inches, ping pong ball size", or under three-quarters, as the hail size words. */
export function hailSizeWords(inches: number): string {
  const name = hailName(inches);
  return `hail up to ${inchWords(inches)}${name ? `, ${name} size` : ""}`;
}

/** "2 miles northwest of you", or "within a mile of Cayce". */
export function whereWords(read: { miles: number; bearingDeg: number }, place: NarrationPlace): string {
  const who = place.isHome ? "you" : place.name;
  const mi = Math.round(read.miles);
  if (mi < 1) return `within a mile of ${who}`;
  return `${mi} ${mi === 1 ? "mile" : "miles"} ${said.compass(read.bearingDeg).speech} of ${who}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plain, radar, and both: plain with the radar terms in brackets after `at`. */
function worded(wording: RadarWording, plain: string, radar: string): string {
  return wording === "plain" ? plain : wording === "radar" ? radar : `${plain} (${radar})`;
}

/** What the satellite's lightning says near a place (src/radar/glm), told the same way. */
export type LightningKind = "lightning-started" | "lightning-close" | "lightning-ended" | "lightning-jump";

export const isLightning = (a: { kind: string }) => a.kind.startsWith("lightning-");

/** NOAA's storm model's chances (src/radar/probsevere): storm news, under its own switch. */
export const isProbSevere = (a: { kind: string }) => a.kind === "probsevere";

export interface PlaceAnnouncement {
  kind: "hail-started" | "hail-grew" | "hail-ended" | "rotation-passed" | LightningKind | "probsevere";
  place: NarrationPlace;
  /** 2 is urgent, 3 is routine. */
  tier: 2 | 3;
  /** Said, and shown as the notification's body. */
  text: string;
  title: string;
  /** A notice with no sound: news, not an alarm. */
  quiet: boolean;
  /** A rotation track's strength, so its recorded line says the same. */
  band?: RotationBand;
  /** Where it is, for the town its notification names; absent for news with no one spot. */
  at?: StormAt;
}

/** What's held about one place between checks. */
interface PlaceState {
  /** The hail size said last, in inches; null when none is said. */
  hailIn: number | null;
  /** When the hail near the place went under the start size, while said. */
  hailUnderSince: number | null;
  rotation: RotationBand | null;
  rotationSeenAt: number;
}

export interface PlaceReads {
  /** The mosaic's hail size now near the place, as `largestNear` read it, in millimetres. */
  hail: NearRead | null;
  /** The low-level rotation track of the last hour near the place. */
  rotationLow: NearRead | null;
  /** The mosaic file's time. */
  hailTime: number;
  rotationTime: number;
}

const placeKey = (p: NarrationPlace) => `${p.coord.lat.toFixed(4)},${p.coord.lon.toFixed(4)}`;

export class PlaceNews {
  private readonly states = new Map<string, PlaceState>();

  /** Forgets places no longer watched. */
  keep(places: readonly NarrationPlace[]): void {
    const keys = new Set(places.map(placeKey));
    for (const k of this.states.keys()) if (!keys.has(k)) this.states.delete(k);
  }

  forget(): void {
    this.states.clear();
  }

  /**
   * What's new at `place` since the last check. A read that's null (not had) changes nothing.
   * `scanTime`, in a replay, is the scan already said before the news: a file within two
   * minutes of it isn't given a time of its own.
   */
  check(place: NarrationPlace, reads: PlaceReads, now: number, wording: RadarWording, scanTime?: number): PlaceAnnouncement[] {
    const k = placeKey(place);
    let st = this.states.get(k);
    if (!st) {
      st = { hailIn: null, hailUnderSince: null, rotation: null, rotationSeenAt: -Infinity };
      this.states.set(k, st);
    }
    const out: PlaceAnnouncement[] = [];
    const who = place.isHome ? "you" : place.name;
    const time = (t: number) => formatLocalTime(new Date(t), place.timeZone);
    const from = (t: number) => {
      const same = scanTime !== undefined && Math.abs(t - scanTime) <= 2 * 60_000;
      if (wording === "radar") return same ? " NOAA mosaic." : ` NOAA mosaic, ${time(t)}.`;
      return same ? " From all radars combined, NOAA's mosaic." : ` From all radars combined, NOAA's mosaic at ${time(t)}.`;
    };

    const hail = reads.hail;
    if (hail && hail.kind !== "outside") {
      const inches = hail.kind === "value" ? hailInches(hail.value) : 0;
      if (hail.kind === "value" && inches >= START_IN) {
        st.hailUnderSince = null;
        const grew = st.hailIn !== null && inches > st.hailIn && hailName(inches) !== hailName(st.hailIn);
        if (st.hailIn === null || grew) {
          const where = whereWords(hail, place);
          const lead = grew ? `Hail near ${who} getting larger: ${hailSizeWords(inches)}` : capital(hailSizeWords(inches));
          const mesh = `MESH ${inchWords(inches)}`;
          const text =
            wording === "plain" ? `${lead}, estimated, ${where}.`
            : wording === "radar" ? `${mesh}, ${where}.`
            : `${lead}, estimated (${mesh}), ${where}.`;
          out.push({
            kind: grew ? "hail-grew" : "hail-started",
            place,
            tier: inches >= GIANT_IN ? 2 : 3,
            text: text + from(reads.hailTime),
            title: `${grew ? "Larger hail" : "Hail"} near ${who}`,
            quiet: false,
            at: { coord: hail.at, lead: "The hail is" }
          });
          st.hailIn = inches;
        }
      } else if (st.hailIn !== null) {
        st.hailUnderSince ??= reads.hailTime;
        if (now - st.hailUnderSince >= HAIL_END_MS) {
          const was = st.hailIn;
          out.push({
            kind: "hail-ended",
            place,
            tier: 3,
            text: capital(worded(wording, `the hail near ${who} has ended`, `MESH under 0.75 inches near ${who}`)) + "." + from(reads.hailTime),
            title: `Hail near ${who} has ended`,
            // Quiet, unless it was giant hail.
            quiet: was < GIANT_IN
          });
          st.hailIn = null;
          st.hailUnderSince = null;
        }
      }
    }

    const rot = reads.rotationLow;
    if (rot && rot.kind !== "outside") {
      const band = rot.kind === "value" ? rotationBand("low", rot.value) : null;
      const counts = band !== null && BANDS.indexOf(band) >= BANDS.indexOf("moderate");
      if (counts && rot.kind === "value") {
        st.rotationSeenAt = now;
        if (st.rotation === null || BANDS.indexOf(band) > BANDS.indexOf(st.rotation)) {
          const where = whereWords(rot, place);
          const strength = Math.round(rot.value);
          const plain = `${capital(band)} rotation passed ${where} in the last hour, near the ground, strength ${strength}.`;
          const radar = `Low-level rotation track ${strength}, ${where}, last 60 minutes.`;
          const spin = " The radar sees spin, not a tornado.";
          const text =
            wording === "plain" ? plain + spin
            : wording === "radar" ? radar
            : `${capital(band)} rotation passed ${where} in the last hour, near the ground, strength ${strength} (low-level rotation track ${strength}).${spin}`;
          out.push({
            kind: "rotation-passed",
            place,
            tier: band === "moderate" ? 3 : 2,
            text: text + from(reads.rotationTime),
            title: `Rotation passed near ${place.isHome ? "you" : place.name}`,
            quiet: false,
            band,
            at: { coord: rot.at, lead: "The rotation passed" }
          });
          st.rotation = band;
        }
      } else if (st.rotation !== null && now - st.rotationSeenAt >= ROTATION_FORGET_MS) {
        st.rotation = null;
      }
    }
    return out;
  }
}

