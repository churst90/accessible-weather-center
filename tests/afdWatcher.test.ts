/**
 * New forecast discussions at the offices of places switched on for them,
 * run on each office's real consecutive issues in tests/fixtures/afd.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAfd, type Afd } from "../src/core/afd/afd";
import { AfdWatcher, afdAnnouncement, afdToast, changedSections, changedText, type AfdNotice } from "../src/core/afd/AfdWatcher";
import type { NwsGridpoint, Place } from "../src/core/types";

const DIR = "tests/fixtures/afd/";
const afd = (f: string): Afd => parseAfd(readFileSync(DIR + f, "utf8"))!;
const grid = (office: string) => ({ office, gridX: 1, gridY: 1, timeZone: null }) as unknown as NwsGridpoint;
const place = (id: string, name: string, state: string, office: string | null, extra: Partial<Place> = {}): Place => ({
  id, name, state, coord: { lat: 0, lon: 0 }, ...(office ? { nwsGrid: grid(office) } : {}), watchAfd: true, ...extra
});

const NORMAN = place("norman", "Norman", "OK", "OUN", { isHome: true });
const MOORE = place("moore", "Moore", "OK", "OUN");
const DENVER = place("denver", "Denver", "CO", "BOU");

/** A store whose discussion at each office is whatever `at` says now. */
function fixture(at: Record<string, Afd | null | Error>) {
  const asked: string[] = [];
  const store = {
    latest: async (office: string) => {
      asked.push(office);
      const v = at[office];
      if (v instanceof Error) throw v;
      return v ?? null;
    }
  };
  const grids = { ensureGrid: async (p: Place) => p };
  return { w: new AfdWatcher(store, grids), asked, grids };
}

/** The notice for `b` after `a`, from the watcher itself. */
async function after(a: string, b: string, places: Place[] = [NORMAN]): Promise<AfdNotice[]> {
  const office = places[0].nwsGrid!.office;
  const at: Record<string, Afd> = { [office]: afd(a) };
  const { w } = fixture(at);
  assert.deepEqual(await w.poll(places), [], "the first one seen is where it starts");
  at[office] = afd(b);
  return w.poll(places);
}

test("each office's real reissues name what changed", async () => {
  const said = async (a: string, b: string, office: string) =>
    (await after(a, b, [place("p", "Here", "", office)])).map(afdAnnouncement);
  assert.deepEqual(await said("oun-20261127T1737.txt", "oun-20261127T2300.txt", "OUN"),
    ["New forecast discussion from Norman OK, for Here. Changed: aviation."]);
  assert.deepEqual(await said("bou-20261127T1814.txt", "bou-20261127T2055.txt", "BOU"),
    ["New forecast discussion from Denver/Boulder CO, for Here. 2 sections changed: key messages; discussion."]);
  assert.deepEqual(await said("bou-20261127T2055.txt", "bou-20261128T0048.txt", "BOU"),
    ["New forecast discussion from Denver/Boulder CO, for Here. 2 sections changed: aviation; watches, warnings and advisories."]);
  assert.deepEqual(await said("box-20261127T1131.txt", "box-20261127T1836.txt", "BOX"),
    ["New forecast discussion from Boston/Norton MA, for Here. Every section changed."]);
  assert.deepEqual(await said("mfl-20261127T1119.txt", "mfl-20261127T1746.txt", "MFL"),
    ["New forecast discussion from Miami FL, for Here. 3 sections changed: aviation; " +
      "preliminary point temperatures and chances of precipitation; watches, warnings and advisories."],
    "the point table and headlines changed too, though the note says only aviation");
  assert.deepEqual(await said("afc-20261127T0132.txt", "afc-20261127T1348.txt", "AFC"),
    ["New forecast discussion from Anchorage AK, for Here. 3 sections changed: " +
      "Short Term Forecast Southcentral Alaska; Short Term Forecast Southwest Alaska, The Bering Sea/Aleutians; aviation."],
    "places keep their capitals");
  assert.deepEqual(await said("afc-20261127T1348.txt", "afc-20261128T0319.txt", "AFC"),
    ["New forecast discussion from Anchorage AK, for Here. Every section changed."]);
  assert.deepEqual(await said("hfo-20261127T1350.txt", "hfo-20261127T1924.txt", "HFO"),
    ["New forecast discussion from Honolulu HI, for Here. 5 of 7 sections changed: synopsis; short term update; " +
      "aviation; and 2 more."],
    "a section the earlier issue didn't have is a change, but not the old discussion moved under Prev Discussion; " +
    "past three, the first three and the count");
  const [hfo] = await after("hfo-20261127T1350.txt", "hfo-20261127T1924.txt", [place("p", "Here", "", "HFO")]);
  assert.equal(afdToast(hfo).body, "5 sections changed: synopsis; short term update; aviation; " +
    "fire weather; watches, warnings and advisories.\nFor Here.", "the notification, read by eye, lists them all");
});

test("one notice per office, with every place switched on there, home first", async () => {
  const [n] = await after("oun-20261127T1737.txt", "oun-20261127T2300.txt", [NORMAN, MOORE]);
  assert.deepEqual(n.places.map((p) => p.id), ["norman", "moore"]);
  assert.equal(afdAnnouncement(n), "New forecast discussion from Norman OK, for Norman, OK and Moore, OK. Changed: aviation.");
  assert.deepEqual(afdToast(n), {
    title: "Forecast discussion: Norman OK",
    body: "Changed: aviation.\nFor Norman, OK and Moore, OK.",
    urgency: "normal"
  });
});

test("the same issue again, an older one, or one that changes nothing, is not news", async () => {
  const at: Record<string, Afd> = { OUN: afd("oun-20261127T2300.txt") };
  const { w } = fixture(at);
  await w.poll([NORMAN]);
  assert.deepEqual(await w.poll([NORMAN]), [], "the same one");
  at.OUN = afd("oun-20261127T1737.txt");
  assert.deepEqual(await w.poll([NORMAN]), [], "an older one");
  const resent = { ...afd("oun-20261127T2300.txt"), issued: new Date("2026-11-27T23:30:00Z") };
  at.OUN = resent;
  assert.deepEqual(await w.poll([NORMAN]), [], "sent again later, word for word");
  const corrected = afd("oun-20261128T0333.txt");
  at.OUN = { ...corrected, issued: resent.issued };
  assert.deepEqual(await w.poll([NORMAN]), [], "a correction under the same time: changed text, but not a new issue");
  at.OUN = corrected;
  const [n] = await w.poll([NORMAN]);
  assert.equal(n.afd, at.OUN, "and the next real one is told");
  assert.deepEqual(n.changed, ["Aviation"]);
  assert.equal(n.all, false);
});

test("only places switched on are watched, home included, and none means no fetch", async () => {
  const at: Record<string, Afd> = { OUN: afd("oun-20261127T1737.txt"), BOU: afd("bou-20261127T1814.txt") };
  const { w, asked } = fixture(at);
  assert.deepEqual(await w.poll([{ ...NORMAN, watchAfd: false }, { ...DENVER, watchAfd: undefined }]), []);
  assert.deepEqual(asked, [], "nothing switched on, nothing fetched");
  await w.poll([{ ...NORMAN, watchAfd: false }, DENVER]);
  assert.deepEqual(asked, ["BOU"]);
});

test("an office left with nothing switched on starts afresh", async () => {
  const at: Record<string, Afd> = { OUN: afd("oun-20261127T1737.txt") };
  const { w } = fixture(at);
  await w.poll([NORMAN]);
  await w.poll([{ ...NORMAN, watchAfd: false }]);
  at.OUN = afd("oun-20261127T2300.txt");
  assert.deepEqual(await w.poll([NORMAN]), [], "switched on again: where it starts");
  at.OUN = afd("oun-20261128T0333.txt");
  assert.equal((await w.poll([NORMAN])).length, 1);
});

test("a place added at an office already watched joins its next notice", async () => {
  const at: Record<string, Afd> = { OUN: afd("oun-20261127T1737.txt") };
  const { w } = fixture(at);
  await w.poll([NORMAN]);
  at.OUN = afd("oun-20261127T2300.txt");
  const [n] = await w.poll([NORMAN, MOORE]);
  assert.deepEqual(n.places.map((p) => p.id), ["norman", "moore"], "no fresh start for the office");
});

test("an office that fails is tried again, and doesn't hold up the others", async () => {
  const at: Record<string, Afd | Error | null> = { OUN: afd("oun-20261127T1737.txt"), BOU: new Error("503") };
  const { w } = fixture(at);
  await w.poll([NORMAN, DENVER]);
  at.OUN = afd("oun-20261127T2300.txt");
  at.BOU = afd("bou-20261127T1814.txt");
  const round = await w.poll([NORMAN, DENVER]);
  assert.deepEqual(round.map((n) => n.afd.office), ["OUN"], "Boulder's first one seen is where it starts");
  at.BOU = null;
  assert.deepEqual(await w.poll([NORMAN, DENVER]), [], "none listed: nothing");
  at.BOU = afd("bou-20261127T2055.txt");
  assert.deepEqual((await w.poll([NORMAN, DENVER])).map((n) => n.afd.office), ["BOU"], "kept through the empty answer");
});

test("a place whose office isn't saved yet is looked up; one that can't be is left out", async () => {
  const at: Record<string, Afd> = { BOU: afd("bou-20261127T1814.txt") };
  const asked: string[] = [];
  const store = { latest: async (o: string) => { asked.push(o); return at[o] ?? null; } };
  const grids = {
    ensureGrid: async (p: Place) => {
      if (p.id === "lost") throw new Error("no gridpoint");
      return { ...p, nwsGrid: grid("BOU") };
    }
  };
  const w = new AfdWatcher(store, grids);
  const fresh = place("fresh", "Golden", "CO", null);
  const lost = place("lost", "Nowhere", "", null);
  await w.poll([fresh, lost]);
  assert.deepEqual(asked, ["BOU"]);
  at.BOU = afd("bou-20261127T2055.txt");
  const [n] = await w.poll([fresh, lost]);
  assert.deepEqual(n.places.map((p) => p.id), ["fresh"]);
});

test("a round still running answers the next call with nothing", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let calls = 0;
  const store = { latest: async () => { calls++; await gate; return afd("oun-20261127T1737.txt"); } };
  const w = new AfdWatcher(store, { ensureGrid: async (p: Place) => p });
  const first = w.poll([NORMAN]);
  assert.deepEqual(await w.poll([NORMAN]), []);
  release();
  await first;
  assert.equal(calls, 1);
  await w.poll([NORMAN]);
  assert.equal(calls, 2, "free again once it's done");
});

test("changed sections are by text, and one new to the issue counts", () => {
  const a = afd("oun-20261127T1737.txt");
  assert.deepEqual(changedSections(a, a), []);
  const fewer = { ...a, sections: a.sections.slice(1) };
  assert.deepEqual(changedSections(a, fewer).map((s) => s.name), [a.sections[0].name]);
  assert.deepEqual(changedSections(fewer, a), [], "one dropped isn't a change to read");
});

test("the changed list: one, several, every", () => {
  const n = (changed: string[], all = false) => ({ afd: afd("oun-20261127T1737.txt"), places: [NORMAN], changed, all });
  assert.equal(changedText(n(["Aviation"])), "Changed: aviation.");
  assert.equal(changedText(n(["Aviation", "Watches, warnings and advisories"])), "2 sections changed: aviation; watches, warnings and advisories.");
  assert.equal(changedText(n(["Short Term Forecast Southcentral Alaska"])), "Changed: Short Term Forecast Southcentral Alaska.");
  assert.equal(changedText(n(["A", "B"], true)), "Every section changed.");
  const four = n(["Synopsis", "Aviation", "Marine", "Fire weather"]);
  assert.equal(changedText(four), "4 sections changed: synopsis; aviation; marine; fire weather.");
  assert.equal(changedText(four, true), `4 of ${four.afd.sections.length} sections changed: synopsis; aviation; marine; and 1 more.`);
  const three = n(["Synopsis", "Aviation", "Marine"]);
  assert.equal(changedText(three, true), "3 sections changed: synopsis; aviation; marine.", "three are all said");
});
