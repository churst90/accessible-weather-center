/**
 * Device profiles — one declaration per machine we emulate.
 *
 * The project is an emulator, and this is the emulator pattern: a shared
 * kernel (data clients, scheduler, phrase composition, playback, the whole
 * accessibility layer) plus a per-machine definition of what that machine
 * actually was. Nothing here is behaviour; it is all declaration. Ten copies
 * of `composeCurrentConditions` would mean ten copies of every bug.
 *
 * Before this existed, answering "what does a WeatherStar 4000 v1 do?" meant
 * reading six files: themes.ts, getSceneOrder, backgroundCatalog.ts,
 * sceneRegistry.tsx, sceneSegments.ts, and the era tags buried in
 * narratorSchema.ts. Several real bugs lived in exactly that scatter — clips
 * wired under key names no scene id matched, a product renamed in 2004 being
 * announced by hardware from 1988, half a background pool pointing at files
 * that never existed.
 *
 * Rule for editing: if a fact is specific to one machine, it belongs here. If
 * it is an algorithm, it belongs in the kernel and takes the fact as input.
 *
 * Sources for the per-machine facts are cited inline in each profile, and
 * trace back to docs/legacy-eras.md, docs/weatherscan-eras.md and the
 * captures under docs/reference/.
 */

import type { NarratorId } from "../audio/manifests/narratorSchema";
import type { ProductEra } from "../audio/manifests/sceneSegments";

/** Scene ids, matching the ids the scene classes report. */
export type ProductId =
  | "current" | "localforecast" | "radar" | "extended" | "hourly"
  | "travel" | "almanac" | "detailed" | "feelslike"
  | "overnight" | "weekend" | "precip" | "temptrend" | "traffic"
  | "airport" | "alerts" | "upnext" | "marine";

/**
 * How a machine treats one product.
 *
 *   core      — in the base rotation, always on
 *   optional  — the unit could show it, but only if the cable operator
 *               bought the package (Weatherscan Plus activity packs, IS1
 *               Air Quality, Traffic Pulse). User-toggleable in Settings.
 *   absent    — this hardware never had it. Selecting it should say so in
 *               the unit's own voice, not silently show a modern screen.
 */
export type ProductAvailability = "core" | "optional" | "absent";

/**
 * What the machine's recorded voice did on a product.
 *
 *   read   — introduced it and read the data aloud
 *   title  — spoke the product's title and nothing more
 *   none   — no voice at all
 *
 * The screen reader gets the scene's full text whatever this says; it only
 * governs the narrator clips.
 */
export type ProductNarration = "read" | "title" | "none";

export interface ProductSpec {
  availability: ProductAvailability;
  /** What THIS machine called the product on screen and in narration.
   *  Omitted where the generic scene title is already correct. */
  name?: string;
  /** Narrator intro pool keys to prefer, most period-accurate first. */
  intro?: readonly string[];
  /** Why it is absent — shown to the user and used in the docs. */
  absentNote?: string;
  /** What the voice did on this product. Omitted means "read", which is
   *  also what every machine without unit configs to go on still does. */
  narration?: ProductNarration;
}

export interface DeviceCapabilities {
  /** Lower Display Line crawl along the bottom. */
  ldl: boolean;
  /** Persistent contextual footer bar (WeatherStar 4000 v2 only). */
  footer: boolean;
  /**
   * The Weatherscan V2 L-bar: a persistent 224px left column carrying logo,
   * observations and radar, with the main panel and ticker occupying the
   * remaining 496px. Optional so the nine machines that never had one do not
   * all have to declare `lbar: false`.
   */
  lbar?: boolean;
  /**
   * The IntelliStar 2 LOT8s windowed frame: the product plays inside a
   * floating window over a blurred background rather than full-bleed, with a
   * logo/location/clock bar above it. Optional for the same reason as `lbar`.
   */
  lot8s?: boolean;
  /**
   * The WeatherStar 4000 v2's 2005 radar redesign: a light off-white basemap
   * instead of dark navy, and a taller pink/magenta header parallelogram
   * carrying the graded PRECIP ramp. The two shipped together on the one
   * machine, so they are one capability rather than two.
   */
  radarRedesign?: boolean;
  /** Graphical weather icons. The 3000 and Jr were text-only. */
  icons: boolean;
  /** Can render radar on the unit at all. */
  radar: boolean;
  /** Has any recorded narration. The 3000 had a warning tone and nothing
   *  else — no local voice track ever existed for it. */
  narration: boolean;
  /** Local advertising / sponsor slot in the rotation. */
  sponsorSlot: boolean;
}

/**
 * Everything about how a machine looks.
 *
 * Lives with the machine rather than in a parallel themes table, so a unit's
 * palette, typeface stack, icon set and forecast branding are all readable in
 * one place alongside its products and capabilities.
 */
/** A picture for each primary phase of the moon. */
export interface MoonIconSet { new: string; first: string; full: string; last: string }

export interface DeviceVisuals {
  /** Weather icon set (see src/ui/weatherscan/iconSets.ts). The 3000 and Jr,
   *  which showed no icons, point at a set anyway. */
  iconSet: string;
  /** Alert icon set (see src/ui/weatherscan/alertIcons.ts). Omitted for the
   *  units that drew no icon beside an alert, which is all but one. */
  alertIconSet?: string;
  /** The Almanac's moon pictures, one per primary phase (moonIcons.ts).
   *  Omitted for a unit with no art on disk: its Almanac lists the phases
   *  as text. */
  moonIcons?: MoonIconSet;
  /** Theme-level background, or "" when the unit uses a rotating pool. */
  backgroundImage: string;
  /** What this unit called its multi-day forecast on screen. */
  extendedTitle: string;
  /** CSS custom properties applied to :root when this machine is selected. */
  vars: Record<string, string>;
  /**
   * Named rotating background pool, resolved by backgroundCatalog. A name
   * rather than the array itself: the pools are large generated lists (254
   * city gradients for IntelliStar) that belong with the catalog, while the
   * CHOICE of pool is a fact about the machine and belongs here.
   * Omitted for units that use a fixed background or a CSS gradient.
   */
  backgroundPool?: string;
  /** Named severe-weather pool, where the unit swapped art during alerts. */
  severePool?: string;
  /** Named per-scene background set, for units that varied art by product. */
  sceneBackgroundSet?: string;
}

export interface Device {
  id: string;
  label: string;
  /** Production years, for documentation and era reasoning. */
  years: string;
  /** Which side of the September 2004 TWC product rename this unit sits on. */
  era: ProductEra;
  /** Narrator recorded for this hardware. */
  voice: NarratorId;
  /**
   * The word Allen Jackson's Vocal Local used for the viewer's area. He said
   * "Your" until November 2004 and "Our" after, in every product (TWC
   * Archive; docs/reference/vocal-local.md). His library has both, so a unit
   * that sits wholly after the switch sets "our" and never hears "your".
   * Omitted means the unit's years straddle the switch and either is heard.
   */
  possessive?: "your" | "our";
  /** Music pools era-matched to the unit. */
  musicTags: readonly string[];
  /** Multi-day forecast day count as this unit displayed it. */
  extendedDays: 3 | 5 | 7;
  capabilities: DeviceCapabilities;
  visuals: DeviceVisuals;
  /** Base rotation, in the order this unit ran it. */
  rundown: readonly ProductId[];
  /** Per-product availability and naming. Products not listed default to
   *  "optional" so newer value-add scenes stay user-toggleable. */
  products: Partial<Record<ProductId, ProductSpec>>;
  /** Known missing art, audio or layout work for this machine. Surfaced by
   *  `npm run device:report` and mirrored into docs/asset-gaps.md. */
  gaps?: readonly string[];
}

/** Availability for a product on a device, defaulting to optional. */
export function availabilityOf(device: Device, product: ProductId): ProductAvailability {
  return device.products[product]?.availability ?? "optional";
}

/** What this machine called a product, falling back to null for "use the
 *  generic scene title". */
export function productName(device: Device, product: ProductId): string | null {
  return device.products[product]?.name ?? null;
}
