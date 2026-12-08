/**
 * The Grid Explorer's mosaic layers, Hail size and Rotation track: their
 * words in each wording, and the reader's L, arrows and Enter, against the
 * Mayfield hail file at 03:24:36 UTC on 11 December 2021 (9:24 PM there)
 * from a made-up bucket, and a small rotation field made here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ArchiveIO } from "../src/radar/level3/archive";
import { RadarPictures } from "../src/radar/level3/pictures";
import type { Grib2Field } from "../src/radar/mrms/grib2";
import { mosaicExplainWords, mosaicWords, rotationScaleWords } from "../src/radar/mrms/layerWords";
import { MrmsFields, type MosaicSource, type MrmsState } from "../src/radar/mrms/source";
import { GridLayerReader, type ReadContext } from "../src/ui/mapnav/gridLayer";
import type { RadarSite } from "../src/core/radar/beam";

const T = Date.UTC(2021, 11, 11, 3, 24, 36);
const MAYFIELD = { lat: 36.74, lon: -88.64 };
const PAH: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
const mayfield = new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz"));
const KEY = "CONUS/MESH_00.50/20211211/MRMS_MESH_00.50_20211211-032436.grib2.gz";

/** A bucket with the one hail file, counting the fetches. */
function hailBucket() {
  const asked = { bytes: 0 };
  const io: ArchiveIO = {
    async text(url) {
      const prefix = new URL(url).searchParams.get("prefix")!;
      return `<ListBucketResult>${KEY.startsWith(prefix) ? `<Contents><Key>${KEY}</Key></Contents>` : ""}<IsTruncated>false</IsTruncated></ListBucketResult>`;
    },
    async bytes() {
      asked.bytes++;
      return mayfield;
    }
  };
  return { io, asked };
}

const ctx = (over: Partial<ReadContext> = {}): ReadContext => ({
  sites: [PAH], wording: "plain", now: new Date(T + 3 * 60_000), timeZone: "America/Chicago", stepMi: 1, ...over
});

const hailReader = (now = T + 3 * 60_000) => {
  const b = hailBucket();
  const fields = new MrmsFields({ io: b.io, now: () => now });
  return { reader: new GridLayerReader(new RadarPictures(), undefined, { mosaic: fields }), asked: b.asked };
};

/** Steps L from Rain and snow to `n` layers on. */
function stepTo(reader: GridLayerReader, n: number, c: ReadContext) {
  let r = reader.step(1, MAYFIELD, c);
  for (let i = 1; i < n; i++) r = reader.step(1, MAYFIELD, c);
  return r;
}

const value = (v: number) => ({ kind: "value" as const, value: v, at: MAYFIELD, miles: 0, bearingDeg: 0 });

test("the mosaic layers' words keep the number, in every wording", () => {
  assert.equal(mosaicWords("hail", value(44.5), "plain"), "Hail up to 1.75 inches, golf ball size");
  assert.equal(mosaicWords("hail", value(44.5), "plain", { estimated: true }), "Hail up to 1.75 inches, golf ball size, estimated");
  assert.equal(
    mosaicWords("hail", value(44.5), "both", { where: "2 miles southwest" }),
    "Hail up to 1.75 inches, 2 miles southwest, golf ball size (MESH 1.75 inches, 2 miles southwest)"
  );
  assert.equal(mosaicWords("hail", value(44.5), "radar"), "MESH 1.75 inches");
  assert.equal(mosaicWords("hail", value(44.5), "both"), "Hail up to 1.75 inches, golf ball size (MESH 1.75 inches)");
  assert.equal(mosaicWords("hail", value(14.5), "plain"), "Hail up to 0.5 inches");
  assert.equal(mosaicWords("hail", value(25.4), "plain"), "Hail up to 1 inch, quarter size");
  assert.equal(mosaicWords("hail", value(3), "both", { estimated: true }), "Hail under a quarter inch, estimated (MESH under 0.25 inches)");
  assert.equal(mosaicWords("hail", { kind: "none" }, "both"), "No hail (MESH none)");
  assert.equal(mosaicWords("hail", { kind: "no-coverage" }, "radar"), "No radar coverage here");
  assert.equal(mosaicWords("rotation", value(25), "plain"), "Strong rotation in the last hour, strength 25");
  assert.equal(mosaicWords("rotation", value(25), "radar"), "Rotation track 25");
  assert.equal(mosaicWords("rotation", value(37), "both"), "Very strong rotation in the last hour, strength 37 (rotation track 37)");
  assert.equal(mosaicWords("rotation", value(6), "plain"), "Very little rotation in the last hour, strength 6");
  assert.equal(mosaicWords("rotation", value(25), "plain", { where: "1 mile north" }), "Strong rotation 1 mile north in the last hour, strength 25");
  assert.equal(mosaicWords("rotation", { kind: "none" }, "plain"), "No rotation in the last hour");
  assert.equal(rotationScaleWords(), "Strength is the spin rate near the ground: under 10 is very little, 10 to 15 weak, 15 to 20 moderate, 20 to 30 strong, 30 or more very strong.");
  assert.ok(mosaicExplainWords("rotation", "plain").startsWith("The radar sees spin, not a tornado."));
  assert.ok(mosaicExplainWords("rotation", "both").startsWith("The radar sees spin, not a tornado."));
  assert.ok(!mosaicExplainWords("rotation", "radar").includes("tornado"), "radar terms only");
  assert.equal(mosaicExplainWords("hail", "radar"), "MESH is the maximum estimated size of hail.");
});

test("without a mosaic the layers aren't offered; with one, L reaches them after the radar's own", () => {
  const plain = new GridLayerReader(new RadarPictures());
  assert.ok(plain.step(-1, MAYFIELD, ctx()).now.startsWith("Correlation coefficient, 5 of 5"));
  const { reader } = hailReader();
  assert.equal(reader.step(-1, MAYFIELD, ctx()).now, "Rotation track, 7 of 7: getting NOAA's mosaic.");
});

test("L to Hail size fetches the file, then says it's estimated and reads Mayfield; arrows read what's held at once", async () => {
  const { reader, asked } = hailReader();
  const r = stepTo(reader, 5, ctx());
  assert.equal(r.now, "Hail size, 6 of 7: getting NOAA's mosaic.");
  assert.equal(
    await r.later,
    "Hail size is estimated from the radars. Here: Hail up to 0.5 inches, estimated. From all radars combined, NOAA's mosaic at 9:24 PM."
  );
  assert.deepEqual(reader.rows, { layer: "Hail size, NOAA mosaic at 9:24 PM", value: "Hail up to 0.5 inches, estimated." });
  // A mile south: held, so said now; the layer was named with the value
  // already, and "estimated" is said once after L, not at every press.
  const south = { lat: MAYFIELD.lat - 1 / 69, lon: MAYFIELD.lon };
  const b = reader.brief(south, ctx())!;
  assert.equal(b.later, null);
  assert.match(b.value, /^(Hail up to|Hail under|No hail)/);
  assert.ok(!b.value.includes("estimated"));
  assert.equal(reader.brief(MAYFIELD, ctx())!.value, "Hail up to 0.5 inches.");
  assert.equal(asked.bytes, 1, "the file is fetched once");
  // L again with the window held is said at once; told before, so shorter.
  reader.step(1, MAYFIELD, ctx());
  const back = reader.step(-1, MAYFIELD, ctx());
  assert.equal(back.now, "Hail size, 6 of 7, NOAA's mosaic at 9:24 PM. Here: Hail up to 0.5 inches, estimated.");
  assert.equal(reader.picture(), null, "not drawn yet");
  assert.equal(reader.time("older", MAYFIELD, ctx()).now, "Past scans aren't held for the mosaic layers; L chooses another.");
});

test("the cursor's box grows with the step, and Enter says where in it the largest is", async () => {
  const { reader } = hailReader();
  await stepTo(reader, 5, ctx()).later;
  // Three miles each way reaches the 0.75-inch hail southwest of town.
  const wide = ctx({ stepMi: 5, wording: "both" });
  const f = reader.full(MAYFIELD, wide)!;
  assert.equal(f.later, null);
  assert.match(
    f.now,
    /^Hail size: Hail up to 0\.75 inches, penny size \(MESH 0\.75 inches\)\. The largest within 2\.5 miles of the cursor is [\d.]+ miles? [a-z-]+ of it\. Hail size is estimated from the radars\. MESH is the maximum estimated size of hail\. From all radars combined, NOAA's mosaic at 9:24 PM, 3 minutes ago\.$/
  );
});

test("an old file says its age; none current, and a replay before the archive, say why there's no value", async () => {
  const { reader } = hailReader(T + 12 * 60_000);
  const old = ctx({ now: new Date(T + 12 * 60_000) });
  const r = stepTo(reader, 5, old);
  assert.match((await r.later)!, /Here: Hail up to 0\.5 inches, estimated\. Mosaic 12 minutes old\. From/);
  // An arrow after L doesn't say it again, nor until the file is 10 minutes older.
  assert.equal(reader.brief(MAYFIELD, old)!.value, "Hail up to 0.5 inches.");
  assert.equal(reader.brief(MAYFIELD, ctx({ now: new Date(T + 22 * 60_000) }))!.value, "Hail up to 0.5 inches. Mosaic 22 minutes old.");

  const { reader: behind } = hailReader(T + 20 * 60_000);
  const n = stepTo(behind, 5, ctx({ now: new Date(T + 20 * 60_000) }));
  assert.equal(await n.later, "No current file from NOAA's mosaic.");
  assert.deepEqual(behind.rows, { layer: "Hail size, no mosaic file", value: "No current file from NOAA's mosaic." });

  const b = hailBucket();
  const replay = new GridLayerReader(new RadarPictures(), undefined, {
    replay: { name: "Joplin", site: PAH }, layer: "hail", mosaic: new MrmsFields({ io: b.io, now: () => Date.UTC(2026, 11, 8) })
  });
  const at = new Date(Date.UTC(2011, 4, 22, 22, 40));
  const full = replay.full(MAYFIELD, ctx({ now: at }))!;
  assert.equal(await full.later, "Hail size: No mosaic: NOAA's is kept from October 2020 on.");
});

test("a replay reads the mosaic at its time, without an age", async () => {
  const b = hailBucket();
  const reader = new GridLayerReader(new RadarPictures(), undefined, {
    replay: { name: "Mayfield", site: PAH }, layer: "hail", mosaic: new MrmsFields({ io: b.io, now: () => Date.UTC(2026, 11, 8) })
  });
  const c = ctx({ now: new Date(T + 4 * 60_000) });
  const f = reader.full(MAYFIELD, c)!;
  assert.equal(f.now, "Hail size: getting NOAA's mosaic.");
  assert.equal(
    await f.later,
    "Hail size: Hail up to 0.5 inches. The largest within 0.5 miles of the cursor is 0.5 miles northwest of it. " +
      "Hail size is estimated from the radars. From all radars combined, NOAA's mosaic at 9:24 PM, in the Mayfield replay."
  );
  // The hours are over, so their listing is kept and the next read is at once.
  const now = reader.brief(MAYFIELD, c)!;
  assert.equal(now.later, null);
  assert.equal(reader.rows.layer, "Hail size, NOAA mosaic at 9:24 PM, the Mayfield replay");
});

/** A rotation field 0.01° a point around Mayfield, 25 at its centre. */
function rotationField(): Grib2Field {
  const values = new Float32Array(41 * 41);
  values[20 * 41 + 20] = 25;
  return {
    time: T, discipline: 209, category: 3, parameter: 0,
    grid: { ni: 41, nj: 41, lat1: MAYFIELD.lat + 0.2, lon1: MAYFIELD.lon - 0.2, di: 0.01, dj: 0.01, northFirst: true },
    row0: 0, col0: 0, rows: 41, cols: 41, values
  };
}

test("Rotation track says the spin sentence when chosen and on Enter, in plain and both, and not in radar terms", () => {
  const ready: MrmsState = { state: "ready", field: rotationField() };
  const fake: MosaicSource = { peek: () => ready, load: async () => ready, loadAt: async () => ready };
  const reader = new GridLayerReader(new RadarPictures(), undefined, { mosaic: fake, layer: "hail" });
  const plain = reader.step(1, MAYFIELD, ctx());
  assert.equal(
    plain.now,
    "Rotation track, 7 of 7, from all radars combined, NOAA's mosaic at 9:24 PM. The radar sees spin, not a tornado. Here: Strong rotation in the last hour, strength 25."
  );
  const full = reader.full(MAYFIELD, ctx()).now;
  assert.ok(full.includes("The radar sees spin, not a tornado."));
  assert.ok(full.includes("The largest within 0.5 miles of the cursor is at the cursor."));
  const radar = new GridLayerReader(new RadarPictures(), undefined, { mosaic: fake, layer: "hail" });
  const r = radar.step(1, MAYFIELD, ctx({ wording: "radar" }));
  assert.equal(r.now, "Rotation track, 7 of 7, from all radars combined, NOAA's mosaic at 9:24 PM. Here: Rotation track 25.");
  assert.ok(!radar.full(MAYFIELD, ctx({ wording: "radar" })).now.includes("tornado"));
});
