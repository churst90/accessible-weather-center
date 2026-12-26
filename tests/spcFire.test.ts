/**
 * The Storm Prediction Center's fire weather outlooks: labels as SPC wrote
 * them in the 2026 archive (ELEV, CRIT, EXTM, IDRT; "No Areas" with an
 * empty GeometryCollection on a quiet day, as on 2026-11-29), told when a
 * place first has a risk and again only when it changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fireChangeText, fireRiskText, parseFireLayer } from "../src/core/spc/fire";
import { FireWatcher, fireAnnouncement, fireWatchedPlaces } from "../src/core/spc/FireWatcher";
import { FETCH_EVERY_MS } from "../src/core/spc/dayFiles";
import type { OutlookSource } from "../src/core/spc/OutlookWatcher";
import { valueAt } from "../src/core/spc/outlook";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "home", name: "Amarillo", state: "TX", coord: { lat: 35.2, lon: -101.8 }, isHome: true, timeZone: "America/Chicago" };
const FAV: Place = { id: "abq", name: "Albuquerque", state: "NM", coord: { lat: 35.1, lon: -106.6 }, timeZone: "America/Denver", watchOutlooks: true };

function square(lat: number, lon: number, r: number): number[][] {
  return [[lon - r, lat - r], [lon + r, lat - r], [lon + r, lat + r], [lon - r, lat + r], [lon - r, lat - r]];
}

const DAY1 = { ISSUE_ISO: "2026-11-29T16:32:00+00:00", VALID_ISO: "2026-11-29T17:00:00+00:00", EXPIRE_ISO: "2026-11-30T12:00:00+00:00" };
const DAY2 = { ISSUE_ISO: "2026-11-29T07:55:00+00:00", VALID_ISO: "2026-11-30T12:00:00+00:00", EXPIRE_ISO: "2026-12-01T12:00:00+00:00" };

/** As SPC serves a quiet day. */
function noAreas(dates: object) {
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "GeometryCollection", geometries: [] }, properties: { DN: 0, ...dates, LABEL: "No Areas", LABEL2: "" } }]
  };
}

function areas(dates: object, list: Array<{ label: string; dn: number; at: Place; r?: number }>) {
  return {
    type: "FeatureCollection",
    features: list.map((a) => ({
      type: "Feature",
      geometry: { type: "MultiPolygon", coordinates: [[square(a.at.coord.lat, a.at.coord.lon, a.r ?? 1)]] },
      properties: { DN: a.dn, ...dates, LABEL: a.label, LABEL2: "" }
    }))
  };
}

test("fire areas are valued by their labels, and a quiet day is a dated nothing", () => {
  const l = parseFireLayer(areas(DAY1, [{ label: "ELEV", dn: 5, at: HOME, r: 3 }, { label: "CRIT", dn: 8, at: HOME }, { label: "EXTM", dn: 10, at: FAV }]), "fire")!;
  assert.equal(valueAt(l, HOME.coord), 2);
  assert.equal(valueAt(l, FAV.coord), 3);
  assert.equal(valueAt(l, { lat: 45, lon: -90 }), 0);
  const quiet = parseFireLayer(noAreas(DAY1), "fire")!;
  assert.equal(quiet.areas.length, 0);
  assert.equal(quiet.expires.toISOString(), "2026-11-30T12:00:00.000Z");
  const dry = parseFireLayer(areas(DAY1, [{ label: "IDRT", dn: 5, at: HOME }]), "dry")!;
  assert.equal(valueAt(dry, HOME.coord), 1);
});

test("fire risks are said in words", () => {
  const now = new Date("2026-11-29T18:00:00Z");
  const expires = new Date(DAY1.EXPIRE_ISO);
  const c = (fire: number, dry: number, was: [number, number] | null) =>
    fireChangeText({ day: 1, expires, now: { fire, dry }, was: was && { fire: was[0], dry: was[1] } }, now, "America/Chicago");
  assert.equal(fireRiskText(3), "Extremely Critical fire weather, level 3 of 3");
  assert.equal(c(2, 0, null), "Today: Critical fire weather, level 2 of 3.");
  assert.equal(c(1, 1, null), "Today: Elevated fire weather, level 1 of 3. Isolated dry thunderstorms, which can start fires with lightning and little rain.");
  assert.equal(c(0, 1, null), "Today: Isolated dry thunderstorms, which can start fires with lightning and little rain.");
  assert.equal(c(3, 0, [2, 0]), "Today: Fire weather raised from Critical to Extremely Critical, level 3 of 3.");
  assert.equal(c(1, 0, [2, 0]), "Today: Fire weather lowered from Critical to Elevated, level 1 of 3.");
  assert.equal(c(1, 2, [1, 1]), "Today: Dry thunderstorms now scattered, up from isolated.");
  assert.equal(c(0, 0, [1, 1]), "Today: No fire weather risk now. It was Elevated. No dry thunderstorms now.");
});

class Fake implements OutlookSource {
  files = new Map<string, unknown>();
  async layer(name: string): Promise<unknown> {
    if (!this.files.has(name)) throw new Error(`404 ${name}`);
    return this.files.get(name);
  }
}

test("a fire risk is told when first seen, not again while it holds, and again when it changes", async () => {
  const src = new Fake();
  let t = Date.parse("2026-11-29T18:00:00Z");
  const w = new FireWatcher(src, () => t);
  const prefs = { home: true };
  src.files.set("day1fw_windrh", noAreas(DAY1));
  src.files.set("day1fw_dryt", noAreas(DAY1));
  src.files.set("day2fw_windrh", areas(DAY2, [{ label: "CRIT", dn: 8, at: HOME }]));
  src.files.set("day2fw_dryt", noAreas(DAY2));
  const said = async () => (await w.poll([HOME, FAV], prefs)).map((n) => fireAnnouncement(n, new Date(t)));

  assert.deepEqual(await said(), ["Fire weather outlook for Amarillo, TX. Tomorrow: Critical fire weather, level 2 of 3."]);
  t += FETCH_EVERY_MS;
  assert.deepEqual(await said(), [], "unchanged");

  src.files.set("day1fw_windrh", areas({ ...DAY1, ISSUE_ISO: "2026-11-29T20:00:00+00:00" }, [{ label: "ELEV", dn: 5, at: FAV }]));
  t += FETCH_EVERY_MS;
  assert.deepEqual(await said(), ["Fire weather outlook for Albuquerque, NM. Today: Elevated fire weather, level 1 of 3."],
    "the dry layer from the older issuance is set aside, not read as news");

  src.files.delete("day2fw_windrh");
  t += FETCH_EVERY_MS;
  assert.deepEqual(await said(), [], "a failed read keeps the last");
});

test("home follows its setting; favorites their storm outlook switch", () => {
  const off: Place = { ...FAV, id: "x", watchOutlooks: false };
  assert.deepEqual(fireWatchedPlaces([HOME, FAV, off], { home: true }).map((p) => p.id), ["home", "abq"]);
  assert.deepEqual(fireWatchedPlaces([HOME, FAV, off], { home: false }).map((p) => p.id), ["abq"]);
});
