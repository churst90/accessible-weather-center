import { TILE_SIZE } from "./TileMath";
import { fetchTilePixels } from "./RainViewerSampler";
import { repaintPixels, type RadarRamp } from "./RadarRamp";

/** A radar tile painted in a TWC ramp, ready for `drawImage`. */
export interface PaintedTile {
  image: CanvasImageSource;
  /** Pixels painted as snow, for choosing the key. */
  snowPixels: number;
}

/**
 * Radar tiles repainted from RainViewer's colours into a ramp (RadarRamp.ts).
 *
 * Each tile is fetched twice, with smoothing off so every pixel decodes
 * exactly: once with snow off for the reflectivity, once with snow on to tell
 * snow from rain. These are the same URLs the storm scanner decodes, so the
 * newest frame is often already in the HTTP cache.
 *
 * Bounded like MapTileCache. A painted tile is a 256-pixel canvas, about
 * 256 KB, so 256 of them is the loop's 16 frames by up to 16 tiles.
 */
export class RepaintedTileCache {
  private readonly cache = new Map<string, PaintedTile>();
  private readonly inflight = new Map<string, Promise<PaintedTile | null>>();

  constructor(
    private readonly ramp: RadarRamp,
    private readonly maxEntries = 256,
    /** Swappable for tests. */
    private readonly load: (url: string) => Promise<ArrayLike<number>> = fetchTilePixels,
    private readonly makeImage: (pixels: Uint8ClampedArray<ArrayBuffer>) => CanvasImageSource | null = pixelsToCanvas
  ) {}

  /** The painted tile, or null if its snow-off fetch failed. */
  async get(snowOffUrl: string, snowOnUrl: string): Promise<PaintedTile | null> {
    const cached = this.cache.get(snowOffUrl);
    if (cached) return cached;
    const existing = this.inflight.get(snowOffUrl);
    if (existing) return existing;
    const promise = this.paint(snowOffUrl, snowOnUrl);
    this.inflight.set(snowOffUrl, promise);
    try {
      const tile = await promise;
      // A failed fetch is not remembered, so the next frame tries again.
      if (tile) {
        this.cache.set(snowOffUrl, tile);
        this.evict();
      }
      return tile;
    } finally {
      this.inflight.delete(snowOffUrl);
    }
  }

  private async paint(snowOffUrl: string, snowOnUrl: string): Promise<PaintedTile | null> {
    const [snowOff, snowOn] = await Promise.all([
      this.load(snowOffUrl).catch(() => null),
      this.load(snowOnUrl).catch(() => null),
    ]);
    if (!snowOff) return null;
    const out = new Uint8ClampedArray(snowOff.length);
    const snowPixels = repaintPixels(this.ramp, snowOff, snowOn, out);
    const image = this.makeImage(out);
    return image ? { image, snowPixels } : null;
  }

  private evict(): void {
    let excess = this.cache.size - this.maxEntries;
    for (const key of this.cache.keys()) {
      if (excess-- <= 0) break;
      this.cache.delete(key);
    }
  }
}

function pixelsToCanvas(pixels: Uint8ClampedArray<ArrayBuffer>): CanvasImageSource | null {
  try {
    const canvas: OffscreenCanvas | HTMLCanvasElement =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(TILE_SIZE, TILE_SIZE)
        : Object.assign(document.createElement("canvas"), { width: TILE_SIZE, height: TILE_SIZE });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.putImageData(new ImageData(pixels, TILE_SIZE, TILE_SIZE), 0, 0);
    return canvas;
  } catch {
    return null;
  }
}
