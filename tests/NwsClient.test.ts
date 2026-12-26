/**
 * The NWS client against a fake `fetch`: real Response objects, a mock clock
 * for the backoff, and canned api.weather.gov bodies.
 *
 * Mutation testing scored this file at 38%. The retry loop, every unit
 * conversion and the alert mapping could change without a test noticing,
 * and those are what turn NWS's metric, nullable JSON into the numbers the
 * app reads aloud.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { NwsClient, cityName, cliLocationFor } from "../src/core/weather/NwsClient";
import type { NwsGridpoint } from "../src/core/types";

const API = "https://api.weather.gov";
const UA = "AWC test (tests@example.com)";
const NASHVILLE = { lat: 36.16654, lon: -86.78441 };
const GRID: NwsGridpoint = {
  office: "OHX", gridX: 50, gridY: 57,
  forecastUrl: `${API}/gridpoints/OHX/50,57/forecast`,
  forecastHourlyUrl: `${API}/gridpoints/OHX/50,57/forecast/hourly`,
  observationStationsUrl: `${API}/gridpoints/OHX/50,57/stations`,
  timeZone: "America/Chicago"
};

const REAL_FETCH = globalThis.fetch;

type Reply = Response | Promise<Response>;
interface Call { url: string; init: RequestInit; at: number }

/** Replace fetch for one test. `reply` sees the URL and the attempt number for it. */
function fakeFetch(t: TestContext, reply: (url: string, n: number, init: RequestInit) => Reply) {
  const calls: Call[] = [];
  const seen = new Map<string, number>();
  globalThis.fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init, at: Date.now() });
    const n = seen.get(url) ?? 0;
    seen.set(url, n + 1);
    return Promise.resolve(reply(url, n, init));
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = REAL_FETCH; });
  return calls;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const status = (code: number, headers: Record<string, string> = {}) => new Response("", { status: code, headers });

/** Fetch from a table of URL -> body (or status code). Unknown URLs are 404s. */
function routes(t: TestContext, table: Record<string, unknown>) {
  return fakeFetch(t, (url) => {
    if (!(url in table)) return status(404);
    const v = table[url];
    return typeof v === "number" ? status(v) : json(v);
  });
}

const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };

/** Run `p` to completion on the mock clock, 100 ms at a time. */
async function onMockClock<T>(t: TestContext, p: Promise<T>): Promise<T> {
  let done = false;
  p.then(() => (done = true), () => (done = true));
  for (let i = 0; i < 2_000 && !done; i++) {
    await settle();
    t.mock.timers.tick(100);
  }
  await settle();
  return p;
}

function mockClock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
}

// ─── Requests, retries and backoff ───

test("every request names the app and asks for GeoJSON", async (t) => {
  const calls = routes(t, { [`${API}/points/36.1665,-86.7844`]: { properties: { ...POINT } } });
  await new NwsClient(UA).resolveGridpoint(NASHVILLE);
  assert.equal(calls.length, 1);
  const h = calls[0].init.headers as Record<string, string>;
  assert.equal(h["User-Agent"], UA, "NWS terms require a User-Agent");
  assert.equal(h.Accept, "application/geo+json");
  assert.ok(calls[0].init.signal instanceof AbortSignal, "no signal means no timeout");
});

test("a server error is retried after 1, 2 and 4 seconds, then the last error is thrown", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, () => status(503));
  const p = new NwsClient(UA).getForecast(GRID);
  await assert.rejects(onMockClock(t, p), new RegExp(`^Error: NWS 503 for ${GRID.forecastUrl}$`));
  assert.deepEqual(calls.map((c) => c.at), [0, 1000, 3000, 7000]);
});

test("a server error that clears returns the good answer", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, (_u, n) => (n < 2 ? status(502) : json({ properties: { periods: [] } })));
  assert.deepEqual(await onMockClock(t, new NwsClient(UA).getForecast(GRID)), []);
  assert.equal(calls.length, 3);
});

test("a 500 is a server error, and retried", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, (_u, n) => (n === 0 ? status(500) : json({ properties: { periods: [] } })));
  await onMockClock(t, new NwsClient(UA).getForecast(GRID));
  assert.equal(calls.length, 2);
});

test("a client error is not retried", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, () => status(404));
  await assert.rejects(onMockClock(t, new NwsClient(UA).getForecast(GRID)), /NWS 404/);
  assert.equal(calls.length, 1);
});

test("rate limiting waits as long as Retry-After says, up to 30 seconds", async (t) => {
  mockClock(t);
  for (const [retryAfter, secondAt] of [["5", 6000], ["120", 31000]] as const) {
    const calls = fakeFetch(t, (_u, n) => (n === 0 ? status(429, { "Retry-After": retryAfter }) : json({ properties: { periods: [] } })));
    const start = Date.now();
    await onMockClock(t, new NwsClient(UA).getForecast(GRID));
    // The Retry-After wait, then the ordinary 1 s backoff before attempt two.
    assert.deepEqual(calls.map((c) => c.at - start), [0, secondAt], `Retry-After ${retryAfter}`);
  }
});

test("rate limiting with no Retry-After backs off exponentially", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, (_u, n) => (n < 2 ? status(429) : json({ properties: { periods: [] } })));
  await onMockClock(t, new NwsClient(UA).getForecast(GRID));
  // 429 wait 1 s + backoff 1 s; then 429 wait 2 s + backoff 2 s.
  assert.deepEqual(calls.map((c) => c.at), [0, 2000, 6000]);
});

test("four 429s in a row give up with the rate-limit error", async (t) => {
  mockClock(t);
  fakeFetch(t, () => status(429, { "Retry-After": "1" }));
  await assert.rejects(onMockClock(t, new NwsClient(UA).getForecast(GRID)), /NWS 429 rate limited/);
});

test("a request that hangs is cut off at 10 seconds and retried", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, (_u, _n, init) =>
    new Promise<Response>((_, reject) =>
      init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
    )
  );
  await assert.rejects(
    onMockClock(t, new NwsClient(UA).getForecast(GRID)),
    /^Error: NWS request timeout \(10000ms\) for /
  );
  // 10 s timeout, then 1, 2, 4 s of backoff between attempts.
  assert.deepEqual(calls.map((c) => c.at), [0, 11000, 23000, 37000]);
});

test("a network failure is retried", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, (_u, n) => (n === 0 ? Promise.reject(new TypeError("fetch failed")) : json({ properties: { periods: [] } })));
  assert.deepEqual(await onMockClock(t, new NwsClient(UA).getForecast(GRID)), []);
  assert.deepEqual(calls.map((c) => c.at), [0, 1000]);
});

test("a body that is not JSON fails at once, not four times", async (t) => {
  mockClock(t);
  const calls = fakeFetch(t, () => new Response("<html>", { status: 200 }));
  await assert.rejects(onMockClock(t, new NwsClient(UA).getForecast(GRID)), SyntaxError);
  assert.equal(calls.length, 1);
});

// ─── /points: grid and place name ───

const POINT = {
  gridId: "OHX", gridX: 50, gridY: 57,
  forecast: GRID.forecastUrl, forecastHourly: GRID.forecastHourlyUrl,
  observationStations: GRID.observationStationsUrl,
  timeZone: "America/Chicago",
  county: `${API}/zones/county/TNC037`,
  relativeLocation: { properties: { city: "Oak Hill", state: "TN", distance: { value: 8046.72 }, bearing: { value: 225 } } }
};
const POINT_URL = `${API}/points/36.1665,-86.7844`;

test("the gridpoint carries the forecast URLs and the place's zone", async (t) => {
  routes(t, { [POINT_URL]: { properties: POINT } });
  assert.deepEqual(await new NwsClient(UA).resolveGridpoint(NASHVILLE), GRID);
});

test("a point with no zone resolves with timeZone null", async (t) => {
  routes(t, { [POINT_URL]: { properties: { ...POINT, timeZone: undefined } } });
  assert.equal((await new NwsClient(UA).resolveGridpoint(NASHVILLE)).timeZone, null);
});

test("reverse geocoding names the nearest city, its distance in miles, and the county", async (t) => {
  routes(t, { [POINT_URL]: { properties: POINT }, [POINT.county]: { properties: { name: "Davidson" } } });
  assert.deepEqual(await new NwsClient(UA).reverseGeocode(NASHVILLE), {
    city: "Oak Hill", state: "TN", county: "Davidson", countyState: "TN",
    distanceMi: 5, bearingDeg: 225, timeZone: "America/Chicago"
  });
});

test("when the county lookup fails, its zone code stands in", async (t) => {
  routes(t, { [POINT_URL]: { properties: POINT } });
  assert.equal((await new NwsClient(UA).reverseGeocode(NASHVILLE)).county, "TNC037");
  routes(t, { [POINT_URL]: { properties: { ...POINT, county: `${API}/zones/county/whatever` } } });
  assert.equal((await new NwsClient(UA).reverseGeocode(NASHVILLE)).county, null);
});

test("a point with no nearby city or county says so plainly", async (t) => {
  const calls = routes(t, {
    [POINT_URL]: { properties: { ...POINT, county: undefined, timeZone: undefined, relativeLocation: undefined } }
  });
  assert.deepEqual(await new NwsClient(UA).reverseGeocode(NASHVILLE), {
    city: "Unknown", state: "Unknown", county: null, countyState: null, distanceMi: 0, bearingDeg: 0, timeZone: null
  });
  assert.equal(calls.length, 1, "no county URL means no county request");
});

test("a relative location without distance or bearing gives zeros", async (t) => {
  routes(t, {
    [POINT_URL]: { properties: { ...POINT, county: undefined, relativeLocation: { properties: { city: "X", state: "TN", distance: null, bearing: null } } } }
  });
  const info = await new NwsClient(UA).reverseGeocode(NASHVILLE);
  assert.deepEqual([info.distanceMi, info.bearingDeg], [0, 0]);
});

// ─── Forecasts ───

const PERIODS = [
  { startTime: "2026-11-26T06:00:00-06:00", endTime: "2026-11-26T18:00:00-06:00", name: "Today", isDaytime: true,
    temperature: 55, windDirection: "SSW", windSpeed: "10 to 15 mph", probabilityOfPrecipitation: { value: null },
    shortForecast: "Sunny", detailedForecast: "Sunny, with a high near 55." },
  { startTime: "2026-11-26T18:00:00-06:00", endTime: "2026-11-27T06:00:00-06:00", name: "Tonight", isDaytime: false,
    temperature: 38, windDirection: "nw", windSpeed: "5 mph", probabilityOfPrecipitation: { value: 40 },
    shortForecast: "Chance Rain", detailedForecast: "A chance of rain." },
  { startTime: "2026-11-27T06:00:00-06:00", endTime: "2026-11-27T18:00:00-06:00", name: "Thanksgiving Day", isDaytime: true,
    temperature: 50, windDirection: "", windSpeed: "Calm", probabilityOfPrecipitation: null,
    shortForecast: "Cloudy", detailedForecast: "Cloudy." }
];

test("forecast periods keep a missing rain chance as null", async (t) => {
  routes(t, { [GRID.forecastUrl]: { properties: { periods: PERIODS } } });
  const days = await new NwsClient(UA).getForecast(GRID);
  assert.deepEqual(days[0], {
    startTime: new Date("2026-11-26T12:00:00Z"), endTime: new Date("2026-11-27T00:00:00Z"),
    name: "Today", isDaytime: true, temperatureF: 55, windDirText: "SSW", windSpeedText: "10 to 15 mph",
    precipProbabilityPct: null, shortForecast: "Sunny", detailedForecast: "Sunny, with a high near 55."
  });
  assert.deepEqual(days.map((d) => d.precipProbabilityPct), [null, 40, null]);
});

test("hourly points turn wind text into numbers", async (t) => {
  routes(t, { [GRID.forecastHourlyUrl]: { properties: { periods: PERIODS } } });
  const hours = await new NwsClient(UA).getHourlyForecast(GRID);
  assert.deepEqual(hours[0], {
    time: new Date("2026-11-26T12:00:00Z"), temperatureF: 55, precipProbabilityPct: 0,
    windSpeedMph: 10, windDirDeg: 202.5, shortForecast: "Sunny"
  });
  assert.deepEqual(hours.map((h) => [h.windSpeedMph, h.windDirDeg, h.precipProbabilityPct]), [
    [10, 202.5, 0], [5, 315, 40], [0, 0, 0]
  ]);
});

// ─── Observations ───

const STATIONS = {
  features: [
    { id: `${API}/stations/KBNA`, properties: { stationIdentifier: "KBNA", name: "Nashville International Airport" } },
    { id: `${API}/stations/KJWN`, properties: { stationIdentifier: "KJWN", name: null } },
    { id: `${API}/stations/KMQY`, properties: { stationIdentifier: "KMQY", name: "Smyrna Airport" } },
    { id: `${API}/stations/KMBT`, properties: { stationIdentifier: "KMBT", name: "Murfreesboro Municipal Airport" } },
    { id: `${API}/stations/XNONAME`, properties: null }
  ]
};

const OBS = {
  timestamp: "2026-11-26T12:53:00+00:00", textDescription: "Cloudy", icon: `${API}/icons/land/day/ovc`,
  temperature: { value: 20 }, dewpoint: { value: -1.1 }, windDirection: { value: 200 },
  windSpeed: { value: 16.0934 }, windGust: { value: null }, barometricPressure: { value: 101325 },
  visibility: { value: 16090 }, relativeHumidity: { value: 55.6 },
  heatIndex: { value: 30 }, windChill: { value: -10 },
  cloudLayers: [{ base: { value: 762 }, amount: "BKN" }]
};

test("an observation is converted to the units the app reads aloud", async (t) => {
  const calls = routes(t, {
    [GRID.observationStationsUrl]: STATIONS,
    [`${API}/stations/KBNA/observations/latest`]: { properties: OBS }
  });
  assert.deepEqual(await new NwsClient(UA).getLatestObservation(GRID, "p1"), {
    placeId: "p1", observedAt: new Date("2026-11-26T12:53:00Z"),
    temperatureF: 68, feelsLikeF: 86, dewpointF: 30, humidityPct: 56,
    windDirDeg: 200, windSpeedMph: 10, windGustMph: null,
    pressureInHg: 29.92, visibilityMi: 10,
    conditionText: "Cloudy", conditionIcon: OBS.icon, ceilingFt: 2500,
    stationId: "KBNA", pressureTrend: null
  });
  assert.deepEqual(calls.map((c) => c.url), [GRID.observationStationsUrl, `${API}/stations/KBNA/observations/latest`],
    "only the nearest station is read");
});

test("feels-like is the heat index, else the wind chill, else nothing", async (t) => {
  const read = async (props: object) => {
    routes(t, { [GRID.observationStationsUrl]: STATIONS, [`${API}/stations/KBNA/observations/latest`]: { properties: { ...OBS, ...props } } });
    return (await new NwsClient(UA).getLatestObservation(GRID, "p1"))!.feelsLikeF;
  };
  assert.equal(await read({ heatIndex: { value: null } }), 14);
  assert.equal(await read({ heatIndex: null, windChill: null }), null);
});

test("missing readings stay missing rather than becoming zero", async (t) => {
  routes(t, {
    [GRID.observationStationsUrl]: { features: [{ id: `${API}/stations/KBNA`, properties: null }] },
    [`${API}/stations/KBNA/observations/latest`]: {
      properties: {
        timestamp: OBS.timestamp, textDescription: null, icon: null,
        temperature: null, dewpoint: null, windDirection: null, windSpeed: null,
        windGust: null, barometricPressure: null, visibility: null, relativeHumidity: null,
        heatIndex: null, windChill: null
      }
    }
  });
  const o = (await new NwsClient(UA).getLatestObservation(GRID, "p1"))!;
  assert.deepEqual(
    [o.temperatureF, o.dewpointF, o.humidityPct, o.windDirDeg, o.windSpeedMph, o.pressureInHg, o.visibilityMi,
      o.conditionText, o.conditionIcon, o.ceilingFt, o.stationId],
    [null, null, null, null, null, null, null, null, null, null, null]
  );
});

test("a grid with no stations has no observation", async (t) => {
  const calls = routes(t, { [GRID.observationStationsUrl]: { features: [] } });
  assert.equal(await new NwsClient(UA).getLatestObservation(GRID, "p1"), null);
  assert.equal(calls.length, 1);
});

test("nearby markets: the first few stations, minus failures and blanks", async (t) => {
  const latest = (id: string) => `${API}/stations/${id}/observations/latest`;
  const reading = (c: number | null) => ({ properties: { ...OBS, temperature: { value: c } } });
  const table = {
    [GRID.observationStationsUrl]: STATIONS,
    [latest("KBNA")]: reading(10),
    [latest("KJWN")]: reading(0),
    // KMQY: 404, so it fails.
    [latest("KMBT")]: reading(null),
    [latest("XNONAME")]: reading(5)
  };
  routes(t, table);
  const nws = new NwsClient(UA);
  // KMQY fails, KMBT has no temperature, XNONAME has no name: all three dropped.
  assert.deepEqual(await nws.getNearbyObservations(GRID, 5), [
    { name: "Nashville", temperatureF: 50, conditionText: "Cloudy", windSpeedMph: 10, windDirDeg: 200 },
    { name: "KJWN", temperatureF: 32, conditionText: "Cloudy", windSpeedMph: 10, windDirDeg: 200 }
  ]);
  const calls = routes(t, table);
  assert.deepEqual((await nws.getNearbyObservations(GRID, 1)).map((o) => o.name), ["Nashville"]);
  assert.equal(calls.length, 2, "limit 1 is one station request");
});

test("asking for no nearby markets costs no requests", async (t) => {
  const calls = routes(t, {});
  assert.deepEqual(await new NwsClient(UA).getNearbyObservations(GRID, 0), []);
  assert.equal(calls.length, 0);
});

// ─── Alerts ───

const RING = [[-86.9, 36.1], [-86.6, 36.1], [-86.6, 36.3], [-86.9, 36.1]];
const ALERT = {
  id: "urn:oid:2.49.0.1.840.0.1", event: "Tornado Warning", headline: "Tornado Warning issued November 26",
  description: "At 1:05 PM CST...", instruction: "TAKE COVER NOW!", severity: "Extreme", certainty: "Observed",
  urgency: "Immediate", sent: "2026-11-26T13:05:00-06:00", effective: "2026-11-26T13:05:00-06:00",
  expires: "2026-11-26T13:45:00-06:00", ends: "2026-11-26T13:45:00-06:00",
  affectedZones: [`${API}/zones/county/TNC037`], areaDesc: "Davidson, TN", messageType: "Update",
  references: [{ "@id": `${API}/alerts/urn:oid:2.49.0.1.840.0.0`, identifier: "urn:oid:2.49.0.1.840.0.0", sender: "w-nws.webmaster@noaa.gov", sent: "2026-11-26T12:58:00-06:00" }],
  parameters: {
    VTEC: ["/O.CON.KOHX.TO.W.0042.000000T0000Z-261126T1945Z/"],
    tornadoDetection: ["OBSERVED"], tornadoDamageThreat: ["CONSIDERABLE"], maxHailSize: ["1.00"]
  }
};

test("an alert whose code has no end is until further notice; a statement with no code is not", async (t) => {
  const flood = (id: string, vtec: string[] | undefined, ends: string | null) =>
    ({ geometry: null, properties: { ...ALERT, id, ends, parameters: vtec ? { VTEC: vtec } : {} } });
  routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: {
      features: [
        flood("open", ["/O.EXT.KTAE.FL.W.0031.261227T0757Z-000000T0000Z/"], null),
        flood("statement", undefined, null),
        flood("set", ["/O.CON.KTAE.FL.W.0032.000000T0000Z-261228T1200Z/"], "2026-12-28T06:00:00-06:00")
      ]
    }
  });
  const got = await new NwsClient(UA).getActiveAlerts(NASHVILLE);
  assert.deepEqual(got.map((a) => a.untilFurtherNotice), [true, false, false]);
});

test("alerts are read for the point, outer ring only", async (t) => {
  const hole = [[-86.8, 36.15], [-86.7, 36.15], [-86.7, 36.2], [-86.8, 36.15]];
  const calls = routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: {
      features: [{ geometry: { type: "Polygon", coordinates: [RING, hole] }, properties: ALERT }]
    }
  });
  assert.deepEqual(await new NwsClient(UA).getActiveAlerts(NASHVILLE), [{
    id: ALERT.id, event: "Tornado Warning", headline: ALERT.headline, description: ALERT.description,
    instruction: "TAKE COVER NOW!", severity: "Extreme", certainty: "Observed", urgency: "Immediate",
    sent: new Date("2026-11-26T19:05:00Z"), effective: new Date("2026-11-26T19:05:00Z"),
    expires: new Date("2026-11-26T19:45:00Z"), ends: new Date("2026-11-26T19:45:00Z"), untilFurtherNotice: false, polygon: RING,
    affectedZones: ALERT.affectedZones, affectedAreaDescription: "Davidson, TN",
    references: ["urn:oid:2.49.0.1.840.0.0"], messageType: "Update",
    threatTags: { tornadoDetection: "OBSERVED", tornadoDamageThreat: "CONSIDERABLE" },
    motion: null,
    watchNumber: null
  }]);
  assert.equal(calls.length, 1);
});

test("a warning's motion line is parsed; one without it gets null", async (t) => {
  const withMotion = {
    ...ALERT,
    parameters: {
      ...ALERT.parameters,
      eventMotionDescription: ["2024-05-07T00:12:00-00:00...storm...257DEG...31KT...36.6,-96.98"]
    }
  };
  routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: {
      features: [
        { geometry: null, properties: withMotion },
        { geometry: null, properties: ALERT }
      ]
    }
  });
  const [moved, still] = await new NwsClient(UA).getActiveAlerts(NASHVILLE);
  assert.deepEqual(moved.motion, {
    at: new Date("2024-05-07T00:12:00Z"),
    kind: "storm",
    headingDeg: 77,
    speedKt: 31,
    speedMph: 36,
    points: [{ lat: 36.6, lon: -96.98 }]
  });
  assert.equal(still.motion, null);
});

test("an alert's missing fields get safe defaults", async (t) => {
  routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: {
      features: [{
        geometry: null,
        properties: { ...ALERT, headline: null, description: null, instruction: null, severity: null,
          certainty: null, urgency: null, affectedZones: null, areaDesc: null, ends: null, references: null,
          messageType: null, parameters: null }
      }]
    }
  });
  const [a] = await new NwsClient(UA).getActiveAlerts(NASHVILLE);
  assert.deepEqual(
    [a.headline, a.description, a.instruction, a.severity, a.certainty, a.urgency, a.affectedZones, a.affectedAreaDescription, a.polygon,
      a.ends, a.references, a.messageType, a.threatTags, a.motion],
    ["Tornado Warning", "", null, "Unknown", "Unknown", "Unknown", [], "", null, null, [], undefined, {}, null]
  );
});

test("alert shapes: the first polygon of a multipolygon, and nothing for anything else", async (t) => {
  const other = [[-85, 35], [-84, 35], [-84, 36], [-85, 35]];
  const shapes = [
    { type: "MultiPolygon", coordinates: [[RING], [other]] },
    { type: "MultiPolygon", coordinates: [] },
    { type: "Polygon", coordinates: [] },
    { type: "Point", coordinates: [-86.7, 36.1] }
  ];
  routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: { features: shapes.map((geometry) => ({ geometry, properties: ALERT })) }
  });
  assert.deepEqual((await new NwsClient(UA).getActiveAlerts(NASHVILLE)).map((a) => a.polygon), [RING, null, null, null]);
});

// ─── Small parsers ───

test("a junk station id asks for no climate report at all", async (t) => {
  const calls = routes(t, {});
  assert.equal(await new NwsClient(UA).getMonthToDatePrecipIn("not a station"), null);
  assert.equal(calls.length, 0);
});

test("a climate product list with no entries is a null, not a crash", async (t) => {
  routes(t, { [`${API}/products/types/CLI/locations/BNA`]: {} });
  assert.equal(await new NwsClient(UA).getMonthToDatePrecipIn("KBNA"), null);
});

test("station ids are trimmed, and only four-letter K ids lose the K", () => {
  assert.equal(cliLocationFor(" ksea "), "SEA");
  assert.equal(cliLocationFor("SEA"), "SEA");
  assert.equal(cliLocationFor("K12"), "K12");
});

test("facility names lose their facility words, and the separator left behind", () => {
  assert.equal(cityName("Dyess Air Force Base"), "Dyess");
  assert.equal(cityName("Pensacola Naval Air Station"), "Pensacola");
  assert.equal(cityName("Smyrna Air Park"), "Smyrna");
  assert.equal(cityName("Jackson - Municipal Airport"), "Jackson");
  assert.equal(cityName("Dallas/Fort Worth International Airport"), "Dallas/Fort Worth");
});

test("a watch alert carries its number; the watch tables are listed from anywhere, not by office", async (t) => {
  routes(t, {
    [`${API}/alerts/active?point=36.1665,-86.7844`]: {
      features: [{ geometry: null, properties: { ...ALERT, event: "Tornado Watch", parameters: { VTEC: ["/O.NEW.KOHX.TO.A.0724.261207T0309Z-261207T1000Z/"] } } }]
    },
    [`${API}/products/types/WWP`]: { "@graph": [{ id: "abc", issuanceTime: "2026-12-07T03:03:00+00:00" }] }
  });
  const client = new NwsClient(UA);
  assert.equal((await client.getActiveAlerts(NASHVILLE))[0].watchNumber, 724);
  assert.deepEqual(await client.listProducts("WWP"), [{ id: "abc", issued: new Date("2026-12-07T03:03:00Z") }]);
});
