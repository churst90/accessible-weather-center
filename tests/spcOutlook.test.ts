/**
 * The Storm Prediction Center's outlooks at the user's places: read from
 * SPC's GeoJSON, told when a place first has a severe risk, and again only
 * when that day's risk changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chancesText, changeText, dayName, parseOutlookLayer, riskText, valueAt } from "../src/core/spc/outlook";
import { FETCH_EVERY_MS } from "../src/core/spc/dayFiles";
import { OutlookWatcher, outlookAnnouncement, outlookToast, type OutlookSource } from "../src/core/spc/OutlookWatcher";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "home", name: "Springfield", state: "MO", coord: { lat: 37.2, lon: -93.3 }, isHome: true, timeZone: "America/Chicago" };
const FAV: Place = { id: "okc", name: "Oklahoma City", state: "OK", coord: { lat: 35.5, lon: -97.5 }, timeZone: "America/Chicago" };

/** A square ring, [lon, lat], half `r` degrees each way. */
function square(lat: number, lon: number, r: number): number[][] {
  return [[lon - r, lat - r], [lon + r, lat - r], [lon + r, lat + r], [lon - r, lat + r], [lon - r, lat - r]];
}

interface Area { label: string; dn: number; rings: number[][][] }

function layer(issued: string, valid: string, expires: string, areas: Area[]) {
  return {
    type: "FeatureCollection",
    features: areas.map((a) => ({
      type: "Feature",
      geometry: { type: "MultiPolygon", coordinates: [a.rings] },
      properties: { DN: a.dn, LABEL: a.label, ISSUE_ISO: issued, VALID_ISO: valid, EXPIRE_ISO: expires }
    }))
  };
}

const at = (p: Place, r = 1) => [square(p.coord.lat, p.coord.lon, r)];

test("a point's risk is the highest category covering it, and a hole is outside", () => {
  const l = parseOutlookLayer(layer("2026-11-29T12:48:00Z", "2026-11-29T13:00:00Z", "2026-11-30T12:00:00Z", [
    { label: "TSTM", dn: 2, rings: at(HOME, 5) },
    { label: "MRGL", dn: 3, rings: at(HOME, 2) },
    { label: "SLGT", dn: 4, rings: [square(37.2, -93.3, 1), square(37.2, -93.3, 0.2)] }
  ]), "category")!;
  assert.equal(l.areas.length, 3);
  assert.equal(valueAt(l, { lat: 37.6, lon: -93.3 }), 4, "in the Slight ring");
  assert.equal(valueAt(l, HOME.coord), 3, "in the Slight's hole, so Marginal");
  assert.equal(valueAt(l, { lat: 40.5, lon: -93.3 }), 2);
  assert.equal(valueAt(l, { lat: 50, lon: -93.3 }), 0);
});

test("chances are read from the label, and the significant hatching and 'less than' are not", () => {
  const l = parseOutlookLayer(layer("2026-11-29T12:48:00Z", "2026-11-29T13:00:00Z", "2026-11-30T12:00:00Z", [
    { label: "0.05", dn: 5, rings: at(HOME, 3) },
    { label: "0.15", dn: 15, rings: at(HOME, 1) },
    { label: "SIGN", dn: 10, rings: at(HOME, 1) }
  ]), "probability")!;
  assert.equal(valueAt(l, HOME.coord), 15);
  const none = parseOutlookLayer(layer("2026-11-29T12:48:00Z", "2026-11-29T13:00:00Z", "2026-11-30T12:00:00Z", [
    { label: "Less Than 2% All Areas", dn: 0, rings: [] }
  ]), "probability")!;
  assert.equal(none.areas.length, 0);
  assert.equal(parseOutlookLayer({ type: "FeatureCollection", features: [] }, "category"), null, "undated: nothing outlooked anywhere");
  assert.equal(parseOutlookLayer("<html>", "category"), null);
});

test("risks say their name and level", () => {
  assert.equal(riskText(3), "Marginal Risk, level 1 of 5");
  assert.equal(riskText(7), "High Risk, level 5 of 5");
  assert.equal(riskText(2), "no severe risk");
  assert.equal(chancesText([{ hazard: "tornado", percent: 5 }, { hazard: "wind", percent: 15 }]), "Chance within 25 miles: tornado 5 percent, damaging wind 15 percent.");
  assert.equal(chancesText([]), "");
});

test("the day is named from the place's today, and the one running past midnight is tonight", () => {
  const ends = new Date("2026-12-02T12:00:00Z"); // Tuesday's convective day
  // 11 PM Sunday in Chicago is already Monday in UTC.
  assert.equal(dayName(ends, new Date("2026-11-30T05:00:00Z"), "America/Chicago"), "Tuesday");
  assert.equal(dayName(ends, new Date("2026-11-30T15:00:00Z"), "America/Chicago"), "Tomorrow");
  assert.equal(dayName(ends, new Date("2026-12-02T03:00:00Z"), "America/Chicago"), "Today", "Tuesday evening, after 0Z");
  assert.equal(dayName(ends, new Date("2026-12-02T09:00:00Z"), "America/Chicago"), "Tonight", "3 AM Wednesday: still Tuesday's, beside Wednesday's");
  assert.equal(dayName(new Date("2026-12-03T12:00:00Z"), new Date("2026-12-02T09:00:00Z"), "America/Chicago"), "Today");
});

test("a change says which way, and from what", () => {
  const now = new Date("2026-11-29T15:00:00Z");
  const expires = new Date("2026-11-30T12:00:00Z");
  const c = (level: number, was: number | null) => changeText({ day: 1, expires, level, was, chances: [{ hazard: "hail", percent: 15 }] }, now, "America/Chicago");
  assert.equal(c(4, null), "Today: Slight Risk, level 2 of 5. Chance within 25 miles: large hail 15 percent.");
  assert.equal(c(5, 4), "Today: raised to Enhanced Risk, level 3 of 5, from Slight Risk. Chance within 25 miles: large hail 15 percent.");
  assert.equal(c(3, 4), "Today: lowered to Marginal Risk, level 1 of 5, from Slight Risk. Chance within 25 miles: large hail 15 percent.");
  assert.equal(c(0, 3), "Today: no severe risk now; it was Marginal Risk.");
  assert.equal(c(3, 0), "Today: Marginal Risk, level 1 of 5. Chance within 25 miles: large hail 15 percent.");
});

/** SPC as a map of layer name to GeoJSON; a missing name fails. */
class FakeSpc implements OutlookSource {
  files = new Map<string, unknown>();
  async layer(name: string): Promise<unknown> {
    if (!this.files.has(name)) throw new Error(`no ${name}`);
    return this.files.get(name);
  }
}

const D1 = { issued: "2026-11-29T12:48:00Z", valid: "2026-11-29T13:00:00Z", expires: "2026-11-30T12:00:00Z" };
const D2 = { issued: "2026-11-29T06:50:00Z", valid: "2026-11-30T12:00:00Z", expires: "2026-12-01T12:00:00Z" };
const D3 = { issued: "2026-11-29T08:28:00Z", valid: "2026-12-01T12:00:00Z", expires: "2026-12-02T12:00:00Z" };

function cat(d: typeof D1, areas: Area[]) {
  return layer(d.issued, d.valid, d.expires, areas);
}

function setup() {
  const spc = new FakeSpc();
  let now = Date.parse("2026-11-29T15:00:00Z");
  const w = new OutlookWatcher(spc, () => now);
  return { spc, w, advance: (ms: number) => { now += ms; }, now: () => new Date(now) };
}

test("a severe risk at home is told when first seen, with its chances, and not again while it holds", async () => {
  const { spc, w, advance, now } = setup();
  spc.files.set("day1otlk_cat", cat(D1, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  spc.files.set("day1otlk_torn", cat(D1, [{ label: "0.05", dn: 5, rings: at(HOME) }]));
  spc.files.set("day1otlk_wind", cat(D1, [{ label: "0.15", dn: 15, rings: at(HOME) }]));
  spc.files.set("day1otlk_hail", cat(D1, [{ label: "Less Than 5% All Areas", dn: 0, rings: [] }]));
  spc.files.set("day2otlk_cat", cat(D2, [{ label: "TSTM", dn: 2, rings: at(HOME) }]));
  spc.files.set("day3otlk_cat", cat(D3, [{ label: "MRGL", dn: 3, rings: at(HOME) }]));
  spc.files.set("day3otlk_prob", cat(D3, [{ label: "0.05", dn: 5, rings: at(HOME) }]));

  const first = await w.poll([HOME, FAV], { home: true });
  assert.equal(first.length, 1, "home only: the favorite isn't switched on");
  assert.equal(
    outlookAnnouncement(first[0], now()),
    "Severe storm outlook for Springfield, MO. Today: Slight Risk, level 2 of 5. Chance within 25 miles: tornado 5 percent, damaging wind 15 percent. " +
      "Tuesday: Marginal Risk, level 1 of 5. Chance within 25 miles: severe storm of any kind 5 percent."
  );
  const toast = outlookToast(first[0], now());
  assert.equal(toast.title, "Severe storm outlook for Springfield, MO");
  assert.match(toast.body, /\nFrom the Storm Prediction Center\.$/);

  // A later Day 1 issuance with the same risk isn't news.
  advance(FETCH_EVERY_MS);
  // Its valid time is its own start; the day's end is the same.
  spc.files.set("day1otlk_cat", cat({ ...D1, issued: "2026-11-29T16:30:00Z", valid: "2026-11-29T16:30:00Z" }, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  assert.deepEqual(await w.poll([HOME], { home: true }), []);
});

test("raised, lowered and gone are each told once", async () => {
  const { spc, w, advance, now } = setup();
  const set = (label: string, dn: number) => spc.files.set("day1otlk_cat", cat(D1, [{ label, dn, rings: at(HOME) }]));
  set("SLGT", 4);
  await w.poll([HOME], { home: true });

  const step = async (label: string, dn: number) => {
    advance(FETCH_EVERY_MS);
    set(label, dn);
    return (await w.poll([HOME], { home: true })).map((n) => outlookAnnouncement(n, now()));
  };
  assert.deepEqual(await step("ENH", 5), ["Severe storm outlook for Springfield, MO. Today: raised to Enhanced Risk, level 3 of 5, from Slight Risk."]);
  assert.deepEqual(await step("MRGL", 3), ["Severe storm outlook for Springfield, MO. Today: lowered to Marginal Risk, level 1 of 5, from Enhanced Risk."]);
  assert.deepEqual(await step("TSTM", 2), ["Severe storm outlook for Springfield, MO. Today: no severe risk now; it was Marginal Risk."]);
  assert.deepEqual(await step("TSTM", 2), []);
  assert.deepEqual(await step("MRGL", 3), ["Severe storm outlook for Springfield, MO. Today: Marginal Risk, level 1 of 5."]);
});

test("a failed fetch keeps what was read, never reading as every risk gone", async () => {
  const { spc, w, advance } = setup();
  spc.files.set("day1otlk_cat", cat(D1, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  assert.equal((await w.poll([HOME], { home: true })).length, 1);
  spc.files.delete("day1otlk_cat");
  advance(FETCH_EVERY_MS);
  assert.deepEqual(await w.poll([HOME], { home: true }), []);
  // Nor does a day with nothing outlooked anywhere, which can't be dated.
  spc.files.set("day1otlk_cat", { type: "FeatureCollection", features: [] });
  advance(FETCH_EVERY_MS);
  assert.deepEqual(await w.poll([HOME], { home: true }), []);
});

test("a day told as Day 3 isn't told again as Day 2 the next morning", async () => {
  const { spc, w, advance } = setup();
  spc.files.set("day3otlk_cat", cat(D3, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  assert.equal((await w.poll([HOME], { home: true })).length, 1);
  advance(24 * 60 * 60_000);
  spc.files.delete("day3otlk_cat");
  spc.files.set("day2otlk_cat", cat({ ...D3, issued: "2026-11-30T06:00:00Z" }, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  assert.deepEqual(await w.poll([HOME], { home: true }), []);
});

test("chances from another issuance than the risk are left out", async () => {
  const { spc, w, now } = setup();
  spc.files.set("day1otlk_cat", cat(D1, [{ label: "SLGT", dn: 4, rings: at(HOME) }]));
  spc.files.set("day1otlk_torn", cat({ ...D1, issued: "2026-11-29T06:00:00Z" }, [{ label: "0.05", dn: 5, rings: at(HOME) }]));
  const [n] = await w.poll([HOME], { home: true });
  assert.equal(outlookAnnouncement(n, now()), "Severe storm outlook for Springfield, MO. Today: Slight Risk, level 2 of 5.");
});

test("a favorite is told once switched on, home not when turned off, and a place switched back on starts afresh", async () => {
  const { spc, w } = setup();
  spc.files.set("day1otlk_cat", cat(D1, [
    { label: "SLGT", dn: 4, rings: at(HOME) },
    { label: "ENH", dn: 5, rings: at(FAV) }
  ]));
  assert.deepEqual(await w.poll([HOME, FAV], { home: false }), []);
  const fav = { ...FAV, watchOutlooks: true };
  assert.deepEqual((await w.poll([HOME, fav], { home: false })).map((n) => n.place.id), ["okc"]);
  assert.deepEqual(await w.poll([HOME, fav], { home: false }), []);
  await w.poll([HOME, FAV], { home: false });
  assert.deepEqual((await w.poll([HOME, fav], { home: true })).map((n) => n.place.id), ["home", "okc"]);
});
