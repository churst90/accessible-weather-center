/**
 * The MRMS GRIB2 reader against a real file, the mosaic's hail size (MESH)
 * at 03:24:36 UTC on 11 December 2021 as the Mayfield storm crossed western
 * Kentucky (its values checked against Python's PNG reader), and against
 * small files made here for every PNG row filter and pixel size.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync, gzipSync } from "node:zlib";
import { readGrib2, readGrib2Header, valueAt, windowOf } from "../src/radar/mrms/grib2";

const mayfieldFile = () => new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz"));
const MAYFIELD_BOX = { north: 37.5, south: 36, west: -89.5, east: -87.5 };
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-4, `${a} should be ${b}`);

test("the Mayfield hail file reads its time, parameter and the CONUS grid", async () => {
  const { gunzipSync } = await import("node:zlib");
  const h = readGrib2Header(new Uint8Array(gunzipSync(mayfieldFile())));
  assert.ok(h);
  assert.equal(new Date(h.time).toISOString(), "2021-12-11T03:24:36.000Z");
  assert.deepEqual([h.discipline, h.category, h.parameter], [209, 3, 28]);
  assert.deepEqual(h.grid, { ni: 7000, nj: 3500, lat1: 54.995, lon1: -129.995, di: 0.01, dj: 0.01, northFirst: true });
});

test("a window around Mayfield keeps just those points, with the storm's hail where it fell", async () => {
  const f = await readGrib2(mayfieldFile(), MAYFIELD_BOX, true);
  assert.ok(f);
  assert.deepEqual([f.row0, f.col0, f.rows, f.cols], [1749, 4049, 152, 202]);
  near(valueAt(f, 36.725, -88.735), 24.9);
  near(valueAt(f, 36.74, -88.64), 14.5);
  assert.equal(Math.max(...f.values), f.values[(1827 - f.row0) * f.cols + (4126 - f.col0)], "the largest is just west of town");
  assert.equal(valueAt(f, 40, -88.64), null, "outside the window");
  // MRMS's own sentinels are kept for the caller: no hail is -1, no radar -3.
  assert.ok(f.values.every((v) => v >= 0 || v === -1 || v === -3));
});

test("the whole grid reads the same values as the window", async () => {
  const [all, win] = await Promise.all([readGrib2(mayfieldFile(), undefined, true), readGrib2(mayfieldFile(), MAYFIELD_BOX, true)]);
  assert.ok(all && win);
  assert.equal(all.values.length, 7000 * 3500);
  for (const [lat, lon] of [[36.725, -88.735], [36.74, -88.64], [37.2, -87.9]]) assert.equal(valueAt(all, lat, lon), valueAt(win, lat, lon));
});

// ---- Files made here ----

/** PNG row filters, done as an encoder would, so the reader has to undo each. */
function filterRow(type: number, raw: Uint8Array, prev: Uint8Array, bpp: number): Uint8Array {
  const out = new Uint8Array(raw.length + 1);
  out[0] = type;
  for (let i = 0; i < raw.length; i++) {
    const a = i >= bpp ? raw[i - bpp] : 0;
    const b = prev[i];
    const c = i >= bpp ? prev[i - bpp] : 0;
    const p = a + b - c;
    const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
    const pred = [0, a, b, (a + b) >> 1, paeth][type];
    out[i + 1] = (raw[i] - pred) & 0xff;
  }
  return out;
}

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
/** Sign and magnitude, as GRIB2 writes signed numbers. */
const sm16 = (n: number) => be16((n < 0 ? 0x8000 : 0) | Math.abs(n));
const sm32 = (n: number) => be32(((n < 0 ? 0x80000000 : 0) | Math.abs(n)) >>> 0);

function chunk(type: string, data: number[] | Uint8Array): number[] {
  return [...be32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
}

function section(num: number, body: number[]): number[] {
  return [...be32(body.length + 5), num, ...body];
}

interface Made {
  ni: number;
  nj: number;
  bits: 4 | 8 | 16;
  packed: number[][];
  ref?: number;
  binScale?: number;
  decScale?: number;
  southFirst?: boolean;
}

function makeGrib2({ ni, nj, bits, packed, ref = 0, binScale = 0, decScale = 0, southFirst = false }: Made): Uint8Array {
  const rowBytes = Math.ceil((ni * bits) / 8);
  const bpp = Math.max(1, bits >> 3);
  let prev = new Uint8Array(rowBytes);
  const rows: number[] = [];
  packed.forEach((xs, r) => {
    const raw = new Uint8Array(rowBytes);
    xs.forEach((x, i) => {
      if (bits === 16) raw.set(be16(x), i * 2);
      else if (bits === 8) raw[i] = x;
      else raw[(i * 4) >> 3] |= x << (i % 2 ? 0 : 4);
    });
    rows.push(...filterRow(r % 5, raw, prev, bpp));
    prev = raw;
  });
  const z = deflateSync(Uint8Array.from(rows));
  // Two IDAT chunks, as a writer may split the stream anywhere.
  const cut = z.length >> 1;
  const png = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...be32(ni), ...be32(nj), bits, 0, 0, 0, 0]),
    ...chunk("IDAT", z.subarray(0, cut)),
    ...chunk("IDAT", z.subarray(cut)),
    ...chunk("IEND", [])
  ];
  const refBytes = new Uint8Array(new Float32Array([ref]).buffer).reverse();
  const s1 = section(1, [0, 161, 0, 0, 2, 1, 1, ...be16(2024), 5, 6, 21, 30, 15, 0, 0]);
  const s3 = section(3, [
    0, ...be32(ni * nj), 0, 0, ...be16(0),
    6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ...be32(ni), ...be32(nj), 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff,
    ...sm32(southFirst ? 30_000_000 : 40_000_000), ...sm32(-100_000_000), 0x30,
    ...sm32(southFirst ? 40_000_000 : 30_000_000), ...sm32(-90_000_000),
    ...be32(500_000), ...be32(1_000_000), southFirst ? 0x40 : 0
  ]);
  const s4 = section(4, [0, 0, ...be16(0), 7, 9]);
  const s5 = section(5, [...be32(ni * nj), ...be16(41), ...refBytes, ...sm16(binScale), ...sm16(decScale), bits, 0]);
  const s6 = section(6, [255]);
  const s7 = section(7, png);
  const body = [...s1, ...s3, ...s4, ...s5, ...s6, ...s7, 0x37, 0x37, 0x37, 0x37];
  const total = 16 + body.length;
  return Uint8Array.from([0x47, 0x52, 0x49, 0x42, 0, 0, 209, 2, 0, 0, 0, 0, ...be32(total), ...body]);
}

/** Rows that change in every direction, so a filter undone wrongly shows. */
const pattern = (ni: number, nj: number, max: number) =>
  Array.from({ length: nj }, (_, r) => Array.from({ length: ni }, (_, c) => (r * 37 + c * c * 11 + (r ^ c) * 5) % (max + 1)));

test("every row filter is undone, for 16, 8 and 4 bits a point", async () => {
  for (const [bits, max] of [[16, 65535], [8, 255], [4, 15]] as const) {
    const packed = pattern(9, 10, max);
    const f = await readGrib2(makeGrib2({ ni: 9, nj: 10, bits, packed }));
    assert.ok(f, `${bits} bits`);
    assert.deepEqual([...f.values], packed.flat(), `${bits} bits`);
  }
});

test("the packing's reference, binary and decimal scales, negative ones too", async () => {
  const packed = [[0, 1, 2, 3]];
  const f = await readGrib2(makeGrib2({ ni: 4, nj: 1, bits: 8, packed, ref: -300, binScale: 1, decScale: 1 }));
  assert.ok(f);
  assert.deepEqual([...f.values], [-30, -29.8, -29.6, -29.4].map(Math.fround));
  const g = await readGrib2(makeGrib2({ ni: 4, nj: 1, bits: 8, packed, ref: 2, binScale: -1, decScale: -1 }));
  assert.deepEqual([...g!.values], [20, 25, 30, 35]);
});

test("a window and a point, with the rows running north to south or south to north", async () => {
  const packed = pattern(21, 21, 255);
  // North first: 40°N at the top, 30°N at the bottom, half a degree apart east to west, one north to south.
  const n = await readGrib2(makeGrib2({ ni: 21, nj: 21, bits: 8, packed }), { north: 38, south: 36, west: -99, east: -98 });
  assert.ok(n);
  assert.deepEqual([n.row0, n.rows, n.col0, n.cols], [2, 3, 2, 3]);
  assert.equal(valueAt(n, 37, -98.5), packed[3][3]);
  const s = await readGrib2(makeGrib2({ ni: 21, nj: 21, bits: 8, packed, southFirst: true }), { north: 38, south: 36, west: -99, east: -98 });
  assert.ok(s);
  assert.deepEqual([s.row0, s.rows], [6, 3]);
  assert.equal(valueAt(s, 37, -98.5), packed[7][3]);
  assert.equal(windowOf(s.grid, { north: 70, south: 60, west: -99, east: -98 }), null, "north of the grid");
});

test("a gzipped file reads the same as the plain one", async () => {
  const plain = makeGrib2({ ni: 9, nj: 10, bits: 16, packed: pattern(9, 10, 65535) });
  assert.deepEqual([...(await readGrib2(gzipSync(plain), undefined, true))!.values], [...(await readGrib2(plain))!.values]);
});

test("files it can't read are nulls, not throws", async () => {
  const good = makeGrib2({ ni: 9, nj: 10, bits: 8, packed: pattern(9, 10, 255) });
  const notPacked = good.slice();
  // Section 5's template, made 5.0 (simple packing), which MRMS doesn't use.
  const s5 = good.findIndex((_, i) => good[i + 4] === 5 && good[i + 9] === 0 && good[i + 10] === 41);
  notPacked[s5 + 10] = 0;
  for (const [name, bytes, gz] of [
    ["empty", new Uint8Array(0), false],
    ["not GRIB", new TextEncoder().encode("<html>Not found</html>"), false],
    ["cut short", good.subarray(0, good.length - 40), false],
    ["cut in the PNG's rows", good.subarray(0, good.length - 60), false],
    ["another packing", notPacked, false],
    ["not gzip", good, true]
  ] as const) {
    assert.equal(await readGrib2(bytes, undefined, gz), null, name);
  }
  assert.equal(readGrib2Header(new Uint8Array(0)), null);
  assert.equal(readGrib2Header(notPacked), null);
});
