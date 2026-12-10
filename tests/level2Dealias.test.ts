/**
 * Unfolding Level II velocity (dealias.ts): a made-up sweep with a known
 * answer, folded at a Nyquist velocity of 50 knots, and the real Joplin and
 * Moore sweeps, whose couplets' sides were past theirs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dealias } from "../src/radar/level2/dealias";
import { readLevel2File } from "../src/radar/level2/archive2";
import { findCouplets } from "../src/radar/level3/couplets";
import { radialLookup, SR_VELOCITY, type RadialField } from "../src/radar/level3/radial";

const VN = 50;
const R = 90;
const B = 200;

/** 30 knots of wind from the south-southwest, and a vortex of 90 knots at radial 45, box 100. */
function truth(r: number, b: number): number {
  const wind = 30 * Math.cos(((r + 0.5 - 200) * Math.PI) / 180);
  const dx = r - 45;
  const dy = b - 100;
  const d = Math.hypot(dx, dy);
  if (d === 0) return wind;
  const spin = d <= 4 ? (90 * d) / 4 : (90 * 4) / d;
  return wind + (spin * dx) / d;
}

const folded = (x: number) => ((((x + VN) % (2 * VN)) + 2 * VN) % (2 * VN)) - VN;

function field(at: (r: number, b: number) => number | null): RadialField {
  const values = new Float32Array(256).fill(NaN);
  for (let l = 2; l < 256; l++) values[l] = -60 + (l - 2) * 0.5;
  const levels = new Uint8Array(R * B);
  for (let r = 0; r < R; r++) {
    for (let b = 0; b < B; b++) {
      const x = at(r, b);
      levels[r * B + b] = x === null ? 0 : 2 + Math.round((x + 60) / 0.5);
    }
  }
  const starts = Float32Array.from({ length: R }, (_, r) => r);
  const widths = new Float32Array(R).fill(1);
  return {
    kind: "velocity",
    code: SR_VELOCITY,
    radar: { lat: 35, lon: -97, heightFt: 1200 },
    scanTime: new Date(0),
    elevationDeg: 0.5,
    bins: B,
    binKm: 0.25,
    starts,
    widths,
    levels,
    values,
    lookup: radialLookup(starts, widths)
  };
}

const at = (f: RadialField, r: number, b: number) => f.values[f.levels[r * f.bins + b]];

test("a folded vortex comes back as it was, both sides past the Nyquist", () => {
  const raw = field((r, b) => folded(truth(r, b)));
  const out = dealias(raw, VN);
  let close = 0;
  for (let r = 0; r < R; r++) for (let b = 0; b < B; b++) if (Math.abs(at(out, r, b) - truth(r, b)) <= 1.5) close++;
  assert.ok(close / (R * B) > 0.99, `${close} of ${R * B} within 1.5 knots`);
  // The vortex's sides, 4 boxes either side of its centre across the beam.
  assert.ok(Math.abs(at(out, 41, 100) - truth(41, 100)) <= 1.5, String(at(out, 41, 100)));
  assert.ok(Math.abs(at(out, 49, 100) - truth(49, 100)) <= 1.5, String(at(out, 49, 100)));
  assert.ok(truth(49, 100) > VN && truth(41, 100) < -VN, "the test's sides are folded");
});

test("nothing folded, nothing changed; empty boxes stay empty, and no Nyquist leaves it alone", () => {
  const calm = (r: number, b: number) => (b < 10 ? null : 20 * Math.sin(r / 20));
  const raw = field(calm);
  const out = dealias(raw, VN);
  for (let r = 0; r < R; r += 7) {
    for (let b = 0; b < B; b += 13) {
      const want = calm(r, b);
      if (want === null) assert.equal(out.levels[r * B + b], 0);
      else assert.ok(Math.abs(at(out, r, b) - want) <= 1, `${r},${b}: ${at(out, r, b)} for ${want}`);
    }
  }
  assert.equal(dealias(raw, 0), raw);
});

test("a field with no folds needs no unfolding, and a single region is returned as it is", () => {
  const raw = field(() => 5);
  assert.equal(dealias(raw, VN), raw);
});

test("the real couplets, unfolded: Joplin's outbound side and Moore's inbound past their Nyquist", async () => {
  const joplin = (await readLevel2File(new Uint8Array(readFileSync("tests/fixtures/level2/KSGF20110522_224348_V03.gz"))))!;
  assert.equal(Math.round(joplin.tilts[0].nyquistKt!), 65);
  const [j] = findCouplets(joplin.tilts[0].velocity!, { near: [{ lat: 37.06, lon: -94.5 }], withinMi: 10 });
  assert.ok(j.outbound.kt > 65, String(j.outbound.kt));
  assert.ok(j.vrotKt > 65, String(j.vrotKt));

  const moore = (await readLevel2File(new Uint8Array(readFileSync("tests/fixtures/level2/KTLX20130520_201229_V06.gz"))))!;
  assert.equal(Math.round(moore.tilts[0].nyquistKt!), 51);
  const [m] = findCouplets(moore.tilts[0].velocity!, { near: [{ lat: 35.31, lon: -97.56 }], withinMi: 3 });
  assert.ok(m.inbound.kt < -100, String(m.inbound.kt));
  assert.ok(m.vrotKt > 75, String(m.vrotKt));
});
