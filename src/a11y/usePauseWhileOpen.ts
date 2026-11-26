import { useEffect, useRef } from "react";
import type { SceneScheduler } from "../core/scenes/SceneScheduler";

interface Loop {
  scheduler: Pick<SceneScheduler, "getStatus" | "pause" | "resume">;
  sequencer: { stop(): void };
  announcer: { cancel(): void };
}

/**
 * Pause the scene rotation while a dialog is open, the way Favorites and Map
 * Nav pause it, so the loop doesn't move on and narrate a new scene over
 * Settings or Help.
 *
 * Resumes only if the dialog is what paused it: a user who paused with Space
 * and then opened Help comes back still paused. The resume is silent, because
 * focus returns to the stage and the scene speaks for itself.
 */
export function usePauseWhileOpen(open: boolean, loop: Loop): void {
  const pausedByUs = useRef(false);
  useEffect(() => {
    if (open) {
      if (loop.scheduler.getStatus() !== "running") return;
      // Same order as the `m` handler: drop queued speech, then stop the
      // loop and any narration clip that would talk over the dialog.
      loop.announcer.cancel();
      loop.scheduler.pause();
      loop.sequencer.stop();
      pausedByUs.current = true;
    } else if (pausedByUs.current) {
      pausedByUs.current = false;
      loop.scheduler.resume();
    }
  }, [open, loop]);
}
