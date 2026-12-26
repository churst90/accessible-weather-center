import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { TUNE_AFTER_MS, WeatherRadio } from "../src/audio/WeatherRadio";
import type { NwrStatus, NwrStatusInfo } from "../src/audio/NwrPlayer";
import { nwrStations, stationsByDistance } from "../src/audio/nwrStations";

const MINNEAPOLIS = { lat: 44.98, lon: -93.27 };
const DENVER = { lat: 39.74, lon: -104.99 };

function rig(t: TestContext, settings: { nwrEnabled: boolean; nwrCallSign: string | null } = { nwrEnabled: true, nwrCallSign: null }) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let state = settings;
  let home = MINNEAPOLIS;
  const onSettings = new Set<(s: typeof state) => void>();
  const onPlaces = new Set<() => void>();
  const said: string[] = [];
  const connects: string[] = [];
  let status: NwrStatus = "idle";
  let callSign: string | null = null;
  let onStatus: (s: NwrStatus, i: NwrStatusInfo) => void = () => {};
  const to = (s: NwrStatus) => { if (s !== status) { status = s; onStatus(s, { callSign, attempt: 0 }); } };
  const player = {
    connect(cs: string) { player.disconnect(); callSign = cs; connects.push(cs); to("connecting"); },
    disconnect() { callSign = null; to("idle"); },
    getCallSign: () => callSign,
    getStatus: () => status,
    subscribeStatus(fn: typeof onStatus) { onStatus = fn; fn(status, { callSign, attempt: 0 }); return () => {}; }
  };
  const update = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; for (const fn of onSettings) fn(state); };
  let reads = 0;
  const radio = new WeatherRadio({
    player,
    settings: { get: () => state, update, subscribe(fn) { onSettings.add(fn); fn(state); return () => onSettings.delete(fn); } },
    places: { home: () => ({ coord: home }), subscribe(fn) { onPlaces.add(fn); return () => onPlaces.delete(fn); } },
    announce: (text) => said.push(text),
    refresh: async () => { reads++; return "offline"; }
  });
  return {
    radio, connects, to, update, settings: () => state, callSign: () => callSign, reads: () => reads,
    said: () => said.splice(0),
    move(to: typeof home) { home = to; for (const fn of onPlaces) fn(); },
    wait: (ms: number) => t.mock.timers.tick(ms)
  };
}

const near = stationsByDistance(MINNEAPOLIS).map((s) => s.callSign);

test("on with no station chosen, it plays the nearest to home and follows home", (t) => {
  const r = rig(t);
  r.radio.start();
  assert.deepEqual(r.connects, ["KEC65"]);
  assert.equal(r.reads(), 1, "the live list is read");
  assert.equal(r.radio.label(), "Weather Radio: connecting to KEC65 Minneapolis and St. Paul, MN");
  r.to("streaming");
  assert.deepEqual(r.said(), ["Weather Radio streaming from KEC65."]);
  assert.equal(r.radio.label(), "Weather Radio: KEC65 Minneapolis and St. Paul, MN");
  r.move(DENVER);
  assert.equal(r.callSign(), stationsByDistance(DENVER)[0].callSign);
});

test("9 says each station at once and connects only to the one stopped at", (t) => {
  const r = rig(t);
  r.radio.start();
  r.to("streaming");
  r.said();
  r.radio.step(1);
  r.wait(TUNE_AFTER_MS - 1);
  r.radio.step(1);
  assert.equal(r.settings().nwrCallSign, null, "not stored while still choosing");
  const said = r.said();
  assert.match(said[0], new RegExp(`^${near[1].split("_")[0]}, .* miles from home\\. 2 of ${near.length}\\.$`));
  assert.match(said[1], new RegExp(`\\. 3 of ${near.length}\\.$`));
  r.wait(TUNE_AFTER_MS);
  assert.deepEqual(r.connects, ["KEC65", near[2]]);
  assert.equal(r.settings().nwrCallSign, near[2]);
  r.to("streaming");
  assert.deepEqual(r.said(), [], "its name was just said");
  r.radio.say();
  assert.match(r.said()[0], /^Playing .* miles from home\.$/);
});

test("coming back to the nearest station goes back to following home", (t) => {
  const r = rig(t, { nwrEnabled: true, nwrCallSign: near[1] });
  r.radio.start();
  r.radio.step(-1);
  r.wait(TUNE_AFTER_MS);
  assert.equal(r.settings().nwrCallSign, null);
  assert.equal(r.callSign(), "KEC65");
  r.said();
  r.radio.step(-1);
  assert.match(r.said()[0], /^Nearest station\. KEC65, Minneapolis and St. Paul, Minnesota, \d+ miles from home\. 1 of /);
});

test("it stops at the farthest station", (t) => {
  const r = rig(t, { nwrEnabled: true, nwrCallSign: near.at(-1)! });
  r.radio.start();
  r.radio.step(1);
  assert.match(r.said()[0], new RegExp(`^Farthest station\\. .* ${near.length} of ${near.length}\\.$`));
  r.wait(TUNE_AFTER_MS);
  assert.equal(r.connects.length, 1);
});

test("from a station that isn't listed, 9 goes on by distance", (t) => {
  const unlisted = "WXK41"; // a transmitter the relay doesn't carry
  assert.ok(!nwrStations().some((s) => s.callSign === unlisted));
  const r = rig(t, { nwrEnabled: true, nwrCallSign: unlisted });
  r.radio.start();
  r.radio.step(1);
  const up = Number(/(\d+) of/.exec(r.said()[0])![1]);
  r.radio.toggle();
  r.radio.toggle();
  r.said();
  r.radio.step(-1);
  const down = r.said()[0];
  assert.ok(up === 1 ? down.startsWith("Nearest station.") : Number(/(\d+) of/.exec(down)![1]) === up - 1, `${up}: ${down}`);
});

test("off, the keys say so; 0 turns it on with the station's name", (t) => {
  const r = rig(t, { nwrEnabled: false, nwrCallSign: null });
  r.radio.start();
  assert.equal(r.radio.label(), null);
  r.radio.step(1);
  r.radio.say();
  assert.deepEqual(r.said(), Array(2).fill("Weather Radio is off. Press 0 to turn it on."));
  assert.equal(r.reads(), 0);
  r.radio.toggle();
  assert.match(r.said()[0], /^Weather Radio on\. Connecting to KEC65, Minneapolis and St. Paul, Minnesota, \d+ miles from home\.$/);
  assert.equal(r.reads(), 1);
  r.radio.toggle();
  assert.deepEqual(r.said(), ["Weather Radio off."]);
  assert.equal(r.callSign(), null);
});

test("0, a station picked in Settings, and the tray each cancel a station not reached yet", (t) => {
  for (const cancel of ["off", "settings", "tray"]) {
    const r = rig(t);
    r.radio.start();
    r.radio.step(1);
    if (cancel === "off") r.radio.toggle();
    else if (cancel === "settings") r.update({ nwrCallSign: near[5] });
    else r.radio.stop();
    r.wait(TUNE_AFTER_MS * 2);
    assert.ok(!r.connects.includes(near[1]), cancel);
    assert.equal(r.settings().nwrCallSign, cancel === "settings" ? near[5] : null, cancel);
    t.mock.timers.reset();
  }
});

test("a failed station is said and shown, and any settings change tries it again", (t) => {
  const r = rig(t);
  r.radio.start();
  r.to("failed");
  assert.deepEqual(r.said(), ["Weather Radio station KEC65 is unavailable. Press 9 for the next station."]);
  assert.equal(r.radio.label(), "Weather Radio: KEC65 unavailable");
  r.radio.say();
  assert.deepEqual(r.said(), ["KEC65 is unavailable."]);
  r.update({});
  assert.deepEqual(r.connects, ["KEC65", "KEC65"]);
});

test("back from the tray, streaming again isn't said twice", (t) => {
  const r = rig(t);
  r.radio.start();
  r.to("streaming");
  r.said();
  r.radio.stop();
  assert.equal(r.callSign(), null);
  assert.equal(r.radio.label(), null);
  r.radio.start();
  r.to("streaming");
  assert.deepEqual(r.said(), []);
});
