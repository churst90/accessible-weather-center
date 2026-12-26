import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OutlookReporter, type OutlookTextSource } from "../src/core/spc/OutlookReport";
import { OutlookWatcher, type OutlookSource } from "../src/core/spc/OutlookWatcher";
import { FireWatcher } from "../src/core/spc/FireWatcher";
import { parseOutlookText } from "../src/core/spc/outlookText";
import type { Place } from "../src/core/types";

/**
 * The O reader's report. The texts are the Storm Prediction Center's own of
 * December 26, 2026; the map files are cut down to a square over the place.
 */

const DAY2 = readFileSync("tests/fixtures/swody2.txt", "utf8");
const FIRE1 = readFileSync("tests/fixtures/fwddy1.txt", "utf8");
const NOW = Date.parse("2026-12-26T18:00:00Z");
const HOME: Place = { id: "h", name: "Moore", state: "OK", coord: { lat: 35.3, lon: -97.5 }, isHome: true, timeZone: "America/Chicago" };

const SQUARE = [[[-99, 34], [-96, 34], [-96, 37], [-99, 37], [-99, 34]]];
const end = (day: number) => new Date(Date.parse("2026-12-26T12:00:00Z") + day * 86_400_000).toISOString();
function layer(day: number, areas: Array<Record<string, unknown>>, issued = "2026-12-26T16:03:00Z") {
  const dates = { ISSUE_ISO: issued, VALID_ISO: issued, EXPIRE_ISO: end(day) };
  const list = areas.length > 0
    ? areas.map((a) => ({ type: "Feature", properties: { ...dates, ...a }, geometry: { type: "Polygon", coordinates: SQUARE } }))
    : [{ type: "Feature", properties: { ...dates, DN: 0, LABEL: "No Areas" }, geometry: { type: "GeometryCollection", geometries: [] } }];
  return { type: "FeatureCollection", features: list };
}

/** Every file with no risk, and the two real texts. */
function world() {
  const files = new Map<string, unknown>();
  for (const d of [1, 2]) for (const h of ["cat", "torn", "wind", "hail"]) files.set(`day${d}otlk_${h}`, layer(d, []));
  for (const h of ["cat", "prob"]) files.set(`day3otlk_${h}`, layer(3, []));
  for (const d of [1, 2]) for (const h of ["windrh", "dryt"]) files.set(`day${d}fw_${h}`, layer(d, []));
  const asked: string[] = [];
  const source: OutlookSource = {
    async layer(name) {
      asked.push(name);
      if (!files.has(name)) throw new Error("down");
      return files.get(name);
    }
  };
  const texts = new Map([["a2", DAY2], ["f1", FIRE1]]);
  const products: OutlookTextSource = {
    listProducts: async (type) => type === "SWO"
      ? [{ id: "x", issued: null, wmo: "ACUS48" }, { id: "a2", issued: null, wmo: "ACUS02" }, { id: "old", issued: null, wmo: "ACUS02" }]
      : [{ id: "f1", issued: null, wmo: "FNUS21" }],
    getProductText: async (id) => {
      const t = texts.get(id);
      if (!t) throw new Error("down");
      return t;
    }
  };
  let t = NOW;
  const storms = new OutlookWatcher(source, () => t);
  const fire = new FireWatcher(source, () => t);
  return {
    files, texts, asked, storms, products,
    reporter: new OutlookReporter({ storms, fire }, products, () => t),
    at: (iso: string) => { t = Date.parse(iso); }
  };
}

const titles = (r: { sections: { title: string }[] }) => r.sections.map((s) => s.title);
const section = (r: { sections: { title: string; paragraphs: string[] }[] }, title: string) => {
  const s = r.sections.find((x) => x.title === title);
  assert.ok(s, `no "${title}" in ${titles(r).join(" | ")}`);
  return s.paragraphs;
};

test("a storm outlook's text: headline, summary, sections, with only the wrapping undone", () => {
  const t = parseOutlookText(DAY2)!;
  assert.equal(t.issued.toISOString(), "2026-12-26T07:00:00.000Z");
  assert.equal(t.expires.toISOString(), "2026-12-28T12:00:00.000Z");
  assert.equal(t.paragraphs.length, 4);
  assert.equal(t.paragraphs[0], "THERE IS A MARGINAL RISK OF SEVERE THUNDERSTORMS ACROSS COASTAL NORTH CAROLINA.");
  assert.equal(t.paragraphs[1], "SUMMARY. Some strong to locally severe storms could occur near coastal North Carolina Sunday night.");
  assert.match(t.paragraphs[2], /^Southeast\/Carolinas\/Mid-Atlantic States\. A prominent upper-level trough, .* severe limits\.$/);
  assert.match(t.paragraphs[3], /^West Coast\. Ahead of .* through 12z Monday\.$/);
  // Every word the forecaster wrote is there, in order.
  const words = (s: string) => s.replace(/\.{2,}/g, " ").replace(/[.\s]+/g, " ").trim();
  const body = DAY2.slice(DAY2.indexOf("...THERE IS"), DAY2.indexOf("..Guyer.."));
  assert.equal(words(t.paragraphs.join(" ")), words(body));
});

test("a fire outlook's text keeps the discussion before it, and drops the pointer to the web page", () => {
  const p = parseOutlookText(FIRE1)!.paragraphs;
  assert.equal(p[0], "NO CRITICAL AREAS.");
  assert.match(p[1], /^The ongoing forecast remains on track\./);
  assert.equal(p[2], "Previous discussion, issued 0109 AM CST Sat Dec 26 2026.");
  assert.match(p[3], /^Synopsis\. A progressive mid-level pattern/);
  assert.equal(p.length, 5);
  assert.doesNotMatch(p.join(" "), /Please see|Elizalde|\$\$/);
});

test("a heading that wraps, and one apart from its text, both start that text", () => {
  const p = parseOutlookText(
    "Day 1 Convective Outlook\n1003 AM CST Sat Dec 26 2026\n\nValid 261630Z - 271200Z\n\n" +
    "...Southern Plains into\nthe Ozarks...\nStorms develop.\n\n...Synopsis...\n\nA trough.\nMore.\n\nA second paragraph...with dots.\n\n$$\nJunk"
  )!.paragraphs;
  assert.deepEqual(p, ["Southern Plains into the Ozarks. Storms develop.", "Synopsis. A trough. More.", "A second paragraph...with dots."]);
});

test("text with no issue time or valid line isn't an outlook", () => {
  assert.equal(parseOutlookText("SPC AC 261603\n\n...SUMMARY...\nNothing."), null);
  assert.equal(parseOutlookText(""), null);
});

test("each day's risk at the place, by the day's name, then the discussions", async () => {
  const w = world();
  w.files.set("day1otlk_cat", layer(1, [{ DN: 2, LABEL: "TSTM" }]));
  w.files.set("day2otlk_cat", layer(2, [{ DN: 2, LABEL: "TSTM" }, { DN: 4, LABEL: "SLGT" }]));
  w.files.set("day2otlk_wind", layer(2, [{ DN: 15, LABEL: "0.15" }]));
  w.files.set("day1fw_windrh", layer(1, [{ DN: 8, LABEL: "CRIT" }]));
  w.files.set("day2fw_dryt", layer(2, [{ DN: 5, LABEL: "IDRT" }]));
  const r = await w.reporter.report(HOME);
  assert.deepEqual(titles(r).slice(0, 6), [
    "Storms today", "Storms tomorrow", "Storms on Monday", "Fire weather today", "Fire weather tomorrow",
    "Forecaster's discussion, storms tomorrow"
  ]);
  assert.deepEqual(section(r, "Storms today"), ["No severe risk. General thunderstorms are possible.", "Issued at 10:03 AM."]);
  assert.deepEqual(section(r, "Storms tomorrow"), ["Slight Risk, level 2 of 5.", "Chance within 25 miles: damaging wind 15 percent.", "Issued at 10:03 AM."]);
  assert.deepEqual(section(r, "Storms on Monday"), ["No severe risk. Thunderstorms aren't expected.", "Issued at 10:03 AM."]);
  assert.equal(section(r, "Fire weather today")[0], "Critical fire weather, level 2 of 3.");
  assert.match(section(r, "Fire weather tomorrow").join(" "), /^No fire weather risk\. Isolated dry thunderstorms/);
  const d = r.sections.find((s) => s.title === "Forecaster's discussion, storms tomorrow")!;
  assert.equal(d.long, true);
  assert.equal(d.paragraphs.at(-1), "Issued at 1:00 AM, for the whole country.");
});

test("a day that can't be read says so, and is tried again at the next opening", async () => {
  const w = world();
  const cat = w.files.get("day2otlk_cat");
  w.files.delete("day2otlk_cat");
  let r = await w.reporter.report(HOME);
  assert.deepEqual(section(r, "Storms tomorrow"), ["Couldn't read the storm outlook for tomorrow. It's tried again each time you open the outlooks."]);
  w.files.set("day2otlk_cat", cat);
  r = await w.reporter.report(HOME);
  assert.equal(section(r, "Storms tomorrow")[0], "No severe risk. Thunderstorms aren't expected.");
  const n = w.asked.length;
  await w.reporter.report(HOME);
  assert.equal(w.asked.length, n, "with every file read, opening again asks for nothing new");
});

test("an outlook that can't be updated says how old it is", async () => {
  const w = world();
  await w.reporter.report(HOME);
  w.files.clear();
  w.at("2026-12-26T20:00:00Z");
  const r = await w.reporter.report(HOME);
  assert.deepEqual(section(r, "Storms today"), ["Couldn't update. This is the outlook issued at 10:03 AM.", "No severe risk. Thunderstorms aren't expected."]);
});

test("hazard chances and dry thunderstorms that can't be read don't pass for none", async () => {
  const w = world();
  w.files.set("day1otlk_cat", layer(1, [{ DN: 5, LABEL: "ENH" }]));
  for (const h of ["torn", "wind", "hail"]) w.files.delete(`day1otlk_${h}`);
  w.files.set("day2otlk_cat", layer(2, [{ DN: 3, LABEL: "MRGL" }]));
  w.files.set("day2otlk_hail", layer(2, [{ DN: 5, LABEL: "0.05" }]));
  w.files.delete("day2otlk_torn");
  w.files.delete("day1fw_dryt");
  const r = await w.reporter.report(HOME);
  assert.deepEqual(section(r, "Storms today").slice(0, 2), ["Enhanced Risk, level 3 of 5.", "The chance of each hazard couldn't be read."]);
  assert.deepEqual(section(r, "Storms tomorrow").slice(0, 3), [
    "Marginal Risk, level 1 of 5.", "Chance within 25 miles: large hail 5 percent.", "The chances of some hazards couldn't be read."
  ]);
  assert.deepEqual(section(r, "Fire weather today").slice(0, 2), ["No fire weather risk.", "The outlook for dry thunderstorms couldn't be read."]);
});

test("missing discussions are said, not left out", async () => {
  const w = world();
  const r = await w.reporter.report(HOME);
  assert.deepEqual(section(r, "Forecaster's discussion, storms"), ["Couldn't read some of the forecasters' discussions. They're tried again each time you open the outlooks."]);
  const none = world();
  none.products.listProducts = async () => { throw new Error("down"); };
  assert.deepEqual(section(await none.reporter.report(HOME), "Forecaster's discussion, fire weather"),
    ["Couldn't read the forecasters' discussions. They're tried again each time you open the outlooks."]);
});

test("an outlook whose day is over is not read as today's", async () => {
  const w = world();
  await w.reporter.report(HOME);
  w.files.clear();
  w.at("2026-12-27T15:00:00Z");
  const r = await w.reporter.report(HOME);
  // What was tomorrow's and Monday's is all there is, and says it's old.
  assert.deepEqual(titles(r).slice(0, 3), ["Storms today", "Storms tomorrow", "Fire weather today"]);
  assert.equal(section(r, "Storms today")[0], "Couldn't update. This is the outlook issued at 10:03 AM Saturday.");
});

test("early in the morning, a new Day 1 and an old Day 2 for the same day are one section", async () => {
  const w = world();
  w.at("2026-12-26T06:30:00Z");
  w.files.set("day1otlk_cat", layer(1, [{ DN: 3, LABEL: "MRGL" }], "2026-12-26T06:00:00Z"));
  w.files.set("day2otlk_cat", layer(1, [], "2026-12-25T17:00:00Z"));
  w.files.set("day3otlk_cat", layer(2, [], "2026-12-25T19:00:00Z"));
  const r = await w.reporter.report(HOME);
  assert.deepEqual(titles(r).filter((t) => t.startsWith("Storms")), ["Storms today", "Storms tomorrow"]);
  assert.equal(section(r, "Storms today")[0], "Marginal Risk, level 1 of 5.");
  assert.equal(section(r, "Storms tomorrow").at(-1), "Issued at 1:00 PM Friday.");
});

test("Alaska, Hawaii and the territories are told they aren't covered, and nothing is fetched", async () => {
  const w = world();
  const r = await w.reporter.report({ ...HOME, state: "AK" });
  assert.equal(r.sections.length, 1);
  assert.match(r.sections[0].paragraphs[0], /don't cover this place/);
  assert.equal(w.asked.length, 0);
});

test("with nothing readable at all it fails, so the reader offers another try", async () => {
  const w = world();
  w.files.clear();
  w.texts.clear();
  await assert.rejects(w.reporter.report(HOME));
});

test("reading the outlooks doesn't use up the news of a new risk, nor fetch twice at once", async () => {
  const w = world();
  w.files.set("day1otlk_cat", layer(1, [{ DN: 4, LABEL: "SLGT" }]));
  const [, told] = await Promise.all([w.reporter.report(HOME), w.storms.poll([HOME], { home: true })]);
  assert.equal(told.length, 1);
  assert.equal(told[0].changes[0].level, 4);
  assert.equal(new Set(w.asked).size, w.asked.length, "each file asked for once");
});
