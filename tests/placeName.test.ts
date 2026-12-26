import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLabel, fullName, nameTaken, shortName, townName } from "../src/core/places/placeName";
import type { Place } from "../src/core/types";

const NORMAN: Place = { id: "n", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true };
const MOORE: Place = { id: "m", name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 }, label: "Mom's house" };

test("a place goes by its own name, or by its town", () => {
  assert.equal(fullName(NORMAN), "Norman, OK");
  assert.equal(shortName(NORMAN), "Norman");
  assert.equal(fullName(MOORE), "Mom's house");
  assert.equal(shortName(MOORE), "Mom's house");
  assert.equal(townName(MOORE), "Moore, OK");
  assert.equal(townName({ name: "Somewhere", state: "" }), "Somewhere");
});

test("a typed name is trimmed, single spaced and at most 40 long", () => {
  assert.equal(cleanLabel("  Mom's \t  house "), "Mom's house");
  assert.equal(cleanLabel("   "), null);
  assert.equal(cleanLabel(undefined), null);
  assert.equal(cleanLabel("a".repeat(39) + " bc"), "a".repeat(39), "no space left at the cut");
});

test("a name is taken by another place's name or town, not by its own", () => {
  const all = [NORMAN, MOORE];
  assert.equal(nameTaken(all, "n", "mom's HOUSE"), MOORE);
  assert.equal(nameTaken(all, "n", "Moore"), MOORE);
  assert.equal(nameTaken(all, "n", "moore, ok"), MOORE);
  assert.equal(nameTaken(all, "m", "Mom's house"), null);
  assert.equal(nameTaken(all, "m", "Moore"), null);
  assert.equal(nameTaken(all, "n", "Lake house"), null);
});
