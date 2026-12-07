import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  moreReportsText, moreReportsToast, parseStormReports, remarkWords, reportAnnouncement, reportAt, reportCue,
  reach, reportBrief, reportDetail, reportRound, reportToast, townOf, worthTelling, type StormReport
} from "../src/radar/reports/stormReports";
import { LIST_HOURS, StormReportWatcher } from "../src/radar/reports/StormReportWatcher";
import type { NarrationPlace } from "../src/radar/level3/narrate";

/**
 * Storm reports, from IEM's feed as it was on two nights: Alabama's tornado
 * reports of 2026-12-06, and the night of the Mayfield tornado.
 */

const today = JSON.parse(readFileSync("tests/fixtures/lsr/iem-2026-12-06-6h.geojson", "utf8"));
const mayfield = JSON.parse(readFileSync("tests/fixtures/lsr/iem-2021-12-11-mayfield.geojson", "utf8"));

/** About 8 miles east of Trio, Alabama. */
const HOME: NarrationPlace = { name: "Centreville", coord: { lat: 32.91, lon: -86.88 }, timeZone: "America/Chicago", isHome: true };
const PADUCAH: NarrationPlace = { name: "Paducah, KY", coord: { lat: 37.08, lon: -88.6 }, timeZone: "America/Chicago" };
const MAYFIELD: NarrationPlace = { name: "Mayfield, KY", coord: { lat: 36.74, lon: -88.64 }, timeZone: "America/Chicago" };

function report(over: Partial<StormReport>): StormReport {
  return {
    kind: "tornado", at: new Date("2026-12-06T21:30:00Z"), coord: { lat: 32.91, lon: -87.02 }, magnitude: null,
    qualifier: null, source: "TRAINED SPOTTER", town: "Trio", state: "AL", county: "Bibb", remark: "", ...over
  };
}

test("the feed's thunderstorm reports are kept, and its snow, rain and river floods are not", () => {
  const all = parseStormReports(today);
  assert.ok(all.length > 0);
  assert.ok(all.every((r) => ["tornado", "hail", "gust", "damage", "flashFlood"].includes(r.kind)), "nothing else in the feed that night");
  assert.equal(all.length, today.features.filter((f: { properties: { type: string } }) => "THGDF".includes(f.properties.type)).length);
  const trio = all.find((r) => r.town === "Trio")!;
  assert.equal(trio.kind, "tornado");
  assert.equal(trio.at.toISOString(), "2026-12-06T21:30:00.000Z");
  assert.equal(trio.state, "AL");
  assert.deepEqual(parseStormReports({ nope: 1 }), []);
  assert.deepEqual(parseStormReports(null), []);
});

test("the town is the place the office measured from, in title case when it shouted", () => {
  assert.equal(townOf("2 NW Stewartville"), "Stewartville");
  assert.equal(townOf("Trio"), "Trio", "no distance in front: as it is");
  assert.equal(townOf("4 WSW FALLS OF ROUGH"), "Falls of Rough");
  assert.equal(townOf("0.5 E MAYFIELD"), "Mayfield");
});

test("a report is said event first, then where from you, the town, when, and who", () => {
  const trio = parseStormReports(today).find((r) => r.town === "Trio")!;
  const a = reportAt(trio, [HOME])!;
  assert.equal(
    reportAnnouncement(a, trio.at.getTime() + 3 * 60_000),
    "Tornado reported 8 miles west of you, near Trio, Alabama, 3 minutes ago, by the Weather Service. " +
      "The report says: Tornado debris signature observed at County Road 29 and Highway 82."
  );
  const t = reportToast(a);
  assert.equal(t.title, "Tornado reported, 8 miles west of you");
  assert.match(t.body, /^Tornado reported 8 miles west of you, near Trio, Alabama, at 3:30 PM CST, by the Weather Service\.\nThe report says: /,
    "the body says it all again, in the place's zone");
  assert.equal(t.urgency, "critical");
});

test("sizes are said with the event, a comma before reported", () => {
  const near = (r: StormReport) => reportAnnouncement(reportAt(r, [HOME])!, r.at.getTime());
  assert.match(near(report({ kind: "hail", magnitude: 1.75, source: "Public" })), /^Hail 1\.75 inches, golf ball size, reported 8 miles west of you, near Trio, Alabama, just now, by the public\.$/);
  assert.match(near(report({ kind: "hail", magnitude: 1 })), /^Hail 1 inch, quarter size, reported /);
  assert.match(near(report({ kind: "gust", magnitude: 61, qualifier: "measured", source: "MESONET" })),
    /^Thunderstorm wind gust of 61 miles an hour, measured, reported .* by a weather station\.$/);
  assert.match(near(report({ kind: "damage", source: "911 Call Center" })), /^Thunderstorm wind damage reported .*by a 911 call center\.$/);
  assert.match(near(report({ kind: "damage", magnitude: 70, qualifier: "estimated" })), /^Thunderstorm wind damage, wind estimated 70 miles an hour, reported /);
  assert.match(near(report({ kind: "flashFlood" })), /^Flash flooding reported /);
  assert.match(near(report({ source: "WFO SOMETHING NEW" })), /, just now\.$/, "a source we have no words for is left out, not read as code");
  assert.equal(reportToast(reportAt(report({ kind: "hail", magnitude: 2 }), [HOME])!).title, "Hail 2 inches, hen egg size reported, 8 miles west of you");
});

test("a favorite is named; the town is left out when it's the place itself", () => {
  const r = parseStormReports(mayfield).find((x) => x.kind === "tornado" && x.town === "Mayfield" && /MAJOR DAMAGE/.test(x.remark))!;
  const a = reportAt(r, [PADUCAH, MAYFIELD])!;
  assert.equal(a.place, MAYFIELD, "told from the nearest place");
  assert.equal(
    reportAnnouncement(a, r.at.getTime() + 60_000),
    "Tornado reported under a mile from Mayfield, KY, 1 minute ago, by the media. " +
      "The report says: Major damage reported in Mayfield. No further details available at this time."
  );
});

test("remarks as written by the offices that night, said", () => {
  const remark = (text: string, town = "Trio") => remarkWords(report({ remark: text, town }));
  const cases: Array<[string, string | null, string?]> = [
    ["*** 20 FATAL *** TOTAL DESTRUCTION OF DOZENS OF HOMES AND BUSINESSES. DAMAGE SURVEY IS ONGOING, BUT A MINIMUM OF EF-3 DAMAGE HAS OCCURRED.",
      "20 deaths. Total destruction of dozens of homes and businesses. Damage survey is ongoing, but a minimum of EF3 damage has occurred."],
    ["*** 1 FATAL, 2 INJ *** HOME DESTROYED.", "1 death, 2 injuries. Home destroyed."],
    ["CORRECTS PREVIOUS TORNADO REPORT FROM 6 W CENTERTOWN. AN EF-3 TORNADO OCCURRED 6 W CENTERTOWN, KY. THE TORNADO HAD A MAX PATH WIDTH OF 35.6 MILES AND A LENGTH OF 1200 YARDS.",
      "An EF3 tornado occurred 6 miles west of Centertown, Kentucky. The tornado had a max path width of 35.6 miles and a length of 1200 yards.", "Centertown"],
    ["TDS observed at CR 29 and Highway 82.", "Tornado debris signature observed at County Road 29 and Highway 82."],
    ["Fire chief reports wind gusts in excess of 58mph.", "Fire chief reports wind gusts in excess of 58 miles an hour."],
    ["8\" of water in roadway just before the bridge on Friendship Church Rd.", "8 inches of water in roadway just before the bridge on Friendship Church Road."],
    ["Large tree limbs were reported down about 3 mi SW of New Hope, IL.", "Large tree limbs were reported down about 3 miles southwest of New Hope, Illinois."],
    ["DAMAGE TO HOMES IN ST. CHARLES.", "Damage to homes in st. charles."],
    ["ST. CHARLES,MO (SET) ASOS REPORTS GUST OF 59.0 KNOTS FROM W @ 0202Z KSET 110205Z AUTO 28026G59KT 3/4SM +TSRA RMK AO2", null],
    ["ASOS STATION KPOF POPLAR BLUFF MO.", null],
    ["Hail of 2.1\" and 1.1\" measured, then 1\" and 1.0\".", "Hail of 2.1 inches and 1.1 inches measured, then 1 inch and 1 inch."],
    ["TREES DOWN ON HWY. POWER OUT ON MAIN ST.", "Trees down on Highway. Power out on main st."],
    ["Tree down on Smith Rd. near the school. Lines down on Oak Dr.", "Tree down on Smith Road near the school. Lines down on Oak Drive."],
    ["&&", null],
    ["", null],
    ["Tornado on the ground. Take cover now.", null]
  ];
  for (const [raw, said, town] of cases) assert.equal(remark(raw, town), said, raw);
});

test("a long remark is cut at a sentence, and one sentence too long is left out", () => {
  const sentence = "Trees and power lines down along the county road west of town. ";
  const r = remarkWords(report({ remark: sentence.repeat(6) }))!;
  assert.ok(r.length <= 250 && r.endsWith("town."), r);
  assert.equal(remarkWords(report({ remark: `${"Very ".repeat(60)}long.` })), null);
  assert.doesNotMatch(reportAnnouncement(reportAt(report({ remark: "" }), [HOME])!, Date.now()), /The report says/);
});

test("small hail and slow gusts aren't worth telling; size unknown, they are", () => {
  assert.equal(worthTelling(report({ kind: "hail", magnitude: 0.5 })), false);
  assert.equal(worthTelling(report({ kind: "hail", magnitude: 0.75 })), true);
  assert.equal(worthTelling(report({ kind: "gust", magnitude: 45 })), false);
  assert.equal(worthTelling(report({ kind: "gust", magnitude: 50 })), true);
  assert.equal(worthTelling(report({ kind: "gust", magnitude: null })), true);
});

test("a round says tornadoes first, then the three nearest, and counts the rest; one sound for it", () => {
  const at = (r: Partial<StormReport>, lon: number) => reportAt(report({ ...r, coord: { lat: 32.91, lon } }), [HOME])!;
  const round = [
    at({ kind: "hail", magnitude: 1 }, -86.9),
    at({ kind: "damage" }, -86.95),
    at({ kind: "tornado" }, -87.2),
    at({ kind: "flashFlood" }, -87.0),
    at({ kind: "gust", magnitude: 60 }, -87.1)
  ];
  const { spoken, more } = reportRound(round);
  assert.deepEqual(spoken.map((a) => a.report.kind), ["tornado", "hail", "damage", "flashFlood"]);
  assert.deepEqual(more.map((a) => a.report.kind), ["gust"]);
  assert.equal(moreReportsText(more), "And 1 more storm report near your places. Map Navigation's Storm reports mode lists them.");
  assert.equal(moreReportsText([...more, ...more]), "And 2 more storm reports near your places. Map Navigation's Storm reports mode lists them.");
  assert.equal(moreReportsToast(more).body,
    "Thunderstorm wind gust of 60 miles an hour, 13 miles west of you.\nMap Navigation's Storm reports mode lists them.");
  assert.equal(reportCue(round), "tornadoReport");
  assert.equal(reportCue(round.filter((a) => a.report.kind !== "tornado")), "stormReport");
  assert.equal(reportCue([]), null);
});

function watcher(json: unknown, now: { t: number }) {
  let fetches = 0;
  const w = new StormReportWatcher({ recent: async () => { fetches++; return json; } }, () => now.t);
  return { w, fetches: () => fetches };
}

test("each report is told once though the office sends it again, and only within the hour", async () => {
  const now = { t: Date.parse("2026-12-06T21:40:00Z") };
  const { w, fetches } = watcher(today, now);
  const first = await w.poll([HOME]);
  const towns = first.map((a) => a.report.town);
  assert.ok(towns.includes("Trio"));
  assert.equal(towns.filter((t) => t === "Trio").length, 1, "the feed has Trio twice, from two products");
  assert.ok(first.every((a) => a.miles <= (a.report.kind === "tornado" ? 50 : 30)));
  assert.ok(first.every((a) => now.t - a.report.at.getTime() <= 60 * 60_000));
  assert.deepEqual(await w.poll([HOME]), [], "nothing twice");
  assert.equal(fetches(), 1, "fetched at most once a minute");
  now.t += 60_000;
  assert.deepEqual(await w.poll([HOME]), []);
  assert.equal(fetches(), 2);
});

test("a nudged repeat isn't told again; a funnel cloud reported again as a tornado is", async () => {
  const now = { t: Date.parse("2026-12-06T21:40:00Z") };
  const feed = (rs: Array<Record<string, unknown>>) => ({ features: rs.map((p) => ({ properties: p })) });
  const base = { type: "C", valid: "2026-12-06T21:30:00Z", lat: 32.91, lon: -87.02, city: "Trio", st: "AL", source: "Public", remark: "" };
  let json: unknown = feed([base]);
  const w = new StormReportWatcher({ recent: async () => json }, () => now.t);
  assert.equal((await w.poll([HOME])).length, 1);
  json = feed([base, { ...base, valid: "2026-12-06T21:33:00Z", lat: 32.92 }]);
  now.t += 60_000;
  assert.equal((await w.poll([HOME])).length, 0, "same kind, 3 minutes and a mile apart: the same report");
  json = feed([base, { ...base, type: "T" }]);
  now.t += 60_000;
  const again = await w.poll([HOME]);
  assert.deepEqual(again.map((a) => a.report.kind), ["tornado"]);
});

test("a feed that fails keeps the last one, and nothing is told twice after", async () => {
  const now = { t: Date.parse("2026-12-06T21:40:00Z") };
  let fail = false;
  const w = new StormReportWatcher({ recent: async () => { if (fail) throw new Error("down"); return today; } }, () => now.t);
  assert.ok((await w.poll([HOME])).length > 0);
  fail = true;
  now.t += 60_000;
  assert.deepEqual(await w.poll([HOME]), []);
});

test("far from every place, nothing is told; with no places, nothing at all", async () => {
  const now = { t: Date.parse("2026-12-06T21:40:00Z") };
  const far: NarrationPlace = { name: "Denver, CO", coord: { lat: 39.74, lon: -104.99 }, isHome: true };
  assert.deepEqual(await watcher(today, now).w.poll([far]), []);
  assert.deepEqual(await watcher(today, now).w.poll([]), []);
});

test("Map Navigation's line is the event, where, when and who; Enter adds the county, the clock and the remark", () => {
  const trio = parseStormReports(today).find((r) => r.town === "Trio")!;
  const a = reportAt(trio, [HOME])!;
  const soon = trio.at.getTime() + 3 * 60_000;
  assert.equal(reportBrief(a, soon), "Tornado, 8 miles west of you, near Trio, Alabama, 3 minutes ago, by the Weather Service.");
  assert.equal(
    reportDetail(a, soon),
    "Tornado reported 8 miles west of you, near Trio, Alabama, in Bibb County, 3 minutes ago at 3:30 PM, by the Weather Service. " +
      "The report says: Tornado debris signature observed at County Road 29 and Highway 82."
  );
  const later = trio.at.getTime() + 3 * 60 * 60_000;
  assert.match(reportBrief(a, later), /, today at 3:30 PM, by the Weather Service\.$/);
  assert.match(reportDetail(a, later), /in Bibb County, today at 3:30 PM, by/);
  const parish = reportAt(report({ kind: "hail", magnitude: 1, county: "CADDO", state: "LA", town: "Shreveport" }), [HOME])!;
  assert.match(reportDetail(parish, soon), /, in Caddo Parish, /);
});

test("the list is the last 12 hours near the places, each report once, newest first, fetched each time", async () => {
  const now = { t: Date.parse("2026-12-06T21:40:00Z") };
  const asked: number[] = [];
  const w = new StormReportWatcher({ recent: async (h) => { asked.push(h); return today; } }, () => now.t);
  const list = await w.list([HOME]);
  assert.deepEqual(asked, [LIST_HOURS]);
  assert.ok(list.length > 0);
  assert.equal(list.filter((a) => a.report.town === "Trio").length, 1, "the feed has Trio twice");
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].report.at >= list[i].report.at, "newest first");
  assert.ok(list.every((a) => a.miles <= reach(a.report.kind)));
  assert.ok(list.every((a) => worthTelling(a.report)));
  await w.list([HOME]);
  assert.equal(asked.length, 2, "fetched afresh each time, apart from the announcements' feed");
  assert.ok((await w.poll([HOME])).length > 0, "listing doesn't count as telling");
  assert.deepEqual(await w.list([]), []);
  await assert.rejects(new StormReportWatcher({ recent: async () => { throw new Error("down"); } }).list([HOME]));
});
