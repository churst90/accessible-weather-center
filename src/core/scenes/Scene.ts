import type { Place } from "../types";
import type { WeatherService } from "../weather/WeatherService";
import type { ThemeId } from "../settings/themes";

/**
 * A Scene is one screen in the Weatherscan loop. Each scene is a self-contained
 * unit that knows: how to fetch its own data, how long it should hold, what
 * to speak, what music cue to use, and how to render itself.
 *
 * Splitting render() (a React node) from speak() (a string) is the whole game:
 * the visual skin and the screen reader output never go out of sync because
 * they're produced by the same scene from the same data snapshot.
 */
export interface SceneContext {
  place: Place;
  weather: WeatherService;
  /** Active theme id — lets scenes adjust era-specific behavior (scene
   *  title, how many forecast periods to render, etc.). */
  themeId?: ThemeId;
  /** The titles of the next `count` scenes the rotation will show, after
   *  the one being prepared. Filled in by the scheduler; Up Next reads it. */
  upcoming?: (count: number) => Promise<string[]>;
}

export interface RenderedScene<TData = unknown> {
  /** Stable id for keying React components and shortcut numbers. */
  id: string;
  /** Human-readable label, e.g. "Current Conditions". */
  title: string;
  /** Pre-fetched, normalized data the view will render. */
  data: TData;
  /** Plain-text TTS script to read on entry. */
  speech: string;
  /** Suggested hold time in milliseconds. */
  holdMs: number;
  /**
   * Nothing to show: no active alerts, or a feed that is down. The rotation
   * passes over it; Page Down and a jump still reach it, so someone who
   * goes looking hears "no active alerts" rather than nothing.
   */
  empty?: boolean;
}

export interface Scene<TData = unknown> {
  readonly id: string;
  readonly title: string;
  readonly defaultHoldMs: number;
  prepare(ctx: SceneContext): Promise<RenderedScene<TData>>;
  /** Whether `prepare` would come back empty, for a scene that can say so
   *  cheaply (from a cache). Up Next asks, so it doesn't name a scene the
   *  loop is about to pass over. Without it, the last pass is the guide. */
  isEmpty?(ctx: SceneContext): Promise<boolean>;
}
