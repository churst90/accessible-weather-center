/**
 * The colours NOAA's mosaic layers are drawn in on the map, their key drawn
 * and in words, and the painter that lays a mosaic field under the map.
 *
 * Both are banded where their words are, so a colour never says more than
 * the Grid Explorer does: hail by the sizes the words name, on the inches
 * said (to the quarter), and the rotation track by its strength bands
 * (ROTATION_BANDS), on the strength said. Each band is lighter or darker
 * than the next as well as another hue, high contrast outlines every band,
 * and the stamp and the description say the largest value, so nothing rests
 * on telling colours apart.
 *
 * Nothing is drawn under the first band: a quarter inch of hail, a
 * strength of 10. A rotation track's low values cover every storm.
 */
import { tileXToLon, tileYToLat } from "../../core/radar/TileMath";
import type { FieldKey, Palette, Rgb } from "../level3/fieldColors";
import type { PaintView } from "../level3/paint";
import type { BoxValue } from "../level3/radial";
import { valueAt, type Grib2Field } from "./grib2";
import type { MosaicLayer } from "./layerWords";
import { hailInches, ROTATION_BANDS } from "./placeNews";

/** Inches where each hail band starts. */
export const HAIL_STEPS = [0.25, 0.75, 1, 1.75, 2.5];

/** Green, yellow, orange, red, magenta: as hail size maps usually run. */
const HAIL_RGB: readonly Rgb[] = [
  [40, 200, 40],
  [250, 235, 0],
  [255, 150, 0],
  [225, 0, 0],
  [255, 60, 255]
];

/** Yellow, orange, red, magenta, by strength band. */
const ROTATION_RGB: readonly Rgb[] = [
  [250, 235, 0],
  [255, 150, 0],
  [225, 0, 0],
  [255, 60, 255]
];

const ALPHA = 210;

function band(steps: readonly number[], v: number): number {
  let i = -1;
  steps.forEach((from, k) => {
    if (v >= from) i = k;
  });
  return i;
}

/** The band a box is drawn in, or -1: hail by the quarter inch said, rotation by the strength said. */
export function mosaicIndex(layer: MosaicLayer, value: number): number {
  if (!(value > 0)) return -1;
  return layer === "hail" ? band(HAIL_STEPS, hailInches(value)) : band(ROTATION_BANDS.low, Math.round(value));
}

export function mosaicPalette(layer: MosaicLayer, highContrast: boolean): Palette {
  const rgb = layer === "hail" ? HAIL_RGB : ROTATION_RGB;
  return {
    swatches: rgb.map((c) => ({ rgb: c })),
    index: (box: BoxValue) => (box.kind === "value" ? mosaicIndex(layer, box.value) : -1),
    groups: rgb.map((_, i) => i),
    edges: highContrast,
    alpha: highContrast ? 255 : ALPHA
  };
}

export function mosaicKey(layer: MosaicLayer): FieldKey {
  if (layer === "hail") {
    const ticks = ["0.25", "0.75", "1", "1.75", "2.5+"];
    return {
      title: "Hail size, inches, estimated",
      rows: [{ label: "", swatches: HAIL_RGB.map((rgb, i) => ({ swatch: { rgb }, tick: ticks[i] })) }],
      note: "Nothing under a quarter inch."
    };
  }
  const b = ROTATION_BANDS.low;
  return {
    title: "Rotation track, last hour",
    rows: [
      { label: `Weak, ${b[0]} to ${b[1]}`, swatches: [{ swatch: { rgb: ROTATION_RGB[0] } }] },
      { label: `Moderate, ${b[1]} to ${b[2]}`, swatches: [{ swatch: { rgb: ROTATION_RGB[1] } }] },
      { label: `Strong, ${b[2]} to ${b[3]}`, swatches: [{ swatch: { rgb: ROTATION_RGB[2] } }] },
      { label: `Very strong, ${b[3]} and over`, swatches: [{ swatch: { rgb: ROTATION_RGB[3] } }] }
    ],
    note: `Nothing under ${b[0]}. Spin, not a tornado.`
  };
}

/** The key in words, for the map's description. */
export function mosaicKeyWords(layer: MosaicLayer): string {
  if (layer === "hail") {
    return (
      "Hail size in inches: from a quarter inch, green; from three quarters, yellow; from 1 inch, orange; " +
      "from 1.75, red; from 2.5, magenta. Nothing under a quarter inch is drawn."
    );
  }
  const b = ROTATION_BANDS.low;
  return (
    `Rotation track strength: weak, ${b[0]} to ${b[1]}, yellow; moderate, ${b[1]} to ${b[2]}, orange; ` +
    `strong, ${b[2]} to ${b[3]}, red; very strong, ${b[3]} and over, magenta. Nothing under ${b[0]} is drawn.`
  );
}

/**
 * The field painted into the map's view, as `paintField` paints a radar's:
 * RGBA, transparent where nothing is drawn or the field wasn't read, with a
 * dark line between bands where the palette asks.
 */
export function paintMosaic(field: Grib2Field, view: PaintView, palette: Palette): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, zoom } = view;
  const idx = new Int16Array(width * height).fill(-1);
  const lons = new Float64Array(width);
  for (let x = 0; x < width; x++) lons[x] = tileXToLon(view.minTx + ((x + 0.5) / width) * view.cols, zoom);
  for (let y = 0; y < height; y++) {
    const lat = tileYToLat(view.minTy + ((y + 0.5) / height) * view.rows, zoom);
    for (let x = 0; x < width; x++) {
      const v = valueAt(field, lat, lons[x]);
      if (v != null) idx[y * width + x] = palette.index({ kind: "value", value: v });
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  const { swatches, groups, edges, alpha } = palette;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const k = idx[p];
      if (k < 0) continue;
      let rgb = swatches[k].rgb;
      if (edges) {
        const right = x + 1 < width ? idx[p + 1] : -1;
        const down = y + 1 < height ? idx[p + width] : -1;
        if ((right >= 0 && groups[right] !== groups[k]) || (down >= 0 && groups[down] !== groups[k])) rgb = [0, 0, 0];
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
