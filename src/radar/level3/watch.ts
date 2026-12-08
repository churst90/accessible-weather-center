/**
 * Watches the radars that cover the user's places, and follows their storms.
 *
 * Give it the radar list and the places (home first, then favorites) and it
 * chooses the radars with `radarsForPlaces`, keeps one feed and one storm
 * tracker per radar, and hands over each scan's storms as they come. Call
 * `watch` again whenever the places change: radars still needed carry on
 * without missing a scan, new ones start, and ones no longer needed stop
 * and forget their storms. Their storms aren't reported as ended, since
 * they didn't end; we stopped looking.
 *
 * A radar's pictures, for measuring rotation and debris, are fetched only
 * while one of its storms is within STORMS_WITHIN_MI of a place: they're
 * the biggest files, and far storms aren't measured anyway.
 */
import type { LatLon } from "../../core/types";
import { haversineMiles } from "../../core/radar/TileMath";
import { STORMS_WITHIN_MI } from "../glm/stormLightning";
import type { RadarSite } from "../../core/radar/beam";
import { Level3Feed, type Level3FeedOptions, type Level3Scan } from "./feed";
import type { Level3Name } from "./fetch";
import { radarsForPlaces, type RadarChoice } from "./sites";
import { StormTracker, type StormUpdate, type TrackedStorm } from "./storms";

/** The part of a feed the watch uses, so tests can stand in for it. */
export interface FeedLike {
  start(): void;
  stop(): void;
  /** Fetch the pictures each round, or not. */
  setPictures?(on: boolean): void;
}

export interface RadarWatchOptions {
  /** A scan from one radar, with its storms followed from earlier scans. */
  onStorms(site: string, update: StormUpdate, scan: Level3Scan): void;
  onError?(site: string, product: Level3Name, error: string): void;
  /** Radars per place, and in all. */
  perPlace?: number;
  max?: number;
  makeFeed?: (opts: Level3FeedOptions) => FeedLike;
}

interface Watched {
  choice: RadarChoice;
  feed: FeedLike;
  tracker: StormTracker;
}

export class RadarWatch {
  private readonly opts: RadarWatchOptions;
  private readonly radars = new Map<string, Watched>();
  private places: readonly LatLon[] = [];

  constructor(opts: RadarWatchOptions) {
    this.opts = opts;
  }

  /** Choose the radars for these places and start or stop feeds to match. Returns the choice. */
  watch(sites: readonly RadarSite[], places: readonly LatLon[]): RadarChoice[] {
    this.places = places;
    const chosen = radarsForPlaces(sites, places, { perPlace: this.opts.perPlace, max: this.opts.max });
    const keep = new Set(chosen.map((c) => c.site.id.toUpperCase()));
    for (const [id, w] of this.radars) {
      if (keep.has(id)) continue;
      w.feed.stop();
      this.radars.delete(id);
    }
    for (const choice of chosen) {
      const id = choice.site.id.toUpperCase();
      const had = this.radars.get(id);
      if (had) {
        had.choice = choice;
        continue;
      }
      const tracker = new StormTracker(id);
      const make = this.opts.makeFeed ?? ((o: Level3FeedOptions) => new Level3Feed(o));
      const feed = make({
        site: id,
        onScan: (scan) => {
          // A scan landing after its radar was dropped is ignored.
          if (this.radars.get(id)?.tracker !== tracker) return;
          const update = tracker.update(scan);
          feed.setPictures?.(this.stormNear(tracker));
          this.opts.onStorms(id, update, scan);
        },
        onError: (product, error) => this.opts.onError?.(id, product, error)
      });
      this.radars.set(id, { choice, feed, tracker });
      feed.start();
    }
    // Keep the map in the chosen order, nearest-for-home first.
    for (const choice of chosen) {
      const id = choice.site.id.toUpperCase();
      const w = this.radars.get(id)!;
      this.radars.delete(id);
      this.radars.set(id, w);
    }
    return chosen;
  }

  /** One of the radar's storms is within STORMS_WITHIN_MI of a place. */
  private stormNear(tracker: StormTracker): boolean {
    return tracker.storms.some((s) => {
      const at = s.history[s.history.length - 1].cell.position.coord;
      return this.places.some((p) => haversineMiles(p, at) <= STORMS_WITHIN_MI);
    });
  }

  /** The radars being watched, in the order they were chosen. */
  get watching(): RadarChoice[] {
    return [...this.radars.values()].map((w) => w.choice);
  }

  /** Every storm followed on one radar, or on all of them. */
  storms(site?: string): TrackedStorm[] {
    if (site) return this.radars.get(site.toUpperCase())?.tracker.storms ?? [];
    return [...this.radars.values()].flatMap((w) => w.tracker.storms);
  }

  stop(): void {
    for (const w of this.radars.values()) w.feed.stop();
    this.radars.clear();
  }
}
