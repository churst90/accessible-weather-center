/**
 * NOAA's storm model (ProbSevere): reading its files, matching its storms
 * to the radars', the chances said as they reach a level, and Storms
 * mode's C.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { probSeverePath } from "../electron/probSevereGateway";
import { destinationPoint } from "../src/core/radar/TileMath";
import { whereText, type NarrationPlace, type RadarWording } from "../src/radar/level3/narrate";
import type { TrackedStorm } from "../src/radar/level3/storms";
import { RadarNarrationService, heardNews, type RadarNews } from "../src/radar/level3/service";
import type { PlaceAnnouncement } from "../src/radar/mrms/placeNews";
import { ProbSevereWatch, REARM_MS, chancesText, type StormChances } from "../src/radar/probsevere/chances";
import { ProbSevereSource, hourKey, parseProbSevere, type ProbSevereFetchResult } from "../src/radar/probsevere/source";

const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.7417, lon: -88.6367 }, timeZone: "America/Chicago", isHome: true };
const T0 = Date.parse("2026-12-08T20:20:00Z");
const MIN = 60_000;

test("a ProbSevere file's storms, as NCEP writes them", () => {
  const read = parseProbSevere(readFileSync("tests/fixtures/probsevere/MRMS_PROBSEVERE_20261208_200440.json", "utf8"));
  assert.equal(read.validTime, Date.parse("2026-12-08T20:04:40Z"));
  assert.equal(read.objects.length, 5);
  const o = read.objects.find((x) => x.id === "134163")!;
  assert.deepEqual([o.severe, o.tor, o.hail, o.wind], [11, 2, 0, 11], "its numbers are strings");
  assert.ok(Math.abs(o.centre.lat - 49.3) < 0.2 && Math.abs(o.centre.lon + 122.3) < 0.2, "the outline's centre");
  assert.throws(() => parseProbSevere(JSON.stringify({ features: [] })), /not a ProbSevere file/);
});

test("the gateway fetches only ProbSevere's files and hour listings", () => {
  assert.equal(probSeverePath("MRMS_PROBSEVERE_20261208_200440.json", undefined), "MRMS_PROBSEVERE_20261208_200440.json");
  assert.equal(probSeverePath("", "20261208_20"), "?P=MRMS_PROBSEVERE_20261208_20*");
  for (const [file, hour] of [["../etc/passwd", undefined], ["MRMS_PROBSEVERE_20261208_200440.json?x", undefined], ["", "20261208_2*"], ["", undefined], [5, "20261208_20"]]) {
    assert.equal(probSeverePath(file, hour), null, `${String(file)} ${String(hour)}`);
  }
  assert.equal(hourKey(Date.parse("2026-12-08T03:59:00Z")), "20261208_03");
});

type Obj = { id: string; at: { lat: number; lon: number }; tor: number; hail: number; wind: number; severe?: number };

/** NCEP, as a bridge serving the files put into it. */
function ncep() {
  const files = new Map<string, string>();
  let requests = 0;
  const name = (t: number) => {
    const d = new Date(t).toISOString();
    return `MRMS_PROBSEVERE_${d.slice(0, 10).replace(/-/g, "")}_${d.slice(11, 19).replace(/:/g, "")}.json`;
  };
  const bridge = {
    async fetchProbSevere({ file, hour }: { file: string; hour?: string }): Promise<ProbSevereFetchResult> {
      requests++;
      if (file) return files.has(file) ? { ok: true, text: files.get(file)! } : { ok: false, error: "404" };
      const names = [...files.keys()].filter((n) => n.startsWith(`MRMS_PROBSEVERE_${hour}`));
      return { ok: true, text: names.map((n) => `<a href="${n}">${n}</a>`).join("\n") };
    }
  };
  const put = (t: number, objects: Obj[]) => {
    const features = objects.map((o) => {
      const d = 0.05;
      const { lat, lon } = o.at;
      const ring = [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]];
      const p = { ID: o.id, ProbTor: String(o.tor), ProbHail: String(o.hail), ProbWind: String(o.wind), ProbSevere: String(o.severe ?? Math.max(o.tor, o.hail, o.wind)) };
      return { type: "Feature", properties: p, geometry: { type: "Polygon", coordinates: [ring] } };
    });
    const v = new Date(t).toISOString();
    files.set(name(t), JSON.stringify({ validTime: `${v.slice(0, 10).replace(/-/g, "")}_${v.slice(11, 19).replace(/:/g, "")} UTC`, type: "FeatureCollection", features }));
  };
  return { source: new ProbSevereSource(bridge), put, requests: () => requests };
}

function trackedStorm(id: string, coord: { lat: number; lon: number }, t: number): TrackedStorm {
  return {
    key: `KPAH ${id} ${t}`,
    site: "KPAH",
    id,
    firstSeen: new Date(t),
    history: [{
      scanTime: new Date(t),
      cell: { id, position: { azDeg: 0, rangeNm: 20, coord }, motion: null, forecast: [], forecastErrorNm: null, meanErrorNm: null },
      mesocyclones: [],
      vortices: [],
      hail: null,
      structure: null
    }]
  };
}

const AT = destinationPoint(MAYFIELD.coord, 270, 20);
const radarName = () => "Paducah";

/** The model's file at `t`, read with the storm's scan at `t` too. */
async function step(w: ProbSevereWatch, n: ReturnType<typeof ncep>, t: number, objects: Obj[], wording: RadarWording = "plain", storms?: TrackedStorm[]) {
  n.put(t, objects);
  const list = storms ?? [trackedStorm("W0", AT, t)];
  return w.check([MAYFIELD], wording, t + 30_000, { list, radarName });
}
const where = (t: number) => whereText(trackedStorm("W0", AT, t).history[0], [MAYFIELD], new Date(t + 30_000));
const w0 = (tor: number, hail: number, wind: number, severe?: number): Obj => ({ id: "500", at: AT, tor, hail, wind, ...(severe !== undefined ? { severe } : {}) });

test("a chance is said as it reaches 30, 50 or 70 percent, the caveat first, tornado first", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  const [a] = await step(w, n, T0, [w0(18, 40, 35)]);
  assert.equal(
    a.text,
    "NOAA's storm model, an estimate and not a warning, gives storm W0 on the Paducah radar a 40 percent chance of hail an inch or larger and a 35 percent chance of wind of 58 miles an hour or more in the next hour. The chance of a tornado is 18 percent. " + where(T0)
  );
  assert.deepEqual([a.kind, a.tier, a.quiet, a.title], ["probsevere", 3, true, "Storm model: hail chance 40 percent near you"]);
  assert.deepEqual(await step(w, n, T0 + 4 * MIN, [w0(22, 44, 38)]), [], "nothing new reached");

  const [tor] = await step(w, n, T0 + 8 * MIN, [w0(52, 40, 35)]);
  assert.equal(
    tor.text,
    "NOAA's storm model, an estimate and not a warning, gives storm W0 on the Paducah radar a 52 percent chance of a tornado in the next hour, up from 18 percent eight minutes ago. The chance of hail an inch or larger is 40 percent, and of wind of 58 miles an hour or more, 35 percent. " + where(T0 + 8 * MIN)
  );
  assert.deepEqual([tor.tier, tor.quiet, tor.title], [2, false, "Storm model: tornado chance 52 percent near you"], "a tornado at 50 percent is urgent storm news");
  assert.ok(!/warning:|alert/i.test(tor.title));

  // Hail and wind have had their caveat; a tornado's is every time.
  const [hail] = await step(w, n, T0 + 18 * MIN, [w0(45, 55, 35)]);
  assert.equal(
    hail.text,
    "NOAA's storm model gives storm W0 on the Paducah radar a 55 percent chance of hail an inch or larger in the next hour, up from 40 percent ten minutes ago. The chance of a tornado is 45 percent, and of wind of 58 miles an hour or more, 35 percent. " + where(T0 + 18 * MIN)
  );
  assert.equal(hail.tier, 3);
  const [both] = await step(w, n, T0 + 20 * MIN, [w0(72, 71, 35)]);
  assert.match(both.text, /^NOAA's storm model, an estimate and not a warning, gives storm W0 on the Paducah radar a 72 percent chance of a tornado and a 71 percent chance of hail an inch or larger in the next hour\. The chance of wind of 58 miles an hour or more is 35 percent\. /);
  assert.equal(both.title, "Storm model: tornado chance 72 percent near you");
  assert.deepEqual(both.at, { coord: AT, lead: "The storm is" }, "where the storm is, for the town its notification names");
});

test("a level is said again only after the chance stays under half of it for ten minutes", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  let t = T0;
  assert.equal((await step(w, n, t, [w0(31, 0, 0)])).length, 1);
  // Down under 15, back up before ten minutes: not again.
  for (const tor of [12, 10, 33]) assert.deepEqual(await step(w, n, (t += 2 * MIN), [w0(tor, 0, 0)]), [], `${tor}`);
  // Under half for ten minutes, then up: said again.
  const low = t + 2 * MIN;
  for (t = low; t <= low + REARM_MS; t += 2 * MIN) assert.deepEqual(await step(w, n, t, [w0(8, 0, 0)]), []);
  const [again] = await step(w, n, t, [w0(34, 0, 0)]);
  assert.match(again.text, /a 34 percent chance of a tornado in the next hour, up from under 5 percent|a 34 percent chance of a tornado in the next hour, up from 8 percent/);
  // Between half and the level, it isn't re-armed.
  assert.deepEqual(await step(w, n, (t += 2 * MIN), [w0(20, 0, 0)]), []);
  assert.deepEqual(await step(w, n, (t += 12 * MIN), [w0(20, 0, 0)]), []);
  assert.deepEqual(await step(w, n, (t += 2 * MIN), [w0(36, 0, 0)]), []);
});

test("up from under 5 percent, and a storm's first estimate", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  const other: Obj = { id: "600", at: destinationPoint(MAYFIELD.coord, 0, 30), tor: 0, hail: 0, wind: 0 };
  await step(w, n, T0, [w0(2, 0, 0), other]);
  const [rise] = await step(w, n, T0 + 6 * MIN, [w0(35, 0, 0), other]);
  assert.match(rise.text, /a 35 percent chance of a tornado in the next hour, up from under 5 percent six minutes ago\./);
  // A storm new to the model since the read before: its first estimate.
  const fresh: Obj = { id: "700", at: AT, tor: 0, hail: 31, wind: 0 };
  const [first] = await step(w, n, T0 + 8 * MIN, [fresh, other]);
  assert.match(first.text, /a 31 percent chance of hail an inch or larger in the next hour, its first estimate for this storm\./);
});

test("the radar's words, and both", async () => {
  const radar = ncep();
  const r = new ProbSevereWatch(radar.source);
  await step(r, radar, T0, [w0(18, 40, 35)], "radar");
  const [a] = await step(r, radar, T0 + 8 * MIN, [w0(52, 40, 35)], "radar");
  assert.equal(a.text, "ProbSevere, cell W0, Paducah radar: ProbTor 52%, up from 18% in 8 minutes; ProbHail 40%, ProbWind 35%. " + where(T0 + 8 * MIN));
  assert.equal(a.title, "ProbSevere: ProbTor 52% near you");
  const both = ncep();
  const b = new ProbSevereWatch(both.source);
  const [c] = await step(b, both, T0, [w0(18, 40, 35)], "both");
  assert.match(c.text, /^NOAA's storm model \(ProbSevere\), an estimate and not a warning, gives storm W0/);
});

test("only storms the radars track near the places, each matched once", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  const far = destinationPoint(MAYFIELD.coord, 90, 80);
  // A model storm with no radar storm, one far away, and one a few miles off its outline.
  const off = destinationPoint(AT, 0, 3);
  const said = await step(w, n, T0, [{ id: "1", at: destinationPoint(MAYFIELD.coord, 180, 30), tor: 60, hail: 0, wind: 0 }, { id: "2", at: far, tor: 60, hail: 0, wind: 0 }, { id: "3", at: off, tor: 0, hail: 60, wind: 0 }], "plain", [trackedStorm("W0", AT, T0), trackedStorm("F9", far, T0)]);
  assert.deepEqual(said.map((a) => a.text.match(/gives storm (\w+)/)![1]), ["W0"], "the far storm isn't read, the unmatched model storm isn't said");
  assert.match(said[0].text, /hail/);
  // The same file again: nothing read twice.
  assert.deepEqual(await w.check([MAYFIELD], "plain", T0 + MIN, { list: [trackedStorm("W0", AT, T0)], radarName }), []);
});

test("an old file isn't read", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  n.put(T0, [w0(60, 0, 0)]);
  assert.deepEqual(await w.check([MAYFIELD], "plain", T0 + 16 * MIN, { list: [trackedStorm("W0", AT, T0 + 16 * MIN)], radarName }), []);
});

test("C: a storm's chances, and why there are none", async () => {
  const n = ncep();
  const w = new ProbSevereWatch(n.source);
  const storm = trackedStorm("W0", AT, T0);
  const far = trackedStorm("F9", destinationPoint(MAYFIELD.coord, 90, 80), T0);
  assert.equal(w.chances(far, T0), null, "nothing read yet");
  await step(w, n, T0, [w0(18, 40, 35, 60)]);
  assert.equal(w.chances(far, T0), "far");
  await step(w, n, T0 + 8 * MIN, [w0(52, 40, 35, 70)]);
  const c = w.chances(storm, T0 + 10 * MIN) as StormChances;
  assert.equal(
    chancesText(c, "plain", T0 + 10 * MIN),
    "An estimate, not a warning. Chances in the next hour, from NOAA's storm model: tornado 52 percent, up from 18 eight minutes ago; hail an inch or larger 40 percent; wind of 58 miles an hour or more 35 percent; any severe weather 70 percent, up from 60 eight minutes ago. Updated 2 minutes ago."
  );
  assert.match(chancesText(c, "both", T0 + 10 * MIN), /from NOAA's storm model \(ProbSevere\): tornado 52 percent/);
  assert.equal(chancesText(c, "radar", T0 + 10 * MIN), "ProbSevere: ProbTor 52%, ProbHail 40%, ProbWind 35%, ProbSevere 70%, 2 minutes old.");
  const empty = ncep();
  const e = new ProbSevereWatch(empty.source);
  await step(e, empty, T0, []);
  assert.equal(chancesText(e.chances(storm, T0), "plain", T0), "NOAA's storm model has no estimate for this storm.");
  assert.equal(chancesText(w.chances(storm, T0 + 30 * MIN), "plain", T0), "No recent estimate from NOAA's storm model.");
  assert.equal(chancesText("far", "plain", T0), "NOAA's storm model is read only for storms within 50 miles of home or a favorite.");
  assert.equal(chancesText("replay", "plain", T0), "NOAA keeps the storm model's data only a day, so replays don't have it.");
  assert.equal(chancesText("off", "plain", T0), "NOAA's storm chances aren't read. Turn on Announce NOAA's storm chances (ProbSevere), in Settings, What to tell me.");
  w.forget();
  assert.equal(w.chances(storm, T0 + 10 * MIN), null, "forgotten");
});

/** A service with no radar feeds, its timers run by hand. */
function service(maxTier: 1 | 2 | 3) {
  const timers: Array<() => void> = [];
  const news: RadarNews[] = [];
  const s = new RadarNarrationService({
    settings: () => ({ wording: "plain", maxTier, probSevere: true }),
    makeFeed: () => ({ start() {}, stop() {} }),
    onNews: (x) => news.push(x),
    clock: () => T0,
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {}
  });
  s.watch([{ id: "KPAH", name: "Paducah", coord: { lat: 37.068, lon: -88.772 } }], [MAYFIELD]);
  return { s, news, run: () => timers.splice(0).forEach((fn) => fn()) };
}

test("the model's news is storm news: held to the tier, and never more than NOAA's estimate sound", () => {
  const tor: PlaceAnnouncement = { kind: "probsevere", place: MAYFIELD, tier: 2, text: "NOAA's storm model, an estimate and not a warning, gives …", title: "Storm model: tornado chance 52 percent near you", quiet: false };
  const hail: PlaceAnnouncement = { ...tor, tier: 3, quiet: true, title: "Storm model: hail chance 40 percent near you" };
  const told = service(3);
  told.s.tellPlaces([tor, hail]);
  told.run();
  const [n] = told.news;
  assert.deepEqual(n.places, [tor, hail]);
  // Never the warning sound or the alert channel: a normal notice, and NOAA's estimate sound.
  assert.deepEqual(n.notices.map((x) => x.urgency), ["normal", "normal"]);
  assert.deepEqual(n.cue, { level: "radarEstimate", voice: ["model-tornado", "where-home"] });
  const quiet = service(3);
  quiet.s.tellPlaces([hail]);
  quiet.run();
  assert.equal(quiet.news[0].cue, null, "a quiet chance makes no sound");
  const held = service(1);
  held.s.tellPlaces([tor, hail]);
  held.run();
  assert.deepEqual(held.news, [], "held to How much to tell");
  for (const x of [told, quiet, held]) x.s.stop();
  // Its own switch.
  assert.equal(heardNews(n, { detections: true, lightning: true, probSevere: false })?.places.length ?? 0, 0);
  assert.deepEqual(heardNews(n, { detections: false, lightning: false, probSevere: true })?.places, [tor, hail]);
});
