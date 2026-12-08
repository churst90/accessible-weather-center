/**
 * Reads the GOES satellite's lightning around each of the user's places and
 * says what's new there (`LightningNews`).
 *
 * Each check reads only the files since the last: three a minute, about
 * 450 KB each, live. The first reads the last `WINDOW_MS`; after a long
 * pause (the computer asleep) it reads that much again, and the gap is
 * known as one. Given a time, for replays, it reads up to that time, at
 * most `REPLAY_BACK_MS` back. A satellite that can't be read changes
 * nothing for that check.
 */
import { boxAround } from "../../core/radar/TileMath";
import type { NarrationPlace, RadarWording } from "../level3/narrate";
import type { PlaceAnnouncement } from "../mrms/placeNews";
import { LightningNews, NEAR_MI, WINDOW_MS } from "./lightningNews";
import { GLM_FILE_MS, GlmSource, glmBucket, type GlmRead } from "./source";

/** A replay reads this far back from each scan, so scans a few minutes apart run on. */
export const REPLAY_BACK_MS = 10 * 60_000;

export interface LightningCheck {
  check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number): Promise<PlaceAnnouncement[]>;
  forget(): void;
  /** Lightning told at a place and not yet ended. */
  readonly busy: boolean;
}

export class LightningWatch implements LightningCheck {
  private readonly source: GlmSource;
  private readonly news = new LightningNews();
  /** The end of the newest file read from each satellite. */
  private readonly through = new Map<string, number>();

  constructor(source: GlmSource = new GlmSource()) {
    this.source = source;
  }

  get busy(): boolean {
    return this.news.busy;
  }

  /** What's new at each place, home first. `at` reads the files up to that time instead of now. */
  async check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number): Promise<PlaceAnnouncement[]> {
    this.news.keep(places);
    const t = at ?? now;
    const byBucket = new Map<string, NarrationPlace[]>();
    for (const p of places) {
      const b = glmBucket(p.coord.lon, t);
      if (b) byBucket.set(b, [...(byBucket.get(b) ?? []), p]);
    }
    const reads = new Map<string, GlmRead>();
    await Promise.all([...byBucket].map(async ([bucket, ps]) => {
      const last = this.through.get(bucket);
      const back = t - (at === undefined ? WINDOW_MS : REPLAY_BACK_MS);
      // From the file after the last read; back in time (a replay rebuilt) or long ago, afresh.
      const from = last !== undefined && last <= t && last > back ? last - GLM_FILE_MS + 1000 : back;
      try {
        const read = await this.source.read(bucket, from, t, ps.map((p) => boxAround(p.coord, NEAR_MI + 1)));
        reads.set(bucket, read);
        if (read.through !== null) this.through.set(bucket, read.through);
      } catch {
        // Unread: the next check reads from the last file had, and a gap is known as one.
      }
    }));
    return places.flatMap((p) => {
      const b = glmBucket(p.coord.lon, t);
      const read = b ? reads.get(b) : undefined;
      return read ? this.news.check(p, read, t, wording) : [];
    });
  }

  forget(): void {
    this.news.forget();
    this.through.clear();
  }
}
