import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";
import type { MarineService } from "../../marine/MarineService";
import { marineItems, marineSpeech, zoneName, MARINE_MI, type MarineItem } from "../../marine/marine";
import { fullName } from "../../places/placeName";

export interface MarineData {
  place: Place;
  /** The waters' name, said; null inland or when it can't be read. */
  zoneName: string | null;
  /** In effect, the forecast periods, then the tides: the arrow walk. */
  items: MarineItem[];
  /** Why there's nothing, when there isn't. */
  reason: string;
}

/**
 * The coastal waters forecast next to home, with the tides: Weatherscan's
 * Boat & Beach, in coastal markets only. Inland, or with the forecast
 * down, it's empty and the loop passes over it.
 */
export class MarineScene implements Scene<MarineData> {
  readonly id = "marine";
  readonly title = "Marine Forecast";
  readonly defaultHoldMs = 18_000;

  constructor(private readonly marine: MarineService) {}

  async isEmpty(ctx: SceneContext): Promise<boolean> {
    return this.marine.knownZone(ctx.place) === null;
  }

  async prepare(ctx: SceneContext): Promise<RenderedScene<MarineData>> {
    const place = await ctx.weather.ensureGrid(ctx.place).catch(() => ctx.place);
    const where = fullName(place);
    let data: MarineData;
    let speech: string;
    try {
      const report = await this.marine.report(place, place.nwsGrid?.office ?? null);
      if (!report) {
        data = { place, zoneName: null, items: [], reason: `No coastal waters within ${MARINE_MI} miles of ${where}.` };
        speech = data.reason;
      } else {
        const now = new Date();
        data = { place, zoneName: zoneName(report.zone.name), items: marineItems(report, place, now), reason: "" };
        speech = marineSpeech(report, place, now);
      }
    } catch {
      data = { place, zoneName: null, items: [], reason: "The marine forecast is not available right now." };
      speech = data.reason;
    }
    return {
      id: this.id,
      title: this.title,
      data,
      speech,
      holdMs: this.defaultHoldMs,
      empty: data.items.length === 0
    };
  }
}
