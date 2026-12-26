import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KEY_LISTS, keysHereSpeech, type KeyPlace } from "../src/a11y/keyHelp";

test("Shift+F1 says where you are, each key with what it does, then where the rest are", () => {
  const s = keysHereSpeech("mapnav-grid", true);
  assert.match(s, /^Keys in Map Navigation, Grid Explorer\. Arrow keys: move the cursor north, south, east or west\. /);
  assert.match(s, /Left bracket or right bracket: make the step smaller or larger: 1, 3, 5, 10 or 25 miles\./);
  assert.match(s, / F1 lists every key\.$/);
});

test("every place has its own list, and each list says how to get back", () => {
  const places: KeyPlace[] = ["scenes", "places", "reader", "sky", "outlooks", "mapnav-storms", "mapnav-rain", "mapnav-alerts", "mapnav-discussions", "mapnav-quakes", "mapnav-grid"];
  for (const p of places) {
    const list = KEY_LISTS[p];
    assert.ok(list.rows.length > 0, p);
    if (p !== "scenes") assert.ok(list.rows.some((r) => /Escape/.test(r.keys) && /back to the scenes/.test(r.does)), p);
  }
});

// The drift the list's comment warns of: a letter Favorites acts on that
// Shift+F1 and the Help dialog don't name.
test("every letter Favorites handles is in its list", () => {
  const source = readFileSync("src/ui/mapnav/PlacesMode.tsx", "utf8");
  const handled = new Set([...source.matchAll(/(?:e\.key ===|letter:) "([a-z])"/g)].map((m) => m[1].toUpperCase()));
  assert.ok(handled.size >= 8, "found the handlers");
  const listed = new Set(KEY_LISTS.places.rows.flatMap((r) => r.keys.split(" or ")));
  for (const k of handled) assert.ok(listed.has(k), `${k} is missing from the Favorites keys`);
});

test("Ctrl+number is said in the desktop app only: in a browser it changes tabs", () => {
  assert.match(keysHereSpeech("places", true), /Ctrl\+1 to Ctrl\+5: go straight to Map Navigation, Favorites, tonight's sky, the forecasters' discussion or the storm and fire outlooks\./);
  for (const p of ["scenes", "places", "reader", "mapnav-grid"] as const) {
    assert.doesNotMatch(keysHereSpeech(p, false), /Ctrl\+\d/, p);
  }
});
