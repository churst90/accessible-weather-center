/**
 * The radar narration as the app hears it, with stand-in feeds fed the
 * Paducah scans from the night of the Mayfield tornado, and the same scans
 * relabelled as a second radar's, so one storm is seen twice.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLevel3 } from "../src/radar/level3/product";
import { LEVEL3_PRODUCTS, type Level3FeedOptions, type Level3Scan } from "../src/radar/level3/feed";
import { RadarNarrationService, SPOKEN_ROUTINE, narrationPlaces, speechOrder, type RadarNews } from "../src/radar/level3/service";
import type { Place } from "../src/core/types";
import type { NarrationPlace, RadarWording } from "../src/radar/level3/narrate";
import type { Tier } from "../src/radar/level3/narrator";

function scan(stamp: string, site = "KPAH"): Level3Scan {
  const products: Level3Scan["products"] = {};
  for (const name of LEVEL3_PRODUCTS) {
    const p = readLevel3(readFileSync(`tests/fixtures/level3/PAH_${name}_2021_12_11_${stamp}`));
    assert.ok(p);
    products[name] = p;
  }
  return { site, scanTime: products.NST!.scanTime, products };
}

const site = (id: string, name: string, lat: number, lon: number) => ({ id, name, coord: { lat, lon } });
const SITES = [site("KPAH", "Paducah", 37.068, -88.772), site("KHPX", "Fort Campbell", 36.737, -87.285), site("KVWX", "Evansville", 38.26, -87.725)];
const MAYFIELD: NarrationPlace = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };

function harness(settings: { wording: RadarWording; maxTier: Tier } = { wording: "plain", maxTier: 4 }) {
  const feeds = new Map<string, Level3FeedOptions>();
  const news: RadarNews[] = [];
  let pending: (() => void) | null = null;
  const clock = { t: scan("03_23_49").scanTime.getTime() + 120_000 };
  const service = new RadarNarrationService({
    onNews: (n) => news.push(n),
    settings: () => settings,
    makeFeed: (o) => {
      feeds.set(o.site, o);
      return { start() {}, stop() {} };
    },
    clock: () => clock.t,
    setTimer: (fn) => {
      pending = fn;
      return 1;
    },
    clearTimer: () => {
      pending = null;
    }
  });
  const land = (id: string, s: Level3Scan) => feeds.get(id)!.onScan(s);
  const flush = () => {
    const fn = pending;
    pending = null;
    fn?.();
  };
  return { service, feeds, news, clock, settings, land, flush, waiting: () => pending !== null };
}

const kinds = (n: RadarNews) => n.spoken.flatMap((a) => a.events.map((e) => e.kind));

test("scans landing together are told as one batch: summaries in one line, the tornado signature first and said once", () => {
  const h = harness();
  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.land("KHPX", scan("03_23_49", "KHPX"));
  assert.equal(h.news.length, 0, "held for the rest of the batch");
  h.flush();
  assert.equal(h.news.length, 1);
  const [n] = h.news;
  assert.match(n.summary!, /^Paducah radar, 9:23 PM scan: 34 storms; .* Fort Campbell radar, 9:23 PM scan: 34 storms; /);
  assert.equal(n.spoken[0].storm.id, "W0");
  assert.equal(n.spoken[0].tier, 1);
  assert.equal(kinds(n).filter((k) => k === "tvs-appeared").length, 1, "two radars see it; it's said once");
  assert.ok(n.spoken.every((a) => a.tier <= 2), "a first scan says only urgent news");
  assert.equal(n.more, null);
  assert.equal(n.cue, "radarRotation");
  assert.deepEqual(n.notices[0], { title: "Possible tornado, 5 miles north-northeast of you", body: n.spoken[0].body, urgency: "critical" });
  const said = speechOrder(n);
  assert.match(said[0], /^Possible tornado, /, "the tornado signature before the summary");
  assert.equal(said[1], n.summary);
  assert.equal(said.length, n.spoken.length + 1);
  assert.ok(n.notices.slice(1).every((x) => x.urgency === "normal"));
});

test("routine news is capped and counted; urgent news never is", () => {
  const h = harness();
  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.land("KHPX", scan("03_23_49", "KHPX"));
  h.flush();
  h.clock.t += 6 * 60_000;
  h.land("KPAH", scan("03_29_39"));
  h.land("KHPX", scan("03_29_39", "KHPX"));
  h.flush();
  const n = h.news[1];
  assert.equal(n.summary, null);
  const tiers = n.spoken.map((a) => a.tier);
  assert.deepEqual(tiers, [...tiers].sort(), "most urgent first");
  assert.ok(tiers.includes(2), "urgent news is in");
  assert.equal(tiers.filter((t) => t > 2).length, SPOKEN_ROUTINE);
  assert.equal(n.more, "8 more storms with news in this scan.");
  assert.equal(speechOrder(n).at(-1), n.more, "the count last, once");
  assert.equal(n.cue, "radar");
  for (const a of n.spoken.filter((x) => x.tier > 2 && !x.near)) {
    assert.ok(!n.notices.some((x) => x.title === a.title), `far routine news about ${a.storm.id} is only said`);
  }
});

test("radars with no storms are said in one line after the rest", () => {
  const h = harness();
  h.service.watch(SITES, [MAYFIELD]);
  const empty = (id: string): Level3Scan => ({ site: id, scanTime: new Date(h.clock.t), products: {} });
  h.land("KVWX", empty("KVWX"));
  h.land("KPAH", scan("03_23_49"));
  h.land("KHPX", empty("KHPX"));
  h.flush();
  assert.match(h.news[0].summary!, /^Paducah radar, 9:23 PM scan: 34 storms; .*larger\. No storms on Evansville or Fort Campbell radar\.$/);
});

test("the settings are read at each scan", () => {
  const h = harness({ wording: "plain", maxTier: 4 });
  h.service.watch(SITES, [MAYFIELD]);
  h.settings.wording = "radar";
  h.land("KPAH", scan("03_23_49"));
  h.flush();
  assert.match(h.news[0].spoken[0].text, /^TVS, delta-V 166 knots; /);
  assert.match(h.news[0].summary!, /34 cells, 4 mesocyclones/);
});

test("nothing is told after stopping, and a radar watched again is summed up again", () => {
  const h = harness();
  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.service.stop();
  assert.equal(h.waiting(), false);
  assert.equal(h.news.length, 0);

  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.flush();
  assert.notEqual(h.news[0].summary, null);

  // Paducah dropped, then back: forgotten in between, so summed up again.
  h.service.watch(SITES.filter((s) => s.id !== "KPAH"), [MAYFIELD]);
  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.flush();
  assert.match(h.news[1].summary!, /^Paducah radar/);
});

test("the places told from are home, then favorites; others aren't", () => {
  const place = (id: string, extra: Partial<Place>): Place => ({ id, name: id, state: "KY", coord: { lat: 37, lon: -88 }, ...extra });
  const list = [place("Paducah", { isFavorite: true }), place("Mayfield", { isHome: true, timeZone: "America/Chicago" }), place("Looked up", {})];
  assert.deepEqual(narrationPlaces(list).map((p) => [p.name, p.isHome, p.timeZone]), [
    ["Mayfield", true, "America/Chicago"],
    ["Paducah", false, undefined]
  ]);
  assert.deepEqual(narrationPlaces([]), []);
});

test("the storms Map Navigation lists: waiting, then each radar's newest scan; unreachable until a scan lands", () => {
  const h = harness();
  let told = 0;
  h.service.subscribeStorms(() => told++);
  assert.equal(h.service.storms().state, "off", "not watching");
  h.service.watch(SITES, [MAYFIELD]);
  const waiting = h.service.storms();
  assert.equal(waiting.state, "waiting");
  assert.deepEqual(waiting.radars.slice(0, 2), ["Paducah", "Fort Campbell"]);
  h.feeds.get("KPAH")!.onError?.("NST", "timed out");
  assert.equal(h.service.storms().state, "unreachable");
  const before = told;
  h.land("KPAH", scan("03_23_49"));
  assert.ok(told > before, "told when storms land");
  const now = h.service.storms();
  assert.equal(now.state, "ready");
  assert.equal(now.storms.length, 34);
  assert.equal(now.newest?.toISOString(), scan("03_23_49").scanTime.toISOString());
  h.land("KPAH", scan("03_29_39"));
  const later = h.service.storms();
  const newest = scan("03_29_39").scanTime.getTime();
  assert.ok(later.storms.every((s) => s.history[s.history.length - 1].scanTime.getTime() === newest), "only storms in the newest scan");
  h.service.stop();
  assert.equal(h.service.storms().state, "off");
});

test("restarting the narration sums each radar up again at its next scan", () => {
  const h = harness();
  h.service.watch(SITES, [MAYFIELD]);
  h.land("KPAH", scan("03_23_49"));
  h.flush();
  h.service.restartNarration();
  h.land("KPAH", scan("03_29_39"));
  h.flush();
  assert.equal(h.news.length, 2);
  assert.match(h.news[1].summary!, /^Paducah radar, 9:29 PM scan: /);
});
