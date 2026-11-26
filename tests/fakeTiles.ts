/**
 * Radar tiles without a network or a canvas.
 *
 * RainViewerSampler loads each tile into an Image, draws it onto an
 * OffscreenCanvas and reads the pixels back. These fakes stand in for both:
 * the image "loads" whatever `paint` returns for its URL, and the canvas hands
 * that buffer back. So a test runs the real fetch, decode and filter code and
 * chooses the pixels.
 */
import { TILE_SIZE } from "../src/core/radar/TileMath";
import { RainViewerClient, type RainViewerManifest } from "../src/core/weather/RainViewerClient";

export interface TileRequest {
  x: number;
  y: number;
  z: number;
  snow: boolean;
}

/** Pixels for a tile, or null to fail the load. */
export type Paint = (tile: TileRequest) => Uint8ClampedArray | null;

/** Parse a URL built by RainViewerClient.buildTileUrl. */
function parse(url: string): TileRequest {
  const m = /\/256\/(\d+)\/(\d+)\/(\d+)\/2\/0_([01])\.png$/.exec(url);
  if (!m) throw new Error(`not a tile URL: ${url}`);
  return { z: +m[1], x: +m[2], y: +m[3], snow: m[4] === "1" };
}

/** Install the fakes. Returns every URL loaded, and a restore function. */
export function installFakeTiles(paint: Paint): { loads: string[]; restore: () => void } {
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { Image: g.Image, OffscreenCanvas: g.OffscreenCanvas };
  const loads: string[] = [];

  class FakeImage {
    crossOrigin = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    pixels: Uint8ClampedArray | null = null;
    set src(url: string) {
      loads.push(url);
      this.pixels = paint(parse(url));
      queueMicrotask(() => (this.pixels ? this.onload?.() : this.onerror?.()));
    }
  }

  class FakeCanvas {
    getContext() {
      let drawn: Uint8ClampedArray | null = null;
      return {
        drawImage: (img: FakeImage) => { drawn = img.pixels; },
        getImageData: () => ({ data: drawn })
      };
    }
  }

  g.Image = FakeImage;
  g.OffscreenCanvas = FakeCanvas;
  return {
    loads,
    restore: () => {
      g.Image = saved.Image;
      g.OffscreenCanvas = saved.OffscreenCanvas;
    }
  };
}

export type Rgba = readonly [number, number, number, number];

/** A tile filled with one colour. */
export function solidTile(c: Rgba): Uint8ClampedArray {
  const px = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  for (let i = 0; i < px.length; i += 4) px.set(c, i);
  return px;
}

/** A transparent tile with one pixel set. */
export function onePixelTile(px: number, py: number, c: Rgba): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  buf.set(c, (py * TILE_SIZE + px) * 4);
  return buf;
}

/** Colours from RainViewer's scheme-2 rain table. */
export const HEAVY_RAIN: Rgba = [255, 149, 0, 255]; // 42 dBZ
export const SNOW_ON_VARIANT: Rgba = [0, 98, 149, 255]; // any colour that differs

export function manifest(time: number): RainViewerManifest {
  return {
    version: "2.0",
    generated: time,
    host: "https://tilecache.rainviewer.test",
    radar: { past: [{ time, path: `/v2/radar/${time}` }], nowcast: [] }
  };
}

/** A real client whose manifest the test controls. */
export function fakeClient(get: () => Promise<RainViewerManifest>): RainViewerClient & { manifestCalls: number } {
  const client = new RainViewerClient() as RainViewerClient & { manifestCalls: number };
  client.manifestCalls = 0;
  client.getManifest = () => {
    client.manifestCalls++;
    return get();
  };
  return client;
}
