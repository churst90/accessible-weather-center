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
 *
 * Given the radars' storms, it also counts each one's flashes
 * (`StormLightning`) and says a lightning jump in one within
 * `STORMS_WITHIN_MI` of a place; so the flashes are kept out to
 * `STORM_BOX_MI` around each place, from the same files.
 */
import { boxAround, haversineMiles } from "../../core/radar/TileMath";
import type { NarrationPlace, RadarWording } from "../level3/narrate";
import type { TrackedStorm } from "../level3/storms";
import { stormViews } from "../level3/views";
import type { PlaceAnnouncement } from "../mrms/placeNews";
import { LightningNews, WINDOW_MS } from "./lightningNews";
import { GLM_FILE_MS, GlmSource, glmBucket, type GlmRead } from "./source";
import { STORMS_WITHIN_MI, STORM_BOX_MI, StormLightning, jumpNews, stormAt, type StormRate } from "./stormLightning";

/** A replay reads this far back from each scan, so scans a few minutes apart run on. */
export const REPLAY_BACK_MS = 10 * 60_000;

/** The radars' storms, for their lightning jumps. */
export interface StormsNow {
  list: readonly TrackedStorm[];
  radarName(site: string): string;
}

/** A storm's newest scan older than this isn't checked for a jump. */
const STORM_STALE_MS = 15 * 60_000;

export interface LightningCheck {
  check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number, storms?: StormsNow): Promise<PlaceAnnouncement[]>;
  forget(): void;
  /** Lightning told at a place and not yet ended. */
  readonly busy: boolean;
  /** A storm's flash rate at `now`; "far" when it's too far from the places to be read. */
  stormRate?(storm: TrackedStorm, now: number): StormRate | "far" | null;
}

export class LightningWatch implements LightningCheck {
  private readonly source: GlmSource;
  private readonly news = new LightningNews();
  /** The end of the newest file read from each satellite. */
  private readonly through = new Map<string, number>();
  /** Each satellite's flashes in the storms. */
  private readonly storms = new Map<string, StormLightning>();
  private places: readonly NarrationPlace[] = [];

  constructor(source: GlmSource = new GlmSource()) {
    this.source = source;
  }

  get busy(): boolean {
    return this.news.busy;
  }

  /** What's new at each place, home first. `at` reads the files up to that time instead of now. */
  async check(places: readonly NarrationPlace[], wording: RadarWording, now: number, at?: number, storms?: StormsNow): Promise<PlaceAnnouncement[]> {
    this.news.keep(places);
    this.places = places;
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
        const read = await this.source.read(bucket, from, t, ps.map((p) => boxAround(p.coord, STORM_BOX_MI)));
        reads.set(bucket, read);
        this.stormsOf(bucket).add(read);
        if (read.through !== null) this.through.set(bucket, read.through);
      } catch {
        // Unread: the next check reads from the last file had, and a gap is known as one.
      }
    }));
    const near = places.flatMap((p) => {
      const b = glmBucket(p.coord.lon, t);
      const read = b ? reads.get(b) : undefined;
      return read ? this.news.check(p, read, t, wording) : [];
    });
    return [...near, ...(storms ? this.jumps(storms, places, wording, t, reads) : [])];
  }

  /** The storms near the places whose lightning jumped, each storm two radars see once. */
  private jumps(storms: StormsNow, places: readonly NarrationPlace[], wording: RadarWording, t: number, reads: Map<string, GlmRead>): PlaceAnnouncement[] {
    const fresh = stormViews(storms.list)
      .map((v) => v.storm)
      .filter((s) => t - s.history[s.history.length - 1].scanTime.getTime() <= STORM_STALE_MS && this.near(s, t));
    const out: PlaceAnnouncement[] = [];
    for (const [bucket, counted] of this.storms) {
      if (!reads.has(bucket)) continue;
      const mine = fresh.filter((s) => glmBucket(s.history[s.history.length - 1].cell.position.coord.lon, t) === bucket);
      for (const j of counted.jumps(mine, t)) {
        const a = jumpNews(j, places, wording, t, storms.radarName);
        if (a) out.push(a);
      }
    }
    return out;
  }

  /** Within STORMS_WITHIN_MI of a place at `t`. */
  private near(storm: TrackedStorm, t: number): boolean {
    const at = stormAt(storm, t);
    return this.places.some((p) => haversineMiles(p.coord, at) <= STORMS_WITHIN_MI);
  }

  private stormsOf(bucket: string): StormLightning {
    let s = this.storms.get(bucket);
    if (!s) this.storms.set(bucket, (s = new StormLightning()));
    return s;
  }

  stormRate(storm: TrackedStorm, now: number): StormRate | "far" | null {
    if (!this.near(storm, now)) return "far";
    const bucket = glmBucket(storm.history[storm.history.length - 1].cell.position.coord.lon, now);
    return bucket ? this.storms.get(bucket)?.rate(storm, now) ?? null : null;
  }

  forget(): void {
    this.news.forget();
    this.through.clear();
    this.storms.clear();
  }
}
