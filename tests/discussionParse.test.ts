/**
 * Mesoscale discussions read from real SPC and WPC text (tests/fixtures/
 * discussions): the archive's indented copies and the API's raw products.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  concerningText,
  covers,
  discussionKey,
  issuedFromHeader,
  kindOf,
  parseDiscussion,
  parsePolygon,
  SUMMARY_MAX,
  zTime,
  type Discussion
} from "../src/core/discussions/discussion";

const fixture = (name: string) => readFileSync(`tests/fixtures/discussions/${name}.txt`, "utf8");
const parse = (name: string, issued?: Date): Discussion => {
  const d = parseDiscussion(fixture(name), issued);
  assert.ok(d, `${name} parses`);
  return d;
};

const FIXTURES = readdirSync("tests/fixtures/discussions").map((f) => f.replace(/\.txt$/, ""));

const OKC = { lat: 35.47, lon: -97.52 };
const TULSA = { lat: 36.15, lon: -95.99 };
const MIAMI = { lat: 25.77, lon: -80.19 };
const TAMPA = { lat: 27.95, lon: -82.46 };
const BERLIN_NH = { lat: 44.47, lon: -71.18 };
const BOSTON = { lat: 42.36, lon: -71.06 };

test("every field of a severe discussion with a watch likely", () => {
  const d = parse("spc-0423-tornado-watch-likely");
  assert.equal(d.center, "SPC");
  assert.equal(d.number, 423);
  assert.equal(d.kind, "severe");
  assert.equal(d.concerning, "Severe potential, Tornado Watch likely");
  assert.equal(d.areas, "portions of northwest Texas into central Oklahoma and southern Kansas");
  assert.equal(d.watchChance, 95);
  assert.equal(d.issued.toISOString(), "2026-04-14T19:39:00.000Z", "2:39 PM CDT");
  assert.equal(d.validFrom!.toISOString(), "2026-04-14T19:39:00.000Z");
  assert.equal(d.validUntil!.toISOString(), "2026-04-14T22:15:00.000Z");
  assert.match(d.summary, /^Severe thunderstorms expected to develop along a dryline/);
  assert.doesNotMatch(d.summary, /\n|  /, "one line");
  assert.equal(d.polygon.length, 20, "every line of points, not just the first");
  assert.deepEqual(d.polygon[0], { lat: 34.14, lon: -97.93 });
  assert.ok(covers(d.polygon, OKC), "Oklahoma City is in it");
  assert.ok(!covers(d.polygon, TULSA), "Tulsa is not");
});

test("the chance of a watch, and none when the discussion is about one in effect", () => {
  assert.equal(parse("spc-0007-watch-possible").watchChance, 60);
  assert.equal(parse("spc-0071-watch-unlikely").watchChance, 20);
  assert.equal(parse("spc-0791-svr-watch-likely").watchChance, 80);
  assert.equal(parse("spc-2439-tornado-watches").watchChance, null);
  assert.equal(parse("spc-0023-heavy-snow").watchChance, null);
});

test("the Concerning line reads aloud, with watch numbers as a list", () => {
  const cases: [string, string][] = [
    ["spc-0007-watch-possible", "Severe potential, Watch possible"],
    ["spc-0071-watch-unlikely", "Severe potential, Watch unlikely"],
    ["spc-0791-svr-watch-likely", "Severe potential, Severe Thunderstorm Watch likely"],
    ["api-spc-tornado-watch-706", "Tornado Watch 706"],
    ["spc-0951-svr-watches", "Severe Thunderstorm Watch 261 and 263"],
    ["spc-2439-tornado-watches", "Tornado Watch 701, 702 and 703"],
    // Wrapped onto a second line in the product.
    ["spc-0583-two-kinds-of-watch", "Tornado and Severe Thunderstorm Watches 160, 162, 163 and 165"],
    ["spc-0023-heavy-snow", "Heavy snow"],
    ["spc-0055-winter-mixed", "Winter mixed precipitation"],
    ["api-spc-2471-freezing-rain", "Freezing rain"],
    ["api-wpc-1594", "Heavy rainfall, Flash flooding possible"]
  ];
  for (const [name, want] of cases) assert.equal(parse(name).concerning, want, name);
});

test("the kind, from the Concerning line", () => {
  const cases: [string, Discussion["kind"]][] = [
    ["spc-0423-tornado-watch-likely", "severe"],
    ["spc-2439-tornado-watches", "severe"],
    ["spc-0583-two-kinds-of-watch", "severe"],
    ["spc-0023-heavy-snow", "winter"],
    ["spc-0055-winter-mixed", "winter"],
    ["api-spc-2471-freezing-rain", "winter"],
    ["api-wpc-1592", "rain"],
    ["api-wpc-1594", "rain"]
  ];
  for (const [name, want] of cases) assert.equal(parse(name).kind, want, name);
  assert.equal(kindOf("Freezing rain"), "winter", "freezing rain is winter, not rain");
  assert.equal(kindOf("Heavy rainfall...Flash flooding likely"), "rain");
  assert.equal(kindOf("Snow squall"), "winter");
  assert.equal(kindOf("Blizzard conditions"), "winter");
  assert.equal(kindOf("Sleet"), "winter");
  assert.equal(kindOf("Ice accumulation"), "winter");
  assert.equal(kindOf("Flash flood potential"), "rain");
  assert.equal(kindOf("Fire weather"), "other");
  assert.equal(kindOf("Price of tea"), "other", "\"ice\" inside a word isn't ice");
});

test("a WPC discussion: its own number, mixed-case fields, an open polygon", () => {
  const d = parse("api-wpc-1594");
  assert.equal(d.center, "WPC");
  assert.equal(d.number, 1594);
  assert.equal(d.areas, "southern/eastern Florida");
  assert.match(d.summary, /^Flash flood potential continues across southeastern Florida/, "\"Summary...\" in mixed case");
  assert.notDeepEqual(d.polygon[0], d.polygon[d.polygon.length - 1], "WPC doesn't close its polygons");
  assert.ok(covers(d.polygon, MIAMI));
  assert.ok(!covers(d.polygon, TAMPA));
});

test("a re-send with a typo fixed is the same discussion", () => {
  const a = parse("api-wpc-1594");
  const b = parse("api-wpc-1594-resent");
  assert.equal(discussionKey(a), discussionKey(b));
  assert.equal(discussionKey(a), "WPC-1594");
  assert.notEqual(discussionKey(a), discussionKey({ center: "SPC", number: 1594 }), "the centers number separately");
});

test("the API's raw product, with its WMO header, reads like the archive", () => {
  const d = parse("api-spc-2471-freezing-rain");
  assert.equal(d.number, 2471);
  assert.equal(d.areas, "portions of central and northern New Hampshire into western Maine");
  assert.equal(d.issued.toISOString(), "2026-11-27T04:27:00.000Z", "10:27 PM CST");
  assert.equal(d.validUntil!.toISOString(), "2026-11-27T09:30:00.000Z");
  assert.ok(covers(d.polygon, BERLIN_NH));
  assert.ok(!covers(d.polygon, BOSTON));
});

test("the API's issuance time wins over the header", () => {
  const issued = new Date("2026-11-27T04:28:00Z");
  assert.equal(parse("api-spc-2471-freezing-rain", issued).issued, issued);
});

test("a lead paragraph before the summary is not taken for it", () => {
  assert.match(parse("spc-2439-tornado-watches").summary, /^A strong low-level jet/);
});

test("the evening's discussion is valid into the next UTC day", () => {
  // Issued 9:20 PM CST Nov 2, which is 03:20Z Nov 3.
  const d = parse("spc-2439-tornado-watches");
  assert.equal(d.issued.toISOString(), "2026-11-03T03:20:00.000Z");
  assert.equal(d.validUntil!.toISOString(), "2026-11-03T04:45:00.000Z");
});

test("Z times across a month's end, either way", () => {
  assert.equal(zTime("010130Z", new Date("2026-10-31T23:00:00Z"))!.toISOString(), "2026-11-01T01:30:00.000Z");
  assert.equal(zTime("312330Z", new Date("2026-11-01T00:10:00Z"))!.toISOString(), "2026-10-31T23:30:00.000Z");
  assert.equal(zTime("010130Z", new Date("2026-12-31T23:00:00Z"))!.toISOString(), "2027-01-01T01:30:00.000Z", "and the year's");
  assert.equal(zTime("151200Z", new Date("2026-06-15T10:00:00Z"))!.toISOString(), "2026-06-15T12:00:00.000Z");
  assert.equal(zTime("1512Z", new Date()), null);
});

test("the header's local time, in each zone and at noon and midnight", () => {
  const at = (line: string) => issuedFromHeader(`Mesoscale Discussion 1\n${line}\n`)?.toISOString();
  assert.equal(at("0239 PM CDT Tue Apr 14 2026"), "2026-04-14T19:39:00.000Z");
  assert.equal(at("1027 PM CST Thu Nov 26 2026"), "2026-11-27T04:27:00.000Z");
  assert.equal(at("900 AM EST Sat Nov 21 2026"), "2026-11-21T14:00:00.000Z", "three-digit time");
  assert.equal(at("1200 PM MDT Wed Jul 01 2026"), "2026-07-01T18:00:00.000Z", "noon");
  assert.equal(at("1205 AM PDT Wed Jul 01 2026"), "2026-07-01T07:05:00.000Z", "just after midnight");
  assert.equal(at("1205 AM XYZ Wed Jul 01 2026"), undefined, "an unknown zone");
  assert.equal(at("1205 AM CDT Wed Foo 01 2026"), undefined, "an unknown month");
});

test("polygon points: the dropped hundreds digit of longitude", () => {
  assert.deepEqual(
    parsePolygon("LAT...LON   34149793 33619861 33000123 34149793\n"),
    [
      { lat: 34.14, lon: -97.93 },
      { lat: 33.61, lon: -98.61 },
      { lat: 33.0, lon: -101.23 },
      { lat: 34.14, lon: -97.93 }
    ]
  );
  assert.deepEqual(parsePolygon("LAT...LON   34149793 338386 33619861\n"), [
    { lat: 34.14, lon: -97.93 },
    { lat: 33.61, lon: -98.61 }
  ], "a damaged token is skipped");
  assert.deepEqual(parsePolygon("no polygon here"), []);
});

test("covers: inside, outside, and too few points to cover anything", () => {
  const square = [
    { lat: 35, lon: -98 }, { lat: 36, lon: -98 }, { lat: 36, lon: -97 }, { lat: 35, lon: -97 }
  ];
  assert.ok(covers(square, { lat: 35.5, lon: -97.5 }));
  assert.ok(!covers(square, { lat: 35.5, lon: -96.5 }), "east of it");
  assert.ok(!covers(square, { lat: 36.5, lon: -97.5 }), "north of it");
  assert.ok(!covers(square, { lat: 35.5, lon: -98.5 }), "west of it");
  assert.ok(!covers(square.slice(0, 2), { lat: 35.5, lon: -97.5 }));
});

test("not a discussion, or no time to anchor it, is null", () => {
  assert.equal(parseDiscussion("Area Forecast Discussion\nNational Weather Service Norman OK\n"), null);
  assert.equal(parseDiscussion("Mesoscale Discussion 12\nno header time here\n"), null);
});

test("concerningText on its own", () => {
  assert.equal(concerningText("Severe potential...Watch likely "), "Severe potential, Watch likely");
  assert.equal(concerningText("Tornado Watch 8...9..."), "Tornado Watch 8 and 9");
  assert.equal(concerningText("Tornado Watch 10..."), "Tornado Watch 10");
  assert.equal(concerningText(""), "");
});

test("four dots after DISCUSSION, as WPC sometimes types it, leave no stray dot", () => {
  const d = parse("api-wpc-1592");
  assert.match(d.discussion, /^A band of strong cold-topped convection/);
  assert.match(d.summary, /^Heavy showers and thunderstorms/);
});

test("the discussion runs to its last paragraph on every fixture: no signature, ATTN or polygon", () => {
  for (const name of FIXTURES) {
    const d = parse(name);
    const paras = d.discussion.split("\n\n");
    assert.ok(paras.length >= 1 && paras.every((p) => p.length > 0 && !p.includes("\n")), `${name}: one line per paragraph`);
    assert.match(paras[paras.length - 1], /[.!?]$/, `${name}: ends on a sentence`);
    assert.doesNotMatch(d.discussion, /ATTN|LAT\.\.\.LON|\$\$|\.\.[A-Z][a-z]+(?:\/[A-Z][a-z]+)*\.\./, name);
  }
  // The two WPC signatures, bare names.
  assert.doesNotMatch(parse("api-wpc-1592").discussion, /Orrison/);
  assert.doesNotMatch(parse("api-wpc-1594").discussion, /\bCook\b/);
});

test("a short last sentence is kept; a short first paragraph without one is not taken for a signature", () => {
  const signed = fixture("api-wpc-1594").replace(/\n\nCook\n/, "\n\nWatch this area.\n\nCook\n");
  assert.match(parseDiscussion(signed)!.discussion, /\n\nWatch this area\.$/);
  const lead = fixture("api-wpc-1594").replace(/^Discussion\.\.\./m, "Discussion...Update follows\n\n");
  assert.match(parseDiscussion(lead)!.discussion, /^Update follows\n\nWidespread convection/);
});

test("with no summary, the discussion's first sentences, up to the cap and at a sentence's end", () => {
  const unsummed = (name: string) => parseDiscussion(fixture(name).replace(/^Summary\.\.\.[\s\S]*?\n[ \t]*\n/im, ""))!;
  for (const name of FIXTURES) {
    const d = unsummed(name);
    const first = d.discussion.split("\n\n")[0];
    assert.ok(first.startsWith(d.summary), `${name}: the opening of the first paragraph`);
    assert.ok(d.summary.length <= SUMMARY_MAX || !d.summary.slice(0, -1).includes(". "), `${name}: capped, unless one sentence is longer`);
    assert.match(d.summary, /\.$/, `${name}: a whole sentence`);
    // Not cut short: the next sentence would have gone over.
    const next = first.slice(d.summary.length + 1).split(/(?<=(?<!\bFt)\.)\s+(?=[A-Z\d])/)[0];
    if (next) assert.ok(d.summary.length + 1 + next.length > SUMMARY_MAX, `${name}: room for "${next.slice(0, 30)}"`);
  }
  // A sentence can start with a time.
  assert.match(unsummed("spc-0023-heavy-snow").summary, /across the Northeast\.$/);
  // "north of Ft. Lauderdale" doesn't end a sentence.
  const fl = unsummed("api-wpc-1594");
  assert.equal(
    fl.summary,
    "Widespread convection continues to drift slowly northward across the discussion area currently."
  );
  const long = parseDiscussion(fixture("api-wpc-1594").replace(/^Summary\.\.\.[\s\S]*?\n[ \t]*\n/im, "").replace(/currently\.\s+The heaviest/, "currently. A short one. The heaviest"))!;
  assert.equal(long.summary, "Widespread convection continues to drift slowly northward across the discussion area currently. A short one.", "the next would go over");
  const one = parseDiscussion(fixture("api-wpc-1594").replace(/^Summary\.\.\.[\s\S]*?\n[ \t]*\n/im, "").replace(/\.\s+The heaviest/, ", and the heaviest"))!;
  assert.ok(one.summary.length > SUMMARY_MAX, "a first sentence longer than the cap is kept whole");
  assert.match(one.summary, /past 6 hours\.$/);
});

test("the Areas affected line, its dotted runs read as a list", () => {
  assert.equal(parse("spc-0583-two-kinds-of-watch").areas, "west-central IN, central/southern IL, east-central MO");
  assert.equal(parse("spc-0423-tornado-watch-likely").areas, "portions of northwest Texas into central Oklahoma and southern Kansas");
  const d = parseDiscussion(fixture("spc-0423-tornado-watch-likely").replace("and southern Kansas", "and southern Kansas..."))!;
  assert.equal(d.areas, "portions of northwest Texas into central Oklahoma and southern Kansas", "no trailing dots");
});

test("the archive's three-space indent, and only that, is taken off", () => {
  const indented = fixture("api-wpc-1594").replace(/^/gm, "   ");
  const d = parseDiscussion(indented, new Date("2026-11-21T14:52:00Z"))!;
  assert.deepEqual(d, parse("api-wpc-1594", new Date("2026-11-21T14:52:00Z")));
  assert.equal(parseDiscussion(fixture("api-wpc-1594").replace(/^/gm, "    ")), null, "four spaces isn't the archive's");
});

test("the header's time in every zone NWS uses, and every month", () => {
  const at = (line: string) => issuedFromHeader(`Mesoscale Discussion 1\n${line}\n`)?.toISOString();
  const zones: Array<[string, string]> = [
    ["EST", "17"], ["EDT", "16"], ["CST", "18"], ["CDT", "17"], ["MST", "19"], ["MDT", "18"],
    ["PST", "20"], ["PDT", "19"], ["AKST", "21"], ["AKDT", "20"], ["HST", "22"], ["UTC", "12"], ["GMT", "12"]
  ];
  for (const [zone, hour] of zones) assert.equal(at(`1200 PM ${zone} Wed Jul 01 2026`), `2026-07-01T${hour}:00:00.000Z`, zone);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  months.forEach((mon, i) => {
    assert.equal(at(`1200 PM UTC Wed ${mon} 01 2026`), `2026-${String(i + 1).padStart(2, "0")}-01T12:00:00.000Z`, mon);
  });
  assert.equal(at("1200 PM UTC Wed JUL 01 2026"), "2026-07-01T12:00:00.000Z", "a month in capitals");
  assert.equal(at("  1200 PM UTC Wed Jul 01 2026"), undefined, "only at a line's start");
});

test("a Z time whose day doesn't exist in the nearer month isn't rolled into the next", () => {
  // The 31st near Nov 30: not "Nov 31", which Date makes Dec 1, two hours
  // on; the nearest real 31st, a month on.
  assert.equal(zTime("310130Z", new Date("2026-11-30T23:00:00Z"))!.toISOString(), "2026-12-31T01:30:00.000Z");
});

test("polygon points stop at the $$ after them, and may wrap lines", () => {
  const text = "LAT...LON   34149793 33619861\n            33000123 34149793 \n\n$$\n\nMOST PROBABLE PEAK WIND GUST...65-80 MPH 12345678\n";
  assert.equal(parsePolygon(text).length, 4);
  assert.deepEqual(parsePolygon("ATTN...WFO...OUN...\nLAT...LON   34149793 33619861 33000123"), [
    { lat: 34.14, lon: -97.93 }, { lat: 33.61, lon: -98.61 }, { lat: 33.0, lon: -101.23 }
  ], "to the end of the text");
  assert.deepEqual(parsePolygon("LAT...LON   341497930 33619861"), [{ lat: 33.61, lon: -98.61 }], "nine digits is damaged too");
});

test("covers, on an edge: south and west in, north and east out", () => {
  const square = [
    { lat: 35, lon: -98 }, { lat: 36, lon: -98 }, { lat: 36, lon: -97 }, { lat: 35, lon: -97 }
  ];
  assert.ok(covers(square, { lat: 35.5, lon: -98 }), "west edge");
  assert.ok(covers(square, { lat: 35, lon: -97.5 }), "south edge");
  assert.ok(!covers(square, { lat: 35.5, lon: -97 }), "east edge");
  assert.ok(!covers(square, { lat: 36, lon: -97.5 }), "north edge");
  assert.ok(!covers(square.slice(0, 1), { lat: 35, lon: -98 }), "one point");
  assert.ok(!covers([], { lat: 35.5, lon: -97.5 }), "none");
});

test("a Concerning line naming two kinds of watch keeps each kind's numbers apart", () => {
  assert.equal(
    concerningText("Severe Thunderstorm Watch 261...263...Tornado Watch 264..."),
    "Severe Thunderstorm Watch 261 and 263, Tornado Watch 264"
  );
  assert.equal(concerningText("Severe Thunderstorm Watch 576...Tornado Watch 577..."), "Severe Thunderstorm Watch 576, Tornado Watch 577");
});

const WPC_1594 = fixture("api-wpc-1594");

test("a product missing a field reads it as empty, not as the next one", () => {
  const d = parseDiscussion(
    WPC_1594.replace(/^Concerning\.\.\..*\n/im, "").replace(/^Areas affected\.\.\..*\n/im, "").replace(/^Discussion\.\.\.[\s\S]*?\n\nCook\n/im, "")
  )!;
  assert.equal(d.concerning, "");
  assert.equal(d.kind, "other");
  assert.equal(d.areas, "");
  assert.equal(d.discussion, "");
  assert.match(d.summary, /^Flash flood potential continues/, "the summary still read");
});

test("the end of the discussion, on text shaped the ways forecasters shape it", () => {
  const disc = (t: string) => parseDiscussion(t)!.discussion.split("\n\n");
  // A blank line after "Discussion...".
  assert.match(disc(WPC_1594.replace(/^Discussion\.\.\./m, "Discussion...\n\n"))[0], /^Widespread convection/);
  // A paragraph whose full stop was left off is still the forecaster's.
  for (const unstopped of [
    disc(WPC_1594.replace("rain rates at times.", "rain rates at times")),
    disc(WPC_1594.replace("create more impacts.", "create more impacts"))
  ]) {
    assert.equal(unstopped.length, 2);
  }
  assert.match(disc(WPC_1594.replace("create more impacts.", "create more impacts"))[1], /create more impacts$/);
  // An ellipsis mid-paragraph isn't the signature's two dots.
  assert.equal(disc(WPC_1594.replace("rain rates at times.", "rain rates at times... especially near the coast.")).length, 2);
  // Two forecasters, three words.
  assert.equal(disc(WPC_1594.replace("\nCook\n", "\nChurchill and Hurley\n")).length, 2);
  // No signature and no product line: the ATTN lines stop it.
  const unsigned = disc(WPC_1594.replace("\nCook\n\n...Please see www.wpc.ncep.noaa.gov for graphic product...\n", "\n"));
  assert.equal(unsigned.length, 2);
  assert.match(unsigned[1], /create more impacts\.$/);
});

test("the text's own spacing is folded: no doubled spaces, nothing at a paragraph's ends", () => {
  for (const name of FIXTURES) {
    const d = parse(name);
    for (const t of [d.summary, d.concerning, d.areas, ...d.discussion.split("\n\n")]) {
      assert.doesNotMatch(t, /\s{2}|^\s|\s$/, `${name}: ${JSON.stringify(t.slice(0, 40))}`);
    }
  }
});

test("a LAT...LON with no points is no polygon", () => {
  assert.deepEqual(parsePolygon("LAT...LON\n\n$$\n"), []);
});
