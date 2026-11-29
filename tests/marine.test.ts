/**
 * The marine forecast next to home, with the tides. Fixtures are the NWS
 * and NOAA's own answers for St. Petersburg, FL, 2026-11-29: Tampa Bay
 * waters (GMZ830) and the St. Petersburg tide station (8726520).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MarineService, parsePredictions, type MarineNws, type TideSource, type ZoneStore } from "../src/core/marine/MarineService";
import { COASTAL_OFFICES, inEffectText, marineItems, marineSpeech, marineText, periodName, tidesText, zoneName, type MarinePeriod, type MarineZone, type TideStation } from "../src/core/marine/marine";
import type { LatLon, Place, WeatherAlert } from "../src/core/types";

const NOW = new Date("2026-11-29T16:30:00Z");
const TZ = "America/New_York";
const ST_PETE: Place = { id: "stp", name: "St. Petersburg", state: "FL", coord: { lat: 27.77, lon: -82.64 }, timeZone: TZ, isHome: true };
const TARBORO: Place = { id: "tar", name: "Tarboro", state: "NC", coord: { lat: 35.9, lon: -77.53 }, timeZone: TZ };

const TAMPA_BAY: MarineZone = { id: "GMZ830", name: "Tampa Bay waters" };
const OUTSIDE: MarineZone = { id: "GMZ853", name: "Coastal waters from Englewood to Tarpon Springs FL out 20 NM" };

const PERIODS: MarinePeriod[] = [
  { name: "Rest Of Today", text: "Southeast winds 5 to 10 knots. Bay and inland waters light chop." },
  { name: "Tonight", text: "South winds 5 to 10 knots. Bay and inland waters light chop. Scattered showers in the evening, then widespread showers after midnight." },
  { name: "Monday", text: "Southwest winds 5 to 10 knots, becoming northwest in the afternoon. Bay and inland waters light chop. Widespread showers, mainly in the morning." },
  { name: "Monday Night", text: "North winds 5 to 10 knots. Bay and inland waters light chop. Isolated showers." }
];

const TIDES_JSON = {
  predictions: [
    { t: "2026-11-29 15:10", v: "0.950", type: "H" },
    { t: "2026-11-29 17:25", v: "-0.233", type: "L" },
    { t: "2026-11-30 01:28", v: "1.403", type: "H" },
    { t: "2026-11-30 04:13", v: "1.338", type: "L" },
    { t: "2026-11-30 10:21", v: "2.085", type: "H" },
    { t: "2026-11-30 18:18", v: "0.002", type: "L" }
  ]
};

const ST_PETE_TIDES: TideStation = { id: "8726520", name: "St. Petersburg, Tampa Bay", coord: { lat: 27.7606, lon: -82.6269 } };
const FAR_STATION: TideStation = { id: "8656483", name: "Beaufort, Duke Marine Lab", coord: { lat: 34.717, lon: -76.67 } };

function alert(event: string, ends: string): WeatherAlert {
  const t = new Date("2026-11-29T14:00:00Z");
  return {
    id: event, event, headline: event, description: "", instruction: null,
    severity: "Minor", certainty: "Likely", urgency: "Expected",
    sent: t, effective: t, expires: new Date(ends), ends: new Date(ends), polygon: null, affectedZones: ["GMZ830"]
  };
}

/** Water lies west of -82.62, Tampa Bay inside 9 miles, the Gulf past it. */
class FakeNws implements MarineNws {
  probes: LatLon[] = [];
  failProbes = false;
  failForecast = false;
  failAlerts = false;
  forecastReads = 0;
  alerts: WeatherAlert[] = [];
  water: (c: LatLon) => MarineZone | null = (c) =>
    c.lon < -82.7 ? OUTSIDE : c.lon < -82.62 && c.lat > 27.7 ? TAMPA_BAY : null;
  async getCoastalZoneAt(c: LatLon): Promise<MarineZone | null> {
    this.probes.push(c);
    if (this.failProbes) throw new Error("offline");
    return this.water(c);
  }
  async getCoastalForecast(): Promise<MarinePeriod[]> {
    this.forecastReads++;
    if (this.failForecast) throw new Error("offline");
    return PERIODS;
  }
  async getZoneAlerts(): Promise<WeatherAlert[]> {
    if (this.failAlerts) throw new Error("offline");
    return this.alerts;
  }
}

class FakeTides implements TideSource {
  list: TideStation[] = [FAR_STATION, ST_PETE_TIDES];
  failStations = false;
  stationReads = 0;
  asked: Array<{ id: string; from: Date; hours: number }> = [];
  async stations(): Promise<TideStation[]> {
    this.stationReads++;
    if (this.failStations) throw new Error("offline");
    return this.list;
  }
  async predictions(id: string, from: Date, hours: number) {
    this.asked.push({ id, from, hours });
    return parsePredictions(TIDES_JSON);
  }
}

class MemStore implements ZoneStore {
  m = new Map<string, MarineZone | null>();
  get(k: string) { return this.m.has(k) ? this.m.get(k) : undefined; }
  set(k: string, z: MarineZone | null) { this.m.set(k, z); }
}

function setup() {
  const nws = new FakeNws();
  const tides = new FakeTides();
  const store = new MemStore();
  let now = NOW.getTime();
  const svc = new MarineService(nws, tides, store, () => now);
  return { nws, tides, store, svc, later: (ms: number) => { now += ms; } };
}

test("NM is said as nautical miles, not New Mexico", () => {
  assert.equal(zoneName(OUTSIDE.name), "Coastal waters from Englewood to Tarpon Springs FL out 20 nautical miles");
  assert.equal(zoneName("Tampa Bay waters. "), "Tampa Bay waters");
});

test("zone names say their distances and abbreviations in words", () => {
  for (const [raw, said] of [
    ["Coastal waters from Surf City to Cape Fear NC out 20 nm", "Coastal waters from Surf City to Cape Fear NC out 20 nautical miles"],
    ["S of Currituck Beach Light NC to Oregon Inlet NC out to 20 NM", "South of Currituck Beach Light NC to Oregon Inlet NC out to 20 nautical miles"],
    ["Ripley to Buffalo NY extending from 5NM off shoreline to US-Canadian border", "Ripley to Buffalo NY extending from 5 nautical miles off shoreline to US-Canadian border"],
    ["Flagler Beach to Volusia-Brevard County Line 20-60 nm", "Flagler Beach to Volusia-Brevard County Line 20 to 60 nautical miles"],
    ["Coastal waters from Cape Blanco OR to Pt. St. George CA out 10 nm", "Coastal waters from Cape Blanco OR to Point Saint George CA out 10 nautical miles"],
    ["Atlantic Waters of Puerto Rico AND USVI from 10 NM to 19.5N", "Atlantic Waters of Puerto Rico AND USVI from 10 nautical miles to 19.5N"],
  ]) assert.equal(zoneName(raw), said);
});

test("a forecast typed in abbreviations is said in words (real NWS text, 2026-11-29)", () => {
  for (const [raw, said] of [
    // Wilmington, NC
    ["W winds 5 to 10 kt, becoming SW this afternoon. Seas 2 to 3 ft. Wave Detail: SW 3 ft at 6 seconds and SE 1 ft at 10 seconds.",
      "West winds 5 to 10 knots, becoming southwest this afternoon. Seas 2 to 3 feet. Wave Detail: Southwest 3 feet at 6 seconds and southeast 1 foot at 10 seconds."],
    // Puget Sound
    ["N wind 5 to 10 kt, becoming NE late this morning and afternoon. Waves around 2 ft or less.",
      "North wind 5 to 10 knots, becoming northeast late this morning and afternoon. Waves around 2 feet or less."],
    // Miami: "1 foot" is already said.
    ["SE winds 5 to 10 kt. Seas around 2 ft. Wave Detail: N 2 ft at 6 seconds and SE 1 foot at 4 seconds.",
      "Southeast winds 5 to 10 knots. Seas around 2 feet. Wave Detail: North 2 feet at 6 seconds and southeast 1 foot at 4 seconds."],
    ["Seas 2 to 3 ft. NNW swell.", "Seas 2 to 3 feet. North-northwest swell."],
    ["SW WINDS 10 KT. SEAS 3 FT.", "Southwest WINDS 10 knots. SEAS 3 feet."],
    ["Visibility 1 nm or less in fog.", "Visibility 1 nautical mile or less in fog."],
    // Already in words, and letters that aren't directions, are left be.
    ["Southeast winds 5 to 10 knots. Bay and inland waters light chop.", "Southeast winds 5 to 10 knots. Bay and inland waters light chop."],
    ["Outside U.S. waters. A chance of showers.", "Outside U.S. waters. A chance of showers."],
  ]) assert.equal(marineText(raw), said);
  assert.equal(periodName("Mon Night"), "Monday Night");
  assert.equal(periodName("Wed through Thu Night"), "Wednesday through Thursday Night");
  assert.equal(periodName("Rest Of Today"), "Rest Of Today");
});

test("the worst of what's in effect is said first, and Saint is not Street", () => {
  const list = [alert("Small Craft Advisory", "2026-11-30T00:00:00Z"), alert("Gale Watch", "2026-11-30T00:00:00Z"), alert("Gale Warning", "2026-11-30T00:00:00Z")];
  assert.match(inEffectText(list, NOW, TZ), /^Gale Warning until .*; Gale Watch until .*; Small Craft Advisory until /);
  assert.equal(zoneName("Waters from St. Augustine to Ft. Pierce FL"), "Waters from Saint Augustine to Fort Pierce FL");
});

test("Alaska's grid offices count as coastal", () => {
  for (const o of ["AER", "ALU", "AFC", "TBW", "LOT"]) assert.ok(COASTAL_OFFICES.has(o), o);
  assert.ok(!COASTAL_OFFICES.has("RAH"));
});

test("CO-OPS predictions are read as GMT, with a tide below the datum kept", () => {
  const t = parsePredictions(TIDES_JSON);
  assert.equal(t.length, 6);
  assert.deepEqual(t[1], { kind: "low", time: new Date("2026-11-29T17:25:00Z"), feet: -0.233 });
  assert.deepEqual(parsePredictions({ predictions: [{ t: "bad", v: "1", type: "H" }, { t: "2026-11-29 17:25", v: "x", type: "L" }, { t: "2026-11-29 17:25", v: "1", type: "X" }] }), []);
  assert.throws(() => parsePredictions({ error: { message: "No data was found" } }));
});

test("tides are told in the place's time, with tomorrow and the day after named", () => {
  const t = parsePredictions(TIDES_JSON).slice(1);
  assert.equal(
    tidesText(t, NOW, TZ),
    "Low at 12:25 PM, minus 0.2 feet; high at 8:28 PM, 1.4 feet; low at 11:13 PM, 1.3 feet; " +
      "high at 5:21 AM tomorrow, 2.1 feet; low at 1:18 PM tomorrow, 0 feet."
  );
  const late = new Date("2026-12-01T03:00:00Z");
  assert.match(tidesText([{ kind: "high", time: new Date("2026-12-02T15:00:00Z"), feet: 1 }], late, TZ), /^High at 10:00 AM Wednesday, 1 foot\.$/);
});

test("a place under an inland office is never probed", async () => {
  const { nws, svc } = setup();
  assert.equal(svc.knownZone(TARBORO), undefined);
  assert.equal(await svc.report(TARBORO, "RAH"), null);
  assert.equal(nws.probes.length, 0);
  assert.equal(svc.knownZone(TARBORO), null);
});

test("the nearest ring with water wins, and its likeliest zone", async () => {
  const { nws, svc, store } = setup();
  assert.deepEqual(await svc.zoneFor(ST_PETE, "TBW"), TAMPA_BAY);
  // Ring one finds Tampa Bay west of town; ring two isn't asked.
  assert.equal(nws.probes.length, 8);
  assert.deepEqual(svc.knownZone(ST_PETE), TAMPA_BAY);
  // Kept: asked again, or on the next run, costs nothing.
  await svc.zoneFor(ST_PETE, "TBW");
  const next = new MarineService(new FakeNws(), new FakeTides(), store);
  assert.deepEqual(next.knownZone(ST_PETE), TAMPA_BAY);
});

test("further out, the zone found most wins over the first found", async () => {
  const { nws, svc } = setup();
  // Only the Gulf, from the 9-mile ring on: three points west find it.
  nws.water = (c) => (c.lon < -82.7 ? OUTSIDE : null);
  assert.deepEqual(await svc.zoneFor(ST_PETE, "TBW"), OUTSIDE);
  assert.equal(nws.probes.length, 16);
});

test("a place with no water near, under a coastal office, is probed once and kept inland", async () => {
  const { nws, svc } = setup();
  nws.water = () => null;
  assert.equal(await svc.zoneFor(ST_PETE, null), null);
  assert.equal(nws.probes.length, 24);
  await svc.zoneFor(ST_PETE, null);
  assert.equal(nws.probes.length, 24);
});

test("a probe that fails is not taken as inland, and is tried again", async () => {
  const { nws, svc, store } = setup();
  nws.failProbes = true;
  await assert.rejects(svc.zoneFor(ST_PETE, "TBW"));
  assert.equal(svc.knownZone(ST_PETE), undefined);
  assert.equal(store.m.size, 0);
  nws.failProbes = false;
  assert.deepEqual(await svc.zoneFor(ST_PETE, "TBW"), TAMPA_BAY);
});

test("the report has the forecast, what's in effect, and the next four tides at the station in reach", async () => {
  const { nws, tides, svc } = setup();
  nws.alerts = [alert("Small Craft Advisory", "2026-11-30T00:00:00Z")];
  const r = (await svc.report(ST_PETE, "TBW"))!;
  assert.deepEqual(r.zone, TAMPA_BAY);
  assert.equal(r.periods.length, 4);
  assert.equal(r.alerts.length, 1);
  assert.equal(r.station?.id, "8726520");
  // The 10:10 AM high has passed; the next four are told.
  assert.deepEqual(r.tides.map((t) => t.kind), ["low", "high", "low", "high"]);
  assert.equal(tides.asked[0].hours, 36);
  assert.ok(tides.asked[0].from.getTime() < NOW.getTime());
});

test("the scene's walk and speech say what's in effect, then the forecast, then the tides", async () => {
  const { nws, svc } = setup();
  nws.alerts = [alert("Small Craft Advisory", "2026-11-30T00:00:00Z")];
  const r = (await svc.report(ST_PETE, "TBW"))!;
  const items = marineItems(r, ST_PETE, NOW);
  assert.deepEqual(items.map((i) => i.label), ["In effect", "Rest Of Today", "Tonight", "Monday", "Monday Night", "Tides at Saint Petersburg, Tampa Bay"]);
  assert.equal(items[0].text, "Small Craft Advisory until 7:00 PM EST.");
  assert.equal(
    marineSpeech(r, ST_PETE, NOW),
    "Marine forecast for Tampa Bay waters. In effect: Small Craft Advisory until 7:00 PM EST. " +
      `Rest Of Today: ${PERIODS[0].text} Tonight: ${PERIODS[1].text} ` +
      "Tides at Saint Petersburg, Tampa Bay: Low at 12:25 PM, minus 0.2 feet; high at 8:28 PM, 1.4 feet; low at 11:13 PM, 1.3 feet; high at 5:21 AM tomorrow, 2.1 feet."
  );
});

test("no station within ten miles: no tides, and nothing said of them", async () => {
  const { tides, svc } = setup();
  tides.list = [FAR_STATION];
  const r = (await svc.report(ST_PETE, "TBW"))!;
  assert.equal(r.station, null);
  assert.ok(!marineSpeech(r, ST_PETE, NOW).includes("Tides"));
});

test("alerts and tides that can't be read are left out; the forecast kept is used when it can't be", async () => {
  const { nws, tides, svc, later } = setup();
  nws.failForecast = true;
  await assert.rejects(svc.report(ST_PETE, "TBW"));
  // Not asked again at once: Great Lakes waters fail every time.
  nws.failForecast = false;
  await assert.rejects(svc.report(ST_PETE, "TBW"));
  assert.equal(nws.forecastReads, 1);
  later(10 * 60_000);
  await svc.report(ST_PETE, "TBW");
  assert.equal(nws.forecastReads, 2);
  // Fresh enough: not read again.
  await svc.report(ST_PETE, "TBW");
  assert.equal(nws.forecastReads, 2);
  later(31 * 60_000);
  nws.failForecast = true;
  nws.failAlerts = true;
  const r = (await svc.report(ST_PETE, "TBW"))!;
  assert.equal(r.periods.length, 4);
  assert.deepEqual(r.alerts, []);
  assert.equal(nws.forecastReads, 3);

  // The station list that failed is asked for again; one that came is kept.
  const fresh = setup();
  fresh.tides.failStations = true;
  const r2 = (await fresh.svc.report(ST_PETE, "TBW"))!;
  assert.deepEqual([r2.station, r2.tides], [null, []]);
  fresh.tides.failStations = false;
  await fresh.svc.report(ST_PETE, "TBW");
  await fresh.svc.report(ST_PETE, "TBW");
  assert.equal(fresh.tides.stationReads, 2);
  assert.equal(tides.stationReads, 1);
});
