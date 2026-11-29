/**
 * River and coastal flooding at gauges near home and favorites. Fixtures
 * are the National Water Prediction Service's own readings, 2026-11-29:
 * the Tar at Tarboro forecast to flood, the St. Johns near Sanford in major
 * flood, Contentnea Creek at Hookerton flooding and rising.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RiverWatcher, boxAround, type Box, type RiverSource } from "../src/core/rivers/RiverWatcher";
import { RIVER_NOTICES_SPOKEN, feet, gaugeName, levelOf, parseGauge, riverAnnouncement, riverSummary, riverSummaryToast, riverToast, type Gauge, type RiverNotice } from "../src/core/rivers/gauge";
import type { Place } from "../src/core/types";

const NOW = new Date("2026-11-29T16:30:00Z");
const NOT_CURRENT = { primary: -999, primaryUnit: "", floodCategory: "fcst_not_current", validTime: "0001-01-01T00:00:00Z" };

function raw(lid: string, name: string, lat: number, lon: number, observed: unknown, forecast: unknown = NOT_CURRENT) {
  return { lid, name, latitude: lat, longitude: lon, status: { observed, forecast } };
}
const at = (stage: number, cat: string, time = "2026-11-29T15:30:00Z") => ({ primary: stage, primaryUnit: "ft", floodCategory: cat, validTime: time });

const TARN7 = raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(15.88, "no_flooding"), at(19.5, "minor", "2026-11-30T12:00:00Z"));
const SNFF1 = raw("SNFF1", "St. Johns River near Sanford", 28.826, -81.29, at(9.09, "major"), at(9.2, "major", "2026-11-30T06:00:00Z"));
const HOKN7 = raw("HOKN7", "Contentnea Creek at Hookerton", 35.428, -77.583, at(13.2, "minor"), at(14.1, "minor", "2026-12-01T12:00:00Z"));
const KINN7 = raw("KINN7", "Neuse River at Kinston", 35.258, -77.584, at(12.25, "no_flooding"), at(14, "minor", "2026-12-03T06:00:00Z"));

const TARBORO: Place = { id: "tar", name: "Tarboro", state: "NC", coord: { lat: 35.9, lon: -77.53 }, timeZone: "America/New_York", isHome: true };
const KINSTON: Place = { id: "kin", name: "Kinston", state: "NC", coord: { lat: 35.26, lon: -77.58 }, timeZone: "America/New_York", watchRivers: true };
const SANFORD: Place = { id: "san", name: "Sanford", state: "FL", coord: { lat: 28.8, lon: -81.27 }, timeZone: "America/New_York", watchRivers: true };

const g = (r: unknown) => parseGauge(r)!;

class FakeSource implements RiverSource {
  list: unknown[] = [];
  fail = false;
  stages: Record<string, number> = { TARN7: 19, SNFF1: 5.5, HOKN7: 13, KINN7: 14 };
  stageFails = false;
  reads = 0;
  async gauges(b: Box): Promise<Gauge[]> {
    this.reads++;
    if (this.fail) throw new Error("offline");
    return this.list.map(g).filter((x) => x.coord.lat >= b.south && x.coord.lat <= b.north && x.coord.lon >= b.west && x.coord.lon <= b.east);
  }
  async floodStage(id: string): Promise<number | null> {
    if (this.stageFails) throw new Error("offline");
    return this.stages[id] ?? null;
  }
}

function watcher(places: Place[]) {
  let now = NOW.getTime();
  const src = new FakeSource();
  const w = new RiverWatcher(src, () => now);
  return {
    src,
    /** Sixteen minutes on, so each poll reads afresh. */
    poll: async (list?: unknown[], ps: Place[] = places, home = true) => {
      if (list) src.list = list;
      now += 16 * 60_000;
      return w.poll(ps, { home });
    }
  };
}

test("a gauge's name loses the state tag and the datum; its readings, the ones not current", () => {
  assert.equal(gaugeName("Limestone Creek (AL) near Athens (Capshaw)"), "Limestone Creek near Athens (Capshaw)");
  assert.equal(gaugeName("Georgetown (in NAVD88)"), "Georgetown");
  assert.equal(gaugeName("Kipnuk Tide Gauge at Kipnuk (MHHW datum)"), "Kipnuk Tide Gauge at Kipnuk");
  const tar = g(TARN7);
  assert.equal(tar.observed?.level, 0);
  assert.equal(tar.crest?.level, 1);
  assert.equal(levelOf(tar), 1, "the worse of now and the crest");
  const quiet = g(raw("ATNA1", "Limestone Creek (AL) near Athens (Capshaw)", 34.75, -86.82, at(1.85, "no_flooding")));
  assert.equal(quiet.crest, null, "no current forecast");
  assert.equal(levelOf(quiet), 0);
  const unknown = g(raw("CNTA1", "Pinhook Creek", 34.7, -86.6, { ...at(2, "obs_not_current") }));
  assert.equal(levelOf(unknown), null, "nothing current: unknown, not dry");
  assert.equal(levelOf(g(raw("GVHA1", "Tennessee River above Guntersville Dam", 34.4, -86.4, at(595, "not_defined")))), null, "no flood stages set");
  assert.equal(g(raw("X", "Flow only", 1, 1, { primary: 2.1, primaryUnit: "kcfs", floodCategory: "minor", validTime: "2026-11-29T15:00:00Z" })).observed?.stage, null);
  assert.equal(feet(19.5), "19.5 feet");
  assert.equal(feet(14), "14 feet");
  assert.equal(feet(9.09), "9.1 feet");
  assert.equal(feet(-0.62), "minus 0.6 feet", "a tide gauge below its datum, said, not hyphenated");
  assert.equal(feet(-1), "minus 1 foot");
});

test("told when a gauge near home is forecast to flood, or floods, with the stage and crest", async () => {
  const { poll } = watcher([TARBORO, SANFORD, KINSTON]);
  const round = await poll([TARN7, SNFF1, HOKN7, KINN7]);
  const said = round.map((n) => riverAnnouncement(n, NOW));
  assert.deepEqual(said, [
    "Flood forecast for Tar River at Tarboro: minor flooding, cresting at 19.5 feet tomorrow morning. Flood stage is 19 feet. It's at 15.9 feet now.",
    "Flooding now for St. Johns River near Sanford: major, at 9.1 feet. Flood stage is 5.5 feet. Forecast to crest at 9.2 feet after midnight tonight.",
    "Flooding now for Contentnea Creek at Hookerton, near Kinston, NC: minor, at 13.2 feet. Flood stage is 13 feet. Forecast to crest at 14.1 feet Tuesday morning.",
    "Flood forecast for Neuse River at Kinston: minor flooding, cresting at 14 feet early Thursday morning. Flood stage is 14 feet. It's at 12.3 feet now."
  ]);
  const toast = riverToast(round[0], NOW);
  assert.equal(toast.title, "Flood forecast for Tar River at Tarboro: minor flooding, cresting at 19.5 feet tomorrow morning.");
  assert.equal(toast.body, "Flood stage is 19 feet. It's at 15.9 feet now.\nFrom the National Water Prediction Service.");
  assert.deepEqual(await poll(), [], "the same again is not news");
});

test("told again when worse or when the forecast flood comes; not as it eases; once when over", async () => {
  const { poll } = watcher([TARBORO]);
  await poll([TARN7]);
  const raised = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(17.2, "action"), at(24.5, "moderate", "2026-11-30T18:00:00Z"))]);
  assert.equal(riverAnnouncement(raised[0], NOW).split(". ")[0], "Flood forecast raised for Tar River at Tarboro: moderate flooding, cresting at 24.5 feet tomorrow afternoon");
  const came = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(19.6, "minor"), at(24.5, "moderate", "2026-11-30T18:00:00Z"))]);
  assert.equal(
    riverAnnouncement(came[0], NOW),
    "Flooding now for Tar River at Tarboro: minor, at 19.6 feet. Flood stage is 19 feet. Forecast to crest at 24.5 feet tomorrow afternoon, moderate flooding."
  );
  const worse = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(25.1, "major"), at(25.3, "major", "2026-11-30T21:00:00Z"))]);
  assert.match(riverAnnouncement(worse[0], NOW), /^Flooding worse for Tar River at Tarboro: now major, at 25\.1 feet\./);
  assert.deepEqual(await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(20, "minor"))]), [], "easing to minor: still flooding");
  const over = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(17, "action"))]);
  assert.equal(riverAnnouncement(over[0], NOW), "Flooding over for Tar River at Tarboro: below flood stage, and not forecast to flood again.");
  assert.equal(riverToast(over[0], NOW).body, "From the National Water Prediction Service.");
  assert.deepEqual(await poll(), []);
});

test("a forecast raised while it's flooding leads with the forecast, then how it is now", async () => {
  const { poll } = watcher([TARBORO]);
  await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(19.6, "minor"), at(20.5, "minor", "2026-11-30T12:00:00Z"))]);
  const raised = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(19.9, "minor"), at(31, "major", "2026-12-01T00:00:00Z"))]);
  assert.equal(
    riverAnnouncement(raised[0], NOW),
    "Flood forecast raised for Tar River at Tarboro: major flooding, cresting at 31 feet tomorrow evening. Flood stage is 19 feet. Now minor flooding, at 19.9 feet."
  );
});

test("a forecast dropped before it floods is told as no longer forecast", async () => {
  const { poll } = watcher([TARBORO]);
  await poll([TARN7]);
  const dropped = await poll([raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(16, "no_flooding"), at(18.2, "action", "2026-11-30T12:00:00Z"))]);
  assert.equal(riverAnnouncement(dropped[0], NOW), "Flood no longer forecast for Tar River at Tarboro.");
});

test("a reading not current, or a failed read, changes nothing", async () => {
  const { src, poll } = watcher([SANFORD]);
  await poll([SNFF1]);
  assert.deepEqual(await poll([raw("SNFF1", "St. Johns River near Sanford", 28.826, -81.29, at(0, "obs_not_current"), NOT_CURRENT)]), []);
  src.fail = true;
  assert.deepEqual(await poll([]), [], "offline is not flooding over");
  src.fail = false;
  assert.equal(riverAnnouncement((await poll([raw("SNFF1", "St. Johns River near Sanford", 28.826, -81.29, at(5, "no_flooding"))]))[0], NOW).split(":")[0], "Flooding over for St. Johns River near Sanford");
});

test("a flood stage that can't be read is left out, and asked again", async () => {
  const { src, poll } = watcher([TARBORO]);
  src.stageFails = true;
  const [n] = await poll([TARN7]);
  assert.equal(riverAnnouncement(n, NOW), "Flood forecast for Tar River at Tarboro: minor flooding, cresting at 19.5 feet tomorrow morning. It's at 15.9 feet now.");
});

test("a gauge near two places is told once, with the nearer; only gauges within 15 miles", async () => {
  const GREENVILLE: Place = { id: "gv", name: "Greenville", state: "NC", coord: { lat: 35.61, lon: -77.37 }, timeZone: "America/New_York", watchRivers: true };
  const { poll } = watcher([GREENVILLE, TARBORO]);
  // Tarboro's gauge is 22 miles from Greenville, so Tarboro's alone.
  const round = await poll([TARN7, raw("PGVN7", "Tar River at Greenville", 35.617, -77.372, at(11.87, "no_flooding"), at(13.2, "minor", "2026-12-02T00:00:00Z"))]);
  assert.deepEqual(round.map((n) => [n.gauge.id, n.place.id]), [["PGVN7", "gv"], ["TARN7", "tar"]]);
  // Ten miles south of Tarboro: its gauge is near both.
  const wide: Place = { ...KINSTON, id: "k2", name: "Pinetops", coord: { lat: 35.75, lon: -77.55 } };
  const both = watcher([wide, TARBORO]);
  const r2 = await both.poll([TARN7]);
  assert.deepEqual(r2.map((n) => n.place.id), ["tar"], "named with the nearer place");
  const b = boxAround(TARBORO);
  assert.ok(b.north - b.south > (2 * 15) / 69, "the box reaches past 15 miles");
});

test("home only while its setting is on; favorites only switched on, and read as soon as they are", async () => {
  const { src, poll } = watcher([]);
  src.list = [TARN7, HOKN7];
  const kinOff: Place = { ...KINSTON, watchRivers: false };
  assert.deepEqual(await poll(undefined, [TARBORO, kinOff], false), []);
  const w = new RiverWatcher(src, () => NOW.getTime());
  assert.deepEqual((await w.poll([TARBORO, kinOff], { home: true })).map((n) => n.gauge.id), ["TARN7"]);
  const before = src.reads;
  // Same minute: Kinston, just switched on, is read now all the same.
  assert.deepEqual((await w.poll([TARBORO, KINSTON], { home: true })).map((n) => n.gauge.id), ["HOKN7"]);
  assert.equal(src.reads, before + 1, "only the new place is read");
});

const notice = (r: unknown, place: Place, change: RiverNotice["change"] = { kind: "rise", first: true }): RiverNotice =>
  ({ gauge: g(r), place, change, floodStage: null });

test("a gauge already named near somewhere is close to the place, never near twice; a crest passed isn't given", () => {
  const athens = notice(raw("ATNA1", "Limestone Creek (AL) near Athens (Capshaw)", 34.75, -86.82, at(1, "no_flooding"), at(12, "minor", "2026-11-30T12:00:00Z")),
    { id: "hsv", name: "Huntsville", state: "AL", coord: { lat: 34.73, lon: -86.59 }, timeZone: "America/Chicago" });
  assert.match(riverAnnouncement(athens, NOW), /^Flood forecast for Limestone Creek near Athens \(Capshaw\), close to Huntsville, AL: minor flooding, cresting at 12 feet /);
  const passed = notice(raw("TARN7", "Tar River at Tarboro", 35.894, -77.533, at(15, "no_flooding"), at(19.5, "minor", "2026-11-29T12:00:00Z")), TARBORO);
  assert.equal(riverAnnouncement(passed, NOW), "Flood forecast for Tar River at Tarboro: minor flooding. It's at 15 feet now.");
});

test("past a few in one round, one summary, worst first, flooding over last", () => {
  const round = [
    notice(TARN7, TARBORO),
    notice(raw("GRNN7", "Tar River at Greenville", 35.62, -77.37, at(14, "no_flooding")), TARBORO, { kind: "over", flooded: true }),
    notice(SNFF1, SANFORD),
    notice(HOKN7, KINSTON),
    notice(KINN7, KINSTON)
  ];
  assert.ok(round.length > RIVER_NOTICES_SPOKEN);
  assert.equal(
    riverSummary(round),
    "5 flood changes at gauges near your places, worst first: St. Johns River near Sanford, major flooding now; " +
      "Contentnea Creek at Hookerton, near Kinston, NC, minor flooding now; Tar River at Tarboro, minor flooding forecast; " +
      "Neuse River at Kinston, minor flooding forecast; Tar River at Greenville, near Tarboro, NC, flooding over."
  );
  const toast = riverSummaryToast(round);
  assert.equal(toast.title, "5 flood changes at gauges near your places");
  assert.match(toast.body, /^St\. Johns River near Sanford, major flooding now\n/);
  assert.match(toast.body, /\nFrom the National Water Prediction Service\.$/);
});
