/**
 * The radar's pictures against real files: the Paducah radar's lowest sweep
 * at 03:29:39 UTC on 11 December 2021, as the Mayfield tornado crossed its
 * south side, and our bzip2 against streams the bzip2 program wrote.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { bunzip2 } from "../src/radar/level3/bzip2";
import { readLevel3 } from "../src/radar/level3/product";
import { vortexSignatures } from "../src/radar/level3/detections";
import { readRadial, sampleField, stormRelative, type RadialField } from "../src/radar/level3/radial";
import { destinationPoint } from "../src/core/radar/TileMath";
import type { LatLon } from "../src/core/types";

const bytes = (path: string) => new Uint8Array(readFileSync(`tests/fixtures/${path}`));
const mayfield = (product: string) => bytes(`level3/PAH_${product}_2021_12_11_03_29_39`);
const field = (product: string): RadialField => {
  const f = readRadial(mayfield(product));
  assert.ok(f, `${product} should read`);
  return f;
};
const TVS = vortexSignatures(readLevel3(mayfield("NTV"))!)[0].position.coord;

/** Every box within `mi` of `at`, by tenths of a mile. */
function around(f: RadialField, at: LatLon, mi: number): number[] {
  const out: number[] = [];
  for (let e = -mi; e <= mi; e += 0.1) {
    for (let n = -mi; n <= mi; n += 0.1) {
      if (Math.hypot(e, n) > mi) continue;
      const s = sampleField(f, destinationPoint(destinationPoint(at, 90, e), 0, n));
      if (s?.box.kind === "value") out.push(s.box.value);
    }
  }
  return out;
}

test("bzip2: several blocks, and streams back to back, as the bzip2 program wrote them", () => {
  const three = bunzip2(bytes("bzip2/three-blocks.bz2"));
  assert.ok(three);
  assert.equal(three.length, 260_000);
  assert.equal(createHash("sha256").update(three).digest("hex").slice(0, 16), "bebda1db9e269131");
  assert.equal(new TextDecoder().decode(bunzip2(bytes("bzip2/two.bz2"))!), "radar radar radar radar radar");
});

test("bzip2: a damaged or cut stream is a null, not an exception", () => {
  const good = bytes("bzip2/three-blocks.bz2");
  const bad = good.slice();
  bad[5000] ^= 0x10;
  assert.equal(bunzip2(bad), null, "the block's CRC catches it");
  assert.equal(bunzip2(good.slice(0, 6000)), null);
  assert.equal(bunzip2(new Uint8Array([0x42, 0x5a, 0x68])), null);
  assert.equal(bunzip2(new TextEncoder().encode("not bzip2 at all")), null);
});

test("the three pictures read with Paducah's position, the scan time, the sweep and the box size", () => {
  for (const [product, kind, code, bins, binKm] of [
    ["N0Q", "reflectivity", 94, 460, 1],
    ["N0U", "velocity", 99, 1200, 0.25],
    ["N0C", "cc", 161, 1200, 0.25]
  ] as const) {
    const f = field(product);
    assert.equal(f.kind, kind);
    assert.equal(f.code, code);
    assert.deepEqual(f.radar, { lat: 37.068, lon: -88.772, heightFt: 505 });
    assert.equal(f.scanTime.toISOString(), "2021-12-11T03:29:39.000Z");
    assert.equal(f.elevationDeg, 0.5);
    assert.equal(f.bins, bins);
    assert.equal(f.binKm, binKm);
    assert.equal(f.starts.length, 360);
    assert.ok([...f.lookup].every((r) => r >= 0), "the radials go all the way round");
  }
});

test("Mayfield: a tight couplet, a debris signature and a core under the radar's own TVS", () => {
  const v = around(field("N0U"), TVS, 1);
  assert.ok(Math.min(...v) <= -110, `toward the radar ${Math.min(...v)}`);
  assert.ok(Math.max(...v) >= 90, `away ${Math.max(...v)}`);
  assert.ok(Math.min(...around(field("N0C"), TVS, 1)) < 0.5, "correlation drops where debris is lofted");
  assert.ok(Math.max(...around(field("N0Q"), TVS, 2)) >= 60);
  const at = sampleField(field("N0U"), TVS)!;
  assert.ok(Math.abs(at.rangeMi - 23) < 0.1 && Math.abs(at.azimuthDeg - 155) < 0.1, "range and azimuth from the radar");
});

test("levels: nothing there, range folded, and values in the field's units", () => {
  const v = field("N0U");
  const boxCentre = (f: RadialField, i: number) => {
    const r = Math.floor(i / f.bins);
    const b = i % f.bins;
    return destinationPoint(f.radar, f.starts[r] + f.widths[r] / 2, ((b + 0.5) * f.binKm) / 1.609344);
  };
  assert.equal(sampleField(v, boxCentre(v, v.levels.indexOf(1)))?.box.kind, "folded");
  assert.equal(sampleField(v, boxCentre(v, v.levels.indexOf(0)))?.box.kind, "none");
  assert.equal(v.values[2].toFixed(1), (-63.5 * 1.943844).toFixed(1), "knots, toward the radar negative");
  const q = field("N0Q");
  assert.equal(q.values[2], -32);
  assert.equal(q.values[2 + 100], 18);
  const c = field("N0C");
  assert.ok(Math.abs(c.values[255] - 1.05) < 0.01 && Math.abs(c.values[2] - 0.208) < 0.001);
  assert.equal(sampleField(v, destinationPoint(v.radar, 90, 200)), null, "past the last box");
});

test("storm-relative: each radial less the storm motion along it", () => {
  const v = field("N0U");
  const s = stormRelative(v, { towardDeg: 60, kt: 50 });
  assert.equal(s.kind, "srv");
  const along = s.lookup[Math.round(60.5 * 10)];
  assert.ok(Math.abs(s.less![along] - 50) < 0.1, "a radial the storm moves along loses all of it");
  const across = s.lookup[Math.round(150.5 * 10)];
  assert.ok(Math.abs(s.less![across]) < 0.5, "across it, none");
  const back = s.lookup[Math.round(240.5 * 10)];
  assert.ok(Math.abs(s.less![back] + 50) < 0.1, "toward the radar, it's given back");
  const p = destinationPoint(v.radar, 60.5, 30);
  const a = sampleField(v, p)!;
  const b = sampleField(s, p)!;
  if (a.box.kind === "value" && b.box.kind === "value") assert.ok(Math.abs(a.box.value - 50 - b.box.value) < 0.1);
  assert.equal(v.less, undefined, "the velocity itself is left alone");
});

test("products that aren't pictures, or are cut short, are a null", () => {
  assert.equal(readRadial(mayfield("NTV")), null);
  assert.equal(readRadial(mayfield("N0S")), null, "the radar's own storm-relative is too coarse; it's made from velocity");
  assert.equal(readRadial(mayfield("N0U").slice(0, 2000)), null);
  assert.equal(readRadial(new Uint8Array(10)), null);
});
