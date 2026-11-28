// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ReaderView } from "../src/ui/reader/ReaderView";
import { officesFor } from "../src/core/afd/offices";
import { parseAfd, sectionUnits, type Afd } from "../src/core/afd/afd";
import { AfdStore, AFD_FRESH_MS } from "../src/core/afd/AfdStore";
import { afdIntro, ageText, carriedOver, isStale, issuedText, sectionArrival, updatedText, STALE_MS } from "../src/core/afd/afdSpeech";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { Place } from "../src/core/types";

/**
 * The forecast-discussion reader, T from the scenes. Every key press is
 * spoken: in the application role a screen reader may not read a plain
 * paragraph that takes focus, so speech carries the reading and the marks
 * on the page follow it.
 */

const fixture = (f: string): Afd => parseAfd(readFileSync(`tests/fixtures/afd/${f}`, "utf8"))!;
const OUN = fixture("oun-20261127T1737.txt");
const BOU = fixture("bou-20261127T2055.txt");

const grid = (office: string) => ({ office, gridX: 1, gridY: 1, forecastZone: "", county: "", fireWeatherZone: "" });
const HOME: Place = {
  id: "home", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 },
  isHome: true, timeZone: "America/Chicago", nwsGrid: grid("OUN")
} as Place;
const NORMAN: Place = { ...HOME, id: "norman", name: "Norman", isHome: false } as Place;
const DENVER: Place = {
  id: "denver", name: "Denver", state: "CO", coord: { lat: 39.74, lon: -104.99 },
  timeZone: "America/Denver", nwsGrid: grid("BOU")
} as Place;

// Two hours after Norman's 11:37 AM CST issue.
const TWO_HOURS_ON = new Date("2026-11-27T19:37:00Z");

function reader(opts: { places?: Place[]; first?: boolean; now?: Date; latest?: (office: string) => Promise<Afd | null>; onIntroduced?: () => void } = {}) {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const byOffice: Record<string, Afd> = { OUN, BOU };
  const asked: string[] = [];
  const afds = {
    latest: opts.latest ?? (async (o: string) => { asked.push(o); return byOffice[o] ?? null; })
  };
  const weather = { ensureGrid: async (p: Place) => p };
  const m = mount(
    <ReaderView places={opts.places ?? [HOME]} weather={weather} afds={afds} announcer={announcer}
      first={opts.first ?? true} onIntroduced={opts.onIntroduced} now={() => opts.now ?? TWO_HOURS_ON} active />
  );
  return { m, said, asked };
}

function key(k: string): void {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
}
const last = (said: string[]) => said[said.length - 1];
const marked = () => [...document.querySelectorAll('[data-focused="true"]')];

test("the wait for the discussion is said, so the key doesn't seem lost", async () => {
  const { m, said } = reader();
  try {
    assert.deepEqual(said, ["Loading the forecast discussion."], "at once, before the office is known");
    await settle();
    assert.match(last(said), /^Forecast discussion from Norman OK/);
    key("PageDown");
    assert.equal(last(said), "Your places share one forecast office.");
  } finally {
    m.unmount();
  }
});

test("the full introduction is reported once said, so a later entry knows it can be short", async () => {
  let introduced = 0;
  const { m } = reader({ onIntroduced: () => { introduced++; } });
  try {
    await settle();
    assert.equal(introduced, 1);
    key("PageDown");
    await settle();
    assert.equal(introduced, 1);
  } finally {
    m.unmount();
  }
  let failed = 0;
  const { m: m2 } = reader({ onIntroduced: () => { failed++; }, latest: async () => { throw new Error("offline"); } });
  try {
    await settle();
    assert.equal(failed, 0, "not heard, so the next entry says it in full");
  } finally {
    m2.unmount();
  }
});

test("the first entry says what it is, how old, what changed, the keys and that warnings are the authority", async () => {
  const { m, said } = reader();
  try {
    await settle();
    assertFocused(document.querySelector(".ws-afd") as HTMLElement, "keys go to the reader");
    assert.equal(
      last(said),
      "Forecast discussion from Norman OK for Oklahoma City, OK. Issued 11:37 AM CST, 2 hours ago. " +
      "Updated: near term and short term. 7 sections. " +
      "Up and down arrows for sections, left and right for paragraphs, Enter reads a whole section. " +
      "T or Escape to return. This is the forecaster's reasoning; the warnings are the authority."
    );
    // The page reads as one in browse mode: a heading per section, the table a table.
    assert.equal(document.querySelector("h3")!.textContent, "Area Forecast Discussion, Norman OK");
    assert.equal(document.querySelectorAll("h4").length, 7);
    const table = document.querySelector("table")!;
    assert.match(table.querySelector("caption")!.textContent!, /^Preliminary point temperatures/);
    assert.equal(table.querySelectorAll("tbody tr").length, 6);
    assert.equal(table.querySelector("tbody td")!.textContent, "Low 39°, 0%");
    assert.match(document.querySelector(".ws-afd-text")!.textContent!, /the warnings are the authority/, "visible, too");
    assert.doesNotMatch(document.querySelector(".ws-afd-text")!.textContent!, /&&|\$\$|Issued at 11/);
  } finally {
    m.unmount();
  }
});

test("later entries are short", async () => {
  const { m, said } = reader({ first: false });
  try {
    await settle();
    assert.equal(last(said), "Forecast discussion, Norman OK for Oklahoma City, OK, 2 hours old. Updated: near term and short term. 7 sections.");
  } finally {
    m.unmount();
  }
});

test("Up and Down walk sections, saying what changed and what's carried over; ends are said", async () => {
  const { m, said } = reader();
  try {
    await settle();
    key("ArrowDown");
    assert.equal(last(said), "Updated. Near term, Today and tonight. 2 paragraphs.");
    assert.equal(marked()[0]?.tagName, "H4");
    key("ArrowDown");
    key("ArrowDown");
    assert.equal(last(said), "Long term, Monday through Thursday. Written 2:05 AM CST, carried over from an earlier issue. 1 paragraph.");
    key("Home");
    assert.equal(last(said), "Key messages. 2 parts.");
    key("ArrowUp");
    assert.equal(last(said), "First section. Key messages. 2 parts.", "clamped, and said, or it sounds like a dropped key");
    key("End");
    assert.equal(last(said), "Watches, warnings and advisories. 3 paragraphs.");
    key("ArrowDown");
    assert.match(last(said), /^Last section\. Watches/);
  } finally {
    m.unmount();
  }
});

test("Left and Right walk the paragraphs; past the last it points on, before the first it's the heading", async () => {
  const { m, said } = reader();
  try {
    await settle();
    key("ArrowDown");
    const units = sectionUnits(OUN.sections[1]);
    key("ArrowRight");
    assert.equal(last(said), units[0]);
    assert.equal(marked()[0]?.tagName, "P");
    assert.equal(marked()[0]?.textContent, units[0]);
    key("ArrowRight");
    assert.equal(last(said), units[1]);
    key("ArrowRight");
    assert.equal(last(said), "End of near term. Down arrow for short term.");
    key("ArrowLeft");
    key("ArrowLeft");
    assert.equal(last(said), "Updated. Near term, Today and tonight.");
    assert.equal(marked()[0]?.tagName, "H4");
    key("End");
    key("ArrowRight");
    key("ArrowRight");
    key("ArrowRight");
    key("ArrowRight");
    assert.equal(last(said), "End of watches, warnings and advisories. That's the last section.");
  } finally {
    m.unmount();
  }
});

test("a point-table row is read as a sentence, and marked as a row", async () => {
  const { m, said } = reader();
  try {
    await settle();
    for (let i = 0; i < 5; i++) key("ArrowDown");
    key("ArrowRight");
    assert.equal(last(said), "Oklahoma City OK: low 39, high 62, low 40, high 52. Chance of precipitation 0, 0, 0 and 0 percent.");
    assert.equal(marked()[0]?.tagName, "TR");
  } finally {
    m.unmount();
  }
});

test("Enter reads the whole section, heading first", async () => {
  const { m, said } = reader();
  try {
    await settle();
    key("ArrowDown");
    key("Enter");
    assert.equal(last(said), ["Updated. Near term, Today and tonight.", ...sectionUnits(OUN.sections[1])].join(" "));
  } finally {
    m.unmount();
  }
});

test("Page Down and ] go to the next office, home's first; each office once however many places share it", async () => {
  const { m, said, asked } = reader({ places: [DENVER, NORMAN, HOME], first: false });
  try {
    await settle();
    assert.deepEqual(asked, ["OUN"], "home's office first");
    assert.match(last(said), /^Forecast discussion, Norman OK for Oklahoma City, OK and Norman, OK, /);
    key("PageDown");
    await settle();
    assert.deepEqual(asked, ["OUN", "BOU"]);
    assert.match(last(said), /^Forecast discussion, Denver\/Boulder CO for Denver, CO, /);
    assert.equal(document.querySelector("h3")!.textContent, "Area Forecast Discussion, Denver/Boulder CO");
    key("]");
    assert.equal(last(said), "BOU office, 2 of 2.");
    key("[");
    await settle();
    assert.match(last(said), /Norman OK/);
  } finally {
    m.unmount();
  }
});

test("with one office, Page Down says so", async () => {
  const { m, said } = reader({ places: [HOME, NORMAN] });
  try {
    await settle();
    key("PageDown");
    assert.equal(last(said), "Your places share one forecast office.");
  } finally {
    m.unmount();
  }
});

test("past twelve hours old, the age leads, and shows", async () => {
  const { m, said } = reader({ first: false, now: new Date("2026-11-28T07:37:00Z") });
  try {
    await settle();
    assert.match(last(said), /^This discussion is 14 hours old\. Forecast discussion, /);
    assert.equal(last(said).match(/14 hours/g)!.length, 1, "said once, not again after the office");
    assert.equal(document.querySelector(".ws-afd-stale")!.textContent!, "This discussion is 14 hours old. Issued 11:37 AM CST.", "the age once");
  } finally {
    m.unmount();
  }
});

test("with focus on the table, Left and Right scroll it, and Up and Down still read", async () => {
  const { m, said } = reader();
  try {
    await settle();
    const wrap = document.querySelector(".ws-afd-table-wrap") as HTMLElement;
    act(() => { wrap.focus(); });
    said.length = 0;
    const right = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    act(() => { wrap.dispatchEvent(right); });
    assert.equal(right.defaultPrevented, false, "left to the browser, which scrolls");
    assert.deepEqual(said, []);
    key("ArrowDown");
    assert.match(last(said), /^Updated\. Near term/, "the reading place doesn't follow focus onto the table");
    assertFocused(document.querySelector('[role="group"]')!, "Down leaves the table, so Right steps paragraphs again");
  } finally {
    m.unmount();
  }
});

test("each section is a heading, not a landmark of its own", async () => {
  const { m } = reader();
  try {
    await settle();
    assert.equal(document.querySelectorAll(".ws-afd section, .ws-afd [role=region]").length, 0);
  } finally {
    m.unmount();
  }
});

test("a failed fetch says why and Enter tries again", async () => {
  let fail = true;
  const { m, said } = reader({ latest: async () => { if (fail) throw new Error("offline"); return OUN; } });
  try {
    await settle();
    assert.equal(last(said), "Couldn't load the forecast discussion from the OUN office. Enter to try again.");
    assert.match(document.querySelector(".ws-afd")!.textContent!, /Press Enter to try again/);
    fail = false;
    key("Enter");
    assert.equal(last(said), "Loading the forecast discussion from the OUN office.");
    await settle();
    assert.match(last(said), /^Forecast discussion from Norman OK/);
  } finally {
    m.unmount();
  }
});

test("officesFor fills in an office that isn't saved yet, and skips a place with none", async () => {
  const bare = { ...DENVER, id: "bare", nwsGrid: undefined } as Place;
  const nowhere = { ...DENVER, id: "sea", nwsGrid: undefined } as Place;
  const weather = {
    ensureGrid: async (p: Place) => {
      if (p.id === "sea") throw new Error("no grid");
      return { ...p, nwsGrid: grid("BOU") } as Place;
    }
  };
  const os = await officesFor([bare, nowhere, HOME], weather);
  assert.deepEqual(os.map((o) => [o.id, o.places.map((p) => p.id)]), [["OUN", ["home"]], ["BOU", ["bare"]]]);
});

test("the store asks the list again after five minutes, and the text only when it's a new one", async () => {
  let t = 0;
  const calls: string[] = [];
  let newest = "a";
  const store = new AfdStore({
    listProducts: async (type, office) => { calls.push(`list ${type} ${office}`); return [{ id: newest, issued: null }]; },
    getProductText: async (id) => { calls.push(`text ${id}`); return readFileSync("tests/fixtures/afd/oun-20261127T1737.txt", "utf8"); }
  }, () => t);
  assert.equal((await store.latest("OUN"))?.office, "OUN");
  await store.latest("OUN");
  assert.deepEqual(calls, ["list AFD OUN", "text a"], "fresh: neither asked again");
  t += AFD_FRESH_MS;
  await store.latest("OUN");
  assert.deepEqual(calls.slice(2), ["list AFD OUN"], "the same one: the text isn't fetched again");
  t += AFD_FRESH_MS;
  newest = "b";
  await store.latest("OUN");
  assert.deepEqual(calls.slice(3), ["list AFD OUN", "text b"]);
  const empty = new AfdStore({ listProducts: async () => [], getProductText: async () => "" });
  assert.equal(await empty.latest("XXX"), null);
});

test("four minutes on, the store doesn't ask; text that doesn't parse isn't kept, so the next look tries again", async () => {
  let t = 0;
  let lists = 0;
  let good = false;
  const store = new AfdStore({
    listProducts: async () => { lists++; return [{ id: "a", issued: null }]; },
    getProductText: async () => (good ? readFileSync("tests/fixtures/afd/oun-20261127T1737.txt", "utf8") : "")
  }, () => t);
  assert.equal(await store.latest("OUN"), null);
  good = true;
  t = 4 * 60_000;
  assert.equal((await store.latest("OUN"))?.office, "OUN", "the failure wasn't cached");
  t = 8 * 60_000;
  await store.latest("OUN");
  assert.equal(lists, 2, "the second answer was fresh four minutes later");
});

test("speech: what changed as a list, the default age, places and section counts, parts when not all paragraphs", () => {
  const tz = "America/Chicago";
  const only = (names: string[]): Afd => ({ ...OUN, sections: OUN.sections.map((s) => ({ ...s, updated: names.includes(s.name) })) });
  assert.equal(updatedText(only([])), null);
  assert.equal(updatedText(only(["AVIATION"])), "Aviation");
  assert.equal(updatedText(only(["NEAR TERM", "SHORT TERM", "AVIATION"])), "Near term, short term and aviation");
  assert.equal(issuedText(OUN, tz, TWO_HOURS_ON), "Issued 11:37 AM CST, 2 hours ago.");
  const one: Afd = { ...OUN, sections: OUN.sections.slice(0, 1) };
  assert.equal(afdIntro(one, { timeZone: tz, now: TWO_HOURS_ON, first: false, places: [] }), "Forecast discussion, Norman OK, 2 hours old. 1 section.");
  const marine = parseAfd(readFileSync("tests/fixtures/afd/box-20261127T1131.txt", "utf8"))!;
  const m = marine.sections.find((s) => s.name === "MARINE")!;
  assert.match(sectionArrival(m, marine, "America/New_York"), / \d+ parts\.$/, "subheadings among paragraphs");
});

test("twelve hours to the minute isn't stale yet; thirty minutes before the issue isn't carried over yet", () => {
  assert.equal(isStale(OUN, new Date(OUN.issued.getTime() + STALE_MS)), false);
  assert.equal(isStale(OUN, new Date(OUN.issued.getTime() + STALE_MS + 60_000)), true);
  const s = { ...OUN.sections[0], written: new Date(OUN.issued.getTime() - 30 * 60_000) };
  assert.equal(carriedOver(s, OUN), false);
  assert.equal(carriedOver({ ...s, written: new Date(OUN.issued.getTime() - 31 * 60_000) }, OUN), true);
});

test("ages read as said aloud: under a minute, minutes, hours, then days", () => {
  const at = (min: number) => ageText(new Date(0), new Date(min * 60_000));
  assert.equal(at(0), "less than a minute");
  assert.equal(at(1), "1 minute");
  assert.equal(at(59), "59 minutes");
  assert.equal(at(60), "1 hour");
  assert.equal(at(47 * 60 + 59), "47 hours");
  assert.equal(at(48 * 60), "2 days");
});
