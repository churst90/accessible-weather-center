/**
 * Tonight's sky: the sun, moon and planets as astronomy-engine works them
 * out, and the three feeds as they come back. The feeds are real, from
 * 2026-11-28: SWPC's Kp forecast, CelesTrak's ISS orbit, and the NWS sky
 * cover grid for Memphis (fixtures/sky).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Place } from "../src/core/types";
import { nightOf, nightText, phaseName } from "../src/core/sky/astro";
import { kpReaches, kpText, kpThreshold, magneticLatitude, parseKp, stormWords } from "../src/core/sky/aurora";
import { cloudText, durationMs, meanCover, parseSkyCover, skyWord } from "../src/core/sky/clouds";
import { orbitAgeDays, parseOrbit, passes, passText, type Pass } from "../src/core/sky/iss";
import { SkyService, auroraAnnouncement, auroraToast, skyReport, type SkySource } from "../src/core/sky/SkyService";

const fx = (f: string): unknown => JSON.parse(readFileSync(`tests/fixtures/sky/${f}`, "utf8"));
const KP = () => fx("swpc-kp-forecast-2026-11-28.json");
const ORBIT = () => fx("celestrak-iss-2026-11-28.json");
const COVER = () => fx("nws-gridpoint-meg-skycover.json");

const MEMPHIS: Place = { id: "home", name: "Memphis", state: "TN", coord: { lat: 35.15, lon: -90.05 }, isHome: true, timeZone: "America/Chicago" };
const MINNEAPOLIS: Place = { id: "home", name: "Minneapolis", state: "MN", coord: { lat: 44.98, lon: -93.27 }, isHome: true, timeZone: "America/Chicago" };
/** 3:30 PM in Memphis, before sunset. */
const AFTERNOON = new Date("2026-11-28T21:30:00Z");
/** 9:30 PM in Minneapolis, the sun far down, in SWPC's Kp 4.67 block. */
const EVENING = new Date("2026-11-29T03:30:00Z");

/** A sky cover grid of one value from `from` for a day. */
function flatCover(pct: number, from = "2026-11-28T12:00:00+00:00"): unknown {
  return { properties: { skyCover: { values: [{ validTime: `${from}/P1D`, value: pct }] } } };
}

test("the night: sunset, full dark and sunrise in the place's zone", () => {
  const n = nightOf(MEMPHIS.coord, AFTERNOON);
  assert.equal(nightText(n, MEMPHIS.timeZone), "Sunset at 4:48 PM. Fully dark from 6:18 PM until 5:18 AM. Sunrise at 6:48 AM.");
  // Past sunset, the night is the one under way, not the next.
  const late = nightOf(MEMPHIS.coord, new Date("2026-11-29T07:00:00Z"));
  assert.equal(late.sunset?.getTime(), n.sunset?.getTime());
});

test("a summer night in Fairbanks never gets fully dark", () => {
  const n = nightOf({ lat: 64.84, lon: -147.72 }, new Date("2027-06-20T20:00:00Z"));
  assert.match(nightText(n, "America/Anchorage"), /doesn't get fully dark/);
});

test("the moon's phase is named, quarters within 12 degrees", () => {
  assert.equal(phaseName(3), "new");
  assert.equal(phaseName(45), "a waxing crescent");
  assert.equal(phaseName(95), "first quarter");
  assert.equal(phaseName(130), "a waxing gibbous");
  assert.equal(phaseName(185), "full");
  assert.equal(phaseName(230), "a waning gibbous");
  assert.equal(phaseName(268), "last quarter");
  assert.equal(phaseName(320), "a waning crescent");
});

test("the report reads every section, the planets as sentences", () => {
  const r = skyReport(MEMPHIS, AFTERNOON, parseSkyCover(COVER()), parseKp(KP()), parseOrbit(ORBIT()));
  assert.deepEqual(r.sections.map((s) => s.title), ["Tonight", "Planets", "Coming up", "Northern lights", "Space station"]);
  const [tonight, planets, coming, aurora, iss] = r.sections.map((s) => s.paragraphs);
  assert.equal(tonight[1], "The moon is a waning gibbous, 72 percent lit. It rises at 9:22 PM.");
  assert.equal(tonight[2], "The forecast sky: mostly cloudy all night, about 85 percent cloud cover.");
  assert.equal(planets[0], "Saturn, easy to see, is high in the southeast as it gets dark, peaks high up in the south at 8:06 PM, and sets in the west at 2:06 AM.");
  assert.match(planets.join(" "), /Jupiter, very bright, rises in the east at 10:43 PM/);
  assert.match(planets.join(" "), /Venus, the brightest planet, rises in the east at 3:33 AM and is partway up/);
  assert.equal(coming[0], "Last quarter moon: Tuesday, December 1, at 12:09 AM.");
  assert.match(coming.join(" "), /The Geminids meteor shower peaks around the night of Sunday, December 13 into Monday.*The moon won't get in the way\./);
  assert.match(coming.join(" "), /The winter solstice, the shortest day: Monday, December 21, at 2:50 PM CST\./);
  assert.equal(aurora[0], "Tonight's geomagnetic activity peaks at Kp 4.7, a minor geomagnetic storm, G1, from 9:00 PM to 12:00 AM.");
  assert.match(aurora[1], /^From Memphis, TN the northern lights are seen only in the rarest, strongest storms/);
  assert.match(iss[0], /^4 passes you can see in the next five days\. It looks like a bright, steady star/);
  assert.equal(iss[2], "Tomorrow at 5:53 PM: appears in the northwest, climbs to 40 degrees up in the northeast at 5:56 PM, and fades out in the east at 5:58 PM, going into Earth's shadow.");
  assert.match(iss[3], /^Monday, November 30, at 6:42 PM: appears in the west/);
  assert.match(iss[4], /and is gone in the southeast at 6:00 PM\.$/);
});

test("each feed that fails says so, and the rest is read", () => {
  const r = skyReport(MEMPHIS, AFTERNOON, null, null, null);
  const said = r.sections.map((s) => s.paragraphs.join(" "));
  assert.match(said[0], /No cloud forecast is available right now\./);
  assert.match(said[1], /Saturn/);
  assert.equal(said[3], "The aurora forecast couldn't be loaded from the Space Weather Prediction Center.");
  assert.equal(said[4], "The space station's orbit couldn't be loaded from CelesTrak.");
});

test("Kp: parsed as UTC, said to a decimal, scaled as SWPC does", () => {
  const kp = parseKp(KP());
  assert.ok(kp.length > 40);
  const block = kp.find((b) => b.start.toISOString() === "2026-11-29T03:00:00.000Z");
  assert.equal(block?.kp, 4.67);
  assert.equal(block?.kind, "predicted");
  assert.deepEqual(parseKp([{ time_tag: "nope", kp: 3 }, { kp: 2 }, null, "x"]), []);
  assert.deepEqual(parseKp({}), []);
  assert.equal(kpText(4.67), "Kp 4.7");
  assert.equal(kpText(5), "Kp 5");
  assert.equal(stormWords(3.33), "quiet");
  assert.equal(stormWords(3.67), "active");
  assert.equal(stormWords(4.67), "a minor geomagnetic storm, G1");
  assert.equal(stormWords(6.33), "a moderate geomagnetic storm, G2");
  assert.equal(stormWords(9), "an extreme geomagnetic storm, G5");
});

test("what it takes goes by magnetic latitude: Seattle is nearer the pole than its map latitude says", () => {
  const seattle = { lat: 47.6, lon: -122.33 };
  assert.ok(magneticLatitude(seattle) > 52 && magneticLatitude(seattle) < 54);
  assert.equal(kpThreshold(MINNEAPOLIS.coord), 4);
  assert.equal(kpThreshold({ lat: 41.88, lon: -87.63 }), 6);
  assert.equal(kpThreshold(MEMPHIS.coord), null);
  assert.equal(kpReaches(3.67, MINNEAPOLIS.coord), true);
  assert.equal(kpReaches(3.33, MINNEAPOLIS.coord), false);
  assert.equal(kpReaches(9, MEMPHIS.coord), false);
  const r = skyReport(MINNEAPOLIS, AFTERNOON, null, parseKp(KP()), null);
  assert.match(r.sections[3].paragraphs[1], /^From Minneapolis, MN the northern lights usually take about Kp 4, so they may be seen low in the northern sky/);
  const south = skyReport({ ...MINNEAPOLIS, name: "Hobart", state: "", coord: { lat: -42.88, lon: 147.33 }, timeZone: "Australia/Hobart" }, AFTERNOON, null, parseKp(KP()), null);
  assert.equal(south.sections[3].title, "Southern lights");
});

test("sky cover: durations, means and the NWS's words", () => {
  assert.equal(durationMs("PT1H"), 3_600_000);
  assert.equal(durationMs("P1DT6H"), 30 * 3_600_000);
  assert.equal(durationMs("PT30M"), 1_800_000);
  assert.equal(durationMs("P"), null);
  assert.equal(durationMs("1H"), null);
  const spans = parseSkyCover(COVER());
  const four = spans.find((s) => s.start.toISOString() === "2026-11-29T04:00:00.000Z");
  assert.equal(four?.end.toISOString(), "2026-11-29T06:00:00.000Z");
  assert.equal(meanCover(spans, new Date("2026-11-28T15:00:00Z"), new Date("2026-11-28T17:00:00Z")), 23);
  assert.equal(meanCover(spans, new Date("2026-11-20T00:00:00Z"), new Date("2026-11-28T17:00:00Z")), null);
  assert.deepEqual([0, 20, 50, 75, 95].map(skyWord), ["clear", "mostly clear", "partly cloudy", "mostly cloudy", "cloudy"]);
});

test("the cloud sentence splits evening from after midnight, and only the rest once past it", () => {
  const n = nightOf(MEMPHIS.coord, AFTERNOON);
  const mid = new Date((n.start.getTime() + n.end.getTime()) / 2);
  const split = [
    { start: new Date(n.start.getTime() - 3_600_000), end: mid, pct: 20 },
    { start: mid, end: new Date(n.end.getTime() + 3_600_000), pct: 70 }
  ];
  assert.equal(cloudText(split, n, AFTERNOON), "The forecast sky: mostly clear this evening, about 20 percent cloud cover, then mostly cloudy after midnight, about 70 percent.");
  const lateNow = new Date(n.end.getTime() - 2 * 3_600_000);
  assert.equal(cloudText(split, n, lateNow), "The forecast sky for the rest of the night: mostly cloudy, about 70 percent cloud cover.");
  assert.equal(cloudText([], n, AFTERNOON), "No cloud forecast is available right now.");
});

test("ISS passes: lit and in a dark sky, at least 15 degrees up", () => {
  const orbit = parseOrbit(ORBIT())!;
  assert.ok(orbit);
  assert.ok(orbitAgeDays(orbit, AFTERNOON) < 1);
  const list = passes(orbit, MEMPHIS.coord, AFTERNOON);
  assert.equal(list.length, 4);
  for (const p of list) {
    assert.ok(p.topAlt >= 15);
    assert.ok(p.start < p.top || p.start.getTime() === p.top.getTime());
  }
  assert.equal(parseOrbit([]), null);
  assert.equal(parseOrbit({}), null);
  const stale = skyReport(MEMPHIS, new Date("2027-01-15T21:30:00Z"), null, null, orbit);
  assert.equal(stale.sections[4].paragraphs[0], "The space station's orbit data is too old to say when it passes.");
});

test("a pass at its highest as it appears says so", () => {
  const at = (iso: string) => new Date(iso);
  const p: Pass = {
    start: at("2026-11-28T23:41:00Z"), startAz: 315, top: at("2026-11-28T23:41:00Z"), topAz: 315, topAlt: 44,
    end: at("2026-11-28T23:44:00Z"), endAz: 90, intoShadow: false
  };
  assert.equal(passText(p, AFTERNOON, MEMPHIS.timeZone), "Today at 5:41 PM: appears 44 degrees up in the northwest, its highest, and is gone in the east at 5:44 PM.");
});

/** A source that counts its requests. */
function source(kp: () => unknown = KP, orbit: () => unknown = ORBIT): SkySource & { asked: { kp: number; orbit: number } } {
  const asked = { kp: 0, orbit: 0 };
  return {
    asked,
    kp: async () => { asked.kp++; return kp(); },
    issOrbit: async () => { asked.orbit++; return orbit(); }
  };
}

test("the aurora notice: Kp enough here, dark, and mostly clear; once a night", async () => {
  let now = EVENING.getTime();
  const src = source();
  const svc = new SkyService(src, async () => flatCover(20), () => now);
  const n = await svc.pollAurora([MINNEAPOLIS], { home: true });
  assert.ok(n);
  assert.equal(n.kp, 4.67);
  assert.equal(auroraAnnouncement(n), "The northern lights may be visible from home now: geomagnetic activity is at Kp 4.7, a minor geomagnetic storm, G1, and the sky is mostly clear. Look low to the north from somewhere dark.");
  const toast = auroraToast(n, EVENING);
  assert.equal(toast.title, "Northern lights possible");
  assert.match(toast.body, /^Kp 4\.7, a minor geomagnetic storm, G1\.\nSky mostly clear at home\./);
  assert.doesNotMatch(`${toast.title} ${toast.body}`, /warning/i);
  // Told once a night.
  now += 30 * 60_000;
  assert.equal(await svc.pollAurora([MINNEAPOLIS], { home: true }), null);
});

test("no aurora notice when cloudy, in daylight, too far south, turned off, or the clouds are unknown", async () => {
  const svc = (cover: () => Promise<unknown>, at = EVENING) => new SkyService(source(), cover, () => at.getTime());
  assert.equal(await svc(async () => flatCover(80)).pollAurora([MINNEAPOLIS], { home: true }), null);
  assert.equal(await svc(async () => flatCover(0), new Date("2026-11-28T19:00:00Z")).pollAurora([MINNEAPOLIS], { home: true }), null);
  assert.equal(await svc(async () => flatCover(0)).pollAurora([MEMPHIS], { home: true }), null);
  assert.equal(await svc(async () => flatCover(0)).pollAurora([MINNEAPOLIS], { home: false }), null);
  assert.equal(await svc(async () => { throw new Error("down"); }).pollAurora([MINNEAPOLIS], { home: true }), null);
  assert.equal(await svc(async () => flatCover(0)).pollAurora([{ ...MINNEAPOLIS, isHome: false }], { home: true }), null);
});

test("the feeds are cached, shared between callers, and kept when a refetch fails", async () => {
  let now = EVENING.getTime();
  let fail = false;
  const src = source(() => { if (fail) throw new Error("down"); return KP(); });
  let covers = 0;
  const svc = new SkyService(src, async () => { covers++; return flatCover(20); }, () => now);
  await Promise.all([svc.report(MINNEAPOLIS), svc.report(MINNEAPOLIS)]);
  assert.deepEqual(src.asked, { kp: 1, orbit: 1 });
  assert.equal(covers, 1);
  now += 20 * 60_000;
  fail = true;
  const r = await svc.report(MINNEAPOLIS);
  assert.equal(src.asked.kp, 2);
  assert.equal(src.asked.orbit, 1);
  assert.match(r.sections[3].paragraphs[0], /^Tonight's geomagnetic activity/);
});
