/**
 * Saying the current scene again, as R does. App sets it; the arrow hooks
 * call it when a scene has nothing to step through (no alerts, no delays),
 * so an arrow there says the scene rather than nothing, which sounds like
 * a dropped key.
 */
let say: (() => void) | null = null;

/** App's R handler. Returns the unsetter. */
export function setSceneRepeat(fn: () => void): () => void {
  say = fn;
  return () => { if (say === fn) say = null; };
}

export function repeatScene(): void {
  say?.();
}
