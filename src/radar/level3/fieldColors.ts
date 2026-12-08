/**
 * The colours one radar's picture is drawn in on the map, and its key, both
 * drawn and in words, from one table so the two can't disagree.
 *
 * Reflectivity is the Weather Service's ramp in 5 dBZ steps, rising through
 * red, magenta and white at the top. Velocity is red and green, as radar
 * users expect, or blue and orange for colour-blind eyes (a setting); either
 * way the toward side is the lighter one at any speed, so the two sides
 * differ in lightness, not only hue, and a dark line is drawn where they
 * meet. Range folded is striped as well as purple. Correlation is banded
 * where its words are (CC_UNIFORM, CC_MIXED), and nothing in its key says
 * debris: the radar can't tell debris from birds.
 *
 * High contrast draws the picture opaque and outlines every reflectivity
 * step the key names, so the steps don't rest on telling colours apart;
 * velocity keeps its one line between toward, away, still and folded.
 */
import type { BoxValue } from "./radial";
import type { PictureKind } from "./pictures";
import { CC_MIXED, CC_UNIFORM, STILL_KT } from "./layerWords";

export type VelocityColors = "red-green" | "blue-orange";

export type Rgb = readonly [number, number, number];

export interface Swatch {
  rgb: Rgb;
  /** Striped as well, for a meaning that mustn't rest on colour. */
  hatch?: boolean;
}

export interface Palette {
  swatches: readonly Swatch[];
  /** Which swatch a box is drawn in, or -1 for nothing drawn. */
  index(box: BoxValue): number;
  /** Each swatch's group: a dark edge is drawn where neighbours' groups differ. */
  groups: readonly number[];
  /** Draw those edges. */
  edges: boolean;
  /** Opacity, 0 to 255. */
  alpha: number;
}

/** Drawn opacity: the base map shows through, except in high contrast. */
const ALPHA = 200;

/** From 5 dBZ, then every 5; the last is 75 and over. */
const DBZ_RGB: readonly Rgb[] = [
  [4, 233, 231],
  [1, 159, 244],
  [40, 80, 250],
  [2, 253, 2],
  [1, 197, 1],
  [0, 142, 0],
  [253, 248, 2],
  [229, 188, 0],
  [253, 149, 0],
  [253, 0, 0],
  [212, 0, 0],
  [188, 0, 0],
  [248, 0, 253],
  [152, 84, 198],
  [253, 253, 253]
];
/** The steps the key names, and where high contrast outlines. */
const DBZ_MARKS = [5, 20, 35, 50, 65];

/** Lower bounds of the velocity steps, in knots either way, from `STILL_KT`. */
export const KT_STEPS = [STILL_KT, 10, 20, 30, 40, 50, 64];

/** Toward the radar, slow to fast: each lighter than the same speed away. */
const TOWARD: Record<VelocityColors, readonly Rgb[]> = {
  "red-green": [
    [0, 90, 0],
    [0, 120, 0],
    [0, 155, 0],
    [0, 190, 0],
    [40, 225, 40],
    [110, 250, 110],
    [180, 255, 180]
  ],
  "blue-orange": [
    [30, 75, 140],
    [35, 100, 180],
    [45, 130, 215],
    [60, 160, 240],
    [95, 185, 255],
    [145, 212, 255],
    [200, 235, 255]
  ]
};
const AWAY: Record<VelocityColors, readonly Rgb[]> = {
  "red-green": [
    [90, 0, 0],
    [120, 0, 0],
    [155, 0, 10],
    [190, 0, 20],
    [225, 20, 30],
    [255, 50, 50],
    [255, 110, 110]
  ],
  "blue-orange": [
    [70, 25, 0],
    [95, 40, 0],
    [120, 52, 0],
    [150, 66, 0],
    [180, 80, 0],
    [210, 100, 10],
    [240, 130, 40]
  ]
};
const STILL: Rgb = [128, 128, 128];
const FOLDED: Rgb = [170, 0, 170];

/** Uniform, mixed, very mixed. */
const CC_RGB: readonly Rgb[] = [
  [240, 160, 200],
  [50, 185, 150],
  [100, 80, 225]
];

function dbzIndex(box: BoxValue): number {
  if (box.kind !== "value") return -1;
  const dbz = Math.round(box.value);
  if (dbz < 5) return -1;
  return Math.min(DBZ_RGB.length - 1, Math.floor((dbz - 5) / 5));
}

/** Toward is 0..6, away 7..13, still 14, folded 15. */
function velocityIndex(box: BoxValue): number {
  if (box.kind === "none") return -1;
  if (box.kind === "folded") return 15;
  // Banded on the knots said, so a box said as "3 knots" is never drawn still.
  const kt = Math.round(Math.abs(box.value));
  if (kt < STILL_KT) return 14;
  let step = 0;
  while (step + 1 < KT_STEPS.length && kt >= KT_STEPS[step + 1]) step++;
  return box.value < 0 ? step : 7 + step;
}

function ccIndex(box: BoxValue): number {
  if (box.kind !== "value") return -1;
  // Banded on the number said, as the words are.
  const cc = Number(box.value.toFixed(2));
  return cc >= CC_UNIFORM ? 0 : cc >= CC_MIXED ? 1 : 2;
}

export function palette(kind: PictureKind, colors: VelocityColors, highContrast: boolean): Palette {
  const alpha = highContrast ? 255 : ALPHA;
  if (kind === "reflectivity") {
    return {
      swatches: DBZ_RGB.map((rgb) => ({ rgb })),
      index: dbzIndex,
      groups: DBZ_RGB.map((_, i) => DBZ_MARKS.filter((m) => 5 + i * 5 >= m).length),
      edges: highContrast,
      alpha
    };
  }
  if (kind === "cc") {
    return { swatches: CC_RGB.map((rgb) => ({ rgb })), index: ccIndex, groups: [0, 1, 2], edges: highContrast, alpha };
  }
  return {
    swatches: [
      ...TOWARD[colors].map((rgb) => ({ rgb })),
      ...AWAY[colors].map((rgb) => ({ rgb })),
      { rgb: STILL },
      { rgb: FOLDED, hatch: true }
    ],
    index: velocityIndex,
    // Toward, away, still, folded; not each speed, even in high contrast,
    // where lines through every step of a gusty field were a speckle.
    groups: [...KT_STEPS.map(() => 0), ...KT_STEPS.map(() => 1), 2, 3],
    // Always: the line where toward meets away.
    edges: true,
    alpha
  };
}

/** Relative luminance, 0 to 1, as WCAG reckons it. */
export function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export interface KeyRow {
  label: string;
  swatches: ReadonlyArray<{ swatch: Swatch; tick?: string }>;
}

export interface FieldKey {
  title: string;
  rows: readonly KeyRow[];
  /** Under the rows. */
  note: string | null;
}

/** The key as drawn: a swatch, or a row of them, to each label. */
export function fieldKey(kind: PictureKind, colors: VelocityColors): FieldKey {
  if (kind === "reflectivity") {
    const ticks: Record<number, string> = { 5: "5 light", 20: "20", 35: "35", 50: "50 heavy", 65: "65+ extreme" };
    return {
      title: "Reflectivity, dBZ",
      rows: [{ label: "", swatches: DBZ_RGB.map((rgb, i) => ({ swatch: { rgb }, tick: ticks[5 + i * 5] })) }],
      note: "Nothing under 5."
    };
  }
  if (kind === "cc") {
    return {
      title: "Correlation coefficient",
      rows: [
        { label: `Uniform, ${CC_UNIFORM} and over`, swatches: [{ swatch: { rgb: CC_RGB[0] } }] },
        { label: `Mixed, ${CC_MIXED} to ${CC_UNIFORM}`, swatches: [{ swatch: { rgb: CC_RGB[1] } }] },
        { label: `Very mixed, under ${CC_MIXED}`, swatches: [{ swatch: { rgb: CC_RGB[2] } }] }
      ],
      note: null
    };
  }
  // The key's 10, 30 and 50 knots.
  const at = (side: readonly Rgb[]) => [1, 3, 5].map((i) => ({ swatch: { rgb: side[i] }, tick: `${KT_STEPS[i]}` }));
  return {
    title: kind === "srv" ? "Storm-relative velocity, knots" : "Velocity, knots",
    rows: [
      { label: "Toward the radar", swatches: at(TOWARD[colors]) },
      { label: "Away from the radar", swatches: at(AWAY[colors]) },
      { label: `Nearly still, under ${STILL_KT} knots`, swatches: [{ swatch: { rgb: STILL } }] },
      { label: "Range folded", swatches: [{ swatch: { rgb: FOLDED, hatch: true } }] }
    ],
    note: kind === "srv" ? "Storm motion removed." : null
  };
}

/** The key in words, for the map's description. */
export function fieldKeyWords(kind: PictureKind, colors: VelocityColors): string {
  if (kind === "reflectivity") {
    return (
      "Reflectivity in dBZ: cyan and blue for light, from 5; green from 20; yellow and orange from 35; " +
      "red from 50, heavy; magenta from 65, extreme, then purple, then white. Nothing under 5 is drawn."
    );
  }
  if (kind === "cc") {
    return (
      `Correlation: pink for uniform, ${CC_UNIFORM} and over; teal for mixed, ${CC_MIXED} to ${CC_UNIFORM}; ` +
      `violet for very mixed, under ${CC_MIXED}.`
    );
  }
  const [toward, away] = colors === "red-green" ? ["green", "red"] : ["blue", "orange"];
  return (
    `${kind === "srv" ? "Storm-relative velocity" : "Velocity"} in knots: ${toward} toward the radar, ${away} away from it, ` +
    `each lighter the faster, and ${toward} lighter than ${away} at the same speed; a dark line where they meet. ` +
    `Grey under ${STILL_KT} knots, nearly still; striped purple where the range is folded.` +
    (kind === "srv" ? " The storms' motion is removed." : "")
  );
}
