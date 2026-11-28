import { pixelDbz } from "./Palette";

/**
 * The colours the radar map is painted in.
 *
 * RainViewer serves its tiles pre-coloured in its own "Universal Blue" scheme,
 * which no TWC machine ever showed, and which no legend in the media library
 * describes. So the map no longer draws those tiles as they come: each pixel
 * is decoded back to reflectivity and a precipitation type (Palette.ts) and
 * painted again from one of the ramps below. The keys drawn beside the map are
 * drawn from the same stops, so the key cannot describe a colour the map does
 * not use.
 *
 * Nothing below 6 dBZ is painted. That is where `dbzToMmPerHour` starts
 * counting precipitation at all, so the map and the spoken storm list agree on
 * where the edge of the rain is. RainViewer's own tiles draw the -10 to 5 dBZ
 * clutter as a faint tan wash; TWC's never did.
 */

/** A colour stop at a reflectivity: [dBZ, r, g, b]. */
export type RampStop = readonly [dbz: number, r: number, g: number, b: number];

export type RadarRampId = "weatherscan" | "ws4000-v2";

export interface RadarRamp {
  id: RadarRampId;
  /** Rain, and anything whose type is unknown. */
  rain: readonly RampStop[];
  /** Snow, or null to paint snow with the rain ramp. */
  snow: readonly RampStop[] | null;
  /** True for a ramp of solid steps; false to blend between stops. */
  stepped: boolean;
  /** The ramp in words, for the text beside the map. */
  sentence: string;
}

/** The weakest echo painted. See the note at the top. */
export const MIN_PAINTED_DBZ = 6;

/**
 * Weatherscan, 2005 to 2022.
 *
 * The colours are TWC's own, from `LocalDoppler.prod` in
 * `twc_wxscan_dynamic-2.13_p1` (sources/weatherscan-packages): the thirteen
 * `legendColors` of its "Light … Heavy" key, and `legendColorsSnow`, which
 * runs dark grey to off-white. The packages hold the legend but not the
 * per-pixel table, because the radar arrived from TWC's feed already coloured.
 *
 * So the reflectivity at each stop is ours. The stops are placed so each of
 * the spoken intensity bands (IntensityLegend.ts, Marshall-Palmer) starts on
 * one. RainViewer's palette is in whole dBZ, and at whole dBZ the bands' rate
 * thresholds first hold at: light rain 19 dBZ, the third green; moderate 28,
 * the fifth; heavy 40, where the yellow begins; very heavy 46, the first red;
 * extreme 51, the second. "Heavy rain" in the storm list is then always
 * yellow or redder on the map, and nothing it calls moderate is.
 *
 * Snow uses the NWS rule-of-thumb bands of `classifySnowDbz`, which top out at
 * 40 dBZ: grey for flurries, off-white for very heavy snow.
 */
export const WEATHERSCAN_RAMP: RadarRamp = {
  id: "weatherscan",
  rain: [
    [6, 80, 227, 80],    // lightest green: drizzle begins
    [12, 70, 227, 70],
    [19, 57, 195, 57],   // light
    [23, 45, 164, 45],
    [28, 32, 132, 32],   // moderate
    [32, 20, 101, 20],
    [36, 20, 90, 20],    // darkest green
    [40, 200, 200, 50],  // yellow: heavy
    [43, 220, 150, 30],  // orange
    [46, 230, 30, 30],   // lightest red: very heavy
    [51, 179, 26, 23],   // extreme
    [57, 129, 22, 16],
    [65, 79, 19, 9],     // darkest red
  ],
  snow: [
    [6, 150, 150, 150],  // dark grey: flurries
    [40, 230, 230, 230], // off-white: very heavy
  ],
  stepped: false,
  sentence:
    "Rain is painted light green where it is lightest, through dark green to yellow, " +
    "orange and red, and dark red where it is heaviest. Snow is grey, turning white as it gets heavier.",
};

/**
 * The WeatherStar 4000 v2's eight PRECIP steps, measured from
 * `docs/reference/ws4000/WS4000_Simulator_v2_-_Local_Radar.jpg`. The fourth is
 * really near-black; see PrecipLegend.tsx, which draws these in the header.
 */
export const WS4000_V2_STEPS = [
  "#33f339", // bright green
  "#049431", // green
  "#04460b", // dark green
  "#071506", // near-black
  "#f1f304", // yellow
  "#e9690b", // orange
  "#c32804", // red
  "#86300c", // dark red
] as const;

/** Where each v2 step starts, placed on the spoken bands as above. */
const WS4000_V2_FROM_DBZ = [6, 19, 28, 34, 40, 46, 51, 57] as const;

function hexStop(dbz: number, hex: string): RampStop {
  const n = parseInt(hex.slice(1), 16);
  return [dbz, (n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The v2 key names intensity only, with no rain or snow swatch, so snow is
 * painted from the same steps.
 */
export const WS4000_V2_RAMP: RadarRamp = {
  id: "ws4000-v2",
  rain: WS4000_V2_STEPS.map((hex, i) => hexStop(WS4000_V2_FROM_DBZ[i], hex)),
  snow: null,
  stepped: true,
  sentence:
    "The map is painted in the eight steps of the PRECIP scale, light to heavy: bright green, green, " +
    "dark green, a green so dark it is nearly black, yellow, orange, red and dark red.",
};

export function radarRamp(id: RadarRampId): RadarRamp {
  return id === "ws4000-v2" ? WS4000_V2_RAMP : WEATHERSCAN_RAMP;
}

/** The colour for a reflectivity, or null where nothing is painted. */
export function rampColor(stops: readonly RampStop[], stepped: boolean, dbz: number): [number, number, number] | null {
  if (dbz < MIN_PAINTED_DBZ || stops.length === 0) return null;
  let i = 0;
  while (i + 1 < stops.length && stops[i + 1][0] <= dbz) i++;
  const [d0, r0, g0, b0] = stops[i];
  const next = stops[i + 1];
  if (stepped || !next) return [r0, g0, b0];
  const t = (dbz - d0) / (next[0] - d0);
  return [
    Math.round(r0 + (next[1] - r0) * t),
    Math.round(g0 + (next[2] - g0) * t),
    Math.round(b0 + (next[3] - b0) * t),
  ];
}

/** RainViewer's palette spans -10 to 95 dBZ in whole steps. */
const LUT_MIN = -10;
const LUT_MAX = 95;

interface Lut {
  rain: Int32Array;
  snow: Int32Array;
}

const luts = new Map<RadarRampId, Lut>();

/** Packed 0xRRGGBB per whole dBZ, or -1 for unpainted. */
function lutFor(ramp: RadarRamp): Lut {
  let lut = luts.get(ramp.id);
  if (lut) return lut;
  const build = (stops: readonly RampStop[]) => {
    const out = new Int32Array(LUT_MAX - LUT_MIN + 1);
    for (let d = LUT_MIN; d <= LUT_MAX; d++) {
      const c = rampColor(stops, ramp.stepped, d);
      out[d - LUT_MIN] = c ? (c[0] << 16) | (c[1] << 8) | c[2] : -1;
    }
    return out;
  };
  lut = { rain: build(ramp.rain), snow: build(ramp.snow ?? ramp.rain) };
  luts.set(ramp.id, lut);
  return lut;
}

/**
 * Repaint one tile. `snowOff` is the tile fetched with snow off and smoothing
 * off, which Palette.ts decodes exactly; `snowOn` is the same tile with snow
 * on, or null when that fetch failed, in which case everything is painted as
 * rain. Writes RGBA into `out` (same length) and returns how many pixels were
 * painted as snow, for the key.
 *
 * A pixel that is not in RainViewer's table, such as an error placeholder,
 * is left transparent, as the decoder leaves it out of the storm list.
 */
export function repaintPixels(
  ramp: RadarRamp,
  snowOff: ArrayLike<number>,
  snowOn: ArrayLike<number> | null,
  out: Uint8ClampedArray | number[]
): number {
  const lut = lutFor(ramp);
  let snowCount = 0;
  for (let i = 0; i + 3 < snowOff.length; i += 4) {
    const dbz = pixelDbz(snowOff[i], snowOff[i + 1], snowOff[i + 2], snowOff[i + 3]);
    let packed = -1;
    if (dbz != null && dbz >= LUT_MIN && dbz <= LUT_MAX) {
      const snow = snowOn != null && (
        snowOn[i] !== snowOff[i] || snowOn[i + 1] !== snowOff[i + 1] ||
        snowOn[i + 2] !== snowOff[i + 2] || snowOn[i + 3] !== snowOff[i + 3]);
      packed = (snow ? lut.snow : lut.rain)[dbz - LUT_MIN];
      if (snow && packed >= 0) snowCount++;
    }
    if (packed < 0) {
      out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
    } else {
      out[i] = (packed >> 16) & 255;
      out[i + 1] = (packed >> 8) & 255;
      out[i + 2] = packed & 255;
      out[i + 3] = 255;
    }
  }
  return snowCount;
}

/**
 * How many snow pixels across the loop bring up the Rain and Snow key.
 *
 * TWC's machines switched keys on the loop's worst precipitation type
 * (`maxPrecipType` in imageProc/radar). A threshold, rather than any one
 * pixel, keeps a speck of mis-typed ground clutter from swapping the key in
 * and out between refreshes. Sixty-four pixels at zoom 7 is a patch of
 * snow about ten miles across.
 */
export const SNOW_KEY_MIN_PIXELS = 64;

/** Which key the map shows. TWC's "Mix" swatch has no counterpart: RainViewer
 *  types a pixel as rain or snow, never both, so nothing is painted as mix. */
export function radarKeyMode(loopSnowPixels: number): "intensity" | "rain-snow" {
  return loopSnowPixels >= SNOW_KEY_MIN_PIXELS ? "rain-snow" : "intensity";
}
