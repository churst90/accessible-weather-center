import { test } from "node:test";
import assert from "node:assert/strict";
import { VIEW_KEYS, letterApplies, viewAfterKey } from "../src/a11y/viewKeys";

test("the views are Ctrl+1 to Ctrl+5 in the order Map Navigation, Favorites, sky, discussion, outlooks", () => {
  assert.deepEqual(VIEW_KEYS.map((k) => `${k.digit}${k.letter}${k.view}`), ["1nmapnav", "2mplaces", "3ssky", "4treader", "5ooutlooks"]);
});

test("a view's letter works on the main screen and in its own view, not in another", () => {
  assert.equal(letterApplies("scenes", "reader"), true);
  assert.equal(letterApplies("reader", "reader"), true, "T in the discussion goes back");
  assert.equal(letterApplies("places", "reader"), false, "T in Favorites is Favorites'");
  assert.equal(letterApplies("mapnav", "places"), false);
});

test("a view's key opens it, goes back from it, and goes straight across from another", () => {
  assert.equal(viewAfterKey("scenes", "places"), "places");
  assert.equal(viewAfterKey("places", "places"), "scenes");
  assert.equal(viewAfterKey("mapnav", "places"), "places", "Ctrl+2 from Map Navigation is Favorites, not the scenes");
});
