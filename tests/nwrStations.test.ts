import { test } from "node:test";
import assert from "node:assert/strict";
import { nearestStation, nwrStations, parseNwrStatus, refreshNwrStations, stationFor, stationPlace, stationSign, stationsByDistance } from "../src/audio/nwrStations";

const MINNEAPOLIS = { lat: 44.98, lon: -93.27 };

test("every bundled station has a place", () => {
  assert.ok(nwrStations().length > 100);
  assert.deepEqual(nwrStations().filter((s) => !s.coord || !s.city || !/^[A-Z]{2}$/.test(s.state)), []);
});

test("the nearest station is by distance, so a shared town name can't pick another state's", () => {
  assert.equal(nearestStation(MINNEAPOLIS)?.callSign, "KEC65");
  const columbus = nearestStation({ lat: 39.96, lon: -83.0 })!;
  assert.notEqual(columbus.state, "GA");
  const list = stationsByDistance(MINNEAPOLIS);
  assert.equal(list[0].callSign, "KEC65");
  assert.equal(list.length, nwrStations().length);
});

test("a station's name says its suffix only when two share a transmitter", () => {
  assert.equal(stationSign(stationFor("KIG78_2")), "KIG78, stream 2");
  assert.equal(stationSign(stationFor("KEC55_2")), "KEC55");
  assert.equal(stationPlace(stationFor("KEC65")), "Minneapolis and St. Paul, Minnesota");
  assert.equal(stationPlace(stationFor("EW6308")), "");
});

test("the status page is read with its broken titles, one stream or many", () => {
  const src = (cs: string) => `{"listenurl":"http://radio.weatherusa.net:80/NWR/${cs}.mp3","title": - ,"x":1}`;
  assert.deepEqual(parseNwrStatus(`{"icestats":{"source":[${src("KEC65")},${src("KEC55_2")},{"listenurl":"http://x/other.mp3"}]}}`), ["KEC65", "KEC55_2"]);
  assert.deepEqual(parseNwrStatus(`{"icestats":{"source":${src("KEC65")}}}`), ["KEC65"]);
  assert.deepEqual(parseNwrStatus(`{"icestats":{}}`), []);
  assert.throws(() => parseNwrStatus("<html>"));
});

test("a failed read keeps the list and gives the reason; a good one replaces it", async () => {
  const g = globalThis as unknown as { window?: unknown };
  const before = g.window;
  const answer = (r: unknown) => { g.window = { awc: { fetchNwrStatus: async () => r } }; };
  try {
    const bundled = nwrStations();
    answer({ ok: false, error: "offline" });
    assert.equal(await refreshNwrStations(), "offline");
    answer({ ok: true, text: `{"icestats":{}}` });
    assert.equal(await refreshNwrStations(), "no stations listed");
    assert.equal(nwrStations(), bundled);
    answer({ ok: true, text: `{"icestats":{"source":{"listenurl":"http://x/NWR/EW6308.mp3"}}}` });
    assert.equal(await refreshNwrStations(), null);
    assert.deepEqual(nwrStations(), [{ callSign: "EW6308", city: "", state: "", coord: null }]);
    assert.equal(nearestStation(MINNEAPOLIS), null);
  } finally {
    g.window = before;
  }
});
