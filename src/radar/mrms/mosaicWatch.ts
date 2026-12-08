/**
 * Reads NOAA's multi-radar mosaic around each of the user's places and
 * says what's new there (`PlaceNews`): the hail size now, and the last
 * hour's low-level rotation track.
 *
 * Live, it reads the newest files; given a time, the files at that time,
 * for replays. A field it can't have (failed, behind, or before the
 * archive) changes nothing for that check.
 */
import { boxAround } from "../../core/radar/TileMath";
import type { NarrationPlace, RadarWording } from "../level3/narrate";
import { largestNear, type NearRead } from "./near";
import { NEAR_PLACE_MI, PlaceNews, type PlaceAnnouncement } from "./placeNews";
import { MrmsFields, type MrmsKind } from "./source";

export interface MosaicCheck {
  check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number): Promise<PlaceAnnouncement[]>;
  forget(): void;
}

export class MosaicWatch implements MosaicCheck {
  private readonly fields: MrmsFields;
  private readonly news = new PlaceNews();

  constructor(fields: MrmsFields = new MrmsFields()) {
    this.fields = fields;
  }

  /** What's new at each place, home first. `at` reads the mosaic at that time instead of now. */
  async check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number): Promise<PlaceAnnouncement[]> {
    this.news.keep(places);
    const reads = await Promise.all(places.map(async (p) => {
      // A mile past near, so every point near the place is in the window read.
      const box = boxAround(p.coord, NEAR_PLACE_MI + 1);
      const read = async (kind: MrmsKind): Promise<{ near: NearRead; time: number } | null> => {
        const s = at === undefined ? await this.fields.load(kind, box) : await this.fields.loadAt(kind, box, at);
        return s.state === "ready" ? { near: largestNear(kind, s.field, p.coord, NEAR_PLACE_MI), time: s.field.time } : null;
      };
      const [hail, rotationLow] = await Promise.all([read("hail"), read("rotationLow")]);
      return { p, hail, rotationLow };
    }));
    return reads.flatMap(({ p, hail, rotationLow }) =>
      this.news.check(p, { hail: hail?.near ?? null, rotationLow: rotationLow?.near ?? null, hailTime: hail?.time ?? now, rotationTime: rotationLow?.time ?? now }, now, wording, at)
    );
  }

  forget(): void {
    this.news.forget();
  }
}
