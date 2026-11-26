import { test } from "node:test";
import assert from "node:assert/strict";
import { WeatherService } from "../src/core/weather/WeatherService";
import type { NwsClient } from "../src/core/weather/NwsClient";
import type { Place } from "../src/core/types";

const PLACE: Place = {
  id: "test-place",
  name: "Testville, TN",
  coord: { lat: 36.16, lon: -82.83 },
  isHome: true
};

const GRID = { office: "MRX", gridX: 1, gridY: 2, forecastZone: "TNZ001", county: "TNC059", observationStations: ["KGCY"] };

/** Build a WeatherService over a scriptable fake NwsClient. */
function makeService(overrides: Partial<Record<keyof NwsClient, unknown>>) {
  const fake = {
    resolveGridpoint: async () => GRID,
    getForecast: async () => [],
    getHourlyForecast: async () => [],
    getLatestObservation: async () => null,
    getActiveAlerts: async () => [],
    reverseGeocode: async () => ({ city: "Testville", state: "TN", county: "Unicoi" }),
    ...overrides
  };
  return { service: new WeatherService(fake as unknown as NwsClient), fake };
}

test("grid-resolution failure is NOT cached: next call retries and succeeds", async () => {
  let calls = 0;
  const { service } = makeService({
    resolveGridpoint: async () => {
      calls++;
      if (calls === 1) throw new Error("offline at launch");
      return GRID;
    }
  });
  await assert.rejects(() => service.getForecast(PLACE), /offline at launch/);
  // Pre-fix behavior: this second call rejected with the SAME cached error
  // forever. Post-fix it must retry and succeed.
  const forecast = await service.getForecast(PLACE);
  assert.deepEqual(forecast, []);
  assert.equal(calls, 2, "resolveGridpoint must have been retried");
});

test("stale-while-error: an expired cache entry is served when the refresh fails", async () => {
  let calls = 0;
  const { service } = makeService({
    getForecast: async () => {
      calls++;
      if (calls === 1) return [{ name: "Tonight" }];
      throw new Error("NWS 500");
    }
  });

  const realNow = Date.now;
  try {
    const first = await service.getForecast(PLACE);
    assert.equal((first[0] as { name: string }).name, "Tonight");

    // Jump past the 30-minute forecast TTL so the next call must refetch.
    Date.now = () => realNow() + 45 * 60_000;
    const second = await service.getForecast(PLACE);
    assert.equal((second[0] as { name: string }).name, "Tonight", "stale data served instead of throwing");
    assert.equal(calls, 2, "a refresh was attempted");
  } finally {
    Date.now = realNow;
  }
});

test("stale-while-error keeps the ORIGINAL fetch timestamp (age stays honest)", async () => {
  let calls = 0;
  const { service } = makeService({
    getForecast: async () => {
      calls++;
      if (calls === 1) return [{ name: "Tonight" }];
      throw new Error("NWS 500");
    }
  });
  const realNow = Date.now;
  try {
    await service.getForecast(PLACE);
    const firstAt = service.lastFetchedAt("forecast", PLACE.id);
    Date.now = () => realNow() + 45 * 60_000;
    await service.getForecast(PLACE); // fails, serves stale
    const afterAt = service.lastFetchedAt("forecast", PLACE.id);
    assert.equal(afterAt?.getTime(), firstAt?.getTime());
  } finally {
    Date.now = realNow;
  }
});

test("a genuinely empty cache still propagates the error", async () => {
  const { service } = makeService({
    getForecast: async () => { throw new Error("NWS down"); }
  });
  await assert.rejects(() => service.getForecast(PLACE), /NWS down/);
});

test("within TTL the cache is served without refetching", async () => {
  let calls = 0;
  const { service } = makeService({
    getForecast: async () => {
      calls++;
      return [];
    }
  });
  await service.getForecast(PLACE);
  await service.getForecast(PLACE);
  assert.equal(calls, 1);
});

test("concurrent misses collapse onto a single upstream request", async () => {
  // The 60-second refresh timer and a scene entering can ask for the same
  // product in the same tick. Without in-flight dedupe, dropping the poll
  // interval from five minutes to one would have multiplied the traffic
  // rather than just making the data fresher.
  let calls = 0;
  const { service } = makeService({
    getLatestObservation: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return null;
    }
  });
  await Promise.all([
    service.getObservation(PLACE),
    service.getObservation(PLACE),
    service.getObservation(PLACE)
  ]);
  assert.equal(calls, 1, "three simultaneous callers, one request");
});

test("a rejected in-flight request is not handed to later callers", async () => {
  // The in-flight slot has to be released however the request settled. A
  // rejected promise left registered would be replayed to every future
  // caller for the life of the process.
  let calls = 0;
  const { service } = makeService({
    getForecast: async () => {
      calls++;
      if (calls === 1) throw new Error("transient");
      return [];
    }
  });
  await assert.rejects(() => service.getForecast(PLACE), /transient/);
  assert.deepEqual(await service.getForecast(PLACE), []);
  assert.equal(calls, 2, "the retry actually went upstream");
});

test("observations refetch once their short TTL expires", async () => {
  // The observation TTL and the background refresh interval used to be the
  // same five minutes, so a refresh landing a hair early was served from
  // memory and the temperature on screen could be ten minutes stale. The
  // TTL is now well under the poll interval, so every poll is a real fetch.
  const realNow = Date.now;
  try {
    let calls = 0;
    const { service } = makeService({
      getLatestObservation: async () => {
        calls++;
        return null;
      }
    });
    await service.getObservation(PLACE);
    assert.equal(calls, 1);
    Date.now = () => realNow() + 20_000;
    await service.getObservation(PLACE);
    assert.equal(calls, 1, "still inside the TTL");
    // The guarantee this test exists to protect: the observation TTL must
    // stay under App's 60-second refresh interval, or the poll gets answered
    // from memory and the displayed temperature quietly goes stale.
    Date.now = () => realNow() + 60_000;
    await service.getObservation(PLACE);
    assert.equal(calls, 2, "a 60-second poll must land outside the observation TTL");
  } finally {
    Date.now = realNow;
  }
});

// ─── Cache lifetimes, grids and the pressure log ───
//
// Mutation testing scored WeatherService at 57%. Every TTL could be changed
// to anything, three of the six getters could return nothing, and
// lastFetchedAt could read the wrong cache, without a test failing.

/** A service whose every NWS call is counted, on a mock clock starting at 0. */
function counted(t: import("node:test").TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const calls: string[] = [];
  const log = (name: string, value: unknown) => async (...args: unknown[]) => {
    calls.push(`${name} ${JSON.stringify(args[0])}`);
    return value;
  };
  const { service } = makeService({
    resolveGridpoint: log("grid", GRID),
    getForecast: log("forecast", []),
    getHourlyForecast: log("hourly", ["hour"]),
    getLatestObservation: log("obs", null),
    getActiveAlerts: log("alerts", ["alert"]),
    reverseGeocode: log("geo", { city: "Testville" }),
    getNearbyObservations: log("nearby", ["city"]),
    getMonthToDatePrecipIn: log("climate", 1.2)
  });
  const count = (name: string) => calls.filter((c) => c.startsWith(`${name} `)).length;
  return { service, calls, count };
}

test("each kind of data is cached for exactly its own lifetime", async (t) => {
  const { service, count } = counted(t);
  const MIN = 60_000;
  const kinds: Array<[string, number, () => Promise<unknown>]> = [
    ["obs", 45_000, () => service.getObservation(PLACE)],
    ["alerts", 45_000, () => service.getActiveAlerts(PLACE)],
    ["hourly", 5 * MIN, () => service.getHourly(PLACE)],
    ["forecast", 10 * MIN, () => service.getForecast(PLACE)],
    ["nearby", 10 * MIN, () => service.getNearbyObservations(PLACE)],
    ["geo", 60 * MIN, () => service.reverseGeocode(PLACE.coord)],
    ["climate", 180 * MIN, () => service.getMonthToDatePrecipIn("KGCY")]
  ];
  for (const [name, ttl, get] of kinds) {
    const start = Date.now();
    await get();
    t.mock.timers.tick(ttl - 1);
    await get();
    assert.equal(count(name), 1, `${name} refetched before ${ttl} ms`);
    t.mock.timers.tick(1);
    await get();
    assert.equal(count(name), 2, `${name} still cached at ${ttl} ms`);
    t.mock.timers.tick(start + 1_000_000_000 - Date.now()); // well clear of every TTL
  }
});

test("the getters pass the right thing to the client and return its answer", async (t) => {
  const { service, calls } = counted(t);
  assert.deepEqual(await service.getHourly(PLACE), ["hour"]);
  assert.deepEqual(await service.getActiveAlerts(PLACE), ["alert"]);
  assert.deepEqual(await service.reverseGeocode(PLACE.coord), { city: "Testville" });
  assert.deepEqual(await service.getNearbyObservations(PLACE), ["city"]);
  assert.equal(await service.getMonthToDatePrecipIn("KGCY"), 1.2);
  assert.deepEqual(calls.filter((c) => !c.startsWith("grid")), [
    `hourly ${JSON.stringify(GRID)}`,
    `alerts ${JSON.stringify(PLACE.coord)}`,
    `geo ${JSON.stringify(PLACE.coord)}`,
    `nearby ${JSON.stringify(GRID)}`,
    `climate "KGCY"`
  ]);
});

test("nearby points share one reverse-geocode lookup", async (t) => {
  const { service, count } = counted(t);
  await service.reverseGeocode({ lat: 36.161, lon: -82.831 });
  await service.reverseGeocode({ lat: 36.164, lon: -82.834 });
  assert.equal(count("geo"), 1, "0.003° apart is the same place");
  await service.reverseGeocode({ lat: 36.2, lon: -82.83 });
  assert.equal(count("geo"), 2);
});

test("a place that already has its grid is not resolved again", async (t) => {
  const { service, count } = counted(t);
  await service.getForecast({ ...PLACE, nwsGrid: GRID as unknown as Place["nwsGrid"] });
  assert.equal(count("grid"), 0);
});

test("one grid lookup serves every request for the place", async (t) => {
  const { service, count } = counted(t);
  await Promise.all([service.getForecast(PLACE), service.getHourly(PLACE), service.getObservation(PLACE)]);
  await service.getNearbyObservations(PLACE);
  assert.equal(count("grid"), 1);
});

test("the place's own zone wins over the grid's, which fills a gap", async () => {
  const resolved = async (placeZone: string | undefined, gridZone: string | null | undefined) => {
    const { service } = makeService({ resolveGridpoint: async () => ({ ...GRID, timeZone: gridZone }) });
    return (await service.ensureGrid({ ...PLACE, timeZone: placeZone })).timeZone;
  };
  assert.equal(await resolved("America/New_York", "America/Chicago"), "America/New_York");
  assert.equal(await resolved(undefined, "America/Chicago"), "America/Chicago");
  assert.equal(await resolved(undefined, null), undefined);
});

test("lastFetchedAt reads the cache for the kind asked about", async (t) => {
  const { service } = counted(t);
  const at = (kind: Parameters<WeatherService["lastFetchedAt"]>[0]) => service.lastFetchedAt(kind, PLACE.id)?.getTime() ?? null;
  t.mock.timers.tick(1000);
  await service.getForecast(PLACE);
  t.mock.timers.tick(1000);
  await service.getHourly(PLACE);
  t.mock.timers.tick(1000);
  await service.getObservation(PLACE);
  assert.deepEqual([at("forecast"), at("hourly"), at("observation"), at("alerts")], [1000, 2000, 3000, null]);
  t.mock.timers.tick(1000);
  await service.getActiveAlerts(PLACE);
  assert.equal(at("alerts"), 4000);
});
