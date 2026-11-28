import type { LatLon, RadarCell, RadarFrame } from "../types";
import type { RainViewerClient, RainViewerFrame, RainViewerManifest } from "../weather/RainViewerClient";
import { decodePixel } from "./Palette";
import {
  TILE_SIZE,
  boxAround,
  haversineMiles,
  tilePixelToLatLon,
  tilesCoveringBox
} from "./TileMath";

/**
 * Fetch the RainViewer tiles covering a circle around a point and decode them
 * into a sparse RadarFrame. Pixels are sampled every `stepPx` (4 px on a
 * 256-px tile is ~4k samples per tile), then filtered to the circle.
 */

export interface SampleOptions {
  /** Zoom level to fetch. 6 ≈ 100 km tile; 7 ≈ 50 km. 7 is a good default
   *  for a 150-mile box — 6-9 tiles, ~64 km each. */
  zoom: number;
  /** Pixel grid step. Smaller = denser = slower. Must divide 256 for clean
   *  coverage; 2, 4, 8, 16 all work. Default 4. */
  stepPx: number;
  /** Center of the target region (usually home). */
  center: LatLon;
  /** Radius in miles to keep. Samples outside this circle are discarded. */
  radiusMi: number;
}

/**
 * Sample a single RainViewer frame into a RadarFrame. The manifest is
 * passed in so the caller controls which frame (past[-1], nowcast[0], …)
 * and so we don't refetch it on every call.
 */
export async function sampleFrame(
  client: RainViewerClient,
  manifest: RainViewerManifest,
  frame: RainViewerFrame,
  opts: SampleOptions
): Promise<RadarFrame> {
  const bbox = boxAround(opts.center, opts.radiusMi);
  const tiles = tilesCoveringBox(bbox, opts.zoom);
  const cells: RadarCell[] = [];

  // A missing tile leaves that slice unsampled for one frame; no retry.
  // A missing snow-on tile only costs the rain/snow distinction.
  const results = await Promise.all(
    tiles.map(async (t) => {
      const url = (snow: boolean) => client.buildTileUrl(frame, manifest.host, opts.zoom, t.x, t.y, snow);
      const [snowOff, snowOn] = await Promise.all([
        fetchTilePixels(url(false)).catch(() => null),
        fetchTilePixels(url(true)).catch(() => null),
      ]);
      return { tile: t, snowOff, snowOn };
    })
  );

  for (const res of results) {
    if (!res.snowOff) continue;
    collectSamples(res.tile, res.snowOff, res.snowOn, opts, cells);
  }

  return {
    capturedAt: new Date(frame.time * 1000),
    source: "rainviewer",
    bounds: { west: bbox.west, south: bbox.south, east: bbox.east, north: bbox.north },
    cells
  };
}

function collectSamples(
  tile: { x: number; y: number },
  snowOff: Uint8ClampedArray,
  snowOn: Uint8ClampedArray | null,
  opts: SampleOptions,
  out: RadarCell[]
): void {
  for (let py = 0; py < TILE_SIZE; py += opts.stepPx) {
    for (let px = 0; px < TILE_SIZE; px += opts.stepPx) {
      const decoded = decodePixel(snowOff, snowOn, (py * TILE_SIZE + px) * 4);
      if (!decoded) continue;
      const coord = tilePixelToLatLon(tile.x, tile.y, px, py, opts.zoom);
      if (haversineMiles(opts.center, coord) > opts.radiusMi) continue;
      out.push({ lat: coord.lat, lon: coord.lon, ...decoded });
    }
  }
}

/**
 * Fetch a PNG tile and return its decoded RGBA pixel buffer.
 *
 * We use the browser Image element + a 2D canvas rather than fetch+blob
 * because in Electron renderer this is the most compatible path for
 * cross-origin decoding. RainViewer serves `Access-Control-Allow-Origin: *`,
 * so setting `crossOrigin = "anonymous"` lets us read pixels without a
 * taint error.
 */
export async function fetchTilePixels(url: string): Promise<Uint8ClampedArray> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`image load failed: ${url}`));
  });
  img.src = url;
  await loaded;

  // Prefer OffscreenCanvas where available; fall back to a detached
  // HTMLCanvasElement for older Electron versions.
  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(TILE_SIZE, TILE_SIZE)
      : Object.assign(document.createElement("canvas"), {
          width: TILE_SIZE,
          height: TILE_SIZE
        });
  const ctx = (canvas as OffscreenCanvas).getContext("2d") as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null;
  if (!ctx) throw new Error("no 2d context for tile decode");
  ctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
  const data = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  return data;
}
