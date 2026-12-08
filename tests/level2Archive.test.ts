/**
 * Level II, the radar's full-detail data, from the NEXRAD archive: a 20°
 * sector of the Springfield radar's 22:43:51 UTC volume as the Joplin
 * tornado crossed the city (22 May 2011, before dual-pol), and of the
 * Twin Lakes radar's 20:12:32 volume as the Moore tornado crossed I-44
 * (20 May 2013). Both are gzip around the plain messages, as the archive
 * keeps them; the bzip2-records file is Joplin's sector in the layout of
 * newer files.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel2, readLevel2File } from "../src/radar/level2/archive2";
import { debrisOn, findCouplets } from "../src/radar/level3/couplets";
import { boxValue } from "../src/radar/level3/radial";
import { haversineMiles } from "../src/core/radar/TileMath";

const DIR = "tests/fixtures/level2";
const file = (name: string) => new Uint8Array(readFileSync(`${DIR}/${name}`));
const JOPLIN = { lat: 37.06, lon: -94.5 };
const MOORE_I44 = { lat: 35.31, lon: -97.56 };

test("Joplin: the volume's radar, time and lowest tilts, with no correlation coefficient before dual-pol", async () => {
  const v = await readLevel2File(file("KSGF20110522_224348_V03.gz"));
  assert.ok(v);
  assert.equal(v.site, "KSGF");
  assert.equal(v.scanTime.toISOString(), "2011-05-22T22:43:51.000Z");
  assert.ok(Math.abs(v.radar.lat - 37.2353) < 0.001 && Math.abs(v.radar.lon + 93.4003) < 0.001);
  const [low] = v.tilts;
  assert.equal(low.elevationDeg, 0.5);
  assert.equal(low.cc, null);
  const { reflectivity, velocity } = low;
  assert.ok(reflectivity && velocity);
  assert.equal(velocity.kind, "velocity");
  assert.equal(velocity.binKm, 0.25);
  assert.equal(velocity.starts.length, 40, "half-degree radials over the sector");
  assert.ok(Math.abs(velocity.widths[0] - 0.5) < 1e-6);
  // The split cut: reflectivity from the long-range sweep, velocity from the Doppler one.
  assert.ok(reflectivity.bins > velocity.bins);
  assert.ok(velocity.lookup[2600] >= 0 && velocity.lookup[2000] === -1, "only the sector's tenths of a degree");
});

test("Joplin: the tornado's couplet is found in the city from the full-detail velocity", async () => {
  const v = (await readLevel2File(file("KSGF20110522_224348_V03.gz")))!;
  const [c] = findCouplets(v.tilts[0].velocity!, { near: [JOPLIN], withinMi: 10 });
  assert.ok(c);
  assert.ok(haversineMiles(c.centre, JOPLIN) < 1.5, `${c.centre.lat}, ${c.centre.lon}`);
  assert.ok(Math.abs(c.rangeMi - 62) < 1);
  // Folded at the Nyquist velocity, 65 knots here, until it's dealiased: the real winds were stronger.
  assert.ok(c.vrotKt >= 60);
});

test("Moore: correlation coefficient from the dual-pol sweep, and the debris it shows to at least the fourth tilt", async () => {
  const v = (await readLevel2File(file("KTLX20130520_201229_V06.gz")))!;
  assert.equal(v.site, "KTLX");
  assert.equal(v.scanTime.toISOString(), "2013-05-20T20:12:32.000Z");
  assert.deepEqual(v.tilts.slice(0, 4).map((t) => t.elevationDeg), [0.5, 0.9, 1.4, 1.8]);
  assert.ok(v.tilts.slice(0, 4).every((t) => t.cc && t.velocity && t.reflectivity));
  const cc = v.tilts[0].cc!;
  assert.equal(cc.kind, "cc");
  const sample = boxValue(cc, 0, 100);
  assert.ok(sample.kind !== "value" || (sample.value > 0 && sample.value <= 1.06), "a ratio");

  const [c] = findCouplets(v.tilts[0].velocity!, { near: [MOORE_I44], withinMi: 3 });
  assert.ok(c);
  assert.ok(haversineMiles(c.centre, MOORE_I44) < 1);
  const debris = debrisOn(c, v.tilts.slice(0, 4));
  assert.ok(debris);
  assert.equal(debris.confidence, "seen");
  assert.ok(debris.minCc <= 0.25, String(debris.minCc));
  assert.equal(debris.tiltsShowing, debris.tiltsRead);
  assert.equal(debris.tiltsRead, 4);
});

test("files in bzip2 records read the same as the plain ones", async () => {
  const plain = (await readLevel2File(file("KSGF20110522_224348_V03.gz")))!;
  const records = readLevel2(file("KSGF20110522_224348_bz2records"));
  assert.ok(records);
  assert.equal(records.scanTime.getTime(), plain.scanTime.getTime());
  assert.equal(records.tilts.length, plain.tilts.length);
  assert.deepEqual(records.tilts[0].velocity!.levels, plain.tilts[0].velocity!.levels);
});

test("anything else is a null, not a throw", async () => {
  assert.equal(readLevel2(new Uint8Array(0)), null);
  assert.equal(readLevel2(new TextEncoder().encode("<?xml version=\"1.0\"?><Error>NoSuchKey</Error>".padEnd(200))), null);
  assert.equal(await readLevel2File(new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3])), null, "broken gzip");
  const cut = file("KSGF20110522_224348_bz2records").slice(0, 2000);
  assert.equal(readLevel2(cut), null, "a bzip2 record cut short");
  const header = file("KSGF20110522_224348_bz2records").slice(0, 24);
  assert.equal(readLevel2(header), null);
});
