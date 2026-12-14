/**
 * The town a storm's notification names (stormTown.ts): near a town within
 * ten miles, else the county, from what the Weather Service's points API
 * answers; and never a notification held up past the wait.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { countyWords, NEAR_TOWN_MI, townLine, townLookup, withTown } from "../src/core/alerts/stormTown";
import { alertToast, motionUpdateToast } from "../src/core/alerts/alertToast";
import type { LocationInfo, WeatherAlert } from "../src/core/types";

const info = (over: Partial<LocationInfo>): LocationInfo => ({
  city: "Trio", state: "AL", county: "Bibb", countyState: "AL", distanceMi: 3, bearingDeg: 40, timeZone: "America/Chicago", ...over
});

test("within ten miles of a town, near it, with the state in full", () => {
  assert.equal(NEAR_TOWN_MI, 10);
  assert.equal(townLine(info({})), "The storm is near Trio, Alabama.");
  assert.equal(townLine(info({ city: "Dupo", state: "IL", distanceMi: 0 })), "The storm is near Dupo, Illinois.");
  assert.equal(townLine(info({ distanceMi: 10 })), "The storm is near Trio, Alabama.");
});

test("farther out, the county, as it's called in that state", () => {
  assert.equal(townLine(info({ distanceMi: 11 })), "The storm is in Bibb County, Alabama.");
  assert.equal(townLine(info({ city: "Unknown", state: "Unknown", distanceMi: 0 })), "The storm is in Bibb County, Alabama.");
  assert.equal(townLine(info({ distanceMi: 14, county: "Tensas", countyState: "LA", state: "LA" })), "The storm is in Tensas Parish, Louisiana.");
  assert.equal(townLine(info({ distanceMi: 30, county: "Yukon-Koyukuk", countyState: "AK", state: "AK" })), "The storm is in Yukon-Koyukuk, Alaska.");
  assert.equal(townLine(info({ distanceMi: 12, county: "City of Alexandria", countyState: "VA", state: "VA" })), "The storm is in City of Alexandria, Virginia.");
});

test("the county's own state, when the nearest town is across the line", () => {
  assert.equal(townLine(info({ city: "Cairo", state: "IL", distanceMi: 15, county: "Mississippi", countyState: "MO" })), "The storm is in Mississippi County, Missouri.");
  assert.equal(townLine(info({ distanceMi: 15, countyState: undefined })), "The storm is in Bibb County, Alabama.", "the town's state when the county's isn't given");
});

test("D.C. and the territories read as people say them", () => {
  assert.equal(townLine(info({ city: "Washington", state: "DC", distanceMi: 1 })), "The storm is near Washington, D.C.");
  assert.equal(townLine(info({ city: "Unknown", distanceMi: 0, county: "District of Columbia", countyState: "DC" })), "The storm is in the District of Columbia.");
  assert.equal(townLine(info({ city: "Charlotte Amalie", state: "VI", distanceMi: 2 })), "The storm is near Charlotte Amalie, U.S. Virgin Islands.");
  assert.equal(townLine(info({ distanceMi: 20, county: "Ponce", countyState: "PR" })), "The storm is in Ponce, Puerto Rico.");
});

test("the line says what's there, so it isn't heard as where you are", () => {
  assert.equal(townLine(info({}), "The rotation passed"), "The rotation passed near Trio, Alabama.");
  assert.equal(townLine(info({ distanceMi: 15 }), "The line of storms was"), "The line of storms was in Bibb County, Alabama.");
});

test("nothing to name: no line, rather than a zone code", () => {
  assert.equal(townLine(info({ distanceMi: 20, county: null })), null);
  assert.equal(townLine(info({ distanceMi: 20, county: "ALC007" })), null);
  assert.equal(townLine(info({ distanceMi: 20, county: "  " })), null);
});

test("county words: a name that says what it is isn't said twice", () => {
  assert.equal(countyWords("Bibb", "AL"), "Bibb County");
  assert.equal(countyWords("Orleans", "la"), "Orleans Parish");
  assert.equal(countyWords("Carson City", "NV"), "Carson City");
  assert.equal(countyWords("Bibb County", "AL"), "Bibb County");
});

test("the lookup answers with the line, and asks about the storm's position only", async () => {
  const asked: unknown[] = [];
  const town = townLookup(async (at) => { asked.push(at); return info({}); });
  assert.equal(await town({ coord: { lat: 33.1, lon: -87.2 }, lead: "The hail is" }), "The hail is near Trio, Alabama.");
  assert.equal(await town(null), null);
  assert.equal(await town(undefined), null);
  assert.deepEqual(asked, [{ lat: 33.1, lon: -87.2 }]);
});

const SOMEWHERE = { coord: { lat: 1, lon: 1 }, lead: "The storm is" };

test("a slow or failed lookup gives up, and the notification goes without", async () => {
  const slow = townLookup(() => new Promise((r) => setTimeout(() => r(info({})), 200)), 20);
  const t0 = Date.now();
  assert.equal(await slow(SOMEWHERE), null);
  assert.ok(Date.now() - t0 < 150, "not held for the slow answer");
  const failed = townLookup(async () => { throw new Error("404 over water"); });
  assert.equal(await failed(SOMEWHERE), null);
  const lateFail = townLookup(() => new Promise((_, no) => setTimeout(() => no(new Error("late")), 40)), 10);
  assert.equal(await lateFail(SOMEWHERE), null);
  await new Promise((r) => setTimeout(r, 60)); // a late rejection is handled, not thrown
});

test("withTown puts the line last, or where it's asked, or leaves the body be", () => {
  assert.equal(withTown("Heavy rain 12 miles west of you.", "The storm is near Trio, Alabama."), "Heavy rain 12 miles west of you.\nThe storm is near Trio, Alabama.");
  assert.equal(withTown("Nearest approaching: a storm.\nThe radar scene lists them all.", "The storm is in Bibb County, Alabama.", 1),
    "Nearest approaching: a storm.\nThe storm is in Bibb County, Alabama.\nThe radar scene lists them all.");
  assert.equal(withTown("One line.", null), "One line.");
  assert.equal(withTown("", "The storm is near Trio, Alabama."), "The storm is near Trio, Alabama.");
});

const warning = (over: Partial<WeatherAlert> = {}): WeatherAlert => ({
  id: "w1", event: "Tornado Warning", headline: "Tornado Warning", description: "", instruction: "TAKE COVER NOW!",
  severity: "Extreme", urgency: "Immediate", certainty: "Observed", affectedAreaDescription: "Bibb, AL",
  effective: new Date("2026-04-27T20:00:00Z"), expires: new Date("2026-04-27T20:45:00Z"), ends: null,
  ...over
} as WeatherAlert);
const NOW = new Date("2026-04-27T20:05:00Z");
const MOTION = "The storm was 5 miles southwest of you at 3:04 PM, moving northeast at 40 miles an hour. At that pace it reaches you about 3:12 PM.";

test("a warning's toast names the town right after where the storm is", () => {
  const t = alertToast(warning(), { kind: "new" }, "America/Chicago", "Home, AL", NOW, MOTION, "The storm was near Trio, Alabama.");
  assert.deepEqual(t.body.split("\n"), ["Until 3:45 PM CDT.", "TAKE COVER NOW!", MOTION, "The storm was near Trio, Alabama.", "For Home, AL."]);
  assert.ok(!alertToast(warning(), { kind: "new" }, "America/Chicago", "Home, AL", NOW, null, "The storm was near Trio, Alabama.").body.includes("Trio"), "not without the storm's position");
  assert.equal(alertToast(warning(), { kind: "cancelled" }, "America/Chicago", "Home, AL", NOW, MOTION, "The storm was near Trio, Alabama.").body, "For Home, AL.");
  assert.equal(motionUpdateToast(warning(), MOTION, "Home, AL", "The storm was in Bibb County, Alabama.").body, `${MOTION}\nThe storm was in Bibb County, Alabama.\nFor Home, AL.`);
  assert.equal(motionUpdateToast(warning(), MOTION, "Home, AL").body, `${MOTION}\nFor Home, AL.`);
});
