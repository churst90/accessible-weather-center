/** Where the keyboard is: the scene loop, or one of the views over it. */
export type ViewMode = "scenes" | "places" | "mapnav" | "reader" | "sky" | "outlooks";
export type View = Exclude<ViewMode, "scenes">;

/** Each view's keys: its letter on the main screen, and Ctrl and its number
 *  from anywhere (in the desktop app). Ctrl+0 is taken: it resets the zoom. */
export const VIEW_KEYS: { view: View; letter: string; digit: number; group: string; description: string }[] = [
  { view: "mapnav", letter: "n", digit: 1, group: "Map", description: "Open or close Map Navigation" },
  { view: "places", letter: "m", digit: 2, group: "Favorites", description: "Open or close Favorites" },
  { view: "sky", letter: "s", digit: 3, group: "Sky", description: "Open or close tonight's sky" },
  { view: "reader", letter: "t", digit: 4, group: "Forecast discussion", description: "Open or close the forecast discussion" },
  { view: "outlooks", letter: "o", digit: 5, group: "Outlooks", description: "Open or close the storm and fire outlooks" }
];

/** A view's letter works on the main screen, and in that view to go back.
 *  In any other view the letters are that view's own: T in Favorites used to
 *  jump to the forecast discussion. */
export function letterApplies(from: ViewMode, view: View): boolean {
  return from === "scenes" || from === view;
}

/** Where a view's key goes: back to the scenes from that view, otherwise
 *  straight to it, from the scenes or from another view. */
export function viewAfterKey(from: ViewMode, view: View): ViewMode {
  return from === view ? "scenes" : view;
}
