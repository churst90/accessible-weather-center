/**
 * NOAA's mosaic layers on the map: the bands they're drawn in, the painter,
 * the key, the stamp and the description, and the reader's picture of them
 * for the map's area, against the Mayfield hail file and a small rotation
 * field made here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ArchiveIO } from "../src/radar/level3/archive";
import { RadarPictures } from "../src/radar/level3/pictures";
import { isMosaicMap, mapLayerDescription, mapLayerStamp, type MosaicMapLayer } from "../src/radar/level3/mapLayer";
import type { Grib2Field } from "../src/radar/mrms/grib2";
import { mosaicIndex, mosaicKey, mosaicKeyWords, mosaicPalette, paintMosaic } from "../src/radar/mrms/mosaicColors";
import { MrmsFields, type MosaicSource, type MrmsState } from "../src/radar/mrms/source";
import { lonToTileX, latToTileY } from "../src/core/radar/TileMath";
import { GridLayerReader, type ReadContext } from "../src/ui/mapnav/gridLayer";
import type { RadarSite } from "../src/core/radar/beam";

const T = Date.UTC(2021, 11, 11, 3, 24, 36);
const MAYFIELD = { lat: 36.74, lon: -88.64 };
const PAH: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
const KEY = "CONUS/MESH_00.50/20211211/MRMS_MESH_00.50_20211211-032436.grib2.gz";
const mayfield = new Uint8Array(readFileSync("tests/fixtures/mrms/MRMS_MESH_00.50_20211211-032436.grib2.gz"));
const TZ = "America/Chicago";

const ctx = (over: Partial<ReadContext> = {}): ReadContext => ({
  sites: [PAH], wording: "plain", now: new Date(T + 3 * 60_000), timeZone: TZ, stepMi: 1, ...over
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

test("the bands are the words': hail on the quarter inch said, rotation on the strength said", () => {
  assert.equal(mosaicIndex("hail", -1), -1, "no hail");
  assert.equal(mosaicIndex("hail", -3), -1, "no coverage");
  assert.equal(mosaicIndex("hail", 2), -1, "rounds to nothing");
  assert.equal(mosaicIndex("hail", 6.35), 0, "a quarter inch");
  assert.equal(mosaicIndex("hail", 19.05), 1, "three quarters");
  assert.equal(mosaicIndex("hail", 25.4), 2, "1 inch");
  assert.equal(mosaicIndex("hail", 44.45), 3, "1.75 inches");
  assert.equal(mosaicIndex("hail", 80), 4, "over 2.5 inches");
  assert.equal(mosaicIndex("rotation", 9.4), -1);
  assert.equal(mosaicIndex("rotation", 9.6), 0, "said as 10, weak");
  assert.equal(mosaicIndex("rotation", 19.6), 2, "said as 20, strong");
  assert.equal(mosaicIndex("rotation", 30), 3);
  assert.equal(mosaicPalette("hail", true).edges, true, "high contrast outlines every band");
  assert.equal(mosaicPalette("hail", false).edges, false);
});

test("the key, drawn and in words, names every band", () => {
  const hail = mosaicKey("hail");
  assert.equal(hail.title, "Hail size, inches, estimated");
  assert.deepEqual(hail.rows[0].swatches.map((s) => s.tick), ["0.25", "0.75", "1", "1.75", "2.5+"]);
  const rot = mosaicKey("rotation");
  assert.deepEqual(rot.rows.map((r) => r.label), ["Weak, 10 to 15", "Moderate, 15 to 20", "Strong, 20 to 30", "Very strong, 30 and over"]);
  assert.equal(rot.note, "Nothing under 10. Spin, not a tornado.");
  assert.match(mosaicKeyWords("rotation"), /^Rotation track strength: weak, 10 to 15, yellow;.* Nothing under 10 is drawn\.$/);
});

test("the painter draws the field where it is, and nothing where it has none", () => {
  const field = rotationField();
  const zoom = 9;
  const view = { zoom, minTx: lonToTileX(MAYFIELD.lon, zoom) - 0.5, minTy: latToTileY(MAYFIELD.lat, zoom) - 0.5, cols: 1, rows: 1, width: 256, height: 256 };
  const px = paintMosaic(field, view, mosaicPalette("rotation", false));
  const at = (x: number, y: number) => Array.from(px.slice((y * 256 + x) * 4, (y * 256 + x) * 4 + 4));
  assert.deepEqual(at(128, 128), [225, 0, 0, 210], "strong is red at the centre");
  assert.equal(at(10, 10)[3], 0, "nothing drawn where there's no spin");
});

test("the reader's map picture is the mosaic for the map's area, with its stamp and description", () => {
  const ready: MrmsState = { state: "ready", field: rotationField() };
  const asked: unknown[] = [];
  const fake: MosaicSource = {
    peek: (...a) => (asked.push(a), ready),
    load: async () => ready,
    loadAt: async () => ready
  };
  const reader = new GridLayerReader(new RadarPictures(), undefined, { mosaic: fake, layer: "rotation" });
  assert.equal(reader.picture(), null, "no map view given yet");
  const center = { lat: MAYFIELD.lat - 0.1, lon: MAYFIELD.lon };
  const pic = reader.picture({ center, name: "Mayfield" })!;
  assert.ok(isMosaicMap(pic));
  assert.equal(reader.picture(), pic, "the view is kept, and the picture with it");
  const now = new Date(T + 3 * 60_000);
  assert.deepEqual(mapLayerStamp(pic, now, TZ), { text: "Rotation track, NOAA mosaic, 9:24 PM, largest 25", old: null });
  assert.deepEqual(mapLayerStamp(pic, new Date(T + 12 * 60_000), TZ).old, "12 minutes old");
  assert.equal(
    mapLayerDescription(pic, "red-green", now, TZ),
    "Showing rotation track from NOAA's mosaic of all radars combined, the 9:24 PM file. " +
      "The largest rotation within 150 miles of Mayfield is strength 25, strong, 7 miles north of Mayfield. " +
      `${mosaicKeyWords("rotation")} The radar sees spin, not a tornado. The track is the strongest spin near the ground over the last hour.`
  );
  const quiet = { ...pic, peak: { kind: "none" } } as MosaicMapLayer;
  assert.match(mapLayerDescription(quiet, "red-green", now, TZ), /the 9:24 PM file\. No rotation within 150 miles of Mayfield in the last hour\. /);
});

test("the hail file is read once for the map's area, and the grid reads from it there", async () => {
  const counted = { bytes: 0, lists: 0 };
  const io: ArchiveIO = {
    async text(url) {
      counted.lists++;
      const prefix = new URL(url).searchParams.get("prefix")!;
      return `<ListBucketResult>${KEY.startsWith(prefix) ? `<Contents><Key>${KEY}</Key></Contents>` : ""}<IsTruncated>false</IsTruncated></ListBucketResult>`;
    },
    async bytes() {
      counted.bytes++;
      return mayfield;
    }
  };
  const fields = new MrmsFields({ io, now: () => T + 3 * 60_000 });
  const reader = new GridLayerReader(new RadarPictures(), undefined, { mosaic: fields, layer: "hail" });
  const view = { center: MAYFIELD, name: "Mayfield" };
  assert.equal(reader.picture(view), null, "not read yet");
  await reader.refresh(view);
  const pic = reader.picture(view)!;
  assert.ok(isMosaicMap(pic));
  assert.equal(mapLayerStamp(pic, new Date(T + 3 * 60_000), TZ).text, "Hail size, NOAA mosaic, 9:24 PM, largest 1 inch");
  assert.equal(
    mapLayerDescription(pic, "red-green", new Date(T + 3 * 60_000), TZ),
    "Showing hail size from NOAA's mosaic of all radars combined, the 9:24 PM file. " +
      "The largest hail size estimated within 150 miles of Mayfield is 1 inch, quarter size, 5 miles west of Mayfield. " +
      mosaicKeyWords("hail")
  );
  // The grid's read near the center is from the map's window: nothing more decoded or fetched.
  const b = reader.brief(MAYFIELD, ctx())!;
  assert.equal(b.later, null);
  assert.equal(b.value, "Hail up to 0.5 inches.");
  assert.equal(counted.bytes, 1);
});

test("a replay before the mosaic was kept leaves the map bare, and says why", async () => {
  const io: ArchiveIO = {
    async text() {
      return "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>";
    },
    async bytes() {
      throw new Error("nothing to fetch");
    }
  };
  const reader = new GridLayerReader(new RadarPictures(), undefined, {
    replay: { name: "Joplin", site: PAH }, layer: "hail", mosaic: new MrmsFields({ io, now: () => Date.UTC(2026, 11, 8) })
  });
  const view = { center: MAYFIELD, time: new Date(Date.UTC(2011, 4, 22, 22, 40)) };
  assert.equal(reader.picture(view), null);
  assert.equal(reader.pictureMissing(), null, "not known until it's looked for");
  await reader.refresh(view);
  assert.equal(reader.picture(view), null);
  assert.deepEqual(reader.pictureMissing(), {
    stamp: "Hail size, no mosaic file",
    description: "No hail size is drawn: NOAA's mosaic is kept from October 2020 on."
  });
});
