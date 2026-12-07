/**
 * Storm reports tied to the radar's storms, on the real Paducah scans from
 * the night of the Mayfield tornado (03:23:49 and 03:29:39 UTC). The
 * reports are made up where the tornado and the other storms were.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3Scan } from "../src/radar/level3/feed";
import { StormTracker, type TrackedStorm } from "../src/radar/level3/storms";
import { stormViews } from "../src/radar/level3/views";
import type { NarrationPlace } from "../src/radar/level3/narrate";
import { listStorms, reportsText, stormBrief, stormDetail, type StormListContext } from "../src/radar/level3/stormList";
import { LINK_MI, reportsByStorm, stormForReport } from "../src/radar/reports/stormLink";
import { radarLinkNow, radarLinkText } from "../src/radar/reports/radarLink";
import { reportAnnouncement, reportAt, reportDetail, type StormReport } from "../src/radar/reports/stormReports";
import { StormReportWatcher } from "../src/radar/reports/StormReportWatcher";

function scan(stamp: string): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site: "KPAH", scanTime: products.NST!.scanTime, products };
}

const tracker = new StormTracker("KPAH");
tracker.update(scan("03_23_49"));
const storms = tracker.update(scan("03_29_39")).active;
const byId = (id: string): TrackedStorm => storms.find((s) => s.id === id)!;
const views = stormViews(storms);

const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const now = new Date("2021-12-11T03:31:39Z");
const ctx = (wording: StormListContext["wording"] = "plain", at = now): StormListContext =>
  ({ wording, places: [MAYFIELD], now: at, radarName: () => "Paducah" });

function report(over: Partial<StormReport>): StormReport {
  return {
    kind: "tornado", at: new Date("2021-12-11T03:26:00Z"), coord: MAYFIELD.coord, magnitude: null, qualifier: null,
    source: "EMERGENCY MNGR", town: "Mayfield", state: "KY", county: "Graves", remark: "", ...over
  };
}
const mayfield = report({});

test("the tornado in Mayfield is tied to W0, whose centre ran 5 or 6 miles ahead of it", () => {
  const at26 = stormForReport(mayfield, views);
  assert.equal(at26?.view.storm.id, "W0");
  assert.ok(at26!.miles > 5 && at26!.miles < 6, String(at26!.miles));
  // Two minutes on it's nearer the later scan, moved back along the motion.
  const at28 = stormForReport(report({ at: new Date("2021-12-11T03:28:00Z") }), views);
  assert.equal(at28?.view.storm.id, "W0");
  assert.ok(at28!.miles > 6 && at28!.miles <= LINK_MI, String(at28!.miles));
});

test("not tied: flash flooding, nothing near, or no scan near the time", () => {
  assert.equal(stormForReport(report({ kind: "flashFlood" }), views), null, "the water runs on after the storm");
  assert.equal(stormForReport(report({ kind: "debrisFlow" }), views), null);
  assert.equal(stormForReport(report({ coord: { lat: 36.6, lon: -88.9 } }), views), null, "15 miles from any storm");
  assert.equal(stormForReport(report({ at: new Date("2021-12-11T03:12:00Z") }), views), null, "11 minutes before the first scan");
  assert.equal(stormForReport(report({ at: new Date("2021-12-11T03:41:00Z") }), views), null, "11 minutes after the last");
  assert.equal(stormForReport(report({ kind: "hail", magnitude: 1.75 }), views)?.view.storm.id, "W0", "hail is tied");
  assert.equal(stormForReport(report({ kind: "damage" }), views)?.view.storm.id, "W0", "and wind damage");
});

test("the nearest storm wins", () => {
  const i6 = byId("I6").history[1].cell.position.coord;
  const near = report({ at: new Date("2021-12-11T03:29:39Z"), coord: { lat: i6.lat + 0.01, lon: i6.lon } });
  assert.equal(stormForReport(near, views)?.view.storm.id, "I6");
});

test("a storm on two radars is tied by either and named as its best radar names it", () => {
  const w0 = byId("W0");
  // The same storm from a radar further off, its centre placed 4 miles east of where Paducah has it.
  const far: TrackedStorm = {
    ...w0, key: "KHPX-X1", site: "KHPX", id: "X1",
    history: w0.history.map((h) => ({
      ...h, cell: { ...h.cell, id: "X1", position: { ...h.cell.position, rangeNm: h.cell.position.rangeNm + 40, coord: { lat: h.cell.position.coord.lat, lon: h.cell.position.coord.lon + 0.072 } } }
    }))
  };
  const both = stormViews([...storms, far]);
  const v = both.find((x) => x.storm.id === "W0")!;
  assert.deepEqual(v.alsoSeen.map((o) => o.storm.id), ["X1"]);
  // East of Paducah's W0 by 10 miles: only the far radar's centre is within reach.
  const east = report({ at: new Date("2021-12-11T03:29:39Z"), coord: { lat: w0.history[1].cell.position.coord.lat, lon: w0.history[1].cell.position.coord.lon + 0.18 } });
  assert.equal(stormForReport(east, views), null, "Paducah alone: too far");
  assert.equal(stormForReport(east, both)?.view.storm.id, "W0", "named W0, Paducah's name, though X1 was nearer");
  assert.match(radarLinkText(east, both, ctx()), /^Storm W0 on Paducah radar was/);
  assert.match(radarLinkText(east, both, ctx("radar")), /^Cell W0 on Paducah radar was/);
});

test("the radar's word on a report: how near, then where the storm is now in the narration's words", () => {
  const text = radarLinkText(mayfield, views, ctx());
  assert.match(text, /^Storm W0 on Paducah radar was about [56] miles from there at the time\. It is \d+ miles northeast of you, moving east-northeast at \d+ miles an hour, away from you\.$/);
  assert.match(radarLinkText(mayfield, views, ctx("radar")), /^Cell W0 /);
  assert.match(radarLinkText(mayfield, views, ctx("both")), /^Cell W0 /);
  assert.equal(radarLinkText(report({ kind: "flashFlood" }), views, ctx()), "");
  // The newest scan 15 minutes old: where the storm is now can't be said.
  assert.equal(radarLinkText(mayfield, views, ctx("plain", new Date("2021-12-11T03:44:39Z"))), "");
  assert.notEqual(radarLinkText(mayfield, views, ctx("plain", new Date("2021-12-11T03:44:38Z"))), "");
  const ready = { state: "ready" as const, storms, radars: ["Paducah"], newest: now };
  assert.equal(radarLinkNow(mayfield, ready, ctx()), text);
  assert.equal(radarLinkNow(mayfield, { ...ready, state: "waiting", storms: [] }, ctx()), "");
});

test("the radar's word goes after the report's lead and before what the report says", () => {
  const r = report({ remark: "Tornado moved through downtown Mayfield." });
  const a = reportAt(r, [MAYFIELD])!;
  const radar = radarLinkText(r, views, ctx());
  const said = reportAnnouncement(a, now.getTime(), radar);
  assert.match(said, /^Tornado reported under a mile from you, 5 minutes ago, by an emergency manager\. Storm W0 on Paducah radar was about [56] miles from there at the time\. It is .*\. The report says: Tornado moved through downtown Mayfield\.$/);
  assert.equal(reportAnnouncement(a, now.getTime()), reportAnnouncement(a, now.getTime(), ""), "nothing without it");
  assert.doesNotMatch(reportAnnouncement(a, now.getTime()), /radar/);
  const detail = reportDetail(a, now.getTime(), radar);
  assert.ok(detail.indexOf("Storm W0") < detail.indexOf("The report says"));
  assert.match(detail, /in Graves County, 5 minutes ago at 9:26 PM, by an emergency manager\. Storm W0/);
});

test("in the Storms list a recent tornado report makes its storm most urgent and ends its brief", () => {
  const p0 = byId("P0").history[1];
  const tornado = report({ at: new Date("2021-12-11T03:29:00Z"), coord: p0.cell.position.coord, town: "Princeton" });
  const plain = listStorms(storms, [MAYFIELD], "urgent", { now });
  const tied = listStorms(storms, [MAYFIELD], "urgent", { reports: [tornado], now });
  const before = plain.find((s) => s.view.storm.id === "P0")!;
  const after = tied.find((s) => s.view.storm.id === "P0")!;
  assert.ok(before.urgency > 1);
  assert.equal(after.urgency, 1);
  assert.deepEqual(after.reports, [tornado]);
  const at = tied.indexOf(after);
  assert.ok(tied.slice(0, at).every((s) => s.urgency === 1), "with the tornado signatures, ahead of the rest");
  assert.ok(plain.slice(0, plain.indexOf(before)).length >= at);
  assert.match(stormBrief(after, ctx()), /^Storm P0: moderate rotation, .*miles an hour, tornado reported 2 minutes ago\.$/);
  assert.doesNotMatch(stormBrief(before, ctx()), /reported/);

  // A funnel cloud is said as one, and doesn't make the storm most urgent.
  const funnel = listStorms(storms, [MAYFIELD], "urgent", { reports: [{ ...tornado, kind: "funnel" }], now }).find((s) => s.view.storm.id === "P0")!;
  assert.equal(funnel.urgency, before.urgency);
  assert.match(stormBrief(funnel, ctx()), /, funnel cloud reported 2 minutes ago\.$/);

  // A newer funnel cloud over the tornado: the brief still names the tornado that sorted it.
  const both = [{ ...tornado, kind: "funnel" as const, at: new Date("2021-12-11T03:30:00Z") }, tornado];
  const named = listStorms(storms, [MAYFIELD], "urgent", { reports: both, now }).find((s) => s.view.storm.id === "P0")!;
  assert.equal(named.urgency, 1);
  assert.match(stormBrief(named, ctx()), /, tornado reported 2 minutes ago\.$/);

  // Half an hour on, it's history: Enter still says it.
  const later = new Date(tornado.at.getTime() + 31 * 60_000);
  const old = listStorms(storms, [MAYFIELD], "urgent", { reports: [tornado], now: later }).find((s) => s.view.storm.id === "P0")!;
  assert.equal(old.urgency, before.urgency);
  assert.doesNotMatch(stormBrief(old, ctx("plain", later)), /reported/);
  assert.match(stormDetail(old, ctx("plain", later)), /Storm report near its track: tornado at 9:29 PM near Princeton, by an emergency manager\./);
});

test("Enter says the reports near the track newest first, three of them, then counts the rest", () => {
  const w = byId("W0").history;
  const at = (min: number, over: Partial<StormReport>) => report({ at: new Date(Date.parse("2021-12-11T03:20:00Z") + min * 60_000), coord: w[min < 6 ? 0 : 1].cell.position.coord, ...over });
  const reports = [
    at(5, { town: "Mayfield" }),
    at(6, { kind: "hail", magnitude: 1.75, source: "TRAINED SPOTTER", town: "Wingo" }),
    at(8, { kind: "gust", magnitude: 70, qualifier: "estimated", source: "PUBLIC", town: "" }),
    at(9, { kind: "damage", source: "UNKNOWN WHO", town: "Benton" })
  ];
  const w0 = listStorms(storms, [MAYFIELD], "urgent", { reports, now }).find((s) => s.view.storm.id === "W0")!;
  assert.equal(w0.reports.length, 4);
  assert.equal(reportsText(w0, ctx()),
    "Storm reports near its track: thunderstorm wind damage at 9:29 PM near Benton; " +
    "thunderstorm wind gust of 70 miles an hour, estimated, at 9:28 PM, by the public; " +
    "hail 1.75 inches, golf ball size, at 9:26 PM near Wingo, by a trained spotter; and 1 more.");
  const detail = stormDetail(w0, ctx());
  assert.ok(detail.indexOf("Storm reports near its track") > detail.indexOf("Over the last"), "after the trend");
  assert.ok(detail.indexOf("Storm reports near its track") < detail.indexOf("Seen from Paducah"), "before the view");
  const none = listStorms(storms, [MAYFIELD], "urgent", { now }).find((s) => s.view.storm.id === "W0")!;
  assert.equal(reportsText(none, ctx()), "");
  assert.doesNotMatch(stormDetail(none, ctx()), /report/i);
});

test("reportsByStorm keys each storm's reports by its best radar's key, newest first", () => {
  const a = report({ at: new Date("2021-12-11T03:24:00Z") });
  const b = report({ at: new Date("2021-12-11T03:26:00Z") });
  const map = reportsByStorm([a, b, report({ kind: "flashFlood" })], views);
  assert.deepEqual([...map.keys()], [byId("W0").key]);
  assert.deepEqual(map.get(byId("W0").key), [b, a]);
});

test("the watcher hands over its two-hour feed for the storms: worth telling, each once, newest first, from anywhere", async () => {
  const feature = (type: string, valid: string, lat: number, lon: number, magf: number | null = null) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties: { type, typetext: "", valid, lat, lon, magf, city: "Somewhere", county: "Graves", st: "KY", source: "Trained Spotter", remark: "", qualifier: null }
  });
  const json = {
    type: "FeatureCollection",
    features: [
      feature("T", "2021-12-11T03:26:00Z", 36.74, -88.64),
      feature("T", "2021-12-11T03:27:00Z", 36.745, -88.64),
      feature("H", "2021-12-11T03:29:00Z", 36.8, -88.5, 0.5),
      feature("H", "2021-12-11T03:30:00Z", 40.0, -100.0, 1.0)
    ]
  };
  const w = new StormReportWatcher({ recent: async () => json }, () => now.getTime());
  assert.deepEqual(w.recentReports(), [], "nothing before the first poll");
  await w.poll([MAYFIELD]);
  const got = w.recentReports();
  assert.deepEqual(got.map((r) => [r.kind, r.at.toISOString()]), [
    ["hail", "2021-12-11T03:30:00.000Z"],
    ["tornado", "2021-12-11T03:27:00.000Z"]
  ], "far hail kept, small hail dropped, the resent tornado once");
});
