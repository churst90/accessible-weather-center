/**
 * The Weather Service's notices about its radars (FTM products), read from
 * 40 real ones sent across the country from December 3 to 6, 2026: each one
 * found down, back or a note as it means, and said as written, with the
 * radar's code as "the radar", the shorthand spelled out, the times on
 * Central time, and the shouting in sentence case.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { messageAnnouncement, messageIsFor, messageToast, messageWords, parseRadarMessage, type RadarMessage } from "../src/radar/outages/radarMessages";
import { RadarMessageWatcher, LIST_EVERY_MS, type RadarMessageSource } from "../src/radar/outages/RadarMessageWatcher";

interface Product { id: string; issuanceTime: string; issuingOffice: string; productText: string }
const PRODUCTS: Product[] = JSON.parse(readFileSync("tests/fixtures/ftm/recent-2026-12-06.json", "utf8"));
const CHICAGO = "America/Chicago";

function parsed(p: Product): RadarMessage {
  const m = parseRadarMessage(p.id, p.productText, new Date(p.issuanceTime));
  assert.ok(m, p.id);
  return m;
}

/** [id start, radar, state, words a minute after it was sent; null for an airport's radar, never told]. */
const EXPECTED: Array<[string, string, string, string | null]> = [
  ["d216b3ea", "PIT", "down terminal", null],
  ["39ee7729", "MSP", "down terminal", null],
  ["6178bf32", "IDS", "back terminal", null],
  ["43c3e6a3", "IDS", "down terminal", null],
  ["393a63d1", "LCH", "down", "The radar will be inoperable while an maintenance issue is being investigated."],
  ["c6ada15f", "IAD", "back terminal", null],
  ["642a6cbe", "EYX", "back", "The radar has returned to service."],
  ["bb9c2daf", "IAD", "down terminal", null],
  ["af9ec2ee", "EYX", "down", "The radar will be down today due to maintenance. Estimated time back up around 5 PM."],
  ["1783085c", "VAX", "back", "The Moody AFB radar has returned to service as of 10:25 PM."],
  ["a8793e19", "VAX", "down", "The radar is down for a brief time due an RDA problem. Electronics technicians are onsite."],
  ["8e7e4d3b", "EWR", "back terminal", null],
  ["4461f127", "DEN", "down terminal", null],
  ["27c8e660", "DFX", "back", "The radar is back to service."],
  ["5f0264de", "HDC", "back", "The radar has returned to service."],
  ["35cf8514", "FLL", "back terminal", null],
  ["47785d1a", "SRX", "down", "The radar will be down for maintenance through noon."],
  ["9d976c4c", "VTX", "down", "The radar will be offline for maintenance return to service 5 PM."],
  ["1e6ebd6a", "FLL", "down terminal", null],
  ["ea1d94d0", "DFX", "down", "The radar will be down for the next 4 hours (noon) for maintenance."],
  ["2b8ba09b", "RAX", "note", "The ZR relationship has been changed to convective."],
  ["74f2c8ea", "HDC", "down", "The radar is down and technicians are assessing the issue. The radar will remain down for an undetermined period of time until repairs are completed."],
  ["92c67a84", "MCO", "down terminal", null],
  ["37dd1a39", "ACG", "back", "The radar has been returned to service. Weather Service office Juneau per FAA."],
  ["e90d40df", "BBX", "back", "The radar maintenance has been completed, with the radar returning to routine service."],
  ["d9c50c3b", "AEC", "back", "The radar returned to service at 4:35 PM."],
  ["01e5908a", "HDC", "back", "The radar has returned to service."],
  ["d90cc98e", "HDC", "down", "The radar is down and technicians are diagnosing the issue. Restoration time is unknown at this time."],
  ["68481c12", "ACG", "down", "Maintenance on the radar now extended to 7 PM."],
  ["63beb619", "YUX", "down", "The radar will be going offline for software note 197 installation until approximately 4 PM."],
  ["2f692034", "PHL", "back terminal", null],
  ["176aad63", "SFX", "back", "Eastern Idaho Weather radar has been returned to service at this time."],
  ["8af633ff", "GGW", "down", "The radar will be down for troubleshooting until further notice."],
  ["9afe3cf3", "MKE", "back terminal", null],
  ["5bfd39c3", "AKQ", "back", "The radar Wakefield VA is back in service."],
  ["4833efbc", "VBX", "note", "Test."],
  ["5a4e0f70", "ESX", "down", "The radar will be down for maintenance through 5 PM."],
  ["8956d804", "UEX", "back", "The radar data has returned to service."],
  ["8d944c5b", "DLH", "back", "The radar is now fully operational."],
  ["a0f0dc66", "HDX", "back", "The radar is back to service."]
];

test("each real notice is found down, back or a note, and said as meant", () => {
  assert.equal(EXPECTED.length, PRODUCTS.length);
  for (const [start, code, state, words] of EXPECTED) {
    const p = PRODUCTS.find((x) => x.id.startsWith(start));
    assert.ok(p, start);
    const m = parsed(p);
    assert.equal(m.code, code, start);
    assert.equal(`${m.state}${m.terminal ? " terminal" : ""}`, state, start);
    if (words !== null) assert.equal(messageWords(m, CHICAGO, new Date(m.issued.getTime() + 60_000)), words, start);
  }
});

test("a notice is for its own radar, never an airport's of the same letters", () => {
  const vax = parsed(PRODUCTS.find((p) => p.id.startsWith("1783085c"))!);
  assert.ok(messageIsFor(vax, "KVAX"));
  assert.ok(messageIsFor(vax, "kvax"));
  assert.ok(!messageIsFor(vax, "KVTX"));
  const ids = parsed(PRODUCTS.find((p) => p.id.startsWith("43c3e6a3"))!);
  assert.equal(ids.code, "IDS");
  assert.ok(!messageIsFor(ids, "TIDS"));
  assert.ok(!messageIsFor(ids, "KIDS"));
  const acg = parsed(PRODUCTS.find((p) => p.id.startsWith("68481c12"))!);
  assert.ok(messageIsFor(acg, "PACG"));
});

test("a product that isn't a notice is no notice", () => {
  assert.equal(parseRadarMessage("x", "000\nNOUS64 KLIX 040335\nPNSLIX\nSOMETHING ELSE\n", new Date()), null);
  assert.equal(parseRadarMessage("x", "000\nNOUS64 KLIX 040335\nFTMHDC\nMessage Date:  Dec 04 2026 03:35:53\n\n$$\nDME\n", new Date()), null);
});

test("the announcement names the radar, and when it was sent once it's not new", () => {
  const p = PRODUCTS.find((x) => x.id.startsWith("47785d1a"))!;
  const m = parsed(p);
  assert.equal(
    messageAnnouncement(m, "Fort Smith", CHICAGO, new Date(m.issued.getTime() + 60_000)),
    "Weather Service notice for the Fort Smith radar: The radar will be down for maintenance through noon."
  );
  assert.equal(
    messageAnnouncement(m, "Fort Smith", CHICAGO, new Date(m.issued.getTime() + 40 * 60_000)),
    "Weather Service notice for the Fort Smith radar, sent 9:20 AM: The radar will be down for maintenance through noon."
  );
  assert.deepEqual(messageToast(m, "Fort Smith", CHICAGO, new Date(m.issued.getTime() + 60_000)), {
    title: "Fort Smith radar: Weather Service notice",
    body: "The radar will be down for maintenance through noon.",
    urgency: "normal"
  });
});

test("a time and its day are said once: the day after the second time", () => {
  const text = "000\nNOUS63 KDLH 061200\nFTMDLH\nMessage Date:  Dec 06 2026 12:00:00\n\nKDLH WILL BE DOWN FROM 1400Z DEC 7 TO 1800Z, THEN AGAIN 2000-2100Z.\n";
  const m = parseRadarMessage("x", text, new Date("2026-12-06T12:00:00Z"))!;
  assert.equal(messageWords(m, CHICAGO, new Date("2026-12-06T12:01:00Z")),
    "The radar will be down from 8 AM to noon tomorrow, then again 2 PM to 3 PM tomorrow.");
});

/** A stand-in for the Weather Service: the products, and which reads fail. */
function source(products: Product[]) {
  const failing = new Set<string>();
  let lists = 0;
  const reads: string[] = [];
  const src: RadarMessageSource = {
    listProducts: async (type) => {
      assert.equal(type, "FTM");
      lists++;
      return [...products]
        .sort((a, b) => b.issuanceTime.localeCompare(a.issuanceTime))
        .map((p) => ({ id: p.id, issued: new Date(p.issuanceTime) }));
    },
    getProductText: async (id) => {
      reads.push(id);
      if (failing.has(id)) throw new Error("offline");
      return products.find((p) => p.id === id)!.productText;
    }
  };
  return { src, failing, reads, lists: () => lists };
}

const product = (id: string, at: string, code: string, words: string): Product => ({
  id, issuanceTime: at, issuingOffice: "KXXX", productText: `000\nNOUS64 KXXX 000000\nFTM${code}\nMessage Date:  x\n\n${words}\n`
});

test("a radar just watched hears its latest notice only when it says the radar is down", async () => {
  const products = [
    product("a", "2026-12-06T10:00:00Z", "HDC", "KHDC RADAR IS DOWN."),
    product("b", "2026-12-06T11:00:00Z", "HDC", "KHDC RADAR IS DOWN FOR 2 MORE HOURS."),
    product("c", "2026-12-06T09:00:00Z", "LIX", "KLIX HAS RETURNED TO SERVICE."),
    product("d", "2026-12-06T08:00:00Z", "MOB", "KMOB RADAR IS DOWN.")
  ];
  const clock = { t: Date.parse("2026-12-06T12:00:00Z") };
  const s = source(products);
  const w = new RadarMessageWatcher(s.src, () => clock.t);
  assert.deepEqual(w.news(["KHDC"]), [], "nothing before the list is read");
  await w.refresh();
  const first = w.news(["KHDC", "KLIX", "KMOB"]);
  assert.deepEqual(first.map((n) => [n.site, n.message.id]), [["KMOB", "d"], ["KHDC", "b"]]);
  assert.deepEqual(w.news(["KHDC", "KLIX", "KMOB"]), [], "each told once");
  assert.equal(w.latest("KLIX")?.state, "back");
});

test("after that, each new notice that a radar is down or back, but not a note or an old one", async () => {
  const products = [product("a", "2026-12-06T10:00:00Z", "HDC", "KHDC RADAR IS DOWN.")];
  const clock = { t: Date.parse("2026-12-06T12:00:00Z") };
  const s = source(products);
  const w = new RadarMessageWatcher(s.src, () => clock.t);
  await w.refresh();
  assert.equal(w.news(["KHDC"]).length, 1);
  products.push(
    product("b", "2026-12-06T12:03:00Z", "HDC", "KHDC ZR RELATIONSHIP CHANGED TO TROPICAL."),
    product("c", "2026-12-06T12:04:00Z", "HDC", "KHDC HAS RETURNED TO SERVICE."),
    product("d", "2026-12-06T09:30:00Z", "HDC", "KHDC WILL BE DOWN.")
  );
  clock.t += 2 * 60_000;
  await w.refresh();
  assert.equal(s.lists(), 1, "the list is asked for at most every five minutes");
  clock.t += LIST_EVERY_MS;
  await w.refresh();
  assert.deepEqual(w.news(["KHDC"]).map((n) => n.message.id), ["c"]);
});

test("a notice that couldn't be read is tried again; one read is never read twice", async () => {
  const products = [product("a", "2026-12-06T11:50:00Z", "HDC", "KHDC RADAR IS DOWN.")];
  const clock = { t: Date.parse("2026-12-06T12:00:00Z") };
  const s = source(products);
  const w = new RadarMessageWatcher(s.src, () => clock.t);
  await w.refresh();
  assert.deepEqual(w.news(["KLIX"]), []);
  s.failing.add("a");
  products.push(product("b", "2026-12-06T12:01:00Z", "HDC", "KHDC RADAR IS BACK IN SERVICE."));
  products[0] = { ...products[0], id: "a2" };
  s.failing.add("b");
  clock.t += LIST_EVERY_MS;
  await w.refresh();
  s.failing.clear();
  clock.t += LIST_EVERY_MS;
  await w.refresh();
  assert.deepEqual(s.reads.filter((id) => id === "a"), ["a"]);
  assert.deepEqual(s.reads.filter((id) => id === "b"), ["b", "b"]);
});

test("a list that can't be had tells nothing, and never throws", async () => {
  const w = new RadarMessageWatcher({
    listProducts: async () => { throw new Error("offline"); },
    getProductText: async () => ""
  });
  await w.refresh();
  assert.deepEqual(w.news(["KHDC"]), []);
});

test("a range is said with \"to\", and midnight starting tomorrow is tonight's", () => {
  const text = "000\nNOUS63 KDLH 061200\nFTMDLH\nMessage Date:  x\n\nKDLH DOWN 1800Z - 2000Z, AGAIN 0600–1200Z, AND 2300Z-0200Z.\n";
  const m = parseRadarMessage("x", text, new Date("2026-12-06T12:00:00Z"))!;
  assert.equal(messageWords(m, CHICAGO, new Date("2026-12-06T12:01:00Z")),
    "The radar down noon to 2 PM, again midnight tonight to 6 AM tomorrow, and 5 PM to 8 PM tomorrow.");
});
