/**
 * Map Navigation's radar storms: the list and what each key says, read back
 * from the real Paducah scans during the Mayfield tornado, six minutes apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { readRadial } from "../src/radar/level3/radial";
import { stormCells } from "../src/radar/level3/detections";
import { measureScan } from "../src/radar/level3/measure";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { StormTracker, type TrackedStorm } from "../src/radar/level3/storms";
import type { NarrationPlace, RadarWording } from "../src/radar/level3/narrate";
import {
  ageText, hailText, keepOrder, listStorms, pastText, resort, rotationText, stormBrief, stormDetail,
  structureText, trendText, viewText, type ListedStorm, type StormListContext
} from "../src/radar/level3/stormList";

function scan(stamp: string): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: products.NST!.scanTime, products };
}

const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const PRINCETON: NarrationPlace = { name: "Princeton", coord: { lat: 37.109, lon: -87.882 }, timeZone: "America/Chicago" };
const PLACES = [MAYFIELD, PRINCETON];

const tracker = new StormTracker("KPAH");
tracker.update(scan("03_23_49"));
// Its own tracker: the one above extends these storms with the second scan.
const first = new StormTracker("KPAH").update(scan("03_23_49")).active;
const storms = tracker.update(scan("03_29_39")).active;
const now = new Date(storms[0].history[storms[0].history.length - 1].scanTime.getTime() + 120_000);
const ctx = (wording: RadarWording = "plain"): StormListContext => ({ wording, places: PLACES, now, radarName: () => "Paducah" });
const list = listStorms(storms, PLACES, "urgent");
const byId = (id: string, from: ListedStorm[] = list): ListedStorm => {
  const s = from.find((x) => x.view.storm.id === id);
  assert.ok(s, id);
  return s;
};
const RADAR_TERMS = /TVS|meso|knots|VIL|dBZ|POSH|POH|delta-V/;

test("most urgent first: the tornado signature leads, then strong rotation, then the rest by distance", () => {
  assert.equal(list[0].view.storm.id, "W0");
  assert.equal(list[0].urgency, 1);
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    assert.ok(a.urgency < b.urgency || (a.urgency === b.urgency && a.mi <= b.mi), `${a.view.storm.id} before ${b.view.storm.id}`);
  }
  const nearest = listStorms(storms, PLACES, "nearest");
  assert.ok(nearest.every((s, i) => i === 0 || nearest[i - 1].mi <= s.mi), "nearest first ignores urgency");
});

test("the arrow readout is short: findings, where from the nearest place, motion", () => {
  assert.equal(stormBrief(byId("W0"), ctx()), "Storm W0: possible tornado, hail 2 inches, 10 miles northeast, moving east-northeast 59 miles an hour.");
  assert.equal(stormBrief(byId("W0"), ctx("radar")), "Cell W0: TVS, hail 2 inches, 10 miles northeast, moving east-northeast 59 miles an hour.");
  assert.equal(stormBrief(byId("W0"), ctx("both")), "Cell W0: possible tornado (TVS), hail 2 inches, 10 miles northeast, moving east-northeast 59 miles an hour.");
  assert.equal(stormBrief(byId("I6"), ctx()), "Storm I6: no rotation or large hail, 28 miles north-northwest, moving northeast 64 miles an hour.");
  assert.equal(stormBrief(byId("P0"), ctx()), "Storm P0: moderate rotation, 58 miles east-northeast of Princeton, moving northeast 51 miles an hour.", "a favorite by name, home without");
  for (const s of list) assert.ok(stormBrief(s, ctx()).split(" ").length <= 20, stormBrief(s, ctx()));
});

test("R, H and S on the Mayfield storm, in plain words", () => {
  const w0 = byId("W0");
  assert.equal(rotationText(w0, ctx()),
    "Possible tornado: very tight rotation reaching down below 1,400 feet. Very strong, shallow rotation, reaching down below 1,000 feet, strongest at 3,000 feet.");
  assert.equal(hailText(w0, ctx()), "Hail up to 2 inches, hen egg size. A 100 percent chance of severe hail, 100 percent of any hail.");
  assert.equal(structureText(w0, ctx()),
    "Tops near 33,200 feet; its core is very intense, strongest about 21,000 feet up, with a very heavy load of rain and hail.");
  assert.doesNotMatch(stormDetail(w0, ctx()), RADAR_TERMS, "no radar terms in plain words");
});

test("R, H and S in radar terms", () => {
  const w0 = byId("W0");
  assert.equal(rotationText(w0, ctx("radar")),
    "TVS, max delta-V 158 knots at 1,400 feet, low-level delta-V 158 knots, base below 1,400 feet. " +
      "Mesocyclone, strength rank 12 low-topped, base below 1,000 feet, depth at least 34,000 feet, max rotational velocity 91 knots at 3,000 feet, low-level delta-V 148 knots.");
  assert.equal(hailText(w0, ctx("radar")), "Max expected hail size 2 inches. POSH 100 percent, POH 100 percent.");
  assert.equal(structureText(w0, ctx("radar")), "Top 33,200 feet, base below 1,100 feet, VIL 50, max reflectivity 65 dBZ at 21,000 feet.");
});

test("rotation far from the radar says how low it can see", () => {
  const far = list.find((s) => s.view.storm.history.at(-1)!.mesocyclones.length > 0 && s.view.beamFt > 4000);
  assert.ok(far, "a rotating storm far out");
  assert.match(rotationText(far, ctx()), /lowest beam is about [\d,]+ feet up here, so it can't see lower than that\.$/);
  assert.doesNotMatch(rotationText(byId("W0"), ctx()), /lowest beam/, "21 miles out, the beam is low");
});

test("T says what changed since the earliest scan in reach; a storm seen once has no trend", () => {
  assert.equal(trendText(byId("W0"), ctx()), "Over the last 6 minutes: tops down 6,100 feet; carrying less rain and hail.");
  assert.equal(trendText(byId("W0"), ctx("radar")), "Over the last 6 minutes: tops 39,300 feet to 33,200 feet; VIL 60 to 50.");
  const once = listStorms(first, PLACES, "urgent")[0];
  assert.equal(trendText(once, ctx()), "First seen 9:23 PM; no trend yet.");
});

test("P walks the scans newest first, three a press", () => {
  const p = pastText(byId("W0"), ctx());
  assert.equal(p.text, "9:29 PM: possible tornado, hail 2 inches, tops 33,200 feet. 9:23 PM: possible tornado, hail 2 inches, tops 39,300 feet. First seen 9:23 PM.");
  assert.equal(p.more, false);
  const w0 = byId("W0");
  const h = w0.view.storm.history;
  const long: ListedStorm = { ...w0, view: { ...w0.view, storm: { ...w0.view.storm, history: [h[0], h[1], h[0], h[1], h[0], h[1], h[1]] } } };
  const page = pastText(long, ctx());
  assert.equal(page.more, true);
  assert.equal(page.text.match(/\d:\d\d PM:/g)?.length, 3);
  assert.match(page.text, /P for earlier scans\.$/);
  assert.equal(pastText(long, ctx(), 6).more, false);
  assert.match(pastText(long, ctx(), 6).text, /First seen 9:23 PM\. P to start over\.$/, "the last page says P begins again");
  assert.match(pastText(long, ctx(), 9).text, /^No earlier scans\./);
});

test("V names the radar, the scan's age and how low it sees", () => {
  assert.equal(viewText(byId("W0"), ctx()),
    "Seen from Paducah radar, 9:29 PM scan, 2 minutes ago. 21 miles from the radar; its lowest beam is about 1,000 feet up there.");
  assert.equal(ageText(now, now), "just now");
  assert.equal(ageText(new Date(now.getTime() - 61_000), now), "1 minute ago");
});

test("a held list keeps its order: updates in place, new storms at the end, gone ones marked until re-sorted", () => {
  const w0 = byId("W0");
  const i6 = byId("I6");
  const extra: TrackedStorm = { ...i6.view.storm, key: "KPAH Z9 new", id: "Z9" };
  const held = [i6, w0];
  const fresh = listStorms([w0.view.storm, extra], PLACES, "urgent");
  const kept = keepOrder(held, fresh);
  assert.deepEqual(kept.map((s) => [s.view.storm.id, s.gone]), [["I6", true], ["W0", false], ["Z9", false]]);
  assert.match(stormBrief(kept[0], ctx()), /^Storm I6, no longer tracked\. Last seen 9:29 PM, 28 miles north-northwest\.$/);
  assert.equal(stormDetail(kept[0], ctx()), stormBrief(kept[0], ctx()), "nothing more to say about a gone storm");
  assert.deepEqual(resort(kept, "urgent").map((s) => s.view.storm.id), ["W0", "Z9"]);
});

test("H adds NOAA's mosaic hail size where it differs from the radar's by a quarter inch or more", () => {
  const w0 = byId("W0");
  const scanAt = w0.view.storm.history[w0.view.storm.history.length - 1].scanTime.getTime();
  const radarOnly = hailText(w0, ctx());
  const near = (mm: number | null, time = scanAt - 90_000, wording: RadarWording = "plain"): StormListContext => ({
    ...ctx(wording),
    mosaicHail: () => ({
      read: mm === null ? { kind: "none" } : { kind: "value", value: mm, at: MAYFIELD.coord, miles: 2, bearingDeg: 0 },
      time
    })
  });
  assert.equal(hailText(w0, near(50)), radarOnly, "1.97 inches is said as 2, the radar's own");
  assert.equal(hailText(w0, near(45)), `${radarOnly} NOAA's mosaic of all radars combined estimates hail up to 1.75 inches, golf ball size, within 10 miles of the storm.`);
  assert.equal(hailText(w0, near(null)), `${radarOnly} NOAA's mosaic of all radars combined estimates no hail of a quarter inch or more within 10 miles of the storm.`);
  assert.equal(hailText(w0, near(25.4, scanAt - 90_000, "radar")), `${hailText(w0, ctx("radar"))} MRMS MESH 1 inch within 10 miles.`);
  assert.equal(hailText(w0, near(25.4, scanAt - 4 * 60_000)), `${radarOnly} NOAA's mosaic of all radars combined estimates hail up to 1 inch, quarter size, within 10 miles of the storm, at 9:25 PM.`, "a file minutes from the scan says when");
  assert.equal(hailText(w0, near(25.4, scanAt - 4 * 60_000, "radar")), `${hailText(w0, ctx("radar"))} MRMS MESH 1 inch within 10 miles, 9:25 PM.`);
  assert.equal(hailText(w0, near(25.4, scanAt - 10 * 60_000)), radarOnly, "a file far from the scan isn't compared");
  assert.equal(hailText(w0, { ...ctx(), mosaicHail: () => null }), radarOnly, "nothing held");
  const noRadar = list.find((s) => !s.view.storm.history.at(-1)!.hail);
  assert.ok(noRadar, "a storm the radar gave no hail estimate");
  assert.equal(hailText(noRadar, near(null)), "No hail estimate for this storm.", "the mosaic's none adds nothing to the radar's none");
  assert.match(hailText(noRadar, near(25.4, noRadar.view.storm.history.at(-1)!.scanTime.getTime())), /^No hail estimate from the radar for this storm\. NOAA's mosaic .* up to 1 inch, quarter size, within 10 miles/);
  assert.equal(hailText(noRadar, near(12.7)), "No hail estimate for this storm.", "half an inch isn't worth a sentence");
  const under = list.find((s) => s.view.storm.history.at(-1)!.hail?.sizeBelow && s.view.storm.history.at(-1)!.hail!.maxSizeIn === 0.5);
  assert.ok(under, "a storm the radar says no large hail for");
  const underOnly = hailText(under, ctx());
  assert.equal(hailText(under, near(12.7)), underOnly, "half an inch agrees with under half an inch");
  assert.equal(hailText(under, near(19.05)), `${underOnly} NOAA's mosaic of all radars combined estimates hail up to 0.75 inches, penny size, within 10 miles of the storm.`);
  const none = list.find((s) => s.view.storm.history.at(-1)!.hail?.maxSizeIn === 0);
  if (none) assert.doesNotMatch(hailText(none, ctx("radar")), /under 0 inches/);
});

test("R adds our own measure of the rotation and debris after the radar's, when the scan was measured", async () => {
  const field = (p: string) => readRadial(readFileSync(`tests/fixtures/level3/PAH_${p}_2021_12_11_03_29_39`))!;
  const tilt = (n: number) => ({ velocity: field(`N${n}U`), cc: field(`N${n}C`), reflectivity: field(`N${n}Q`) });
  const measured = await measureScan(stormCells(scan("03_29_39").products.NST!), { lowest: tilt(0), higher: async () => [tilt(1), tilt(2), tilt(3)] });
  const w0 = byId("W0");
  const storm = w0.view.storm;
  const history = [...storm.history.slice(0, -1), { ...storm.history.at(-1)!, measured: measured.get("W0")! }];
  const item: ListedStorm = { ...w0, view: { ...w0.view, storm: { ...storm, history } } };
  assert.match(rotationText(item, ctx()),
    /strongest at 3,000 feet\. Measured on the lowest scan: very strong rotation, about 1,500 feet up\. The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet\.$/);
  assert.match(rotationText(item, ctx("radar")),
    /knots\. Lowest tilt: inbound 117, outbound 97, Vrot 107 knots, 1\.2 miles across, at 1,500 feet\. TDS, CC 0\.52, debris to at least 6,500 feet\.$/);
  assert.equal(rotationText(w0, ctx()).includes("Measured"), false, "unmeasured, nothing added");
});
