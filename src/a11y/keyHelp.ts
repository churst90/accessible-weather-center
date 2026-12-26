/**
 * The keys of each place in the app, with what each one is for: one list,
 * read two ways. Shift+F1 says the current place's list; the Help dialog
 * (F1) shows them all. The app-wide keys (KeyboardRouter) are listed by the
 * Help dialog from the router itself, so only the keys a view handles on its
 * own window listener are here. A key a view adds goes here too, or the two
 * drift apart: the Favorites table missed four keys for a release.
 */

/** Map Navigation's modes, in Page Down order. */
export type MapNavMode = "storms" | "rain" | "alerts" | "discussions" | "quakes" | "reports" | "replay" | "grid";

/** Where the keyboard is: the scenes, a view, or one of Map Navigation's modes. */
export type KeyPlace = "scenes" | "places" | "reader" | "sky" | "outlooks" | `mapnav-${MapNavMode}`;

export interface KeyRow {
  /** As said and printed: "Page Down or Page Up". */
  keys: string;
  /** What it does, as a sentence fragment: "next or previous scene". */
  does: string;
  /** Only in the desktop app: in a browser the key is the browser's. */
  desktopOnly?: true;
}

/** Ctrl and a number, from anywhere (App's VIEW_KEYS), as one row in each
 *  view; the Help dialog lists them one by one from the router. */
export const VIEW_ROWS: KeyRow[] = [
  {
    keys: "Ctrl+1 to Ctrl+5",
    does: "go straight to Map Navigation, Favorites, tonight's sky, the forecasters' discussion or the storm and fire outlooks. The one you're in goes back to the scenes",
    desktopOnly: true
  }
];

export interface KeyList {
  /** Said first by Shift+F1, and the Help dialog's heading. */
  title: string;
  rows: KeyRow[];
  /** Said after the keys: what to know about the place that isn't a key. */
  note?: string;
}

const MAPNAV_COMMON: KeyRow[] = [
  { keys: "Page Down or Page Up", does: "go to the next or previous mode: Storms, Rain and snow, Alerts, Discussions, Earthquakes, Storm reports, Replay, Grid Explorer" },
  { keys: "Tab", does: "move between the mode tabs and the list" },
  { keys: "N or Escape", does: "go back to the scenes" },
  ...VIEW_ROWS
];

/** The keys of Map Navigation's list modes, for a `what` and Enter's `enter`. */
export const mapNavListRows = (what: string, enter: string): KeyRow[] => [
  { keys: "Up or Down Arrow", does: `go to the next or previous ${what}` },
  { keys: "Home or End", does: `go to the first or last ${what}` },
  { keys: "Enter", does: enter },
  ...MAPNAV_COMMON
];

/** The letters the radar's storm list answers; S means structure here. */
export const RADAR_STORM_ROWS: KeyRow[] = [
  { keys: "R", does: "rotation: how strong, how tight, and how near the ground" },
  { keys: "H", does: "hail: how big, and how likely" },
  { keys: "S", does: "structure: how tall the storm is, its core, and how much rain and hail it holds" },
  { keys: "T", does: "trend: what changed over the last 20 minutes" },
  { keys: "L", does: "lightning for the selected storm, as flashes a minute from the weather satellite and how that has changed, while lightning near your places is on. In the Grid Explorer, L chooses the layer instead" },
  { keys: "C", does: "chances of a tornado, hail and wind in the next hour, from NOAA's storm model (ProbSevere)" },
  { keys: "P", does: "past scans, three at a time; press again for earlier ones" },
  { keys: "V", does: "view: which radar sees it, how old the scan is, and how high the radar sees there" },
  { keys: "O", does: "order: most urgent first, or nearest first" }
];

/** The keys a scene handles itself; the Help dialog's "Inside a scene". */
export const SCENE_ROWS: KeyRow[] = [
  { keys: "Up or Down Arrow", does: "go through the scene's readings, one at a time" },
  { keys: "Left or Right Arrow", does: "go across columns, on scenes laid out as a grid" },
  { keys: "Home or End", does: "go to the first or last reading" },
  { keys: "Enter", does: "hear a reading in full, where the scene has more" },
  { keys: "Shift+Down Arrow or Shift+Up Arrow", does: "scroll a scene too big for the window" }
];

export const KEY_LISTS: Record<KeyPlace, KeyList> = {
  scenes: {
    title: "Keys in the scenes",
    rows: [
      { keys: "Page Down or Page Up", does: "go to the next or previous scene" },
      ...SCENE_ROWS,
      { keys: "Space", does: "pause or resume the scenes" },
      { keys: "R", does: "say the scene again" },
      { keys: "3", does: "hear the alerts in effect" },
      { keys: "0", does: "turn Weather Radio on or off" },
      { keys: "9 or Shift+9", does: "go to the next Weather Radio station, farther from home, or back to a nearer one" },
      { keys: "Shift+0", does: "say which Weather Radio station is playing" },
      { keys: "N", does: "open Map Navigation: storms, alerts, discussions, earthquakes, storm reports, and the grid explorer" },
      { keys: "M", does: "open Favorites, your saved places" },
      { keys: "S", does: "open tonight's sky" },
      { keys: "T", does: "open the forecasters' discussion" },
      { keys: "O", does: "open the storm and fire outlooks: the risk at your places, and what the forecasters wrote" },
      { keys: "Ctrl+1 to Ctrl+5", does: "open Map Navigation, Favorites, tonight's sky, the forecasters' discussion or the storm and fire outlooks, from anywhere", desktopOnly: true },
      { keys: "Escape", does: "stop speech" }
    ]
  },
  places: {
    title: "Keys in Favorites",
    rows: [
      { keys: "Up or Down Arrow", does: "go through your places, each with its weather now" },
      { keys: "Home or End", does: "go to the first or last place" },
      { keys: "Enter", does: "make this place home, and go back to the scenes" },
      { keys: "Z", does: "add a place by ZIP code" },
      { keys: "N", does: "name this place, or clear its name" },
      { keys: "Delete", does: "remove this place" },
      { keys: "A", does: "turn warnings here on or off. Home always has them" },
      { keys: "O", does: "turn storm and fire outlooks here on or off" },
      { keys: "H", does: "turn hurricanes here on or off" },
      { keys: "R", does: "turn river and coastal floods here on or off" },
      { keys: "E", does: "turn earthquakes here on or off" },
      { keys: "D", does: "turn mesoscale discussions here on or off" },
      { keys: "F", does: "turn news of a new forecast discussion here on or off" },
      { keys: "M or Escape", does: "go back to the scenes" },
      ...VIEW_ROWS
    ]
  },
  "mapnav-storms": {
    title: "Keys in Map Navigation, Storms mode",
    rows: [
      ...mapNavListRows("storm", "everything the radar sees in the storm, and the storm reports near its track").slice(0, 3),
      ...RADAR_STORM_ROWS,
      ...MAPNAV_COMMON
    ],
    note: "Opening Map Navigation starts watching the radars, so the storms may take a minute to come in. " +
      "Storms announced while the app was closed or the announcements were off aren't caught up on."
  },
  "mapnav-rain": {
    title: "Keys in Map Navigation, Rain and snow mode",
    rows: mapNavListRows("area of rain or snow", "the area in full")
  },
  "mapnav-alerts": {
    title: "Keys in Map Navigation, Alerts mode",
    rows: mapNavListRows("alert", "the alert's full text")
  },
  "mapnav-discussions": {
    title: "Keys in Map Navigation, Discussions mode",
    rows: mapNavListRows("discussion", "the discussion in full")
  },
  "mapnav-quakes": {
    title: "Keys in Map Navigation, Earthquakes mode",
    rows: mapNavListRows("earthquake", "the earthquake in full")
  },
  "mapnav-reports": {
    title: "Keys in Map Navigation, Storm reports mode",
    rows: mapNavListRows("storm report", "the report in full, with what it says")
  },
  "mapnav-grid": {
    title: "Keys in Map Navigation, Grid Explorer",
    rows: [
      { keys: "Arrow keys", does: "move the cursor north, south, east or west" },
      { keys: "Left bracket or right bracket", does: "make the step smaller or larger: 1, 3, 5, 10 or 25 miles" },
      { keys: "Home", does: "move the cursor back to your home; during a replay, to the replay's town" },
      { keys: "L or Shift+L", does: "change the layer the cursor reads: rain and snow, or the nearest radar's reflectivity, velocity, storm-relative velocity or correlation coefficient. During a replay, the replay's radar, without rain and snow" },
      { keys: "Enter", does: "hear everything about the place under the cursor" },
      { keys: "Comma or period", does: "step the radar layer back or forward one scan, through about the last hour, and hear what changed under the cursor" },
      { keys: "Less than or greater than", does: "go to the oldest or the newest scan held" },
      { keys: "Space", does: "loop the radar layer's last scans on the map, or stop the loop; off while Reduce motion is on. Comma or period stops it on the scan showing" },
      { keys: "Ctrl+Comma", does: "open Settings, as comma steps back a scan here" },
      ...MAPNAV_COMMON
    ],
    note: "While a replay is loaded, the Grid Explorer and the map read its scans at the replay's time, paused, and each read starts with \"Replay\". " +
      "Its past scans go back from there, never ahead. Ending the replay puts the cursor back home, and the layer and the map back as they were."
  },
  "mapnav-replay": {
    title: "Keys in Map Navigation, Replay mode",
    rows: [
      { keys: "Up or Down Arrow, before a replay", does: "choose a past storm" },
      { keys: "Enter, before a replay", does: "start the storm's replay. It plays at once; Space pauses it" },
      { keys: "Space", does: "play or pause the replay. Allowed under Reduce motion, as it paces speech, not motion" },
      { keys: "Comma or period", does: "step back or forward one scan, and pause. Stepping back reads what was there, not what changed; so does stepping forward over scans already heard" },
      { keys: "Less than", does: "start again from the first scan, and hear it all again" },
      { keys: "Greater than", does: "go to the furthest scan heard" },
      { keys: "Left bracket or right bracket", does: "slower or faster: the next scan after at least 15, 8 or 4 seconds, longer when there's more to say" },
      { keys: "W", does: "say where the replay is: the scan, its time, and whether it's playing" },
      { keys: "Up or Down Arrow, during a replay", does: "go through the replay's storms, as in Storms mode" },
      ...RADAR_STORM_ROWS,
      { keys: "Escape", does: "end the replay and go back to live, or cancel one loading. With no replay, back to the scenes" },
      ...MAPNAV_COMMON.filter((r) => !r.keys.includes("Escape"))
    ],
    note: "A replay is never an alert: it makes no sound and sends no notification, and live alerts go on while it plays. " +
      "Its files come from the radar archive and are kept only while the replay is open. " +
      "While it's loaded, the map and the Grid Explorer show its scans, not now's. " +
      "Another mode pauses it; leaving Map Navigation ends it."
  },
  reader: {
    title: "Keys in the forecasters' discussion",
    rows: [
      { keys: "Up or Down Arrow", does: "go to the next or previous section" },
      { keys: "Left or Right Arrow", does: "go to the next or previous paragraph" },
      { keys: "Home or End", does: "go to the first or last section" },
      { keys: "Enter", does: "read the whole section" },
      { keys: "Page Down or Page Up", does: "go to the next or previous forecast office, when your places have more than one" },
      { keys: "T or Escape", does: "go back to the scenes" },
      ...VIEW_ROWS
    ]
  },
  sky: {
    title: "Keys in tonight's sky",
    rows: [
      { keys: "Up or Down Arrow", does: "go to the next or previous section" },
      { keys: "Left or Right Arrow", does: "go to the next or previous paragraph" },
      { keys: "Home or End", does: "go to the first or last section" },
      { keys: "Enter", does: "read the whole section" },
      { keys: "Page Down or Page Up", does: "go to the next or previous place, when you have more than one" },
      { keys: "S or Escape", does: "go back to the scenes" },
      ...VIEW_ROWS
    ]
  },
  outlooks: {
    title: "Keys in the storm and fire outlooks",
    rows: [
      { keys: "Up or Down Arrow", does: "go to the next or previous section: each day's risk, then the forecasters' discussions" },
      { keys: "Left or Right Arrow", does: "go to the next or previous paragraph" },
      { keys: "Home or End", does: "go to the first or last section" },
      { keys: "Enter", does: "read the whole section, or in a discussion the paragraph you're on" },
      { keys: "Page Down or Page Up", does: "go to the next or previous place, when you have more than one" },
      { keys: "O or Escape", does: "go back to the scenes" },
      ...VIEW_ROWS
    ]
  }
};

/** A list's rows for this copy of the app: Ctrl+number only in the desktop one. */
export function rowsFor(rows: KeyRow[], desktop: boolean): KeyRow[] {
  return desktop ? rows : rows.filter((r) => !r.desktopOnly);
}

/** What Shift+F1 says: the place, each key and what it's for, then where the rest are. */
export function keysHereSpeech(where: KeyPlace, desktop: boolean): string {
  const list = KEY_LISTS[where];
  const rows = rowsFor(list.rows, desktop).map((r) => `${r.keys}: ${r.does}.`).join(" ");
  return `${list.title}. ${rows}${list.note ? ` ${list.note}` : ""} F1 lists every key.`;
}
