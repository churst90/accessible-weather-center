/**
 * One radar's sweep painted onto the map: each pixel of a Web Mercator view
 * is asked which box of the sweep it falls in, and coloured by that box.
 *
 * The view is the map canvas's tile grid, so the sweep lands exactly under
 * the base map, the warnings and the storm markers drawn with it. Mercator
 * is separable, so each column's longitude and each row's latitude are
 * worked out once; only the range and bearing to the radar are per pixel.
 *
 * The map paints this at half its size and doubles it without smoothing, so
 * one pixel here is two on the map, and an edge is a 2 pixel line.
 */
import { tileXToLon, tileYToLat } from "../../core/radar/TileMath";
import { sampleField, type RadialField } from "./radial";
import type { Palette } from "./fieldColors";

/** The map's tiles, and the pixels to paint them into. */
export interface PaintView {
  zoom: number;
  /** The top-left tile, and how many tiles across and down. */
  minTx: number;
  minTy: number;
  cols: number;
  rows: number;
  width: number;
  height: number;
}

/** Every 4th diagonal of a striped swatch is drawn dark. */
const HATCH_EVERY = 4;
const DARK = [0, 0, 0] as const;

/**
 * RGBA pixels, `width` by `height`, transparent wherever the sweep has
 * nothing. Where the palette asks, a pixel whose right or lower neighbour is
 * in another group is drawn dark, so a step shows as a line, not only as a
 * change of colour.
 */
export function paintField(field: RadialField, view: PaintView, palette: Palette): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, zoom } = view;
  const idx = new Int16Array(width * height).fill(-1);
  const lons = new Float64Array(width);
  for (let x = 0; x < width; x++) lons[x] = tileXToLon(view.minTx + ((x + 0.5) / width) * view.cols, zoom);
  for (let y = 0; y < height; y++) {
    const lat = tileYToLat(view.minTy + ((y + 0.5) / height) * view.rows, zoom);
    for (let x = 0; x < width; x++) {
      const s = sampleField(field, { lat, lon: lons[x] });
      if (s) idx[y * width + x] = palette.index(s.box);
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  const { swatches, groups, edges, alpha } = palette;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const k = idx[p];
      if (k < 0) continue;
      const sw = swatches[k];
      let rgb = sw.rgb;
      if (sw.hatch && (x + y) % HATCH_EVERY === 0) rgb = DARK;
      else if (edges) {
        const right = x + 1 < width ? idx[p + 1] : -1;
        const down = y + 1 < height ? idx[p + width] : -1;
        if ((right >= 0 && groups[right] !== groups[k]) || (down >= 0 && groups[down] !== groups[k])) rgb = DARK;
      }
      const i = p * 4;
      out[i] = rgb[0];
      out[i + 1] = rgb[1];
      out[i + 2] = rgb[2];
      out[i + 3] = alpha;
    }
  }
  return out;
}
