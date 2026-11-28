import type { Night } from "./astro";

/**
 * The cloud forecast, from the NWS gridpoint's sky cover: the percent of
 * the sky covered, hour by hour, as the forecasters' grids have it. The
 * words are the NWS's own for each eighth of sky (clear, mostly clear,
 * partly cloudy, mostly cloudy, cloudy), so they match the forecast text.
 */

export interface CoverSpan {
  start: Date;
  end: Date;
  pct: number;
}

/** "PT1H", "PT3H", "P1DT6H" in milliseconds; null for anything else. */
export function durationMs(iso: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(iso);
  if (!m || iso === "P" || iso === "PT") return null;
  const [, d, h, min] = m;
  return ((Number(d ?? 0) * 24 + Number(h ?? 0)) * 60 + Number(min ?? 0)) * 60_000;
}

/** A gridpoint's `properties.skyCover.values`, as spans. */
export function parseSkyCover(json: unknown): CoverSpan[] {
  const values = (json as { properties?: { skyCover?: { values?: unknown } } } | null)?.properties?.skyCover?.values;
  if (!Array.isArray(values)) return [];
  const out: CoverSpan[] = [];
  for (const v of values) {
    const row = v as { validTime?: unknown; value?: unknown };
    if (typeof row.validTime !== "string" || typeof row.value !== "number") continue;
    const [at, dur] = row.validTime.split("/");
    const start = new Date(at);
    const ms = dur ? durationMs(dur) : null;
    if (Number.isNaN(start.getTime()) || ms === null) continue;
    out.push({ start, end: new Date(start.getTime() + ms), pct: row.value });
  }
  return out;
}

export function coverAt(spans: readonly CoverSpan[], t: Date): number | null {
  const s = spans.find((x) => x.start.getTime() <= t.getTime() && t.getTime() < x.end.getTime());
  return s ? s.pct : null;
}

/** The mean, hour by hour, over a span; null if the forecast misses any of it. */
export function meanCover(spans: readonly CoverSpan[], from: Date, to: Date): number | null {
  const vals: number[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += 60 * 60_000) {
    const v = coverAt(spans, new Date(t));
    if (v === null) return null;
    vals.push(v);
  }
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function skyWord(pct: number): string {
  if (pct <= 12.5) return "clear";
  if (pct <= 37.5) return "mostly clear";
  if (pct <= 62.5) return "partly cloudy";
  if (pct <= 87.5) return "mostly cloudy";
  return "cloudy";
}

/** Clear or mostly clear: enough sky for the aurora or the station. */
export function clearEnough(pct: number): boolean {
  return pct <= 37.5;
}

/**
 * "The forecast sky: mostly clear this evening, about 20 percent cloud
 * cover, then mostly cloudy after midnight, about 70 percent." Evening is
 * from dusk to the middle of the night, which is near midnight.
 */
export function cloudText(spans: readonly CoverSpan[] | null, n: Night, now: Date): string {
  if (!spans || spans.length === 0) return "No cloud forecast is available right now.";
  const mid = new Date((n.start.getTime() + n.end.getTime()) / 2);
  // Past the middle of the night, only the rest of it.
  if (now.getTime() >= mid.getTime()) {
    const rest = meanCover(spans, new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000), n.end);
    if (rest === null) return "No cloud forecast reaches the rest of tonight.";
    return `The forecast sky for the rest of the night: ${skyWord(rest)}, about ${Math.round(rest / 5) * 5} percent cloud cover.`;
  }
  const early = meanCover(spans, n.start, mid);
  const late = meanCover(spans, mid, n.end);
  const pct = (v: number) => `about ${Math.round(v / 5) * 5} percent`;
  if (early === null && late === null) return "No cloud forecast reaches tonight yet.";
  if (early === null) return `The forecast sky after midnight: ${skyWord(late!)}, ${pct(late!)} cloud cover.`;
  if (late === null) return `The forecast sky this evening: ${skyWord(early)}, ${pct(early)} cloud cover.`;
  if (skyWord(early) === skyWord(late)) {
    return `The forecast sky: ${skyWord(early)} all night, ${pct((early + late) / 2)} cloud cover.`;
  }
  return `The forecast sky: ${skyWord(early)} this evening, ${pct(early)} cloud cover, then ${skyWord(late)} after midnight, ${pct(late)}.`;
}
