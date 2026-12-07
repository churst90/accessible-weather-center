/**
 * The Level III reader against real files: the Paducah radar's scan at
 * 03:23:49 UTC on 11 December 2021, as the Mayfield tornado crossed its
 * south side, and a quiet St. Louis scan with nothing to report.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";

const fixture = (name: string) => readFileSync(`tests/fixtures/level3/${name}`);
const mayfield = (product: string) => {
  const p = readLevel3(fixture(`PAH_${product}_2021_12_11_03_23_49`));
  assert.ok(p, `${product} should read`);
  return p;
};

test("every Mayfield product reads with Paducah's position and the scan's start time", () => {
  for (const [product, code] of [["NST", 58], ["NHI", 59], ["NTV", 61], ["NSS", 62], ["NMD", 141]] as const) {
    const p = mayfield(product);
    assert.equal(p.code, code, product);
    assert.deepEqual(p.radar, { lat: 37.068, lon: -88.772, heightFt: 505 }, product);
    assert.equal(p.scanTime.toISOString(), "2021-12-11T03:23:49.000Z", product);
    assert.equal(p.vcp, 212, product);
    assert.equal(p.mode, 2, product);
  }
});

test("the TVS table carries both of the Mayfield storm's vortex signatures", () => {
  const lines = mayfield("NTV").tabular.flat();
  assert.ok(lines.includes("  TVS    W0   172/ 22    89   118   166/ 5.7   >20.0  < 1.6/ 21.6   127/ 5.7"));
  assert.ok(lines.includes("  TVS    W0   168/ 23    46    42    76/ 2.5   >16.6  < 1.7/ 18.3    53/ 2.5"));
});

test("the mesocyclone table and its map labels both read", () => {
  const p = mayfield("NMD");
  assert.ok(p.tabular[0].includes(" 597  170/ 22 12  W0  18   14  < 2   >38  100       9     82  Y  254/ 37  8043"));
  assert.equal(p.graphic[0][0], " CIR STMID 597    W0 796    H5 267    H5 745    P0");
});

test("storm structure, a text-only product, reads all seven pages", () => {
  const p = mayfield("NSS");
  assert.equal(p.tabular.length, 7);
  assert.ok(p.tabular[0].includes("     W0      156/ 18    < 1.1   >39.3          60             63       27.2"));
  assert.deepEqual(p.graphic, []);
});

test("storm tracking and hail have their tables over several pages", () => {
  assert.equal(mayfield("NST").tabular.length, 5);
  assert.ok(mayfield("NST").tabular[0].includes("  W0     156/ 18   240/ 50     120/ 21    99/ 29    87/ 40    81/ 51    0.7/ 0.9"));
  assert.ok(mayfield("NHI").tabular[0].includes("        W0             100                  100                 2.00"));
});

test("a quiet scan reads, with nothing in it", () => {
  const nmd = readLevel3(fixture("LSX_NMD_2026_12_07_00_41_45"));
  assert.ok(nmd);
  assert.equal(nmd.code, 141);
  assert.deepEqual(nmd.tabular, []);
  assert.equal(nmd.scanTime.toISOString(), "2026-12-07T00:41:45.000Z");

  const ntv = readLevel3(fixture("LSX_NTV_2026_12_07_00_41_45"));
  assert.ok(ntv);
  assert.equal(ntv.graphic[0][0].trim(), "NO TVS/ETVS");
});

test("garbage, truncation and empty input are a null, never a throw", () => {
  assert.equal(readLevel3(new Uint8Array(0)), null);
  assert.equal(readLevel3(new TextEncoder().encode("SDUS63 KPAH 110323\r\r\nNTVPAH\r\r\nnot a product at all, just text that runs on")), null);
  const whole = fixture("PAH_NTV_2021_12_11_03_23_49");
  for (const cut of [40, 150, 400, 1500, whole.length - 10]) {
    assert.doesNotThrow(() => readLevel3(whole.subarray(0, cut)), `cut at ${cut}`);
    assert.equal(readLevel3(whole.subarray(0, cut)), null, `cut at ${cut}`);
  }
});

test("an ArrayBuffer reads the same as a byte view of it", () => {
  const bytes = fixture("PAH_NMD_2021_12_11_03_23_49");
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  assert.deepEqual(readLevel3(copy), readLevel3(bytes));
});
