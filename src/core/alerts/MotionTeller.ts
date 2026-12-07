import type { LatLon, WeatherAlert } from "../types";
import { alertMotionText, motionKey, stormApproaches, type MotionPlace } from "./warningMotion";

/** The least time between two storm-update toasts for one kind of warning. */
export const MOTION_TOAST_GAP_MS = 5 * 60_000;

/**
 * Says each warned storm's position once. NWS reissues a warning every
 * fifteen to thirty minutes, each time with where the storm is now; a
 * reissue carrying a position already told says nothing more about it.
 *
 * And decides when a reissue that changed only the storm's position earns a
 * toast, for a tray user the screen reader can't reach: when the storm is
 * coming for the place, and at most once per kind of warning every five
 * minutes, since updates can arrive minutes apart.
 */
export class MotionTeller {
  private readonly told = new Set<string>();
  private readonly toastedAt = new Map<string, number>();

  /** The sentence for this message's position, or null: none, a
   *  cancellation, or that position already told. */
  tell(a: WeatherAlert, place: MotionPlace | null | undefined, now: Date): string | null {
    if (!a.motion) return null;
    const key = motionKey(a.motion);
    if (this.told.has(key)) return null;
    const text = alertMotionText(a, place, now);
    if (text) {
      if (this.told.size > 500) this.told.clear();
      this.told.add(key);
    }
    return text;
  }

  /** True, and the toast counted, when the storm is coming for `coord` and
   *  this kind of warning hasn't toasted an update in five minutes. */
  toastUpdate(a: WeatherAlert, coord: LatLon, now: Date): boolean {
    if (!a.motion || !stormApproaches(a.motion, coord, now)) return false;
    const last = this.toastedAt.get(a.event);
    if (last !== undefined && now.getTime() - last < MOTION_TOAST_GAP_MS) return false;
    this.toastedAt.set(a.event, now.getTime());
    return true;
  }
}
