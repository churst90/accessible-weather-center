/**
 * One radar's picture on the map: its colours, the pixels painted from the
 * Paducah radar's scan as the Mayfield tornado crossed (03:29:39 UTC on 11
 * December 2021), and the key, stamp and description that go with it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fieldKey, fieldKeyWords, KT_STEPS, luminance, palette } from "../src/radar/level3/fieldColors";
import { paintField, type PaintView } from "../src/radar/level3/paint";
import { layerReachMi, mapLayerDescription, mapLayerStamp, type MapLayer } from "../src/radar/level3/mapLayer";
import { boxWords } from "../src/radar/level3/layerWords";
import { readRadial, sampleField, type BoxValue } from "../src/radar/level3/radial";
import { RadarPictures } from "../src/radar/level3/pictures";
import { GridLayerReader, type ReadContext } from "../src/ui/mapnav/gridLayer";
import { boxAround, tilesCoveringBox, tileXToLon, tileYToLat } from "../src/core/radar/TileMath";
import type { RadarSite } from "../src/core/radar/beam";
import type { Level3FetchResult } from "../src/radar/level3/fetch";

const PAH: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
const SCAN = Date.parse("2021-12-11T03:29:39Z");
const bytes = (p: string) => new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${p}_2021_12_11_03_29_39`));
const field = (p: string) => readRadial(bytes(p))!;
const value = (v: number): BoxValue => ({ kind: "value", value: v });

/** The map's view around Paducah, at half the canvas's size. */
function view(): PaintView {
  const tiles = tilesCoveringBox(boxAround(PAH.coord, 150), 7);
  const xs = tiles.map((t) => t.x);
  const ys = tiles.map((t) => t.y);
  const minTx = Math.min(...xs);
  const minTy = Math.min(...ys);
  return { zoom: 7, minTx, minTy, cols: Math.max(...xs) - minTx + 1, rows: Math.max(...ys) - minTy + 1, width: 400, height: 300 };
}

/** Where `paintField` samples pixel x, y. */
const at = (v: PaintView, x: number, y: number) => ({
  lat: tileYToLat(v.minTy + ((y + 0.5) / v.height) * v.rows, v.zoom),
  lon: tileXToLon(v.minTx + ((x + 0.5) / v.width) * v.cols, v.zoom)
});

const rgbaAt = (px: Uint8ClampedArray, v: PaintView, x: number, y: number) => [...px.subarray((y * v.width + x) * 4, (y * v.width + x) * 4 + 4)];

test("toward the radar is the lighter side at every speed, in both colour sets", () => {
  for (const colors of ["red-green", "blue-orange"] as const) {
    const p = palette("velocity", colors, false);
    for (let i = 0; i < KT_STEPS.length; i++) {
      const toward = luminance(p.swatches[i].rgb);
      const away = luminance(p.swatches[7 + i].rgb);
      assert.ok((toward + 0.05) / (away + 0.05) >= 1.5, `${colors} at ${KT_STEPS[i]} knots`);
      if (i > 0) assert.ok(toward > luminance(p.swatches[i - 1].rgb), "lighter the faster");
    }
  }
});

test("each box's colour step agrees with the words said for it", () => {
  const p = palette("velocity", "red-green", false);
  for (const v of [-2.4, 2.49, 2.5, -3, 9.6, -49.7, 50, 64, -120]) {
    const i = p.index(value(v));
    const words = boxWords("velocity", value(v), "plain");
    assert.equal(i === 14, words.startsWith("Nearly still"), `${v} knots: ${words}`);
    if (i !== 14) assert.equal(i < 7, words.includes("toward"), `${v} knots: ${words}`);
  }
  assert.equal(p.index({ kind: "folded" }), 15);
  assert.equal(p.swatches[15].hatch, true, "folded is striped, not only purple");
  assert.equal(p.index({ kind: "none" }), -1);

  const dbz = palette("reflectivity", "red-green", false);
  assert.equal(dbz.index(value(4.4)), -1, "nothing under 5");
  assert.equal(dbz.index(value(5)), 0);
  assert.equal(dbz.index(value(49.6)), 9, "50, as said");
  assert.equal(dbz.index(value(90)), 14);

  const cc = palette("cc", "red-green", false);
  for (const v of [0.9496, 0.949, 0.85, 0.8449, 0.3]) {
    const words = boxWords("cc", value(v), "plain");
    const band = words.includes("uniform") ? 0 : words.includes("very mixed") ? 2 : 1;
    assert.equal(cc.index(value(v)), band, words);
  }
});

test("high contrast draws opaque and outlines the steps the key names", () => {
  assert.equal(palette("reflectivity", "red-green", false).edges, false);
  const hc = palette("reflectivity", "red-green", true);
  assert.equal(hc.alpha, 255);
  assert.equal(hc.edges, true);
  // 15 and 20 dBZ in different groups, 20 and 25 in the same.
  assert.notEqual(hc.groups[2], hc.groups[3]);
  assert.equal(hc.groups[3], hc.groups[4]);
  assert.ok(palette("velocity", "red-green", false).alpha < 255);
  assert.equal(palette("velocity", "red-green", false).edges, true, "toward meets away as a line in any contrast");
  assert.deepEqual(palette("velocity", "red-green", true).groups, palette("velocity", "red-green", false).groups, "no line through each speed");
});

test("each pixel is the colour of the box under its centre, and nothing past the radar's reach", () => {
  const f = field("N0Q");
  const v = view();
  const p = palette("reflectivity", "red-green", false);
  const px = paintField(f, v, p);
  let drawn = 0;
  for (let y = 3; y < v.height; y += 17) {
    for (let x = 5; x < v.width; x += 13) {
      const s = sampleField(f, at(v, x, y));
      const i = s ? p.index(s.box) : -1;
      const got = rgbaAt(px, v, x, y);
      if (i < 0) assert.equal(got[3], 0, `nothing at ${x},${y}`);
      else {
        drawn++;
        assert.deepEqual(got, [...p.swatches[i].rgb, p.alpha], `${x},${y}`);
      }
    }
  }
  assert.ok(drawn > 20, "the storms are drawn");
});

test("velocity draws a dark line where toward meets away, and stripes what's folded", () => {
  const f = field("N0U");
  const v = view();
  const p = palette("velocity", "blue-orange", false);
  const px = paintField(f, v, p);
  const idx = (x: number, y: number) => {
    const s = sampleField(f, at(v, x, y));
    return s ? p.index(s.box) : -1;
  };
  let lines = 0;
  let stripes = 0;
  for (let y = 0; y < v.height - 1; y += 2) {
    for (let x = 0; x < v.width - 1; x++) {
      const k = idx(x, y);
      if (k < 0) continue;
      const got = rgbaAt(px, v, x, y);
      const r = idx(x + 1, y);
      if (k < 7 && r >= 7 && r < 14) {
        lines++;
        assert.deepEqual(got.slice(0, 3), [0, 0, 0], `the line at ${x},${y}`);
      }
      if (k === 15 && (x + y) % 4 === 0) {
        stripes++;
        assert.deepEqual(got.slice(0, 3), [0, 0, 0], `a stripe at ${x},${y}`);
      }
    }
  }
  assert.ok(lines > 0, "the couplet's line is found");
  assert.ok(stripes > 0, "range folding is striped");
});

test("the key names the steps in words, with no debris in correlation's", () => {
  const dbz = fieldKey("reflectivity", "red-green");
  assert.deepEqual(dbz.rows[0].swatches.flatMap((s) => (s.tick ? [s.tick] : [])), ["5 light", "20", "35", "50 heavy", "65+ extreme"]);
  assert.equal(dbz.note, "Nothing under 5.");

  const vel = fieldKey("velocity", "red-green");
  assert.deepEqual(vel.rows.map((r) => r.label), ["Toward the radar", "Away from the radar", "Nearly still, under 3 knots", "Range folded"]);
  assert.deepEqual(vel.rows[0].swatches.map((s) => s.tick), ["10", "30", "50"]);
  assert.equal(vel.note, null);
  assert.equal(fieldKey("srv", "red-green").note, "Storm motion removed.");

  const cc = fieldKey("cc", "red-green");
  assert.deepEqual(cc.rows.map((r) => r.label), ["Uniform, 0.95 and over", "Mixed, 0.85 to 0.95", "Very mixed, under 0.85"]);
  assert.doesNotMatch(JSON.stringify(cc) + fieldKeyWords("cc", "red-green"), /debris|tornado/i);

  assert.match(fieldKeyWords("velocity", "red-green"), /green toward the radar, red away/);
  assert.match(fieldKeyWords("velocity", "blue-orange"), /blue toward the radar, orange away/);
  assert.match(fieldKeyWords("srv", "blue-orange"), /^Storm-relative velocity .*motion is removed\.$/);
});

test("the stamp and description name the layer, radar and scan in the place's zone, and its age once old", () => {
  const layer: MapLayer = { kind: "velocity", field: field("N0U"), siteName: "Paducah" };
  const fresh = mapLayerStamp(layer, new Date(SCAN + 3 * 60_000), "America/Chicago");
  assert.deepEqual(fresh, { text: "Velocity, Paducah radar, 9:29 PM", old: null });
  assert.equal(mapLayerStamp(layer, new Date(SCAN + 20 * 60_000), "America/Chicago").old, "20 minutes old");
  assert.match(mapLayerStamp(layer, new Date(SCAN + 3 * 86_400_000), "America/Chicago").text, /^Velocity, Paducah radar, Fri,? 9:29 PM$/);
  assert.match(mapLayerStamp(layer, new Date(SCAN + 30 * 86_400_000), "America/Chicago").text, /^Velocity, Paducah radar, Dec 10,? 9:29 PM$/);

  const words = mapLayerDescription(layer, "red-green", new Date(SCAN + 3 * 60_000), "America/Chicago");
  assert.match(words, /^Showing velocity from the Paducah radar, the 9:29 PM scan\. Velocity in knots: green toward/);
  assert.equal(mapLayerDescription(layer, "red-green", new Date(SCAN + 14 * 60_000), "America/Chicago"), words, "unmoved as minutes pass");
  assert.match(
    mapLayerDescription(layer, "red-green", new Date(SCAN + 40 * 60_000), "America/Chicago"),
    /^Showing velocity from the Paducah radar, the 9:29 PM scan, an old one\. /
  );
  assert.match(words, new RegExp(`reaches about ${layerReachMi(layer.field)} miles from the radar; nothing is drawn past that\\. A single scan, not a loop\\.$`));
  assert.ok(layerReachMi(layer.field) > 100 && layerReachMi(layer.field) < 200, "velocity reaches about 186 miles");
});

test("the reader hands the map its picture once held, the same one while it's unchanged, and none for the mosaic", async () => {
  let now = SCAN + 60_000;
  const fetch = async (_site: string, product: string): Promise<Level3FetchResult> =>
    ({ ok: true, changed: true, bytes: bytes(product), lastModified: null });
  const r = new GridLayerReader(new RadarPictures({ fetch, now: () => now }));
  const ctx = (): ReadContext => ({ sites: [PAH], wording: "plain", now: new Date(now), timeZone: "America/Chicago" });
  const near = { lat: 36.9, lon: -88.6 };
  assert.equal(r.picture(), null);
  const step = r.step(1, near, ctx());
  assert.equal(r.picture(), null, "not until the scan is in");
  await step.later;
  const first = r.picture() as MapLayer;
  assert.equal(first.kind, "reflectivity");
  assert.equal(first.siteName, "Paducah");
  assert.equal(r.picture(), first, "the same object, so the map doesn't repaint");
  now += 2 * 60_000;
  await r.refresh();
  assert.notEqual(r.picture(), first, "a new scan is a new picture");
  for (let i = 0; i < 4; i++) r.step(1, near, ctx());
  assert.equal(r.layer, "rain");
  assert.equal(r.picture(), null);
  assert.equal(r.refresh(), null);
});

