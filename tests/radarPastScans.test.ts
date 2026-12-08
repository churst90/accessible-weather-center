/**
 * The radar's past scans: the gateway's listing, the scans held from it, and
 * the Grid Explorer stepping back through them and looping the map. Real
 * scans: the Paducah radar at 03:23:49 and 03:29:39 UTC on 11 December
 * 2021, as the Mayfield tornado crossed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseScans, parseListing, PAST_SCANS, RadarHistory } from "../src/radar/level3/history";
import { RadarPictures } from "../src/radar/level3/pictures";
import { readRadial } from "../src/radar/level3/radial";
import { mapLayerDescription, mapLayerStamp, type MapLayer } from "../src/radar/level3/mapLayer";
import { GridLayerReader, type ReadContext } from "../src/ui/mapnav/gridLayer";
import type { RadarSite } from "../src/core/radar/beam";
import type { Level3FetchResult, Level3File } from "../src/radar/level3/fetch";

const PAH: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
const EARLY = "2021_12_11_03_23_49";
const LATE = "2021_12_11_03_29_39";
const bytes = (p: string, at: string) => new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${p}_${at}`));
/** Mayfield, in the couplet. */
const MAYFIELD = { lat: 36.74, lon: -88.64 };

/** The gateway's listing as Apache writes it. */
const row = (file: string, when: string) =>
  `<tr><td valign="top"><img src="/icons/unknown.gif" alt="[   ]"></td><td><a href="${file}">${file}</a></td><td align="right">${when}  </td><td align="right"> 34K</td><td>&nbsp;</td></tr>\n`;
const LISTING =
  `<html><head><title>Index of /SL.us008001/DF.of/DC.radar/DS.p99v0/SI.kpah</title></head><body><table>\n` +
  row("sn.0001", "11-Dec-2021 03:23") +
  row("sn.0002", "11-Dec-2021 03:29") +
  row("sn.0003", "11-Dec-2021 03:17") +
  row("sn.0200", "10-Dec-2021 22:04") +
  row("sn.last", "11-Dec-2021 03:29") +
  `</table></body></html>\n`;

/** sn.0001 and sn.0002 are the two scans; sn.0003 won't read. */
function gateway(calls: string[] = []) {
  const fileFor: Record<string, string | null> = { "sn.0001": EARLY, "sn.0002": LATE, "sn.last": LATE, "sn.0003": null };
  return async (_site: string, product: string, file: Level3File = "sn.last"): Promise<Level3FetchResult> => {
    calls.push(`${product} ${file}`);
    if (file === "") return { ok: true, changed: true, bytes: new TextEncoder().encode(LISTING), lastModified: null };
    const at = fileFor[file];
    if (at === undefined) return { ok: false, error: "404" };
    return { ok: true, changed: true, bytes: at ? bytes(product, at) : new Uint8Array(40), lastModified: null };
  };
}

test("the listing gives each past file and its time, newest first, without sn.last", () => {
  const listed = parseListing(LISTING);
  assert.deepEqual(listed.map((l) => l.file), ["sn.0002", "sn.0001", "sn.0003", "sn.0200"]);
  assert.equal(listed[0].time, Date.UTC(2021, 11, 11, 3, 29));
  assert.deepEqual(chooseScans(listed).map((l) => l.file), ["sn.0002", "sn.0001", "sn.0003"], "none over 2 hours before the newest");
  const many = Array.from({ length: 30 }, (_, i) => ({ file: `sn.${String(i).padStart(4, "0")}` as const, time: 1e12 - i * 60_000 }));
  assert.equal(chooseScans(many).length, PAST_SCANS);
  assert.deepEqual(parseListing("<html>nothing here</html>"), []);
});

test("past scans are held oldest first, each once, a broken one left out, and not fetched again", async () => {
  let now = Date.UTC(2021, 11, 11, 3, 31);
  const calls: string[] = [];
  const h = new RadarHistory({ fetch: gateway(calls), now: () => now });
  assert.equal(h.peek("KPAH", "N0U").state, "loading");
  const got = await h.load("KPAH", "N0U");
  assert.equal(got.state, "ready");
  const frames = got.state === "ready" ? got.frames : [];
  assert.deepEqual(frames.map((f) => f.scanTime.toISOString()), ["2021-12-11T03:23:49.000Z", "2021-12-11T03:29:39.000Z"]);
  assert.deepEqual(calls.sort(), ["N0U ", "N0U sn.0001", "N0U sn.0002", "N0U sn.0003"]);

  calls.length = 0;
  await h.load("KPAH", "N0U");
  assert.deepEqual(calls, [], "the listing is asked for once a minute");
  now += 61_000;
  await h.load("KPAH", "N0U");
  assert.deepEqual(calls.sort(), ["N0U ", "N0U sn.0003"], "only the one not held");
  assert.equal((h.peek("KPAH", "N0U") as { frames: unknown }).frames, frames, "the same frames, so the map doesn't redraw");

  const down = new RadarHistory({ fetch: async () => ({ ok: false, error: "403" }), now: () => now });
  assert.deepEqual(await down.load("KPAH", "N0U"), { state: "failed", error: "403" });
});

function reader() {
  let now = Date.UTC(2021, 11, 11, 3, 31);
  const fetch = gateway();
  const r = new GridLayerReader(
    new RadarPictures({ fetch: (site, product) => fetch(site, product), now: () => now }),
    new RadarHistory({ fetch, now: () => now })
  );
  const ctx = (): ReadContext => ({ sites: [PAH], wording: "plain", now: new Date(now), timeZone: "America/Chicago" });
  return { r, ctx, later: (ms: number) => (now += ms) };
}

test("comma steps back a scan and says what was there then; period and greater-than come back", async () => {
  const { r, ctx, later } = reader();
  await r.step(1, MAYFIELD, ctx()).later;
  await r.step(1, MAYFIELD, ctx()).later;
  assert.equal(r.layer, "velocity");

  const first = r.time("older", MAYFIELD, ctx());
  assert.equal(first.now, "Getting the Paducah radar's past scans.");
  const back = await first.later;
  assert.match(back!, /^Scan 1 of 2, 9:23 PM\. Here: .+ (The same at 9:29 PM\.|At 9:29 PM: .+\.)$/);
  assert.equal(r.stepped, true);
  const shown = r.picture()!;
  assert.equal(shown.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z");
  assert.deepEqual(shown.step, { index: 1, count: 2 });

  assert.match(r.time("older", MAYFIELD, ctx()).now, /^No earlier scan is held\. Scan 1 of 2, 9:23 PM\./);
  assert.match(r.full(MAYFIELD, ctx())!.now, /The 9:23 PM scan, .*, 1 of the 2 held\./);
  later(40 * 60_000);
  assert.doesNotMatch(r.brief(MAYFIELD, ctx())!.value, /old\./, "a scan stepped back to isn't called old");

  assert.match(r.time("newer", MAYFIELD, ctx()).now, /^The newest scan, 2 of 2, 9:29 PM\. Here: /);
  assert.equal(r.stepped, false);
  assert.equal(r.picture()!.step, undefined);
  assert.match(r.brief(MAYFIELD, ctx())!.value, /old\./, "the newest is called old once it is");
  assert.equal(r.time("newest", MAYFIELD, ctx()).now, "Already the newest scan.");
  r.time("oldest", MAYFIELD, ctx());
  assert.equal(r.picture()!.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z");
});

test("stepped back, every radar layer reads that scan, storm-relative too", async () => {
  const { r, ctx } = reader();
  await r.step(1, MAYFIELD, ctx()).later;
  await r.time("oldest", MAYFIELD, ctx()).later;
  assert.equal(r.picture()!.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z");
  for (const kind of ["velocity", "srv", "cc"]) {
    const s = r.step(1, MAYFIELD, ctx());
    if (s.later) await s.later;
    assert.equal(r.layer, kind);
    const p = r.picture()!;
    assert.equal(p.field.scanTime.toISOString(), "2021-12-11T03:23:49.000Z", kind);
    if (kind === "srv") assert.equal(p.field.kind, "srv");
  }
  r.step(1, MAYFIELD, ctx());
  assert.equal(r.layer, "rain");
  assert.equal(r.stepped, false, "the mosaic starts the radar layers at the newest again");
  assert.match(r.time("older", MAYFIELD, ctx()).now, /L chooses one/);
});

test("the loop's frames: each scan held, oldest first, with the same words for all", async () => {
  const { r, ctx } = reader();
  await r.step(1, MAYFIELD, ctx()).later;
  assert.equal(r.loopFrames(), null, "not until the past scans are in");
  await r.loadLoop();
  const frames = r.loopFrames()!;
  assert.deepEqual(frames.map((f) => f.step), [{ index: 1, count: 2 }, { index: 2, count: 2 }]);
  const now = new Date(Date.UTC(2021, 11, 11, 3, 31));
  const words = frames.map((f) => mapLayerDescription(f, "red-green", now, "America/Chicago"));
  assert.equal(words[0], words[1]);
  assert.match(words[0], /^Looping reflectivity from the Paducah radar, its last 2 scans, 9:23 PM to 9:29 PM\. /);
  assert.doesNotMatch(words[0], /A single scan/);
});

test("a past scan's stamp says which it is, not how old", () => {
  const field = readRadial(bytes("N0U", EARLY))!;
  const layer: MapLayer = { kind: "velocity", field, siteName: "Paducah", step: { index: 4, count: 12 } };
  const now = new Date(Date.UTC(2021, 11, 11, 4, 30));
  assert.deepEqual(mapLayerStamp(layer, now, "America/Chicago"), { text: "Velocity, Paducah radar, 9:23 PM, scan 4 of 12", old: null });
  assert.match(mapLayerDescription(layer, "red-green", now, "America/Chicago"), /^Showing velocity from the Paducah radar, the 9:23 PM scan, 4 of the last 12\. /);
});
