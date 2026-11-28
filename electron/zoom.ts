/**
 * Page zoom for the desktop window.
 *
 * The app menu is null (main.ts), and the menu is where Electron keeps
 * Ctrl+Plus, Ctrl+Minus and Ctrl+0, so the desktop app couldn't be zoomed at
 * all. These are Chromium's own steps, so the keys feel as they do in a
 * browser, and the factor is kept between runs.
 */

export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

/** The next step in or out from `current`, or 1 for a reset. */
export function stepZoom(current: number, dir: "in" | "out" | "reset"): number {
  if (dir === "reset") return 1;
  if (dir === "in") return ZOOM_STEPS.find((z) => z > current + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? ZOOM_STEPS[0];
}

/** Which zoom key this is, if any: Ctrl (Cmd on a Mac) with =, +, - or 0,
 *  on the main row or the number pad. */
export function zoomKey(input: { key: string; control: boolean; meta: boolean; alt: boolean }, mac: boolean): "in" | "out" | "reset" | null {
  if (!(mac ? input.meta : input.control) || input.alt) return null;
  if (input.key === "=" || input.key === "+") return "in";
  if (input.key === "-" || input.key === "_") return "out";
  if (input.key === "0") return "reset";
  return null;
}

/** A stored factor, if it is one of the steps; anything else is 1. */
export function parseZoom(raw: string | null): number {
  const n = Number(raw);
  return (ZOOM_STEPS as readonly number[]).includes(n) ? n : 1;
}
