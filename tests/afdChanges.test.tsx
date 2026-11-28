// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAfd, type Afd } from "../src/core/afd/afd";
import { afdChanges, type SectionChange } from "../src/core/afd/afdChanges";
import { AfdStore } from "../src/core/afd/AfdStore";
import { ReaderView } from "../src/ui/reader/ReaderView";
import { changesText, sectionHeading } from "../src/core/afd/afdSpeech";
import { PREVIOUS_WAIT_MS } from "../src/ui/reader/ReaderView";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { Place } from "../src/core/types";

/**
 * "What changed" in the forecast-discussion reader: each issue against the
 * one before, on consecutive real issues from seven offices.
 */

const text = (f: string) => readFileSync(`tests/fixtures/afd/${f}`, "utf8");
const fixture = (f: string): Afd => parseAfd(text(f))!;

/** Section name to its change, for reading a result at a glance. */
function byName(afd: Afd, prev: Afd): Record<string, SectionChange> {
  const ch = afdChanges(afd, prev);
  return Object.fromEntries(afd.sections.map((s, i) => [s.name, ch.sections[i]]));
}

test("an aviation update: only aviation changed, whatever the office", () => {
  const ch = byName(fixture("oun-20261127T2300.txt"), fixture("oun-20261127T1737.txt"));
  assert.deepEqual(Object.entries(ch).filter(([, c]) => c !== "same").map(([n]) => n), ["AVIATION"]);
});

test("an update that also moves an advisory changes the watches section too, though the note names only aviation", () => {
  const afd = fixture("mfl-20261127T1746.txt");
  assert.equal(afd.note, "New AVIATION");
  const ch = byName(afd, fixture("mfl-20261127T1119.txt"));
  assert.equal(ch["AVIATION"], "changed");
  assert.equal(ch["WATCHES/WARNINGS/ADVISORIES"], "changed", "the rip current risk now runs until 7 PM");
  assert.equal(ch["SHORT TERM"], "same");
});

test("a section reworded in its name is the same section", () => {
  const ch = afdChanges(fixture("afc-20261127T1348.txt"), fixture("afc-20261127T0132.txt"));
  assert.ok(!ch.sections.includes("new"), "Southwest Alaska, the Bering Sea and Aleutians was there before");
  assert.deepEqual(ch.dropped, []);
});

test("Honolulu's update moves its discussion to Prev Discussion: carried, not new; the update is new", () => {
  const ch = byName(fixture("hfo-20261127T1924.txt"), fixture("hfo-20261127T1350.txt"));
  assert.equal(ch["PREV DISCUSSION"], "same");
  assert.equal(ch["SHORT TERM UPDATE"], "new");
  assert.deepEqual(afdChanges(fixture("hfo-20261127T1924.txt"), fixture("hfo-20261127T1350.txt")).dropped, []);
  // The next full issue: a fresh discussion, and the update and the old one gone.
  const next = afdChanges(fixture("hfo-20261128T0147.txt"), fixture("hfo-20261127T1924.txt"));
  assert.deepEqual(next.dropped, ["Short term update", "Previous discussion"]);
});

test("speech: what changed, what's new, what's gone, nothing, everything", () => {
  const tz = "America/Chicago";
  const oun = fixture("oun-20261127T2300.txt");
  assert.equal(changesText(oun, afdChanges(oun, fixture("oun-20261127T1737.txt")), tz, oun.issued), "Changed since the 11:37 AM CST issue: aviation.");
  assert.equal(changesText(oun, afdChanges(oun, oun), tz, oun.issued), "Nothing has changed since the 5:00 PM CST issue.");
  const box = fixture("box-20261127T1836.txt");
  assert.equal(changesText(box, afdChanges(box, fixture("box-20261127T1131.txt")), "America/New_York", box.issued), "Every section has changed since the 6:31 AM EST issue.");
  const hfoUpdate = fixture("hfo-20261127T1924.txt");
  assert.equal(
    changesText(hfoUpdate, afdChanges(hfoUpdate, fixture("hfo-20261127T1350.txt")), "Pacific/Honolulu", hfoUpdate.issued),
    "4 sections changed since the 3:50 AM HST issue: synopsis; aviation; fire weather; watches, warnings and advisories. " +
      "New: short term update."
  );
  const hfo = fixture("hfo-20261128T0147.txt");
  assert.match(
    changesText(hfo, afdChanges(hfo, fixture("hfo-20261127T1924.txt")), "Pacific/Honolulu", hfo.issued),
    /^Every section has changed since the 9:24 AM HST issue\. 2 sections no longer included: short term update; previous discussion\.$/
  );
});

test("speech: the day when the previous issue wasn't today, and nothing rewritten but something new", () => {
  const tz = "America/Chicago";
  const oun = fixture("oun-20261127T2300.txt");
  const ch = afdChanges(oun, fixture("oun-20261127T1737.txt"));
  assert.match(changesText(oun, ch, tz, new Date("2026-11-28T14:00:00Z")), /^Changed since yesterday's 11:37 AM CST issue: aviation\.$/);
  assert.match(changesText(oun, ch, tz, new Date("2026-11-30T14:00:00Z")), /^Changed since Friday's 11:37 AM CST issue: aviation\.$/);
  const added = { ...ch, sections: ch.sections.map((c) => (c === "changed" ? "new" as const : "same" as const)) };
  assert.equal(changesText(oun, added, tz, oun.issued), "New since the 11:37 AM CST issue: aviation.");
  const gone = { ...ch, sections: ch.sections.map(() => "same" as const), dropped: ["Fire weather"] };
  assert.equal(changesText(oun, gone, tz, oun.issued), "No section has changed since the 11:37 AM CST issue. No longer included: fire weather.");
});

test("two sections of the same name pair in order, the first with the first", () => {
  const prev = fixture("oun-20261127T1737.txt");
  const s = prev.sections[0];
  const twice = (a: typeof s, b: typeof s): Afd => ({ ...prev, sections: [a, b] });
  const other = { ...prev.sections[1], name: s.name, title: s.title };
  const ch = afdChanges(twice(s, other), twice(s, other));
  assert.deepEqual(ch.sections, ["same", "same"]);
  assert.deepEqual(afdChanges(twice(s, { ...s, blocks: [{ kind: "paragraph", text: "Rewritten." }] }), twice(s, other)).sections, ["same", "changed"]);
});

test("a heading says Changed or New against the last issue, and nothing when it's the same", () => {
  const afd = fixture("oun-20261127T2300.txt");
  const aviation = afd.sections.find((s) => s.name === "AVIATION")!;
  const shortTerm = afd.sections.find((s) => s.name === "SHORT TERM")!;
  assert.match(sectionHeading(aviation, afd, "America/Chicago", "changed"), /^Changed\. Aviation/);
  assert.match(sectionHeading(aviation, afd, "America/Chicago", "new"), /^New\. Aviation/);
  assert.doesNotMatch(sectionHeading(shortTerm, afd, "America/Chicago", "same"), /Updated|Changed/);
  assert.match(sectionHeading(aviation, afd, "America/Chicago"), /^Updated\. Aviation/, "without the last issue, the office's note");
});

test("the store fetches the previous issue once, and a new issue's previous is the old newest, not fetched again", async () => {
  const calls: string[] = [];
  let t = 0;
  let list = [{ id: "b", issued: null }, { id: "a", issued: null }];
  const files: Record<string, string> = { a: "oun-20261127T1737.txt", b: "oun-20261127T2300.txt", c: "oun-20261128T0333.txt" };
  const store = new AfdStore({
    listProducts: async () => { calls.push("list"); return list; },
    getProductText: async (id) => { calls.push(id); return text(files[id]); }
  }, () => t);
  assert.equal((await store.previous("OUN"))?.issued.toISOString(), "2026-11-27T17:37:00.000Z");
  await store.previous("OUN");
  assert.deepEqual(calls, ["list", "b", "a"]);
  t += 10 * 60_000;
  list = [{ id: "c", issued: null }, { id: "b", issued: null }, { id: "a", issued: null }];
  assert.equal((await store.previous("OUN"))?.issued.toISOString(), "2026-11-27T23:00:00.000Z");
  assert.deepEqual(calls.slice(3), ["list", "c"], "b was the newest; it's the previous now");
  const one = new AfdStore({ listProducts: async () => [{ id: "a", issued: null }], getProductText: async () => text(files.a) });
  assert.equal(await one.previous("OUN"), null, "an office with one issue listed");
});

test("the reader opens with what changed and marks the changed section", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const home = {
    id: "home", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 }, isHome: true, timeZone: "America/Chicago",
    nwsGrid: { office: "OUN", gridX: 1, gridY: 1, forecastZone: "", county: "", fireWeatherZone: "" }
  } as Place;
  const afds = { latest: async () => fixture("oun-20261127T2300.txt"), previous: async () => fixture("oun-20261127T1737.txt") };
  const m = mount(
    <ReaderView places={[home]} weather={{ ensureGrid: async (p: Place) => p }} afds={afds} announcer={announcer}
      first={false} now={() => new Date("2026-11-27T23:40:00Z")} active />
  );
  try {
    await settle();
    assert.match(said[said.length - 1], /Changed since the 11:37 AM CST issue: aviation\./);
    assert.doesNotMatch(said[said.length - 1], /Updated:/, "said once, not as the office's note as well");
    const badges = [...m.container.querySelectorAll(".ws-afd-badge")].map((b) => b.textContent);
    assert.deepEqual(badges, ["Changed"]);
    assert.ok(m.container.textContent!.includes("Changed since the 11:37 AM CST issue: aviation."), "shown in the header too");
    // Down to aviation: it leads with Changed.
    const root = m.container.querySelector(".ws-afd") as HTMLElement;
    for (let n = 0; n < 4; n++) {
      act(() => { root.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })); });
    }
    assert.match(said[said.length - 1], /^Changed\. Aviation/);
  } finally {
    m.unmount();
  }
});

test("without a previous issue, or when it fails, the reader still opens, with the office's note", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const home = {
    id: "home", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 }, isHome: true, timeZone: "America/Chicago",
    nwsGrid: { office: "OUN", gridX: 1, gridY: 1, forecastZone: "", county: "", fireWeatherZone: "" }
  } as Place;
  const afds = { latest: async () => fixture("oun-20261127T2300.txt"), previous: async () => { throw new Error("offline"); } };
  const m = mount(
    <ReaderView places={[home]} weather={{ ensureGrid: async (p: Place) => p }} afds={afds} announcer={announcer}
      first={false} now={() => new Date("2026-11-27T23:40:00Z")} active />
  );
  try {
    await settle();
    assert.match(said[said.length - 1], /Updated: aviation\./);
  } finally {
    m.unmount();
  }
});

test("a previous issue slower than the wait, or no older than the one read, opens with the office's note", async () => {
  const home = {
    id: "home", name: "Oklahoma City", state: "OK", coord: { lat: 35.47, lon: -97.52 }, isHome: true, timeZone: "America/Chicago",
    nwsGrid: { office: "OUN", gridX: 1, gridY: 1, forecastZone: "", county: "", fireWeatherZone: "" }
  } as Place;
  for (const [why, previous] of [
    ["never answers", () => new Promise<Afd | null>(() => {})],
    ["is the same issue", async () => fixture("oun-20261127T2300.txt")]
  ] as const) {
    const said: string[] = [];
    const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
    const afds = { latest: async () => fixture("oun-20261127T2300.txt"), previous };
    const m = mount(
      <ReaderView places={[home]} weather={{ ensureGrid: async (p: Place) => p }} afds={afds} announcer={announcer}
        first={false} now={() => new Date("2026-11-27T23:40:00Z")} active />
    );
    try {
      await settle();
      if (why === "never answers") await new Promise((r) => setTimeout(r, PREVIOUS_WAIT_MS + 100));
      await settle();
      assert.match(said[said.length - 1] ?? "", /Updated: aviation\./, why);
      assert.doesNotMatch(said.join(" "), /Nothing has changed/, why);
    } finally {
      m.unmount();
    }
  }
});
