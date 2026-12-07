// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import {
  aChance, parseWatchProbs, watchNumberOf, watchProbsBrief, watchProbsDetail, watchProbsToast, type WatchProbs
} from "../src/core/spc/watchProbs";
import { LIST_EVERY_MS, WANT_MS, WatchProbsWatcher } from "../src/core/spc/WatchProbsWatcher";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place, WeatherAlert } from "../src/core/types";

/**
 * The Storm Prediction Center's probabilities for a watch (WWP), from the
 * real tables for the watches of 6 December 2026, and one for a
 * particularly dangerous situation written the way SPC writes them.
 */

const fixture = (id: string): string => JSON.parse(readFileSync(`tests/fixtures/wwp/${id}.json`, "utf8")).productText;
const WT723 = fixture("42dc51f9-624c-482a-a36e-e724dc460e90");
const WT724 = fixture("666d74d4-5e7c-4e5e-baa6-57406da85962");
const WS722 = fixture("d9d81f1d-066f-45e8-8fcf-f81711f409db");
const PDS = `
WWUS40 KWNS 110132
WWP2

TORNADO WATCH PROBABILITIES FOR WT 0552
NWS STORM PREDICTION CENTER NORMAN OK
0732 PM CST FRI DEC 10 2021

WT 0552 PDS
PROBABILITY TABLE:
PROB OF 2 OR MORE TORNADOES                        : >95%
PROB OF 1 OR MORE STRONG /EF2-EF5/ TORNADOES       :  90%
PROB OF 10 OR MORE SEVERE WIND EVENTS              :  60%
PROB OF 1 OR MORE WIND EVENTS >= 65 KNOTS          :  30%
PROB OF 10 OR MORE SEVERE HAIL EVENTS              :  60%
PROB OF 1 OR MORE HAIL EVENTS >= 2 INCHES          :  50%
PROB OF 6 OR MORE COMBINED SEVERE HAIL/WIND EVENTS : >95%

&&
ATTRIBUTE TABLE:
MAX HAIL /INCHES/                            : 2.0
MAX WIND GUSTS SURFACE /KNOTS/               : 60
MAX TOPS /X 100 FEET/                        : 500
MEAN STORM MOTION VECTOR /DEGREES AND KNOTS/ : 24045
PARTICULARLY DANGEROUS SITUATION             : YES

$$
`;

test("the table read: kind, number, each chance with SPC's under and over, the expected storms", () => {
  const p = parseWatchProbs(WT723)!;
  assert.deepEqual(p, {
    kind: "tornado", number: 723, pds: false,
    tornadoes2: { pct: 50, bound: null }, strongTornado: { pct: 40, bound: null },
    wind10: { pct: 50, bound: null }, wind65kt: { pct: 20, bound: null },
    hail10: { pct: 5, bound: "under" }, hail2in: { pct: 5, bound: "under" }, combined6: { pct: 60, bound: null },
    maxHailIn: 1, maxGustMph: 70, topsFt: 50_000, motion: { towardDeg: 60, mph: 40 }
  });
  assert.equal(parseWatchProbs(WS722)!.kind, "severe");
  assert.equal(parseWatchProbs(WS722)!.number, 722);
  const pds = parseWatchProbs(PDS)!;
  assert.equal(pds.pds, true);
  assert.deepEqual(pds.tornadoes2, { pct: 95, bound: "over" });
  assert.equal(pds.motion?.mph, 52);
  assert.equal(parseWatchProbs("SOME OTHER PRODUCT"), null);
});

test("the watch an alert is, from its VTEC; none for a warning", () => {
  assert.equal(watchNumberOf({ VTEC: ["/O.NEW.KRAH.TO.A.0724.261207T0309Z-261207T1000Z/"] }), 724);
  assert.equal(watchNumberOf({ VTEC: ["/O.CON.KPAH.SV.A.0722.000000T0000Z-261207T0700Z/"] }), 722);
  assert.equal(watchNumberOf({ VTEC: ["/O.NEW.KPAH.TO.W.0101.211211T0326Z-211211T0415Z/"] }), null);
  assert.equal(watchNumberOf({ VTEC: ["/O.NEW.KPAH.FF.A.0003.211211T0000Z-211211T1200Z/"] }), null, "a flood watch has no table");
  assert.equal(watchNumberOf(undefined), null);
});

test("said: which watch and where, then the two chances for its kind, each as a chance; a dangerous situation first", () => {
  assert.equal(watchProbsBrief(parseWatchProbs(WT724)!, "home"),
    "Tornado Watch 724, over home: the Storm Prediction Center gives a 30 percent chance of 2 or more tornadoes, and a 20 percent chance of a strong tornado.");
  assert.equal(watchProbsBrief(parseWatchProbs(WS722)!, "Paducah, KY"),
    "Severe Thunderstorm Watch 722, over Paducah, KY: the Storm Prediction Center gives a 60 percent chance of 10 or more damaging wind reports, and a 20 percent chance of 10 or more severe hail reports.");
  assert.equal(watchProbsBrief(parseWatchProbs(PDS)!, "home"),
    "Tornado Watch 552, over home, is a particularly dangerous situation. The Storm Prediction Center gives a more than 95 percent chance of 2 or more tornadoes, and a 90 percent chance of a strong tornado.");
  assert.match(watchProbsBrief(parseWatchProbs(WT724)!), /^Tornado Watch 724: the/);
  assert.deepEqual(watchProbsToast(parseWatchProbs(WT724)!, "home"), {
    title: "Tornado Watch 724 chances",
    body: "Over home.\nChance of 2 or more tornadoes: 30 percent\nChance of a strong tornado: 20 percent",
    urgency: "normal"
  });
  assert.match(watchProbsToast(parseWatchProbs(PDS)!, "home").body, /^Particularly dangerous situation\.\nOver home\.\nChance of 2 or more tornadoes: over 95 percent\n/);
});

test("a chance takes the article its number is said with", () => {
  assert.equal(aChance({ pct: 80, bound: null }), "an 80 percent chance");
  assert.equal(aChance({ pct: 8, bound: null }), "an 8 percent chance");
  assert.equal(aChance({ pct: 11, bound: null }), "an 11 percent chance");
  assert.equal(aChance({ pct: 18, bound: null }), "an 18 percent chance");
  assert.equal(aChance({ pct: 10, bound: null }), "a 10 percent chance");
  assert.equal(aChance({ pct: 5, bound: "under" }), "a less than 5 percent chance");
});

test("the details: a sentence for each kind of storm, then what's expected", () => {
  assert.equal(watchProbsDetail(parseWatchProbs(WT723)!),
    "The Storm Prediction Center's chances for this watch. " +
    "Tornadoes: a 50 percent chance of 2 or more, and a 40 percent chance of a strong one (EF2 or stronger). " +
    "Wind: a 50 percent chance of 10 or more damaging wind reports, and a 20 percent chance of a gust of 75 miles an hour or more. " +
    "Hail: a less than 5 percent chance of 10 or more severe hail reports, and a less than 5 percent chance of hail 2 inches or larger. " +
    "In all: a 60 percent chance of 6 or more hail or wind reports. " +
    "Expected: hail up to 1 inch (quarter size); gusts up to 70 miles an hour; storm tops to 50,000 feet; storms moving northeast at 40 miles an hour.");
  assert.match(watchProbsDetail(parseWatchProbs(WT724)!), /Expected: hail up to half an inch; /);
  assert.match(watchProbsDetail(parseWatchProbs(PDS)!), /^A particularly dangerous situation\. The Storm Prediction Center's chances for this watch\. Tornadoes: a more than 95 percent chance of 2 or more, .*hail up to 2 inches \(hen egg size\); .*storms moving northeast at 52 miles an hour\.$/);
});

function feed(products: Array<{ id: string; text: string; issued?: Date }>) {
  let lists = 0;
  const reads: string[] = [];
  const source = {
    listProducts: async (type: string) => {
      assert.equal(type, "WWP");
      lists++;
      return products.map((p) => ({ id: p.id, issued: p.issued ?? new Date(Date.parse("2026-12-07T03:03:00Z")) }));
    },
    getProductText: async (id: string) => { reads.push(id); return products.find((p) => p.id === id)!.text; }
  };
  return { source, reads, lists: () => lists, products };
}

test("the watcher tells each wanted watch's chances once, reading each table once", async () => {
  let now = Date.parse("2026-12-07T03:10:00Z");
  const f = feed([{ id: "724", text: WT724 }, { id: "723", text: WT723 }, { id: "722", text: WS722 }]);
  const w = new WatchProbsWatcher(f.source, () => now);
  assert.deepEqual(await w.poll(), [], "nothing wanted, nothing asked");
  assert.equal(f.lists(), 0);

  w.want([723, null, undefined].map((number) => ({ number, over: "home" })));
  const told = await w.poll();
  assert.deepEqual(told.map((t) => [t.probs.number, t.over]), [[723, "home"]]);
  assert.deepEqual(f.reads, ["724", "723"], "newest first, stopping at the one wanted");
  assert.equal(w.get(724)?.number, 724, "read on the way, kept for the details");
  w.want([{ number: 723, over: "home" }]);
  now += LIST_EVERY_MS;
  assert.deepEqual(await w.poll(), [], "told once");

  w.want([{ number: 724, over: "home" }, { number: 722, over: "Paducah, KY" }, { number: 724, over: "Murray, KY" }]);
  assert.deepEqual((await w.poll()).map((t) => [t.probs.number, t.over]), [[722, "Paducah, KY"], [724, "home"]], "told for where first wanted");
  assert.deepEqual(f.reads, ["724", "723", "722"], "724 not read twice");
});

test("a watch whose table isn't out yet is looked for again each poll, not more than every two minutes, for an hour", async () => {
  let now = Date.parse("2026-12-07T03:10:00Z");
  const f = feed([{ id: "723", text: WT723 }]);
  const w = new WatchProbsWatcher(f.source, () => now);
  w.want([{ number: 724, over: "home" }]);
  assert.deepEqual(await w.poll(), []);
  now += 60_000;
  assert.deepEqual(await w.poll(), []);
  assert.equal(f.lists(), 1, "a minute on: not asked again");
  f.products.unshift({ id: "724", text: WT724 });
  now += 60_000;
  assert.deepEqual((await w.poll()).map((t) => t.probs.number), [724], "out now: told");
  assert.equal(f.lists(), 2);

  w.want([{ number: 999, over: "home" }]);
  now += WANT_MS + 1;
  const lists = f.lists();
  assert.deepEqual(await w.poll(), []);
  assert.equal(f.lists(), lists, "given up on after an hour");
});

test("a failed list or read is tried again later, never thrown; old tables are last year's", async () => {
  let now = Date.parse("2026-12-07T03:10:00Z");
  let down = true;
  const w = new WatchProbsWatcher({
    listProducts: async () => { if (down) throw new Error("offline"); return [{ id: "old", issued: new Date(now - 3 * 86_400_000) }]; },
    getProductText: async () => WT723
  }, () => now);
  w.want([{ number: 723, over: "home" }]);
  assert.deepEqual(await w.poll(), []);
  down = false;
  now += LIST_EVERY_MS;
  assert.deepEqual(await w.poll(), [], "three days old: not this watch");
});

test("a watch that ends before its table is found is never told", async () => {
  let now = Date.parse("2026-12-07T03:10:00Z");
  const f = feed([{ id: "723", text: WT723 }]);
  const w = new WatchProbsWatcher(f.source, () => now);
  w.want([{ number: 724, over: "home" }]);
  assert.deepEqual(await w.poll(), []);
  f.products.unshift({ id: "724", text: WT724 });
  w.unwant([724, null]);
  now += LIST_EVERY_MS;
  assert.deepEqual(await w.poll(), []);
});

test("a table that can't be read is passed over for the ones after it, and tried again", async () => {
  let now = Date.parse("2026-12-07T03:10:00Z");
  let broken = true;
  const reads: string[] = [];
  const w = new WatchProbsWatcher({
    listProducts: async () => [{ id: "724", issued: new Date(now) }, { id: "723", issued: new Date(now) }],
    getProductText: async (id) => {
      reads.push(id);
      if (id === "724" && broken) throw new Error("500");
      return id === "724" ? WT724 : WT723;
    }
  }, () => now);
  w.want([{ number: 723, over: "home" }, { number: 724, over: "home" }]);
  assert.deepEqual((await w.poll()).map((t) => t.probs.number), [723]);
  broken = false;
  now += LIST_EVERY_MS;
  assert.deepEqual((await w.poll()).map((t) => t.probs.number), [724]);
  assert.deepEqual(reads, ["724", "723", "724"]);
});

const HOME: Place = {
  id: "home", name: "Raleigh", state: "NC", coord: { lat: 35.78, lon: -78.64 },
  isHome: true, timeZone: "America/New_York"
};
const WATCH: WeatherAlert = {
  id: "watch", event: "Tornado Watch",
  headline: "Tornado Watch issued December 6 at 10:09PM EST until December 7 at 5:00AM EST by NWS Raleigh NC",
  description: "", instruction: null, severity: "Severe", certainty: "Possible", urgency: "Future",
  sent: new Date(), effective: new Date(), expires: new Date(Date.now() + 6 * 3_600_000),
  polygon: null, affectedZones: [], affectedAreaDescription: "Wake, NC", watchNumber: 724
};

test("Map Navigation's Enter on a watch gives its chances after the headline; the arrow's brief doesn't", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const scanner = {
    getSnapshot: () => ({ storms: [] }),
    subscribe: () => () => {},
    probeAt: () => ({ cell: null, nearestStorm: null, stormDistanceMi: null })
  } as unknown as StormScanner;
  const weather = {
    getActiveAlerts: async () => [WATCH],
    getRadarSites: async () => [],
    reverseGeocode: () => new Promise(() => {})
  } as unknown as WeatherService;
  const rv = { getManifest: async () => ({ host: "", radar: { past: [], nowcast: [] } }) } as unknown as RainViewerClient;
  const probs = parseWatchProbs(WT724)!;
  const m = mount(
    <MapNavView place={HOME} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={new SettingsStore()}
      watchProbs={(n): WatchProbs | null => (n === 724 ? probs : null)} active />
  );
  const key = (k: string) => act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });
  try {
    await settle();
    key("PageDown");
    key("PageDown");
    await settle();
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    assert.equal(list.getAttribute("aria-label"), "Alerts");
    const opt = document.getElementById(list.getAttribute("aria-activedescendant")!)!;
    assert.doesNotMatch(opt.getAttribute("aria-label")!, /chances/);
    said.length = 0;
    key("Enter");
    assert.match(said[0], /^Tornado Watch 724\. Tornado Watch issued .*by NWS Raleigh NC\. The Storm Prediction Center's chances for this watch\. Tornadoes: a 30 percent chance of 2 or more, .*storms moving northeast at 40 miles an hour\. Severity: Severe\./);
  } finally {
    m.unmount();
  }
});
