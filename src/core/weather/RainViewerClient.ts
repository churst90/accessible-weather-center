/**
 * RainViewer manifest and tile URLs. Free, keyless, global. Pixel decoding
 * needs a canvas, so it lives in RainViewerSampler rather than here.
 */
export class RainViewerClient {
  private readonly manifestUrl = "https://api.rainviewer.com/public/weather-maps.json";

  async getManifest(): Promise<RainViewerManifest> {
    const res = await fetch(this.manifestUrl);
    if (!res.ok) throw new Error(`RainViewer manifest ${res.status}`);
    return (await res.json()) as RainViewerManifest;
  }

  /**
   * Tile URL for decoding. Scheme 2 is the only one the server serves.
   * Smoothing is off because blended edges are colours in no table; see
   * Palette.ts for why snow is fetched both ways. Zoom above 7 returns a
   * placeholder image, not an error.
   */
  buildTileUrl(frame: RainViewerFrame, host: string, z: number, x: number, y: number, snow: boolean): string {
    return `${host}${frame.path}/256/${z}/${x}/${y}/2/0_${snow ? 1 : 0}.png`;
  }
}

export interface RainViewerManifest {
  version: string;
  generated: number;
  host: string;
  radar: {
    past: RainViewerFrame[];
    nowcast: RainViewerFrame[];
  };
}

export interface RainViewerFrame {
  time: number;
  path: string;
}
