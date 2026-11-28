import type { Place } from "../../types";
import type { Scene, SceneContext, RenderedScene } from "../Scene";

export interface UpNextData {
  place: Place;
  /** The titles of the scenes coming up, in order. */
  titles: string[];
}

/** How many coming scenes the screen lists. */
export const UP_NEXT_COUNT = 3;

/**
 * "Up Next": the next few products in the rotation, on the Weatherscan
 * Local's own plate (neighborhood/upnext.webp, the one plate in its pack
 * with no other product to hang on).
 *
 * The scheduler is what knows the rotation, including which scenes are
 * switched off and which came up empty last time round, so the list comes
 * from `ctx.upcoming`. Nothing coming up is an empty scene, which the loop
 * passes over.
 */
export class UpNextScene implements Scene<UpNextData> {
  readonly id = "upnext";
  readonly title = "Up Next";
  readonly defaultHoldMs = 8_000;

  async prepare(ctx: SceneContext): Promise<RenderedScene<UpNextData>> {
    const titles = (await ctx.upcoming?.(UP_NEXT_COUNT)) ?? [];
    return {
      id: this.id,
      title: this.title,
      data: { place: ctx.place, titles },
      speech: titles.length > 0 ? `Up next: ${spokenList(titles)}.` : "Nothing else is in the rotation.",
      holdMs: this.defaultHoldMs,
      empty: titles.length === 0,
    };
  }
}

function spokenList(xs: string[]): string {
  if (xs.length <= 2) return xs.join(" and ");
  return `${xs.slice(0, -1).join(", ")}, and ${xs[xs.length - 1]}`;
}
