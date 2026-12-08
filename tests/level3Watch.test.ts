/**
 * Watching the radars for a set of places, with stand-in feeds fed the
 * Paducah scans from the night of the Mayfield tornado.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3FeedOptions, type Level3Scan } from "../src/radar/level3/feed";
import { RadarWatch } from "../src/radar/level3/watch";
import type { StormUpdate } from "../src/radar/level3/storms";
import type { RadarSite } from "../src/core/radar/beam";

const site = (id: string, lat: number, lon: number): RadarSite => ({ id, name: id, coord: { lat, lon } });
const SITES = [
  site("KPAH", 37.068, -88.772),
  site("KHPX", 36.737, -87.285),
  site("KNQA", 35.345, -89.873),
  site("KVWX", 38.260, -87.725),
  site("KLSX", 38.699, -90.683)
];
const MAYFIELD = { lat: 36.741, lon: -88.637 };
const ST_LOUIS = { lat: 38.627, lon: -90.199 };

function scan(stamp: string): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: products.NST!.scanTime, products };
}

function harness(opts: { perPlace?: number; max?: number } = {}) {
  const feeds = new Map<string, { opts: Level3FeedOptions; started: number; stopped: number }>();
  const got: Array<{ site: string; update: StormUpdate }> = [];
  const errors: string[] = [];
  const watch = new RadarWatch({
    ...opts,
    onStorms: (site, update) => got.push({ site, update }),
    onError: (site, product, error) => errors.push(`${site} ${product} ${error}`),
    makeFeed: (o) => {
      const f = { opts: o, started: 0, stopped: 0 };
      feeds.set(o.site, f);
      return { start: () => { f.started++; }, stop: () => { f.stopped++; } };
    }
  });
  return { watch, feeds, got, errors };
}

test("each chosen radar gets a started feed, and its scans come out as followed storms", () => {
  const { watch, feeds, got } = harness();
  const chosen = watch.watch(SITES, [MAYFIELD]);
  assert.deepEqual(chosen.map((c) => c.site.id), ["KPAH", "KHPX", "KVWX"]);
  assert.deepEqual([...feeds.keys()], ["KPAH", "KHPX", "KVWX"]);
  for (const f of feeds.values()) assert.equal(f.started, 1);

  feeds.get("KPAH")!.opts.onScan(scan("03_23_49"));
  feeds.get("KPAH")!.opts.onScan(scan("03_29_39"));
  assert.equal(got.length, 2);
  assert.equal(got[1].site, "KPAH");
  assert.equal(got[1].update.active.find((s) => s.id === "W0")?.history.length, 2);
  assert.equal(watch.storms("kpah").length, watch.storms().length);
  assert.deepEqual(watch.storms("KHPX"), []);
});

test("watching again keeps radars still needed, starts new ones and stops the rest", () => {
  const { watch, feeds, got } = harness({ max: 2 });
  watch.watch(SITES, [MAYFIELD]);
  assert.deepEqual(watch.watching.map((c) => c.site.id), ["KPAH", "KHPX"]);
  const pah = feeds.get("KPAH")!;
  pah.opts.onScan(scan("03_23_49"));
  const hpx = feeds.get("KHPX")!;

  // St. Louis first now: its nearest comes first, then Mayfield's.
  watch.watch(SITES, [ST_LOUIS, MAYFIELD]);
  assert.deepEqual(watch.watching.map((c) => c.site.id), ["KLSX", "KPAH"]);
  assert.equal(pah.started, 1, "not restarted");
  assert.equal(pah.stopped, 0);
  assert.equal(feeds.get("KPAH"), pah, "the same feed");
  assert.equal(hpx.stopped, 1);
  assert.equal(feeds.get("KLSX")!.started, 1);

  // Paducah's storms carried on through the change.
  pah.opts.onScan(scan("03_29_39"));
  assert.equal(got.at(-1)!.update.active.find((s) => s.id === "W0")?.history.length, 2);
});

test("a radar dropped and chosen again starts afresh, and a late scan from a dropped feed is ignored", () => {
  const { watch, feeds, got } = harness();
  watch.watch(SITES, [MAYFIELD]);
  const old = feeds.get("KPAH")!;
  old.opts.onScan(scan("03_23_49"));
  watch.watch(SITES, [ST_LOUIS]);
  assert.equal(watch.watching.some((c) => c.site.id === "KPAH"), true, "KPAH covers St. Louis too");

  watch.watch(SITES, []);
  assert.deepEqual(watch.watching, []);
  assert.equal(old.stopped, 1);
  const before = got.length;
  old.opts.onScan(scan("03_29_39"));
  assert.equal(got.length, before);

  watch.watch(SITES, [MAYFIELD]);
  const fresh = feeds.get("KPAH")!;
  assert.notEqual(fresh, old);
  fresh.opts.onScan(scan("03_29_39"));
  assert.equal(got.at(-1)!.update.active.find((s) => s.id === "W0")?.history.length, 1);
});

test("errors name their radar; stop stops every feed", () => {
  const { watch, feeds, errors } = harness();
  watch.watch(SITES, [MAYFIELD]);
  feeds.get("KHPX")!.opts.onError?.("NHI", "HTTP 404");
  assert.deepEqual(errors, ["KHPX NHI HTTP 404"]);
  watch.stop();
  for (const f of feeds.values()) assert.equal(f.stopped, 1);
  assert.deepEqual(watch.watching, []);
  assert.deepEqual(watch.storms(), []);
});

test("a radar's pictures are asked for while one of its storms is within reach of a place, and not otherwise", () => {
  const pictures: boolean[] = [];
  let opts: Level3FeedOptions | null = null;
  const watch = new RadarWatch({
    onStorms: () => {},
    onError: () => {},
    makeFeed: (o) => {
      if (o.site === "KPAH") opts = o;
      return { start: () => {}, stop: () => {}, setPictures: (on: boolean) => { if (o.site === "KPAH") pictures.push(on); } };
    }
  });
  const nashville = { lat: 36.16, lon: -86.78 };
  watch.watch(SITES, [nashville]);
  assert.ok(opts, "KPAH covers Nashville");
  opts!.onScan(scan("03_23_49"));
  assert.deepEqual(pictures, [false], "Paducah's storms were all over 70 miles from Nashville");
  watch.watch(SITES, [nashville, MAYFIELD]);
  opts!.onScan(scan("03_29_39"));
  assert.deepEqual(pictures, [false, true], "and the Mayfield storm is on Mayfield");
});
