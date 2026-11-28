/**
 * Which mesoscale discussions are told, where, and how often, read from
 * real SPC and WPC products served by a fake source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DISCUSSION_LISTS,
  DiscussionWatcher,
  FETCH_EVERY_MS,
  discussionAnnouncement,
  discussionBrief,
  discussionDetail,
  discussionHeadline,
  discussionName,
  discussionPrefs,
  discussionToast,
  endsAt,
  watchedPlaces,
  wantsKind,
  type DiscussionPrefs,
  type DiscussionSource
} from "../src/core/discussions/DiscussionWatcher";
import { parseDiscussion } from "../src/core/discussions/discussion";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import type { Place } from "../src/core/types";

const text = (name: string) => readFileSync(`tests/fixtures/discussions/${name}.txt`, "utf8");

// SPC 423: northwest Texas into central Oklahoma, 19:39Z to 22:15Z Apr 14.
const MCD_423 = { id: "mcd-423", name: "spc-0423-tornado-watch-likely", issued: new Date("2026-04-14T19:39:00Z") };
const AT_423 = Date.parse("2026-04-14T20:00:00Z");

const NORMAN: Place = {
  id: "home", name: "Norman", state: "OK", coord: { lat: 35.22, lon: -97.44 }, isHome: true, timeZone: "America/Chicago"
};
const OKC: Place = { id: "okc", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 }, watchDiscussions: true };
const TULSA: Place = { id: "tulsa", name: "Tulsa", state: "OK", coord: { lat: 36.15, lon: -95.99 }, watchDiscussions: true };
const LAWTON: Place = { id: "lawton", name: "Lawton", state: "OK", coord: { lat: 34.6, lon: -98.4 } };

const ALL: DiscussionPrefs = { home: true, kinds: { severe: true, winter: true, rain: true } };

type Product = { id: string; name: string; body?: string; issued: Date | null };

function source(lists: { SWO?: Product[]; FFG?: Product[] }) {
  const calls = { lists: 0, texts: [] as string[] };
  const fail = { list: false, text: new Set<string>() };
  const src: DiscussionSource = {
    async listProducts(type) {
      calls.lists++;
      if (fail.list) throw new Error("offline");
      // Newest first, as NWS lists them.
      const l = type === "SWO" ? lists.SWO ?? [] : lists.FFG ?? [];
      return [...l].reverse().map((p) => ({ id: p.id, issued: p.issued }));
    },
    async getProductText(id) {
      calls.texts.push(id);
      if (fail.text.has(id)) throw new Error("timeout");
      // The lists as they are now, since a test may add to them.
      const p = [...(lists.SWO ?? []), ...(lists.FFG ?? [])].find((q) => q.id === id)!;
      return p.body ?? text(p.name);
    }
  };
  return { src, calls, fail, lists };
}

function clock(start: number) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

test("a discussion covering home is told, once, naming home", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => AT_423);
  const round = await w.poll([NORMAN], ALL);
  assert.equal(round.length, 1);
  assert.equal(round[0].discussion.number, 423);
  assert.deepEqual(round[0].places.map((p) => p.id), ["home"]);
  assert.deepEqual(await w.poll([NORMAN], ALL), [], "not again");
});

test("only places inside the polygon, one notice naming them all", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => AT_423);
  const [n] = await w.poll([TULSA, NORMAN, OKC], ALL);
  assert.deepEqual(n.places.map((p) => p.id), ["home", "okc"], "list order, Tulsa left out");
});

test("a favorite is watched only when switched on, and home only when its setting is", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => AT_423);
  assert.deepEqual(await w.poll([NORMAN, LAWTON], { ...ALL, home: false }), []);
  assert.deepEqual(watchedPlaces([NORMAN, LAWTON, OKC], ALL).map((p) => p.id), ["home", "okc"]);
  assert.deepEqual(watchedPlaces([NORMAN, LAWTON, OKC], { ...ALL, home: false }).map((p) => p.id), ["okc"]);
  assert.deepEqual(
    watchedPlaces([{ ...NORMAN, watchDiscussions: true }], { ...ALL, home: false }),
    [],
    "home follows the setting, not a favorite's switch"
  );
});

test("a place switched on later is told without a refetch", async () => {
  const { src, calls } = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(src, c.now);
  assert.equal((await w.poll([LAWTON], ALL)).length, 0);
  const lists = calls.lists;
  c.advance(30_000);
  const [n] = await w.poll([{ ...LAWTON, watchDiscussions: true }], ALL);
  assert.deepEqual(n.places.map((p) => p.id), ["lawton"]);
  assert.equal(calls.lists, lists, "between fetches, from what was read");
});

test("switched off and on again starts afresh", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => AT_423);
  assert.equal((await w.poll([OKC], ALL)).length, 1);
  assert.equal((await w.poll([{ ...OKC, watchDiscussions: false }], ALL)).length, 0);
  assert.equal((await w.poll([OKC], ALL)).length, 1);
});

test("a second place inside is told alone, not with the place already told", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => AT_423);
  await w.poll([NORMAN], ALL);
  const [n] = await w.poll([NORMAN, OKC], ALL);
  assert.deepEqual(n.places.map((p) => p.id), ["okc"]);
});

test("kinds switched off are not told; switched back on, they are", async () => {
  const snow = { id: "mcd-2471", name: "api-spc-2471-freezing-rain", issued: new Date("2026-11-27T04:27:00Z") };
  const berlin: Place = { id: "home", name: "Berlin", state: "NH", coord: { lat: 44.47, lon: -71.18 }, isHome: true };
  const { src } = source({ SWO: [snow] });
  const w = new DiscussionWatcher(src, () => Date.parse("2026-11-27T05:00:00Z"));
  const noWinter = { ...ALL, kinds: { ...ALL.kinds, winter: false } };
  assert.deepEqual(await w.poll([berlin], noWinter), []);
  assert.equal((await w.poll([berlin], ALL)).length, 1);
});

test("wantsKind: other is always told", () => {
  const none: DiscussionPrefs = { home: true, kinds: { severe: false, winter: false, rain: false } };
  assert.equal(wantsKind("other", none), true);
  assert.equal(wantsKind("severe", none), false);
  assert.equal(wantsKind("winter", none), false);
  assert.equal(wantsKind("rain", none), false);
  assert.equal(wantsKind("rain", ALL), true);
});

test("a WPC re-send under the same number is not told twice, nor fetched twice", async () => {
  const miami: Place = { id: "home", name: "Miami", state: "FL", coord: { lat: 25.77, lon: -80.19 }, isHome: true };
  const first = { id: "mpd-a", name: "api-wpc-1594", issued: new Date("2026-11-21T14:52:00Z") };
  const again = { id: "mpd-b", name: "api-wpc-1594-resent", issued: new Date("2026-11-21T14:58:00Z") };
  const s = source({ FFG: [first] });
  const c = clock(Date.parse("2026-11-21T15:00:00Z"));
  const w = new DiscussionWatcher(s.src, c.now);
  assert.equal((await w.poll([miami], ALL)).length, 1);
  s.lists.FFG!.push(again);
  c.advance(FETCH_EVERY_MS);
  assert.deepEqual(await w.poll([miami], ALL), []);
  assert.deepEqual(s.calls.texts, ["mpd-a", "mpd-b"], "each product's text read once");
  c.advance(FETCH_EVERY_MS);
  await w.poll([miami], ALL);
  assert.deepEqual(s.calls.texts, ["mpd-a", "mpd-b"]);
});

test("a discussion that has run out is not told, and is forgotten", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const w = new DiscussionWatcher(src, () => Date.parse("2026-04-14T22:15:00Z"));
  assert.deepEqual(await w.poll([NORMAN], ALL), [], "valid until 22:15, so over at 22:15");
});

test("one that runs out while kept stops being offered to newly watched places", async () => {
  const { src } = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(src, c.now);
  await w.poll([NORMAN], ALL);
  c.advance(Date.parse("2026-04-14T22:15:00Z") - AT_423);
  assert.deepEqual(await w.poll([NORMAN, OKC], ALL), []);
});

test("products too old to be in effect are not fetched", async () => {
  const old = { ...MCD_423, id: "mcd-old" };
  const { src, calls } = source({ SWO: [old] });
  const w = new DiscussionWatcher(src, () => AT_423 + 8 * 3_600_000 - 21 * 60_000 + 1);
  await w.poll([NORMAN], ALL);
  assert.deepEqual(calls.texts, [], "issued more than eight hours ago");
  const undated = { ...MCD_423, id: "mcd-undated", issued: null };
  const s2 = source({ SWO: [undated] });
  await new DiscussionWatcher(s2.src, () => AT_423).poll([NORMAN], ALL);
  assert.deepEqual(s2.calls.texts, [], "no issue time, no way to tell it's recent");
});

test("just inside the lookback, it is fetched", async () => {
  const { src, calls } = source({ SWO: [MCD_423] });
  await new DiscussionWatcher(src, () => MCD_423.issued.getTime() + 8 * 3_600_000).poll([NORMAN], ALL);
  assert.deepEqual(calls.texts, ["mcd-423"]);
});

test("the lists are fetched at most every two minutes", async () => {
  const { src, calls } = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(src, c.now);
  await w.poll([NORMAN], ALL);
  assert.equal(calls.lists, 2, "SPC's and WPC's");
  c.advance(FETCH_EVERY_MS - 1);
  await w.poll([NORMAN], ALL);
  assert.equal(calls.lists, 2);
  c.advance(1);
  await w.poll([NORMAN], ALL);
  assert.equal(calls.lists, 4);
});

test("a failed list or text is tried again at the next fetch", async () => {
  const s = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(s.src, c.now);
  s.fail.list = true;
  assert.deepEqual(await w.poll([NORMAN], ALL), []);
  s.fail.list = false;
  s.fail.text.add("mcd-423");
  c.advance(FETCH_EVERY_MS);
  assert.deepEqual(await w.poll([NORMAN], ALL), []);
  s.fail.text.clear();
  c.advance(FETCH_EVERY_MS);
  assert.equal((await w.poll([NORMAN], ALL)).length, 1);
});

test("a product that isn't a discussion is read once and ignored", async () => {
  const { src, calls } = source({ SWO: [{ id: "junk", name: "api-wpc-1592", issued: new Date("2026-04-14T19:00:00Z") }] });
  const junkSrc: DiscussionSource = { ...src, getProductText: async (id) => { calls.texts.push(id); return "Not a discussion"; } };
  const c = clock(AT_423);
  const w = new DiscussionWatcher(junkSrc, c.now);
  assert.deepEqual(await w.poll([NORMAN], ALL), []);
  c.advance(FETCH_EVERY_MS);
  await w.poll([NORMAN], ALL);
  assert.deepEqual(calls.texts, ["junk"]);
});

test("an id that leaves the list is forgotten, so the read set doesn't grow forever", async () => {
  const s = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(s.src, c.now);
  await w.poll([NORMAN], ALL);
  s.lists.SWO!.length = 0;
  c.advance(FETCH_EVERY_MS);
  await w.poll([NORMAN], ALL);
  s.lists.SWO!.push(MCD_423);
  c.advance(FETCH_EVERY_MS);
  await w.poll([NORMAN], ALL);
  assert.deepEqual(s.calls.texts, ["mcd-423", "mcd-423"], "back in the list, read again");
});

test("several in a round, oldest first, whatever order they're read in", async () => {
  // A second discussion over the same area, issued an hour earlier.
  const earlier = { id: "mcd-422", name: "", body: text(MCD_423.name).replace(/Discussion 0?423/, "Discussion 422"), issued: new Date("2026-04-14T18:39:00Z") };
  const { src } = source({ SWO: [MCD_423, earlier] });
  const round = await new DiscussionWatcher(src, () => AT_423).poll([NORMAN], ALL);
  assert.deepEqual(round.map((n) => n.discussion.number), [422, 423]);
});

test("a round still running answers a second call with nothing", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const { src } = source({ SWO: [MCD_423] });
  const slow: DiscussionSource = { ...src, listProducts: async (t, l) => { await gate; return src.listProducts(t, l); } };
  const w = new DiscussionWatcher(slow, () => AT_423);
  const first = w.poll([NORMAN], ALL);
  assert.deepEqual(await w.poll([NORMAN], ALL), []);
  release();
  assert.equal((await first).length, 1);
  assert.equal((await w.poll([OKC], ALL)).length, 1, "and the guard is let go");
});

test("the words: what, where, the chance of a watch, until when, the summary", () => {
  const d = parseDiscussion(text(MCD_423.name), MCD_423.issued)!;
  const n = { discussion: d, places: [NORMAN, OKC] };
  assert.equal(discussionName(d), "Mesoscale discussion 423");
  assert.equal(
    discussionHeadline(n),
    "Mesoscale discussion 423 for Norman, OK and Oklahoma City, OK: Severe potential, Tornado Watch likely, 95 percent chance of a watch."
  );
  const said = discussionAnnouncement(n);
  assert.ok(said.startsWith(`${discussionHeadline(n)} Until 5:15`), said);
  assert.match(said, /Until 5:15\s?PM CDT\. Severe thunderstorms expected/, "in home's zone");
  const t = discussionToast(n);
  assert.equal(t.title, "Mesoscale discussion 423: Severe potential, Tornado Watch likely");
  assert.match(t.body, /^95 percent chance of a watch\.\nUntil 5:15\s?PM CDT\.\nFor Norman, OK and Oklahoma City, OK\.$/);
  assert.equal(t.urgency, "normal");
});

test("the words for a WPC discussion, with no chance of a watch to give", () => {
  const d = parseDiscussion(text("api-wpc-1594"), new Date("2026-11-21T14:52:00Z"))!;
  const miami: Place = { id: "m", name: "Miami", state: "FL", coord: { lat: 25.77, lon: -80.19 }, timeZone: "America/New_York" };
  const n = { discussion: d, places: [miami] };
  assert.equal(discussionHeadline(n), "Precipitation discussion 1594 for Miami, FL: Heavy rainfall, Flash flooding possible.");
  assert.doesNotMatch(discussionAnnouncement(n), /percent/);
  assert.doesNotMatch(discussionToast(n).body, /percent/);
  assert.match(discussionToast(n).body, /^Until /);
});

test("no Valid line: taken to run three hours from issue", () => {
  const d = parseDiscussion(text(MCD_423.name).replace(/^\s*Valid .*$/m, ""), MCD_423.issued)!;
  assert.equal(d.validUntil, null);
  assert.equal(endsAt(d).toISOString(), "2026-04-14T22:39:00.000Z");
});

test("both centers' lists are asked for, where NWS files them", async () => {
  const asked: string[] = [];
  const src: DiscussionSource = {
    async listProducts(type, location) { asked.push(`${type}/${location}`); return []; },
    async getProductText() { throw new Error("none listed"); }
  };
  await new DiscussionWatcher(src, () => AT_423).poll([NORMAN], ALL);
  assert.deepEqual(asked.sort(), ["FFG/MPD", "SWO/MCD"]);
  assert.deepEqual(DISCUSSION_LISTS, [{ type: "SWO", location: "MCD" }, { type: "FFG", location: "MPD" }]);
});

test("the settings, as the watcher reads them", () => {
  const s = new SettingsStore().get();
  assert.deepEqual(discussionPrefs(s), { home: true, kinds: { severe: true, winter: true, rain: true } });
  assert.deepEqual(
    discussionPrefs({ ...s, discussionsHome: false, discussionsSevere: false, discussionsRain: false }),
    { home: false, kinds: { severe: false, winter: true, rain: false } }
  );
});

test("a copy and its re-send read in one fetch: the re-send is the one kept", async () => {
  const miami: Place = { id: "home", name: "Miami", state: "FL", coord: { lat: 25.77, lon: -80.19 }, isHome: true };
  const first = { id: "mpd-a", name: "api-wpc-1594", issued: new Date("2026-11-21T14:52:00Z") };
  const again = { id: "mpd-b", name: "api-wpc-1594-resent", issued: new Date("2026-11-21T14:58:00Z") };
  const w = new DiscussionWatcher(source({ FFG: [first, again] }).src, () => Date.parse("2026-11-21T15:00:00Z"));
  assert.equal((await w.poll([miami], ALL)).length, 1, "told once");
  const [kept] = w.inEffect([miami], ALL);
  assert.equal(kept.discussion.issued.toISOString(), "2026-11-21T14:58:00.000Z");
  assert.doesNotMatch(kept.discussion.discussion, /intensitfies/, "the typo fixed");
});

test("told in the order issued, though read in another", async () => {
  // 423 is read first; 422, an hour older, is listed only later. Home is
  // switched on after both are read, and hears the older one first.
  const earlier = { id: "mcd-422", name: "", body: text(MCD_423.name).replace(/Discussion 0?423/, "Discussion 422"), issued: new Date("2026-04-14T18:39:00Z") };
  const s = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(s.src, c.now);
  assert.deepEqual(await w.poll([NORMAN], { ...ALL, home: false }), []);
  s.lists.SWO!.unshift(earlier);
  c.advance(FETCH_EVERY_MS);
  assert.deepEqual(await w.poll([NORMAN], { ...ALL, home: false }), []);
  assert.deepEqual((await w.poll([NORMAN], ALL)).map((n) => n.discussion.number), [422, 423]);
});

test("in effect: newest first, every watched place covered, and nothing marked told", async () => {
  const earlier = { id: "mcd-422", name: "", body: text(MCD_423.name).replace(/Discussion 0?423/, "Discussion 422"), issued: new Date("2026-04-14T18:39:00Z") };
  const c = clock(AT_423);
  const w = new DiscussionWatcher(source({ SWO: [earlier, MCD_423] }).src, c.now);
  assert.deepEqual(w.inEffect([NORMAN], ALL), [], "nothing read yet");
  await w.poll([NORMAN], ALL);
  const now = w.inEffect([TULSA, NORMAN, OKC, LAWTON], ALL);
  assert.deepEqual(now.map((n) => n.discussion.number), [423, 422]);
  assert.deepEqual(now[0].places.map((p) => p.id), ["home", "okc"], "already told at home, still listed with it");
  assert.equal((await w.poll([NORMAN, OKC], ALL)).length, 2, "OKC is still told both");
  assert.deepEqual(w.inEffect([NORMAN], { ...ALL, home: false }), [], "only watched places");
  assert.deepEqual(w.inEffect([NORMAN], { ...ALL, kinds: { ...ALL.kinds, severe: false } }), [], "only kinds told");
  c.advance(Date.parse("2026-04-14T22:15:00Z") - AT_423);
  assert.deepEqual(w.inEffect([NORMAN], ALL).map((n) => n.discussion.number), [], "ended, and 422 before it");
});

test("one that ran out and comes back extended is told again", async () => {
  const s = source({ SWO: [MCD_423] });
  const c = clock(AT_423);
  const w = new DiscussionWatcher(s.src, c.now);
  assert.equal((await w.poll([NORMAN], ALL)).length, 1);
  c.advance(Date.parse("2026-04-14T22:15:00Z") - AT_423);
  assert.deepEqual(await w.poll([NORMAN], ALL), []);
  s.lists.SWO!.push({
    id: "mcd-423-ext", name: "", body: text(MCD_423.name).replace("142215Z", "142345Z"), issued: new Date("2026-04-14T22:16:00Z")
  });
  c.advance(FETCH_EVERY_MS);
  assert.equal((await w.poll([NORMAN], ALL)).length, 1);
});

test("while a round is fetching, a second call tells nothing, even what's already read", async () => {
  const s = source({ SWO: [MCD_423] });
  let gate: Promise<void> | null = null;
  let release!: () => void;
  const slow: DiscussionSource = {
    ...s.src,
    listProducts: async (t, l) => { if (gate) await gate; return s.src.listProducts(t, l); }
  };
  const c = clock(AT_423);
  const w = new DiscussionWatcher(slow, c.now);
  await w.poll([NORMAN], ALL);
  gate = new Promise<void>((r) => { release = r; });
  c.advance(FETCH_EVERY_MS);
  const fetching = w.poll([NORMAN], ALL);
  assert.deepEqual(await w.poll([NORMAN, OKC], ALL), [], "OKC waits for the round");
  release();
  assert.deepEqual(await fetching, []);
  assert.deepEqual((await w.poll([NORMAN, OKC], ALL)).map((n) => n.places.map((p) => p.id)), [["okc"]]);
});

test("brief and detail: the list's line, and Enter's whole discussion", () => {
  const d = parseDiscussion(text("api-wpc-1592"), new Date("2026-11-21T14:52:00Z"))!;
  const savannah: Place = { id: "s", name: "Savannah", state: "GA", coord: { lat: 32.08, lon: -81.09 }, timeZone: "America/New_York" };
  const n = { discussion: d, places: [savannah] };
  assert.match(discussionBrief(n), /^Precipitation discussion 1592 for Savannah, GA: .+\. Until \d{1,2}:\d{2}\s?[AP]M EST\.$/);
  assert.equal(discussionAnnouncement(n), `${discussionBrief(n)} ${d.summary}`);
  const detail = discussionDetail(n);
  assert.ok(detail.startsWith(`${discussionBrief(n)} Areas affected: ${d.areas}. A band of strong`), detail.slice(0, 200));
  assert.ok(!detail.includes("\n"), "one line, for speech");
  assert.match(detail, /potentially even Savannah over the next several hours\.$/);
  const [p1, p2] = d.discussion.split("\n\n");
  assert.ok(detail.includes(`${p1} ${p2}`), "paragraphs a space apart");
  assert.equal(
    discussionDetail({ discussion: { ...d, discussion: "", areas: "", summary: "" }, places: [savannah] }),
    discussionBrief(n),
    "nothing more to say: the brief alone"
  );
  assert.equal(
    discussionDetail({ discussion: { ...d, discussion: "", areas: "" }, places: [savannah] }),
    `${discussionBrief(n)} ${d.summary}`,
    "no discussion text: the summary; no areas: none said"
  );
  assert.equal(
    discussionAnnouncement({ discussion: { ...d, summary: "" }, places: [savannah] }),
    discussionBrief(n),
    "no summary, no trailing space"
  );
});
