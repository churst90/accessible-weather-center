/** Which CARTO base set to draw under the radar. */
export type BaseMapStyle = "dark" | "light";

/**
 * Simple in-memory image cache for slippy map tiles. Loads tile PNGs into
 * HTMLImageElement instances so the canvas can drawImage() them directly.
 *
 * Two tile sources are supported:
 *   - Base map (CartoDB dark matter, or positron for the machines whose
 *     radar sat on a light map)
 *   - Radar overlay (RainViewer animated frames)
 *
 * The cache is bounded by a simple LRU eviction: once it exceeds MAX_ENTRIES,
 * the oldest entries are pruned. Tile images are small (~15-30 KB each) so
 * even a few hundred entries are fine in memory.
 */

const MAX_ENTRIES = 512;

/**
 * Base URL for basemap tiles — our caching proxy, not CARTO directly.
 *
 * CARTO ended anonymous access to its raster CDN in 2026: the keyless
 * endpoints return HTTP 200 image/png with "API KEY REQUIRED" rendered into
 * the pixels, so nothing errors and no failover fires. The proxy at
 * weather.codyhurst.com adds the API key server-side (it must never ship in
 * this bundle) and holds a long shared cache, so most tiles never reach
 * CARTO at all.
 *
 * Absolute on purpose: the Electron build's page is not served from
 * weather.codyhurst.com, so a root-relative `/tiles/...` would resolve
 * against `file://` / `awc-asset://` and fail. The env var lets another
 * deployment point at its own proxy without a code change.
 *
 * try/catch rather than a bare read: Vite injects `import.meta.env`, but
 * the esbuild test bundles don't, and there the property access throws.
 */
const DEFAULT_TILE_BASE = "https://weather.codyhurst.com/tiles";
const TILE_BASE: string = (() => {
  try {
    return (import.meta.env.VITE_TILE_BASE as string | undefined) ?? DEFAULT_TILE_BASE;
  } catch {
    return DEFAULT_TILE_BASE;
  }
})();

export class MapTileCache {
  private readonly cache = new Map<string, HTMLImageElement>();
  private readonly inflight = new Map<string, Promise<HTMLImageElement>>();

  /**
   * Get or fetch a tile image. Returns the cached image if available,
   * otherwise fetches it and caches the result. Failed fetches return null
   * (the canvas just skips that tile).
   */
  async getTile(url: string): Promise<HTMLImageElement | null> {
    const cached = this.cache.get(url);
    if (cached) return cached;

    const existing = this.inflight.get(url);
    if (existing) return existing;

    const promise = this.loadImage(url);
    this.inflight.set(url, promise);
    try {
      const img = await promise;
      this.cache.set(url, img);
      this.evictIfNeeded();
      return img;
    } catch {
      return null;
    } finally {
      this.inflight.delete(url);
    }
  }

  /**
   * Preload a batch of tile URLs in parallel. Useful for preloading all
   * frames of a radar animation so playback doesn't stutter.
   */
  async preload(urls: string[]): Promise<void> {
    await Promise.all(urls.map((u) => this.getTile(u)));
  }

  /**
   * Build a base tile URL (CARTO styles, via our proxy — see TILE_BASE).
   *
   * Dark matter by default, which suits every machine whose radar sat on a
   * dark navy map. The WeatherStar 4000 v2 is the exception: its 2005 radar
   * redesign moved to a light off-white map with red state borders
   * (`docs/reference/ws4000/WS4000_Simulator_v2_-_Local_Radar.jpg`), so it
   * asks for "light" and gets CARTO's positron.
   *
   * This is the closest available stand-in, not a match. The real basemap had
   * pale-blue water, black coastlines and red state borders; positron is
   * grey-on-white with no state emphasis.
   *
   * The old a-d subdomain sharding is gone with the proxy: it existed for
   * HTTP/1.1 connection parallelism, our origin is HTTP/2, and spreading one
   * cache across four hostnames would only fragment it.
   */
  static baseUrl(z: number, x: number, y: number, style: BaseMapStyle = "dark"): string {
    const set = style === "light" ? "light_all" : "dark_all";
    return `${TILE_BASE}/${set}/${z}/${x}/${y}.png`;
  }

  /** Build a RainViewer radar tile URL for a specific frame. */
  static radarUrl(
    host: string,
    path: string,
    z: number,
    x: number,
    y: number
  ): string {
    // Scheme 2 ("Universal Blue") — the only one the server actually serves;
    // the value is ignored, so naming it honestly costs nothing. Smoothing
    // stays ON here because these tiles are DRAWN, not decoded: blended edges
    // look better on screen and nothing reads their pixels back. The sampler
    // in RainViewerClient requests smooth=0 for exactly the opposite reason.
    //
    // Zoom above 7 gets a "Zoom Level Not Supported" placeholder image.
    return `${host}${path}/256/${z}/${x}/${y}/2/1_1.png`;
  }

  /** One warning per cache instance is plenty; the tiles all share a fate. */
  private baseTileChecked = false;

  /**
   * One-shot sanity check on the first basemap tile drawn.
   *
   * Exists because of how the 2026 CARTO keyless shutdown failed: HTTP 200,
   * valid image/png, watermark text baked into the pixels. `onerror` never
   * fired, so the app rendered "API KEY REQUIRED" across every map with no
   * signal anywhere. A tile that loads but is not a map is invisible to
   * every error path — this is the cheap tripwire for that class.
   *
   * Heuristic, not proof: a dark_all tile should be dark and a light_all
   * tile light, and neither should be one flat color. A placeholder (white
   * with grey text, or a solid fill) trips one of those. Wrong-but-plausible
   * tiles pass — the goal is a loud console line on the obvious case, which
   * would have saved the whole watermark investigation.
   */
  checkBaseTile(img: HTMLImageElement, style: BaseMapStyle): void {
    if (this.baseTileChecked) return;
    this.baseTileChecked = true;
    try {
      const size = 16;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, size, size);
      const px = ctx.getImageData(0, 0, size, size).data;
      let sum = 0;
      let min = 255;
      let max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const lum = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        sum += lum;
        if (lum < min) min = lum;
        if (lum > max) max = lum;
      }
      const mean = sum / (px.length / 4);
      const wrongBrightness = style === "light" ? mean < 96 : mean > 160;
      const flat = max - min < 2;
      if (wrongBrightness || flat) {
        console.warn(
          `[MapTileCache] first "${style}" basemap tile looks like a placeholder, not a map ` +
          `(mean luminance ${Math.round(mean)}, range ${Math.round(max - min)}). ` +
          `The tile server may be returning error/watermark images with HTTP 200 — check ${TILE_BASE} in a browser.`
        );
      }
    } catch {
      // Tainted canvas or no 2D context — the check is best-effort only.
    }
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`tile load failed: ${url}`));
      img.src = url;
    });
  }

  private evictIfNeeded(): void {
    if (this.cache.size <= MAX_ENTRIES) return;
    // Map iteration order is insertion order — delete the oldest entries.
    const excess = this.cache.size - MAX_ENTRIES;
    let removed = 0;
    for (const key of this.cache.keys()) {
      if (removed >= excess) break;
      this.cache.delete(key);
      removed++;
    }
  }
}
