import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_PAINTED_DBZ, SNOW_KEY_MIN_PIXELS, WEATHERSCAN_RAMP, WS4000_V2_RAMP, WS4000_V2_STEPS,
  radarKeyMode, rampColor, repaintPixels
} from "../src/core/radar/RadarRamp";
import { RepaintedTileCache } from "../src/core/radar/RepaintedTileCache";
import { classifyDbz, dbzToMmPerHour } from "../src/core/radar/IntensityLegend";
import { PRECIP_RAMP } from "../src/ui/scenes/PrecipLegend";

/**
 * The radar is repainted from RainViewer's colours into TWC's. What matters:
 * the map, the key and the spoken storm list must agree about where rain
 * starts and what "heavy" looks like.
 */

const wx = (dbz: number) => rampColor(WEATHERSCAN_RAMP.rain, false, dbz);

// RainViewer scheme-2 colours (Palette.ts) for a few reflectivities.
const RV: Record<number, [number, number, number, number]> = {
  0: [130, 123, 105, 73],
  5: [146, 136, 113, 100],
  6: [158, 147, 117, 110],
  18: [54, 186, 229, 255],
  40: [255, 170, 0, 255],
  65: [255, 255, 255, 255],
};

function tile(...px: Array<[number, number, number, number]>): number[] {
  return px.flat();
}

test("the Weatherscan ramp's ends are TWC's own legend colours", () => {
  // LocalDoppler.prod, twc_wxscan_dynamic-2.13: the Light-to-Heavy key.
  assert.deepEqual(wx(6), [80, 227, 80], "lightest green");
  assert.deepEqual(wx(65), [79, 19, 9], "darkest red");
  assert.deepEqual(wx(80), [79, 19, 9], "and it holds past the last stop");
  assert.deepEqual(rampColor(WEATHERSCAN_RAMP.snow!, false, 6), [150, 150, 150], "snow starts dark grey");
  assert.deepEqual(rampColor(WEATHERSCAN_RAMP.snow!, false, 40), [230, 230, 230], "and ends off-white");
});

test("nothing below where the storm list starts counting rain is painted", () => {
  assert.equal(dbzToMmPerHour(MIN_PAINTED_DBZ - 1), 0, "the floor sits on the rate formula's");
  assert.ok(dbzToMmPerHour(MIN_PAINTED_DBZ) > 0);
  assert.equal(wx(MIN_PAINTED_DBZ - 1), null);
  assert.equal(rampColor(WS4000_V2_RAMP.rain, true, MIN_PAINTED_DBZ - 1), null);
  assert.notEqual(wx(MIN_PAINTED_DBZ), null);
});

test("every spoken rain band starts on a stop of both ramps", () => {
  // Otherwise "heavy rain" in the list could be painted green on the map.
  const starts = new Map<string, number>();
  for (let d = 0; d <= 70; d++) {
    const { band } = classifyDbz(d, "rain");
    if (!starts.has(band)) starts.set(band, d);
  }
  for (const ramp of [WEATHERSCAN_RAMP, WS4000_V2_RAMP]) {
    const stopDbz = new Set(ramp.rain.map(([d]) => d));
    for (const [band, d] of starts) {
      if (band === "none") continue;
      assert.ok(stopDbz.has(d), `${ramp.id}: ${band} starts at ${d} dBZ, which is not a stop`);
    }
  }
  const heavy = starts.get("heavy")!;
  assert.equal(classifyDbz(heavy - 1, "rain").band, "moderate", "the dBZ below yellow is still moderate");
  const [r, g, b] = wx(heavy)!;
  assert.ok(r > g * 0.9 && r > 150, `heavy rain should be yellow or redder, got rgb(${r},${g},${b})`);
});

test("the v2 map is painted in exactly the header's eight steps", () => {
  assert.equal(PRECIP_RAMP, WS4000_V2_STEPS, "one table for the key and the map");
  const seen = new Set<string>();
  for (let d = 0; d <= 95; d++) {
    const c = rampColor(WS4000_V2_RAMP.rain, true, d);
    if (c) seen.add("#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""));
  }
  assert.deepEqual([...seen], [...WS4000_V2_STEPS]);
});

test("repainting turns RainViewer's colours into the ramp's, and drops the rest", () => {
  const off = tile(RV[40], RV[0], [1, 2, 3, 255], [0, 0, 0, 0], RV[18]);
  const out = new Uint8ClampedArray(off.length);
  const snow = repaintPixels(WEATHERSCAN_RAMP, off, null, out);
  assert.equal(snow, 0, "with no snow-on tile everything is rain");
  assert.deepEqual([...out.slice(0, 4)], [...wx(40)!, 255], "40 dBZ painted from the ramp");
  assert.deepEqual([...out.slice(4, 8)], [0, 0, 0, 0], "0 dBZ clutter left clear");
  assert.deepEqual([...out.slice(8, 12)], [0, 0, 0, 0], "a colour in no table left clear");
  assert.deepEqual([...out.slice(12, 16)], [0, 0, 0, 0], "transparent stays transparent");
  assert.deepEqual([...out.slice(16, 20)], [...wx(18)!, 255]);
});

test("a pixel that changes with snow on is painted from the snow ramp", () => {
  const off = tile(RV[18], RV[18], RV[5]);
  const on = tile([200, 200, 255, 255], RV[18], [200, 200, 255, 255]);
  const out = new Uint8ClampedArray(off.length);
  const snow = repaintPixels(WEATHERSCAN_RAMP, off, on, out);
  assert.equal(snow, 1, "an unpainted snow pixel is not counted");
  const snowColor = rampColor(WEATHERSCAN_RAMP.snow!, false, 18)!;
  assert.deepEqual([...out.slice(0, 4)], [...snowColor, 255]);
  assert.deepEqual([...out.slice(4, 8)], [...wx(18)!, 255], "unchanged pixel is rain");
  assert.deepEqual([...out.slice(8, 12)], [0, 0, 0, 0]);
});

test("the v2 paints snow from its intensity steps; its key has no snow swatch", () => {
  const off = tile(RV[65]);
  const on = tile([10, 10, 10, 255]);
  const out = new Uint8ClampedArray(4);
  assert.equal(repaintPixels(WS4000_V2_RAMP, off, on, out), 1);
  assert.deepEqual([...out], [0x86, 0x30, 0x0c, 255]);
});

test("the Rain and Snow key needs a patch of snow, not a speck", () => {
  assert.equal(radarKeyMode(0), "intensity");
  assert.equal(radarKeyMode(SNOW_KEY_MIN_PIXELS - 1), "intensity");
  assert.equal(radarKeyMode(SNOW_KEY_MIN_PIXELS), "rain-snow");
});

test("the tile cache paints once, shares a fetch in flight, and retries a failure", async () => {
  const loads: string[] = [];
  let fail = true;
  const pixels: Record<string, number[]> = { off: tile(RV[40]), on: tile(RV[40]) };
  const cache = new RepaintedTileCache(
    WEATHERSCAN_RAMP,
    2,
    async (url) => {
      loads.push(url);
      if (url === "bad-off" && fail) throw new Error("offline");
      return pixels[url.replace(/^.*-/, "")] ?? tile(RV[6]);
    },
    (p) => ({ painted: [...p] }) as unknown as CanvasImageSource
  );
  const [a, b] = await Promise.all([cache.get("x-off", "x-on"), cache.get("x-off", "x-on")]);
  assert.equal(a, b);
  assert.deepEqual(loads, ["x-off", "x-on"], "one pair of fetches for two callers");
  assert.deepEqual((a!.image as unknown as { painted: number[] }).painted, [...wx(40)!, 255]);
  await cache.get("x-off", "x-on");
  assert.equal(loads.length, 2, "painted tiles are kept");

  assert.equal(await cache.get("bad-off", "bad-on"), null);
  fail = false;
  assert.notEqual(await cache.get("bad-off", "bad-on"), null, "a failed tile is fetched again");

  await cache.get("y-off", "y-on"); // three tiles in a cache of two
  loads.length = 0;
  await cache.get("x-off", "x-on");
  assert.deepEqual(loads, ["x-off", "x-on"], "the oldest was evicted");
});
