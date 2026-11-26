/**
 * The sampler turns radar tiles into points on the map. A pixel must land at
 * its own latitude and longitude, only the sampled grid is read, nothing
 * outside the radius is kept, and one bad tile must not sink the whole frame.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleFrame, type SampleOptions } from "../src/core/radar/RainViewerSampler";
import { boxAround, haversineMiles, latToTileY, lonToTileX, tilePixelToLatLon } from "../src/core/radar/TileMath";
import {
  fakeClient, HEAVY_RAIN, installFakeTiles, manifest, onePixelTile, solidTile, SNOW_ON_VARIANT,
  type Paint
} from "./fakeTiles";

const HOME = { lat: 38.63, lon: -90.2 }; // St. Louis
const Z = 7;
const OPTS: SampleOptions = { zoom: Z, stepPx: 4, center: HOME, radiusMi: 20 };

async function sample(paint: Paint, opts: SampleOptions = OPTS) {
  const fake = installFakeTiles(paint);
  try {
    const m = manifest(1_700_000_000);
    const frame = await sampleFrame(fakeClient(async () => m), m, m.radar.past[0], opts);
    return { frame, loads: fake.loads };
  } finally {
    fake.restore();
  }
}

/** The tile holding home, and home's pixel in it rounded down to the sample grid. */
function homePixel(step: number) {
  const fx = lonToTileX(HOME.lon, Z), fy = latToTileY(HOME.lat, Z);
  const x = Math.floor(fx), y = Math.floor(fy);
  const snap = (f: number) => Math.floor((f * 256) / step) * step;
  return { x, y, px: snap(fx - x), py: snap(fy - y) };
}

test("a radar pixel becomes one cell at that pixel's position", async () => {
  const h = homePixel(4);
  const { frame } = await sample(({ x, y }) =>
    x === h.x && y === h.y ? onePixelTile(h.px, h.py, HEAVY_RAIN) : solidTile([0, 0, 0, 0])
  );
  assert.equal(frame.cells.length, 1);
  const [cell] = frame.cells;
  assert.deepEqual({ lat: cell.lat, lon: cell.lon }, tilePixelToLatLon(h.x, h.y, h.px, h.py, Z));
  assert.equal(cell.dbz, 42);
  assert.equal(cell.precipType, "rain");
});

test("pixels between sample points are not read", async () => {
  const h = homePixel(4);
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const { frame } = await sample(({ x, y }) =>
      x === h.x && y === h.y ? onePixelTile(h.px + dx, h.py + dy, HEAVY_RAIN) : null
    );
    assert.equal(frame.cells.length, 0, `pixel offset ${dx},${dy} was sampled`);
  }
});

test("the whole tile is sampled on the step grid", async () => {
  // Radius wide enough to keep every sample of every tile.
  const opts = { ...OPTS, stepPx: 16, radiusMi: 400 };
  const { frame, loads } = await sample(() => solidTile(HEAVY_RAIN), opts);
  const tiles = loads.length / 2;
  const perTile = (256 / 16) ** 2;
  const inside = frame.cells.length;
  assert.ok(inside > 0 && inside <= tiles * perTile);
  // Every kept cell sits on a 16-px grid point of some tile.
  for (const c of frame.cells.slice(0, 50)) {
    const fx = lonToTileX(c.lon, Z) * 256, fy = latToTileY(c.lat, Z) * 256;
    assert.ok(Math.abs(fx / 16 - Math.round(fx / 16)) < 1e-6, `lon ${c.lon} is off the grid`);
    assert.ok(Math.abs(fy / 16 - Math.round(fy / 16)) < 1e-6, `lat ${c.lat} is off the grid`);
  }
});

test("cells outside the radius are dropped", async () => {
  const near = await sample(() => solidTile(HEAVY_RAIN));
  const far = await sample(() => solidTile(HEAVY_RAIN), { ...OPTS, radiusMi: 40 });
  assert.ok(near.frame.cells.length > 0);
  for (const c of near.frame.cells) assert.ok(haversineMiles(HOME, c) <= 20, `kept a cell ${haversineMiles(HOME, c)} mi out`);
  assert.ok(far.frame.cells.length > near.frame.cells.length);
});

test("a pixel that changes in the snow-on tile is snow", async () => {
  const { frame } = await sample(({ snow }) => solidTile(snow ? SNOW_ON_VARIANT : HEAVY_RAIN));
  assert.ok(frame.cells.length > 0);
  assert.ok(frame.cells.every((c) => c.precipType === "snow"));
});

test("a failed snow-on tile still gives the rain reading, type unknown", async () => {
  const { frame } = await sample(({ snow }) => (snow ? null : solidTile(HEAVY_RAIN)));
  assert.ok(frame.cells.length > 0);
  assert.ok(frame.cells.every((c) => c.precipType === "unknown" && c.dbz === 42));
});

test("a tile that fails to load leaves a gap, not a failed frame", async () => {
  const h = homePixel(4);
  const all = await sample(() => solidTile(HEAVY_RAIN), { ...OPTS, radiusMi: 100 });
  const holed = await sample(({ x, y, snow }) => (!snow && x === h.x && y === h.y ? null : solidTile(HEAVY_RAIN)),
    { ...OPTS, radiusMi: 100 });
  assert.ok(holed.frame.cells.length > 0, "the other tiles were lost too");
  assert.ok(holed.frame.cells.length < all.frame.cells.length);
  assert.equal(holed.frame.cells.some((c) => Math.floor(lonToTileX(c.lon, Z)) === h.x && Math.floor(latToTileY(c.lat, Z)) === h.y), false);
});

test("the frame carries the radar time, source and the box it covers", async () => {
  const { frame, loads } = await sample(() => null);
  assert.deepEqual(frame.cells, []);
  assert.equal(frame.capturedAt.getTime(), 1_700_000_000_000);
  assert.equal(frame.source, "rainviewer");
  assert.deepEqual(frame.bounds, boxAround(HOME, 20));
  // Each tile is fetched twice: snow off, then snow on.
  assert.ok(loads.length > 0 && loads.length % 2 === 0);
  assert.equal(loads.filter((u) => u.endsWith("0_0.png")).length, loads.length / 2);
});
