import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * High contrast is a set of overrides keyed on body[data-contrast="high"].
 * The colour variables reach whatever uses them, but a skin rule that paints
 * a fixed colour (a header band, a ticker, a chip) is untouched unless an
 * override names its class, and there were about sixty of those. This test
 * finds every rule that sets a fixed colour, background or border colour,
 * and fails unless a high-contrast rule names the same class (and the same
 * pseudo-element, for ::before bands) or the class is allowed below.
 */

const CSS = readFileSync(join(process.cwd(), "src/ui/weatherscan/weatherscan.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const PAINT = new Set(["color", "background", "background-color", "background-image", "border-color"]);
const FIXED = /#[0-9a-f]{3,8}\b|rgba?\(|\b(white|black|red|orange|yellow|pink)\b/i;

/** Classes whose fixed colours are data, or handled another way, each with
 *  the reason. Empty for now: the precipitation ramp's colours are inline
 *  styles, which this does not see, and its borders are `border`, not
 *  `border-color`. */
const ALLOWED: Record<string, string> = {};

interface Rule { selector: string; body: string }

function rules(): Rule[] {
  const out: Rule[] = [];
  for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    if (selector.startsWith("@") || /^(\d+%|from|to)\b/.test(selector) || selector.startsWith(":root")) continue;
    out.push({ selector, body: m[2] });
  }
  return out;
}

function paintsFixed(body: string): boolean {
  return body.split(";").some((decl) => {
    const i = decl.indexOf(":");
    if (i < 0) return false;
    const prop = decl.slice(0, i).trim();
    const value = decl.slice(i + 1);
    // var(--x, #fff) falls back to a fixed colour only when the var is unset.
    const head = value.replace(/var\([^)]*\)/g, "");
    return PAINT.has(prop) && FIXED.test(head);
  });
}

/** The class an element selector paints, with its pseudo-element if any. */
function subject(selector: string): string | null {
  const compounds = selector.trim().split(/\s+|\s*>\s*|\s*\+\s*|\s*~\s*/).filter(Boolean);
  for (let i = compounds.length - 1; i >= 0; i--) {
    const cls = compounds[i].match(/\.([\w-]+)/);
    if (!cls) continue;
    const pseudo = compounds[compounds.length - 1].match(/::?(before|after)\b/);
    return pseudo ? `${cls[1]}::${pseudo[1]}` : cls[1];
  }
  return null;
}

test("every fixed colour a skin paints has a high-contrast override", () => {
  const all = rules();
  const hc = all.filter((r) => r.selector.includes('data-contrast="high"')).map((r) => r.selector).join("\n");
  const covered = (s: string) => {
    const [cls, pseudo] = s.split("::");
    const re = pseudo
      ? new RegExp(`\\.${cls}::?${pseudo}\\b`)
      : new RegExp(`\\.${cls}(?![\\w-])(?!::?(before|after))`);
    return re.test(hc);
  };
  const missing = new Set<string>();
  for (const r of all) {
    if (r.selector.includes("data-contrast") || !paintsFixed(r.body)) continue;
    for (const part of r.selector.split(",")) {
      const s = subject(part);
      if (s && !(s.split("::")[0] in ALLOWED) && !covered(s)) missing.add(s);
    }
  }
  assert.deepEqual([...missing].sort(), [], "classes with fixed colours and no high-contrast override");
});

test("the coverage check sees the rules it is meant to", () => {
  // Guards the parser: if it silently matched nothing, the test above would pass.
  assert.equal(subject('body[data-theme="ws4000-v2"] .ws-header::before'), "ws-header::before");
  assert.equal(subject(".ws-travel-header > th"), "ws-travel-header");
  assert.equal(subject(".ws-readout-row th"), "ws-readout-row");
  assert.ok(paintsFixed("background: rgba(0, 0, 0, 0.5)"));
  assert.ok(!paintsFixed("color: var(--ws-text, #fff)"));
  assert.ok(rules().filter((r) => paintsFixed(r.body)).length > 60);
});
