/**
 * Watching a radar: the feed against a fake gateway serving the Paducah
 * scans from the night of the Mayfield tornado, and the fetch itself with
 * a fake bridge and a fake browser fetch.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Level3Feed, LEVEL3_PRODUCTS, LOWEST_PICTURES, type Level3Scan } from "../src/radar/level3/feed";
import { fetchLevel3, level3ProxyPath, type Level3FetchResult, type Level3Name } from "../src/radar/level3/fetch";
import { level3Path } from "../electron/level3Gateway";

const SCAN_1 = "2021_12_11_03_23_49";
const SCAN_2 = "2021_12_11_03_29_39";
const file = (product: Level3Name, scan: string) => new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${product}_${scan}`));

/** A gateway whose newest file per product can be changed, honouring If-Modified-Since. */
function gateway() {
  const files = new Map<Level3Name, { scan: string; modified: string }>();
  const requests: Array<{ product: Level3Name; since: string | null }> = [];
  return {
    files,
    requests,
    put(products: readonly Level3Name[], scan: string) {
      for (const p of products) files.set(p, { scan, modified: `modified ${scan}` });
    },
    async fetch(_site: string, product: Level3Name, since: string | null): Promise<Level3FetchResult> {
      requests.push({ product, since });
      const f = files.get(product);
      if (!f) return { ok: false, error: "HTTP 404" };
      if (since === f.modified) return { ok: true, changed: false };
      return { ok: true, changed: true, bytes: file(product, f.scan), lastModified: f.modified };
    }
  };
}

function feed(gw: ReturnType<typeof gateway>, clock: { t: number }, extra: { errors?: string[] } = {}) {
  const scans: Level3Scan[] = [];
  const f = new Level3Feed({
    site: "kpah",
    fetch: (s, p, since) => gw.fetch(s, p, since),
    onScan: (s) => scans.push(s),
    onError: (p, e) => extra.errors?.push(`${p} ${e}`),
    now: () => clock.t
  });
  return { f, scans };
}

test("all five products of a scan go out together, once", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_1);
  const clock = { t: 0 };
  const { f, scans } = feed(gw, clock);
  await f.poll();
  assert.equal(scans.length, 1);
  assert.equal(scans[0].site, "KPAH");
  assert.equal(scans[0].scanTime.toISOString(), "2021-12-11T03:23:49.000Z");
  assert.deepEqual(Object.keys(scans[0].products).sort(), [...LEVEL3_PRODUCTS].sort());
  assert.equal(f.lastScanTime?.toISOString(), "2021-12-11T03:23:49.000Z");

  // Nothing new: every request carries what we have, and nothing goes out again.
  gw.requests.length = 0;
  await f.poll();
  assert.equal(scans.length, 1);
  assert.deepEqual(gw.requests.map((r) => r.since), LEVEL3_PRODUCTS.map(() => `modified ${SCAN_1}`));
});

test("a scan waits for its late products, then goes out complete", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_1);
  const clock = { t: 0 };
  const { f, scans } = feed(gw, clock);
  await f.poll();

  gw.put(["NST", "NMD"], SCAN_2);
  clock.t = 30_000;
  await f.poll();
  assert.equal(scans.length, 1, "two of five is not a scan yet");

  gw.put(["NTV", "NHI", "NSS"], SCAN_2);
  clock.t = 60_000;
  await f.poll();
  assert.equal(scans.length, 2);
  assert.equal(scans[1].scanTime.toISOString(), "2021-12-11T03:29:39.000Z");
  assert.equal(Object.keys(scans[1].products).length, 5);
});

test("a product that never comes doesn't hold the scan back past the settle time", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_1);
  const clock = { t: 0 };
  const { f, scans } = feed(gw, clock);
  await f.poll();

  gw.put(["NST", "NMD", "NTV", "NSS"], SCAN_2);
  clock.t = 30_000;
  await f.poll();
  clock.t = 90_000;
  await f.poll();
  assert.equal(scans.length, 1, "60 s after the first product: still waiting");
  clock.t = 120_000;
  await f.poll();
  assert.equal(scans.length, 2);
  assert.equal(scans[1].products.NHI, undefined, "the old scan's hail is not passed off as the new one's");
  assert.ok(scans[1].products.NMD);

  // The hail turns up afterwards: that scan has already gone out.
  gw.put(["NHI"], SCAN_2);
  clock.t = 150_000;
  await f.poll();
  assert.equal(scans.length, 2);
});

test("errors and unreadable files are reported and skipped, and the feed carries on", async () => {
  const gw = gateway();
  gw.put(["NST", "NMD", "NTV", "NSS"], SCAN_1);
  const clock = { t: 0 };
  const errors: string[] = [];
  const { f, scans } = feed(gw, clock, { errors });
  const real = gw.fetch.bind(gw);
  gw.fetch = async (site, product, since) =>
    product === "NSS" ? { ok: true, changed: true, bytes: new Uint8Array(10), lastModified: "x" } : real(site, product, since);
  await f.poll();
  assert.deepEqual(errors.sort(), ["NHI HTTP 404", "NSS unreadable product"]);
  assert.equal(scans.length, 0);
  clock.t = 100_000;
  await f.poll();
  assert.equal(scans.length, 1);
  assert.deepEqual(Object.keys(scans[0].products).sort(), ["NMD", "NST", "NTV"]);
});

test("start polls at once and on the interval; stop ends it", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_1);
  const timers: Array<{ fn: () => void; ms: number }> = [];
  let cleared = 0;
  const f = new Level3Feed({
    site: "KPAH",
    fetch: (s, p, since) => gw.fetch(s, p, since),
    onScan: () => {},
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => { cleared++; }
  });
  f.start();
  f.start();
  await f.poll();
  await new Promise((r) => setImmediate(r));
  assert.equal(gw.requests.length, 5, "one round, though start was called twice");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 30_000);
  f.stop();
  assert.equal(cleared, 1);
});

test("the paths: four-letter radars and the products we read only", () => {
  assert.equal(level3Path("KPAH", "NMD"), "/DS.141md/SI.kpah/sn.last");
  assert.equal(level3Path("tjua", "NST"), "/DS.58sti/SI.tjua/sn.last");
  assert.equal(level3Path("KPAH", "N0U"), "/DS.p99v0/SI.kpah/sn.last");
  for (const [site, product] of [["KPA", "NMD"], ["KPAH1", "NMD"], ["../x", "NMD"], ["KPAH", "N0S"], ["KPAH", "toString"], [7, "NMD"]]) {
    assert.equal(level3Path(site, product), null, `${site} ${product}`);
  }
  assert.equal(level3ProxyPath("KPAH", "NTV"), "/level3/DS.61tvs/SI.kpah/sn.last");
  assert.equal(level3ProxyPath("K/AH", "NTV"), null);
});

test("past scans and the listing: sn.NNNN and the directory, nothing else", () => {
  assert.equal(level3Path("KPAH", "N0U", "sn.0037"), "/DS.p99v0/SI.kpah/sn.0037");
  assert.equal(level3Path("KPAH", "N0U", ""), "/DS.p99v0/SI.kpah/");
  for (const file of ["sn.37", "sn.00377", "../sn.0001", "sn.0001/", "index.html", 7]) {
    assert.equal(level3Path("KPAH", "N0U", file), null, String(file));
  }
  assert.equal(level3ProxyPath("KPAH", "N0U", "sn.0250"), "/level3/DS.p99v0/SI.kpah/sn.0250");
  assert.equal(level3ProxyPath("KPAH", "N0U", ""), "/level3/DS.p99v0/SI.kpah/");
  assert.equal(level3ProxyPath("KPAH", "N0U", "sn.x" as "sn.last"), null);
});

test("the fetch goes through the desktop bridge when there is one, and never throws", async () => {
  const seen: unknown[] = [];
  const ok = await fetchLevel3("KPAH", "NMD", "then", {
    fetchLevel3: async (req) => { seen.push(req); return { ok: true, changed: false }; }
  });
  assert.deepEqual(ok, { ok: true, changed: false });
  assert.deepEqual(seen, [{ site: "KPAH", product: "NMD", since: "then" }]);

  const broken = await fetchLevel3("KPAH", "NMD", null, { fetchLevel3: async () => { throw new Error("ipc gone"); } });
  assert.deepEqual(broken, { ok: false, error: "ipc gone" });
});

test("without a bridge, the fetch goes to our proxy with If-Modified-Since", async (t) => {
  const calls: Array<{ url: string; headers: unknown }> = [];
  const responses = [
    new Response(file("NMD", SCAN_1), { status: 200, headers: { "Last-Modified": "Sat, 11 Dec 2021 03:24:40 GMT" } }),
    new Response(null, { status: 304 }),
    new Response("no", { status: 503 })
  ];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers });
    return responses.shift();
  });

  const first = await fetchLevel3("KPAH", "NMD", null, undefined);
  assert.ok(first.ok && first.changed);
  assert.equal(first.lastModified, "Sat, 11 Dec 2021 03:24:40 GMT");
  assert.equal(first.bytes.length, 2206);
  assert.deepEqual(calls[0], { url: "/level3/DS.141md/SI.kpah/sn.last", headers: {} });

  assert.deepEqual(await fetchLevel3("KPAH", "NMD", first.lastModified, undefined), { ok: true, changed: false });
  assert.deepEqual(calls[1].headers, { "If-Modified-Since": "Sat, 11 Dec 2021 03:24:40 GMT" });

  assert.deepEqual(await fetchLevel3("KPAH", "NMD", null, undefined), { ok: false, error: "HTTP 503" });
});

const HIGHER: Level3Name[] = ["N1U", "N1C", "N1Q", "N2U", "N2C", "N2Q", "N3U", "N3C", "N3Q"];

test("pictures: off, never asked for; on, the lowest tilt read with each scan, and its storms measured", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_2);
  gw.put(LOWEST_PICTURES, SCAN_2);
  gw.put(HIGHER, SCAN_2);
  const { f, scans } = feed(gw, { t: 0 });
  await f.poll();
  assert.ok(gw.requests.every((r) => LEVEL3_PRODUCTS.includes(r.product)), "off: only the detections");
  assert.equal(scans[0].measured, undefined);

  const on = feed(gw, { t: 0 });
  on.f.setPictures(true);
  gw.requests.length = 0;
  await on.f.poll();
  const w0 = on.scans[0].measured?.get("W0");
  assert.ok(w0?.couplet && w0.debris);
  assert.equal(Math.round(w0.couplet.vrotKt), 107);
  assert.equal(w0.debris.tiltsRead, 4, "debris: the higher tilts fetched, all of this scan");
  assert.equal(gw.requests.filter((r) => r.product === "N1C").length, 1, "once for the scan");

  // Nothing new: the pictures are asked with what we have, and the higher tilts aren't asked again.
  gw.requests.length = 0;
  await on.f.poll();
  assert.equal(on.scans.length, 1);
  assert.deepEqual(gw.requests.filter((r) => LOWEST_PICTURES.includes(r.product)).map((r) => r.since), LOWEST_PICTURES.map(() => `modified ${SCAN_2}`));
  assert.ok(gw.requests.every((r) => !HIGHER.includes(r.product)));

  on.f.setPictures(false);
  gw.requests.length = 0;
  await on.f.poll();
  assert.ok(gw.requests.every((r) => LEVEL3_PRODUCTS.includes(r.product)), "off again: only the detections");
});

test("higher tilts from a later scan aren't used, and pictures that can't be had are no error", async () => {
  const gw = gateway();
  gw.put(LEVEL3_PRODUCTS, SCAN_1);
  gw.put(LOWEST_PICTURES, SCAN_1);
  gw.put(HIGHER, SCAN_2);
  const errors: string[] = [];
  const { f, scans } = feed(gw, { t: 0 }, { errors });
  f.setPictures(true);
  await f.poll();
  assert.equal(scans[0].measured?.get("W0")?.debris?.tiltsRead, 1, "the lowest tilt alone");

  const none = gateway();
  none.put(LEVEL3_PRODUCTS, SCAN_2);
  const quiet = feed(none, { t: 0 }, { errors });
  quiet.f.setPictures(true);
  await quiet.f.poll();
  assert.equal(quiet.scans.length, 1, "the scan still goes out");
  assert.equal(quiet.scans[0].measured, undefined);
  assert.deepEqual(errors, []);
});

test("the gateway paths for the next three tilts", () => {
  assert.equal(level3Path("KPAH", "N1U"), "/DS.p99v1/SI.kpah/sn.last");
  assert.equal(level3Path("KPAH", "N3C"), "/DS.161c3/SI.kpah/sn.last");
  assert.equal(level3Path("KPAH", "N2Q"), "/DS.p94r2/SI.kpah/sn.last");
  assert.equal(level3ProxyPath("KPAH", "N1C"), "/level3/DS.161c1/SI.kpah/sn.last");
});
