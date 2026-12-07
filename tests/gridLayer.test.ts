/**
 * The Grid Explorer's radar layers: the words for each value, the radar the
 * cursor reads, and the readouts, against the Paducah radar's scan at
 * 03:29:39 UTC on 11 December 2021 (9:29 PM in Mayfield) as the tornado
 * crossed its south side.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boxWords, mphWords, scanAgeWords } from "../src/radar/level3/layerWords";
import { ageWords } from "../src/radar/level3/stormList";
import { meanMotion, RadarPictures } from "../src/radar/level3/pictures";
import { readLevel3 } from "../src/radar/level3/product";
import { vortexSignatures } from "../src/radar/level3/detections";
import { chooseRadar, GridLayerReader, type ReadContext } from "../src/ui/mapnav/gridLayer";
import { destinationPoint } from "../src/core/radar/TileMath";
import type { Level3FetchResult, Level3Name } from "../src/radar/level3/fetch";
import type { RadarSite } from "../src/core/radar/beam";

const PAH: RadarSite = { id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } };
const HPX: RadarSite = { id: "KHPX", name: "Fort Campbell", coord: { lat: 36.737, lon: -87.285 } };
const LSX: RadarSite = { id: "KLSX", name: "St. Louis", coord: { lat: 38.699, lon: -90.683 } };
const SCAN = Date.parse("2021-12-11T03:29:39Z");
const fixture = (p: string) => new Uint8Array(readFileSync(`tests/fixtures/level3/PAH_${p}_2021_12_11_03_29_39`));
const TVS = vortexSignatures(readLevel3(fixture("NTV"))!)[0].position.coord;
/** The TVS sits in the hook's weak-echo notch, 5 dBZ; the core is a mile and a half southwest: 65. */
const CORE = destinationPoint(destinationPoint(TVS, 270, 2), 180, 1);

const value = (v: number) => ({ kind: "value" as const, value: v });

test("each layer's words keep the number, in every wording", () => {
  assert.equal(boxWords("reflectivity", value(42), "plain"), "42 dBZ, heavy precipitation");
  assert.equal(boxWords("reflectivity", value(42), "radar"), "42 dBZ");
  assert.equal(boxWords("reflectivity", value(-10), "both"), "minus 10 dBZ, very faint");
  assert.equal(boxWords("reflectivity", value(66.5), "plain"), "67 dBZ, extreme precipitation");
  assert.equal(boxWords("velocity", value(-48.2), "plain"), "48 knots toward the radar");
  assert.equal(boxWords("velocity", value(-48.2), "radar"), "Inbound 48 knots");
  assert.equal(boxWords("srv", value(30), "both"), "30 knots away from the radar (outbound)");
  assert.equal(boxWords("velocity", value(-2.4), "radar"), "Nearly still, 2 knots");
  assert.equal(boxWords("velocity", value(1), "plain"), "Nearly still, 1 knot");
  assert.equal(boxWords("cc", value(0.971), "plain"), "Correlation 0.97, uniform, like rain or snow");
  assert.equal(boxWords("cc", value(0.9496), "plain"), "Correlation 0.95, uniform, like rain or snow", "banded as said");
  assert.equal(boxWords("cc", value(0.85), "both"), "CC 0.85, mixed sizes, such as hail or melting snow");
  assert.equal(boxWords("cc", value(0.26), "plain"), "Correlation 0.26, very mixed: insects, birds, clutter or debris");
  assert.equal(boxWords("cc", value(0.26), "radar"), "CC 0.26");
  assert.equal(boxWords("velocity", { kind: "none" }, "plain"), "Nothing on the radar here");
  assert.equal(boxWords("velocity", { kind: "none" }, "radar"), "No echo");
  assert.equal(boxWords("velocity", { kind: "folded" }, "radar"), "Range folded");
  assert.equal(boxWords("velocity", { kind: "folded" }, "plain"), "Can't measure here, range folded");
  assert.equal(mphWords("velocity", value(-48)), "about 55 miles per hour");
  assert.equal(mphWords("reflectivity", value(48)), null);
  assert.equal(mphWords("srv", value(2)), null);
});

test("a scan's age is said in minutes, then hours, then days", () => {
  const min = 60_000;
  assert.equal(ageWords(min), "1 minute");
  assert.equal(ageWords(119 * min), "119 minutes");
  assert.equal(ageWords(120 * min), "2 hours");
  assert.equal(ageWords(47 * 60 * min), "47 hours");
  assert.equal(ageWords(5 * 24 * 60 * min), "5 days");
  assert.equal(scanAgeWords(new Date(0), new Date(20_000)), "under a minute ago");
  assert.equal(scanAgeWords(new Date(0), new Date(3 * 60 * min)), "3 hours ago");
});

test("the storms' motion is their mean as vectors; none moving, or cancelling out, is none", () => {
  const m = meanMotion([{ towardDeg: 90, kt: 40 }, { towardDeg: 0, kt: 40 }])!;
  assert.ok(Math.abs(m.towardDeg - 45) < 0.01 && Math.abs(m.kt - 28.28) < 0.01);
  assert.equal(meanMotion([]), null);
  assert.equal(meanMotion([{ towardDeg: 90, kt: 40 }, { towardDeg: 270, kt: 40 }]), null);
});

test("the cursor keeps its radar until another is 10 miles nearer, and none past reach", () => {
  const sites = [PAH, HPX];
  // A point on the line between them, then nudged toward Fort Campbell.
  const mid = destinationPoint(PAH.coord, 105, 42);
  assert.equal(chooseRadar(sites, mid, PAH)?.id, "KPAH");
  const nearer5 = destinationPoint(PAH.coord, 105, 44.5);
  assert.equal(chooseRadar(sites, nearer5, PAH)?.id, "KPAH", "5 miles nearer isn't enough");
  assert.equal(chooseRadar(sites, nearer5, null)?.id, "KHPX", "a fresh choice is the nearest");
  const nearer12 = destinationPoint(PAH.coord, 105, 48);
  assert.equal(chooseRadar(sites, nearer12, PAH)?.id, "KHPX");
  assert.equal(chooseRadar(sites, destinationPoint(PAH.coord, 270, 400), null), null);
});

/** The scans as the gateway would give them: the first ask has the file, the next a 304. */
function gateway(fail: readonly Level3Name[] = []) {
  const asked: string[] = [];
  const fetch = async (site: string, product: Level3Name, since: string | null): Promise<Level3FetchResult> => {
    asked.push(`${site} ${product}${since ? " since" : ""}`);
    if (site !== "KPAH" || fail.includes(product)) return { ok: false, error: "HTTP 404" };
    if (since) return { ok: true, changed: false };
    return { ok: true, changed: true, bytes: fixture(product), lastModified: "Sat, 11 Dec 2021 03:31:00 GMT" };
  };
  return { asked, fetch };
}

function reader(opts: { now?: number; fail?: Level3Name[]; wording?: ReadContext["wording"] } = {}) {
  let now = opts.now ?? SCAN + 2 * 60_000;
  const gw = gateway(opts.fail);
  const r = new GridLayerReader(new RadarPictures({ fetch: gw.fetch, now: () => now }));
  const ctx = (): ReadContext => ({ sites: [PAH, HPX, LSX], wording: opts.wording ?? "plain", now: new Date(now), timeZone: "America/Chicago" });
  return { r, ctx, asked: gw.asked, later: (ms: number) => { now += ms; } };
}

test("choosing a layer says which of five, gets the scan, then says the value under the cursor", async () => {
  const { r, ctx } = reader();
  const first = r.step(1, CORE, ctx());
  assert.equal(first.now, "Reflectivity, 2 of 5: getting the Paducah radar's scan.");
  assert.equal(await first.later, "Here: 65 dBZ, extreme precipitation. From the Paducah radar's 9:29 PM scan.");
  assert.equal(r.brief(TVS, ctx())!.value, "Reflectivity: 5 dBZ, very faint.", "the notch, named once");
  assert.match(r.rows.layer, /^Reflectivity, the Paducah radar's 9:29 PM scan$/);

  const v = r.step(1, TVS, ctx());
  const said = v.now + ((await v.later) ?? "");
  assert.match(said, /^Velocity, 3 of 5: getting the Paducah radar's scan\.Here: \d+ knots (toward|away from) the radar\. From the Paducah radar's 9:29 PM scan\.$/);

  // Storm-relative waits for the storms' motion the first time.
  assert.equal(r.step(1, TVS, ctx()).now, "Storm-relative velocity, 4 of 5: getting the Paducah radar's scan.");
});

test("storm-relative velocity says the storms' motion taken off, from that radar's own tracking", async () => {
  const { r, ctx } = reader();
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  const srv = r.step(1, TVS, ctx());
  const said = srv.now + " " + ((await srv.later) ?? "");
  assert.match(said, /Storm-relative velocity, 4 of 5: getting the Paducah radar's scan\. Here: \d+ knots .* the radar\. From the Paducah radar's 9:29 PM scan\. The storms' motion is taken off: toward the northeast at 59 knots\.$/);
  const enter = r.full(TVS, ctx())!;
  assert.match(enter.now, /Less the storms' motion, toward the northeast at 59 knots, the mean of the storms that radar tracks\.$/);
  // Once held, choosing it again is said at once.
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  const again = r.step(1, TVS, ctx());
  assert.equal(again.later, null);
  assert.match(again.now, /^Storm-relative velocity, 4 of 5, the Paducah radar's 9:29 PM scan\. The storms' motion is taken off: toward the northeast at 59 knots\. Here: /);
});

test("a move names a new layer once, reads its value, and Enter gives where it's from", async () => {
  const { r, ctx } = reader({ wording: "radar" });
  await r.step(1, TVS, ctx()).later;
  await r.step(1, TVS, ctx()).later;
  const near = destinationPoint(TVS, 0, 0.3);
  const first = r.brief(near, ctx())!;
  assert.equal(first.lead, "");
  assert.match(first.value, /^Velocity: (Inbound|Outbound) \d+ knots\.$|^Velocity: No echo\.$/);
  const next = r.brief(TVS, ctx())!;
  assert.match(next.value, /^(Inbound|Outbound) \d+ knots\.$/, "named once only");
  const enter = r.full(TVS, ctx())!;
  assert.match(
    enter.now,
    /^Velocity: (Inbound|Outbound) \d+ knots, about \d+ miles per hour\. From the Paducah radar, 23 miles southeast of it, its lowest beam roughly 1,500 feet up there\. The 9:29 PM scan, 2 minutes ago\.$/
  );
});

test("the radar change is said first on the press it happens, once", async () => {
  const { r, ctx } = reader();
  await r.step(1, TVS, ctx()).later;
  r.brief(TVS, ctx());
  const stl = destinationPoint(LSX.coord, 180, 20);
  const moved = r.brief(stl, ctx())!;
  assert.equal(moved.lead, "Now from the St. Louis radar.");
  assert.equal(moved.value, "Getting the St. Louis radar's scan.");
  assert.equal(await moved.later, "The St. Louis radar's reflectivity scan couldn't be loaded.");
  const again = r.brief(destinationPoint(stl, 0, 1), ctx())!;
  assert.equal(again.lead, "");
  assert.equal(again.value, "No reflectivity scan from the St. Louis radar.", "not fetched again on each press");
});

test("an old scan says its age on every press; a refresh is a 304", async () => {
  const { r, ctx, asked, later } = reader();
  await r.step(1, TVS, ctx()).later;
  later(40 * 60_000);
  const b = r.brief(TVS, ctx())!;
  assert.match(b.value, /\. Scan 42 minutes old\.$/);
  await new Promise((done) => setTimeout(done, 0));
  assert.deepEqual(asked, ["KPAH N0Q", "KPAH N0Q since"]);
});

test("a radar that can't be fetched is said once, and choosing the mosaic says where that's from", async () => {
  const { r, ctx } = reader({ fail: ["N0Q"] });
  const s = r.step(1, TVS, ctx());
  assert.equal(await s.later, "The Paducah radar's reflectivity scan couldn't be loaded.");
  assert.equal(r.brief(TVS, ctx())!.value, "No reflectivity scan from the Paducah radar.");
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  const mosaic = r.step(1, TVS, ctx());
  assert.equal(mosaic.now, "Rain and snow, 1 of 5, from the radar mosaic.");
  assert.equal(r.brief(TVS, ctx()), null, "the mosaic's words are the explorer's own");
  assert.equal(r.step(-1, TVS, ctx()).now.split(/[,:]/)[0], "Correlation coefficient", "Shift+L wraps back");
});

test("a fetch that throws is a failure said once, never a wait that goes quiet", async () => {
  let calls = 0;
  const r = new GridLayerReader(
    new RadarPictures({
      fetch: async () => {
        calls += 1;
        throw new Error("network down");
      },
      now: () => SCAN
    })
  );
  const ctx: ReadContext = { sites: [PAH], wording: "plain", now: new Date(SCAN), timeZone: "America/Chicago" };
  assert.equal(await r.step(1, TVS, ctx).later, "The Paducah radar's reflectivity scan couldn't be loaded.");
  assert.equal(r.brief(TVS, ctx)!.value, "No reflectivity scan from the Paducah radar.");
  assert.equal(calls, 1, "not asked again inside the retry window");
  assert.deepEqual(r.rows, { layer: "Reflectivity, no scan from the Paducah radar", value: "No reflectivity scan from the Paducah radar." });
});

test("a scan still not held when its fetch ends says so", async () => {
  // A gateway answering "unchanged" to a first ask leaves nothing held.
  const r = new GridLayerReader(new RadarPictures({ fetch: async () => ({ ok: true, changed: false }), now: () => SCAN }));
  const ctx: ReadContext = { sites: [PAH], wording: "plain", now: new Date(SCAN), timeZone: "America/Chicago" };
  const s = r.step(1, TVS, ctx);
  assert.equal(r.rows.value, "Not yet");
  assert.equal(await s.later, "The Paducah radar's reflectivity scan isn't ready yet; press again in a moment.");
  assert.equal(await r.full(TVS, ctx)!.later, "Reflectivity: The Paducah radar's reflectivity scan isn't ready yet; press again in a moment.");
});

test("a layer chosen with its value said isn't named again on the next move", async () => {
  const { r, ctx } = reader();
  await r.step(1, TVS, ctx()).later;
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  r.step(1, TVS, ctx());
  const back = r.step(1, CORE, ctx());
  assert.equal(back.later, null);
  assert.equal(r.brief(TVS, ctx())!.value, "5 dBZ, very faint.");
});
