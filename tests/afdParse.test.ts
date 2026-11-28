/**
 * Area Forecast Discussions read from real office text (tests/fixtures/afd,
 * named office-issuance UTC): Anchorage's regional headings, Boulder's
 * /slashed/ periods, Boston's subheadings, Honolulu's carried-over previous
 * discussion, Oxnard's DD/HHMM stamps, Miami's and Norman's point tables.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parseAfd, pointRowText, sectionTitle, sectionUnits, type Afd, type AfdSection } from "../src/core/afd/afd";

const DIR = "tests/fixtures/afd/";
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".txt"));
const read = (f: string): Afd => {
  const afd = parseAfd(readFileSync(DIR + f, "utf8"));
  assert.ok(afd, `${f} parses`);
  return afd;
};
const section = (afd: Afd, name: string): AfdSection => {
  const s = afd.sections.find((x) => x.name === name);
  assert.ok(s, `${afd.office} has ${name}: ${afd.sections.map((x) => x.name).join(", ")}`);
  return s;
};
const iso = (d: Date | null) => d?.toISOString() ?? null;

test("every fixture parses, its office and issuance read from the header", () => {
  assert.equal(FILES.length, 21);
  for (const f of FILES) {
    const afd = read(f);
    const [office, stamp] = f.replace(".txt", "").split("-");
    assert.equal(afd.office, office.toUpperCase(), f);
    const want = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:00.000Z`;
    assert.equal(iso(afd.issued), want, f);
    assert.ok(afd.sections.length >= 4, `${f}: ${afd.sections.length} sections`);
  }
});

test("the office's name and the product's title, AFC's regional one included", () => {
  const table: Array<[string, string, string]> = [
    ["afc-20261127T0132.txt", "Anchorage AK", "Southcentral and Southwest Alaska Forecast Discussion"],
    ["bou-20261127T1814.txt", "Denver/Boulder CO", "Area Forecast Discussion"],
    ["box-20261127T1131.txt", "Boston/Norton MA", "Area Forecast Discussion"],
    ["hfo-20261127T1350.txt", "Honolulu HI", "Area Forecast Discussion"],
    // Sent as "Area Forecast Discussion...UPDATED": the flag isn't the title.
    ["lox-20261127T1738.txt", "Los Angeles/Oxnard CA", "Area Forecast Discussion"],
    ["oun-20261127T1737.txt", "Norman OK", "Area Forecast Discussion"]
  ];
  for (const [f, name, title] of table) {
    const afd = read(f);
    assert.equal(afd.officeName, name, f);
    assert.equal(afd.title, title, f);
  }
});

test("the update note names what changed, by the office's list or in its own words", () => {
  const updated = (f: string) => read(f).sections.filter((s) => s.updated).map((s) => s.name);
  assert.deepEqual(updated("oun-20261127T1737.txt"), ["NEAR TERM", "SHORT TERM"]);
  assert.equal(read("oun-20261127T1737.txt").note, "New NEAR TERM, SHORT TERM");
  assert.deepEqual(updated("oun-20261128T0333.txt"), ["AVIATION"]);
  assert.deepEqual(updated("mfl-20261127T2354.txt"), ["AVIATION"]);
  // "updated aviation discussion": the word "discussion" names no section.
  assert.equal(read("lox-20261127T1738.txt").note, "updated aviation discussion");
  assert.deepEqual(updated("lox-20261127T1738.txt"), ["AVIATION"]);
  for (const f of ["bou-20261127T1814.txt", "box-20261127T1131.txt", "hfo-20261127T1924.txt", "lox-20261127T2238.txt", "afc-20261128T0319.txt"]) {
    assert.equal(read(f).note, null, f);
    assert.deepEqual(updated(f), [], f);
  }
});

test("a section's period, in parentheses, between slashes, or wrapped onto its own line", () => {
  const table: Array<[string, string, string | null]> = [
    ["oun-20261127T1737.txt", "NEAR TERM", "Today and tonight"],
    ["oun-20261127T1737.txt", "AVIATION", "18Z TAFS"],
    ["bou-20261127T1814.txt", "AVIATION", "18Z TAFS through 18Z Saturday"],
    ["bou-20261127T1814.txt", "DISCUSSION", "Through Thursday"],
    ["lox-20261127T1738.txt", "SHORT TERM", "TDY-SUN"],
    ["mfl-20261127T1119.txt", "LONG TERM", "Saturday night through Thursday"],
    ["afc-20261127T0132.txt", "SHORT TERM FORECAST SOUTHCENTRAL ALASKA", "Days 1 through 3: Today through Monday"],
    ["afc-20261127T0132.txt", "LONG TERM FORECAST", "Days 4 through 7/Monday through Thursday"],
    ["box-20261127T1131.txt", "AVIATION", "12Z FRIDAY THROUGH TUESDAY"],
    ["hfo-20261127T1350.txt", "SYNOPSIS", null]
  ];
  for (const [f, name, period] of table) assert.equal(section(read(f), name).period, period, `${f} ${name}`);
});

test("when a section was written: Issued at, Oxnard's DD/HHMM and its Z stamps", () => {
  const table: Array<[string, string, string | null]> = [
    // "Issued at 1135 AM CST Fri Nov 27 2026"
    ["oun-20261127T1737.txt", "NEAR TERM", "2026-11-27T17:35:00.000Z"],
    // Carried from the overnight issue.
    ["oun-20261127T1737.txt", "LONG TERM", "2026-11-27T08:05:00.000Z"],
    ["bou-20261127T1814.txt", "AVIATION", "2026-11-27T18:12:00.000Z"],
    // "27/907 AM." in PST.
    ["lox-20261127T1738.txt", "SHORT TERM", "2026-11-27T17:07:00.000Z"],
    ["lox-20261127T1738.txt", "LONG TERM", "2026-11-27T10:57:00.000Z"],
    // "27/1735Z."
    ["lox-20261127T1738.txt", "AVIATION", "2026-11-27T17:35:00.000Z"],
    // HFO's previous discussion keeps the time of the issue it came from.
    ["hfo-20261127T1924.txt", "PREV DISCUSSION", "2026-11-27T13:50:00.000Z"],
    ["box-20261127T1131.txt", "DISCUSSION", null]
  ];
  for (const [f, name, when] of table) assert.equal(iso(section(read(f), name).written), when, `${f} ${name}`);
});

test("Oxnard's short term runs into its long term without &&, and the two stay apart", () => {
  const afd = read("lox-20261127T1738.txt");
  const names = afd.sections.map((s) => s.name);
  assert.deepEqual(names.slice(0, 3), ["SYNOPSIS", "SHORT TERM", "LONG TERM"]);
  assert.ok(!sectionUnits(section(afd, "SHORT TERM")).some((u) => /LONG TERM/.test(u)));
});

test("the signatures after $$ go to their sections, four dots or three", () => {
  const oun = read("oun-20261127T1737.txt");
  assert.equal(section(oun, "NEAR TERM").author, "14");
  assert.equal(section(oun, "LONG TERM").author, "26", "LONG TERM....26");
  assert.equal(section(oun, "AVIATION").author, "01");
  assert.equal(section(oun, "KEY MESSAGES").author, null);
  assert.equal(section(read("box-20261127T1131.txt"), "MARINE").author, "BW/McMinn");
  assert.equal(section(read("lox-20261127T2352.txt"), "AVIATION").author, "Gomberg/Sirard");
});

test("point tables are read as sentences, and which number is the low is worked out from them", () => {
  // Miami's morning table starts with today's high; its evening one, and
  // Norman's, with tonight's low.
  const points = (f: string) => {
    const b = section(read(f), "PRELIMINARY POINT TEMPS/POPS").blocks.find((x) => x.kind === "points");
    assert.ok(b && b.kind === "points", f);
    return b;
  };
  const am = points("mfl-20261127T1119.txt");
  assert.equal(am.firstIsLow, false);
  assert.equal(am.rows.length, 10);
  assert.equal(pointRowText(am.rows[0], am.firstIsLow), "Miami: high 73, low 61, high 73, low 64. Chance of precipitation 0, 0, 0 and 0 percent.");
  assert.equal(points("mfl-20261127T1746.txt").firstIsLow, true);
  const oun = points("oun-20261127T1737.txt");
  assert.equal(oun.firstIsLow, true);
  assert.deepEqual(oun.rows.map((r) => r.place), ["Oklahoma City OK", "Hobart OK", "Wichita Falls TX", "Gage OK", "Ponca City OK", "Durant OK"]);
  assert.equal(pointRowText(oun.rows[3], oun.firstIsLow), "Gage OK: low 37, high 61, low 33, high 51. Chance of precipitation 0, 0, 10 and 0 percent.");
  // No way to tell: say temperatures, not guess.
  assert.match(pointRowText({ place: "X", temps: [50, 50], pops: [10, 20] }, null), /^X: temperatures 50 and 50\./);
});

test("bullets are a list, merged across the blank lines between them; subheadings stand alone", () => {
  const keys = section(read("bou-20261127T2055.txt"), "KEY MESSAGES").blocks;
  assert.equal(keys.length, 1);
  assert.equal(keys[0].kind, "list");
  if (keys[0].kind === "list") {
    assert.equal(keys[0].items.length, 5);
    for (const item of keys[0].items) assert.doesNotMatch(item, /^[-*]/, "the bullet itself isn't read");
  }
  const marine = section(read("box-20261127T1131.txt"), "MARINE").blocks;
  assert.equal(marine[0].kind, "subheading");
  assert.equal(marine.filter((b) => b.kind === "subheading").length, 2);
});

test("what's read never carries the product's punctuation, stamps or wrapping", () => {
  for (const f of FILES) {
    for (const s of read(f).sections) {
      const units = sectionUnits(s);
      assert.ok(units.length > 0, `${f} ${s.name} reads something`);
      for (const u of units) {
        assert.doesNotMatch(u, /^&&$|\$\$/, `${f} ${s.name}: ${u}`);
        assert.doesNotMatch(u, /^(?:Issued|Updated) at \d/, `${f} ${s.name}: ${u}`);
        assert.doesNotMatch(u, /^\d{1,2}\/\d{3,4}(?:Z| [AP]M)/, `${f} ${s.name}: Oxnard's stamp read as text`);
        assert.doesNotMatch(u, /\s{2}|\n/, `${f} ${s.name}: doubled space in ${u.slice(0, 60)}`);
        assert.equal(u, u.trim());
      }
    }
  }
});

test("section titles: known abbreviations spelled out, short names sentence case, long ones each word", () => {
  assert.equal(sectionTitle("PREV DISCUSSION"), "Previous discussion");
  assert.equal(sectionTitle("WATCHES/WARNINGS/ADVISORIES"), "Watches, warnings and advisories");
  assert.equal(sectionTitle("NEAR TERM"), "Near term");
  assert.equal(sectionTitle("SHORT TERM FORECAST SOUTHWEST ALASKA/BERING SEA/ALEUTIANS"), "Short Term Forecast Southwest Alaska/Bering Sea/Aleutians");
});

test("text that isn't an AFD is null", () => {
  assert.equal(parseAfd(""), null);
  assert.equal(parseAfd(readFileSync("tests/fixtures/discussions/spc-0423-tornado-watch-likely.txt", "utf8")), null);
  assert.equal(parseAfd("Area Forecast Discussion\nNational Weather Service Norman OK\n"), null, "no time, no office");
  // A header and nothing under it: nothing to read.
  const headOnly = readFileSync("tests/fixtures/afd/oun-20261127T1737.txt", "utf8").split(".KEY MESSAGES")[0] + "$$\n";
  assert.equal(parseAfd(headOnly), null, "no sections");
});

// The cases below start from a real office's text and change one thing, the
// way other offices and other days write it.
const text = (f: string) => readFileSync(DIR + f, "utf8");
const TIME_LINE = /^\d{3,4} (?:AM|PM) [A-Z]{3,4} .+ \d{4}$/m;
/** Norman's header with other sections under it. */
const norman = (body: string) => text("oun-20261127T1737.txt").split(".KEY MESSAGES")[0].replace(/\.\.\.New .*\n/, "") + `${body}\n\n&&\n\n$$\n`;
const blocksIn = (body: string) => parseAfd(norman(body))!.sections[0].blocks;
/** The sections marked updated when the office's note is `note`. */
const withNote = (f: string, note: string) =>
  parseAfd(text(f).replace(/^\.\.\.New .*\.\.\.$/m, "").replace(TIME_LINE, (t) => `${t}\n\n${note}`))!
    .sections.filter((x) => x.updated).map((x) => x.name);

test("Windows line endings, no $$ at the end, or the title on the first line: still the same discussion", () => {
  const plain = parseAfd(text("oun-20261127T1737.txt"))!;
  assert.deepEqual(parseAfd(text("oun-20261127T1737.txt").replace(/\n/g, "\r\n")), plain);
  const cut = parseAfd(text("oun-20261127T1737.txt").split("$$")[0])!;
  assert.deepEqual(cut.sections.map((s) => s.name), plain.sections.map((s) => s.name), "cut off before $$");
  assert.equal(cut.sections[0].author, null, "no signatures without $$");
  const spaced = parseAfd(text("oun-20261127T1737.txt").replace("$$", () => "$$ "))!;
  assert.equal(section(spaced, "NEAR TERM").author, "14", "$$ with a space after it");
  assert.equal(parseAfd(text("oun-20261127T1737.txt").replace(TIME_LINE, "")), null, "no time and none given");
  const top = parseAfd(text("oun-20261127T1737.txt").slice(text("oun-20261127T1737.txt").indexOf("Area Forecast")))!;
  assert.equal(top.officeName, "Norman OK");
  assert.equal(top.office, "", "the AFDOUN line was above");
  assert.equal(top.sections.length, plain.sections.length);
});

test("another product under the same header isn't a discussion", () => {
  assert.equal(parseAfd(text("oun-20261127T1737.txt").replace("Area Forecast Discussion", "Hazardous Weather Outlook")), null);
});

test("update notes: listed with AND or without spaces, DISCUSSION when listed, and free words for any name", () => {
  // Listed, DISCUSSION is a section; in free words it's just a word.
  assert.deepEqual(withNote("box-20261127T1131.txt", "...New DISCUSSION..."), ["DISCUSSION"]);
  assert.deepEqual(withNote("box-20261127T1131.txt", "Updated aviation discussion"), ["AVIATION"]);
  assert.deepEqual(withNote("oun-20261127T1737.txt", "...New SHORT TERM AND AVIATION..."), ["SHORT TERM", "AVIATION"]);
  assert.deepEqual(withNote("oun-20261127T1737.txt", "...New NEAR TERM,SHORT TERM..."), ["NEAR TERM", "SHORT TERM"]);
  assert.deepEqual(withNote("oun-20261127T1737.txt", "Updated the short term for the colder trend."), ["SHORT TERM"]);
  assert.deepEqual(withNote("mfl-20261127T1119.txt", "Updated preliminary point temps/pops."), ["PRELIMINARY POINT TEMPS/POPS"]);
  assert.deepEqual(withNote("box-20261127T1131.txt", "Updated WATCHES/WARNINGS/ADVISORIES for the Winter Weather Advisory."), ["WATCHES/WARNINGS/ADVISORIES"]);
});

test("section headers: text after the dots, no dots, a blank before the period, Updated at, && with a space", () => {
  const afd = parseAfd(norman([
    ".DISCUSSION...A strong cold front moves through tonight.",
    "Rain follows behind it.",
    "",
    "&& ",
    "",
    ".SHORT TERM",
    "   ",
    "Dry and cooler Sunday (highs in the 50s)",
    "",
    "&&",
    "",
    ".LONG TERM...",
    "",
    "(Sunday through Thursday)",
    "Updated at 1135 AM CST Fri Nov 27 2026",
    "",
    "(50-60% chance) for Denver's first measurable snowfall of the season."
  ].join("\n")))!;
  assert.deepEqual(afd.sections.map((s) => s.name), ["DISCUSSION", "SHORT TERM", "LONG TERM"]);
  assert.deepEqual(sectionUnits(afd.sections[0]), ["A strong cold front moves through tonight. Rain follows behind it."]);
  assert.deepEqual(sectionUnits(afd.sections[1]), ["Dry and cooler Sunday (highs in the 50s)"], "&& with a space ends the section before; a sentence ending in parentheses isn't a period");
  assert.equal(afd.sections[1].period, null);
  const long = afd.sections[2];
  assert.equal(long.period, "Sunday through Thursday");
  assert.equal(iso(long.written), "2026-11-27T17:35:00.000Z");
  assert.deepEqual(sectionUnits(long), ["(50-60% chance) for Denver's first measurable snowfall of the season."], "a parenthesis that opens a sentence is the sentence");
});

test("a section that's only its stamp reads nothing, and doesn't stop the rest", () => {
  const afd = parseAfd(norman(".UPDATE...\nIssued at 1135 AM CST Fri Nov 27 2026\n\n&&\n\n.AVIATION...\nVFR."))!;
  assert.deepEqual(afd.sections.map((s) => [s.name, s.blocks.length]), [["UPDATE", 0], ["AVIATION", 1]]);
});

test("Oxnard's stamps without the dot, written the evening before a new month, or with the header's time unreadable", () => {
  const lox = text("lox-20261127T1738.txt");
  const nodot = parseAfd(lox.replace("27/907 AM.", "27/907 AM").replace("27/1735Z.", "27/1735Z"))!;
  assert.equal(iso(section(nodot, "SHORT TERM").written), "2026-11-27T17:07:00.000Z");
  assert.equal(iso(section(nodot, "AVIATION").written), "2026-11-27T17:35:00.000Z");
  // Issued 12:38 AM PST December 1st; the long term was written 10:57 PM on the 30th.
  const dec = parseAfd(lox.replace(TIME_LINE, "1238 AM PST Tue Dec 1 2026").replace("27/257 AM.", "30/1057 PM.").replace("27/1735Z.", "1/0835Z."))!;
  assert.equal(iso(section(dec, "LONG TERM").written), "2026-12-01T06:57:00.000Z");
  assert.equal(iso(section(dec, "AVIATION").written), "2026-12-01T08:35:00.000Z", "a one-digit day");
  // The API's issuance time stands in; a local stamp has no zone to read in.
  const issued = new Date("2026-11-27T17:38:00Z");
  const bare = parseAfd(lox.replace(TIME_LINE, "Fri Nov 27 2026"), issued)!;
  assert.equal(bare.issued, issued);
  assert.equal(section(bare, "SHORT TERM").written, null);
  assert.equal(iso(section(bare, "AVIATION").written), "2026-11-27T17:35:00.000Z");
  assert.ok(sectionUnits(section(bare, "SHORT TERM")).length > 0);
});

test("blocks: a line of spaces parts paragraphs, a dash inside a line isn't a bullet, wrapped bullets read whole", () => {
  const b = blocksIn(".DISCUSSION...\nToday is looking warmer.\n   \nHazardous travel tonight - Saturday evening for the northern\nmountains.");
  assert.deepEqual(b, [
    { kind: "paragraph", text: "Today is looking warmer." },
    { kind: "paragraph", text: "Hazardous travel tonight - Saturday evening for the northern mountains." }
  ]);
  const keys = section(read("bou-20261127T2055.txt"), "KEY MESSAGES").blocks[0];
  assert.ok(keys.kind === "list");
  assert.equal(keys.items[1], "Snow squalls possible with greatest threat in the mountains late morning to early afternoon Saturday.");
});

test("subheadings are short lines in stars or ending in dots; a long sentence trailing off is a paragraph", () => {
  const b = blocksIn([
    ".DISCUSSION...",
    "***UPDATE***",
    "",
    "Key Messages...",
    "",
    "Rain tapers off tonight, then a dry stretch follows into the weekend...",
    "",
    "Short term...rain continues",
    "",
    "  **UPDATE**",
    "",
    "Key Messages...",
    "Rain moves in after midnight.",
    "",
    "***UPDATE*** Rain moved in faster than expected.",
    "",
    "  - Snow squalls possible in the mountains."
  ].join("\n"));
  assert.deepEqual(b.map((x) => x.kind), ["subheading", "subheading", "paragraph", "paragraph", "subheading", "paragraph", "paragraph", "list"]);
  assert.equal(b[5].kind === "paragraph" && b[5].text, "Key Messages... Rain moves in after midnight.", "a heading run into its text keeps the text");
  assert.deepEqual(b.slice(0, 2).map((x) => x.kind === "subheading" && x.text), ["UPDATE", "Key Messages"]);
});

test("point tables: indented, split by a blank line, ties and flat rows; a row among text is text", () => {
  const rows = [
    "  Oklahoma City OK  39  62  40  52 /   0   0   0   0 ",
    "  Hobart OK         39  63  40  54 /   0   0   0   0 ",
    "",
    "  Gage OK           37  61  33  51 /   0   0  10   0 "
  ];
  const [t] = blocksIn(`.PRELIMINARY POINT TEMPS/POPS...\n${rows.join("\n")}`);
  assert.ok(t.kind === "points");
  assert.deepEqual(t.rows.map((r) => r.place), ["Oklahoma City OK", "Hobart OK", "Gage OK"]);
  assert.equal(t.firstIsLow, true);
  // A flat row says nothing; the others decide.
  const [flat] = blocksIn(".TEMPS/POPS...\nGage OK  50  50 / 0 0\nHobart OK  39  63 / 0 0");
  assert.ok(flat.kind === "points" && flat.firstIsLow === true);
  // One each way: can't tell.
  const [tie] = blocksIn(".TEMPS/POPS...\nGage OK  37  61 / 0 0\nMiami  73  61 / 0 0");
  assert.ok(tie.kind === "points" && tie.firstIsLow === null);
  const [single] = blocksIn(".TEMPS/POPS...\nGage OK  50 / 10\nHobart OK  39  63 / 0 0");
  assert.ok(single.kind === "points" && single.firstIsLow === true, "one number says nothing");
  assert.equal(pointRowText(single.rows[0], null), "Gage OK: temperatures 50. Chance of precipitation 10 percent.");
  const [mixed] = blocksIn(".TEMPS/POPS...\nGage OK  37  61 / 0 0\nNumbers are preliminary.");
  assert.equal(mixed.kind, "paragraph");
});

test("section titles: three words read in sentence case, four or more keep their capitals", () => {
  assert.equal(sectionTitle("WHAT HAS CHANGED"), "What has changed");
  assert.equal(sectionTitle("TIDES/COASTAL FLOODING"), "Tides and coastal flooding");
  assert.equal(sectionTitle("TEMPS/POPS"), "Temperatures and chances of precipitation");
  assert.equal(sectionTitle("SHORT TERM FORECAST SOUTHCENTRAL ALASKA"), "Short Term Forecast Southcentral Alaska");
});
