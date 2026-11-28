// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { nextMoonPhases } from "../src/core/weather/SunCalc";
import { upcomingPhases, type AlmanacData } from "../src/core/scenes/scenes/AlmanacScene";
import { AlmanacView } from "../src/ui/scenes/AlmanacView";
import { setMoonIcons } from "../src/ui/weatherscan/moonIcons";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { DEVICES } from "../src/devices";
import type { Place } from "../src/core/types";

/**
 * The Almanac's moon row: the next four primary phases, each with its date
 * in the place's zone and the unit's own picture, as the WS4000 drew them.
 */

const MIN = 60_000;

function near(actual: Date, expected: string, label: string) {
  const off = Math.abs(actual.getTime() - Date.parse(expected));
  assert.ok(off < 3 * MIN, `${label}: ${actual.toISOString()} is ${Math.round(off / 1000)} s from ${expected}`);
}

test("the phases are the true ones, to within minutes, not the mean ones", () => {
  // The WS4000 capture's Monday 17 November 2003, and two eclipses, whose
  // times are known to the minute.
  const [n, f, fu, l] = nextMoonPhases(new Date("2003-11-17T17:31:00Z"));
  assert.deepEqual([n, f, fu, l].map((p) => p.phase), ["new", "first", "full", "last"]);
  near(n.date, "2003-11-23T22:59:00Z", "new moon, 2003 solar eclipse");
  near(f.date, "2003-11-30T17:16:00Z", "first quarter");
  near(fu.date, "2003-12-08T20:37:00Z", "full moon");
  near(l.date, "2003-12-16T17:42:00Z", "last quarter");
  near(nextMoonPhases(new Date("2024-04-05T00:00:00Z"), 1)[0].date, "2024-04-08T18:21:00Z", "2024 solar eclipse");
  const full = nextMoonPhases(new Date("2025-03-10T00:00:00Z"), 1)[0];
  assert.equal(full.phase, "full");
  near(full.date, "2025-03-14T06:55:00Z", "2025 lunar eclipse");
});

test("they start after the moment asked about, in order, as many as asked for", () => {
  const from = new Date("2024-04-08T18:30:00Z"); // nine minutes after a new moon
  const ps = nextMoonPhases(from, 9);
  assert.equal(ps.length, 9);
  assert.equal(ps[0].phase, "first", "the new moon just gone is not 'next'");
  for (let i = 1; i < ps.length; i++) {
    assert.ok(ps[i].date > ps[i - 1].date);
    const gapDays = (ps[i].date.getTime() - ps[i - 1].date.getTime()) / 86_400_000;
    assert.ok(gapDays > 5.5 && gapDays < 9, `a quarter is about 7.4 days, not ${gapDays}`);
  }
  assert.ok(ps[0].date > from);
});

test("each phase is dated where the place is, not where the viewer is", () => {
  // The new moon of 9 December 2026 is at 00:52 UTC: still the 8th in New York.
  const at = new Date("2026-12-05T12:00:00Z");
  const ny = upcomingPhases(at, "America/New_York")[0];
  const utc = upcomingPhases(at, "UTC")[0];
  assert.equal(ny.phase, "new");
  assert.deepEqual([ny.date, ny.longDate, ny.weekday], ["Dec 8", "December 8", "Tuesday"]);
  assert.deepEqual([utc.date, utc.longDate, utc.weekday], ["Dec 9", "December 9", "Wednesday"]);
  assert.equal(ny.name, "New Moon");
});

const PLACE = { id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true, timeZone: "America/New_York" } as Place;
const DATA: AlmanacData = {
  place: PLACE, sunrise: "7:20 AM", sunset: "5:16 PM", dayLengthHrs: 9, dayLengthMin: 56,
  moonPhase: "Waning Gibbous", moonIllumination: 82.4,
  phases: upcomingPhases(new Date("2026-11-28T12:00:00Z"), "America/New_York"),
};

function render(said: string[]) {
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  return mount(
    <AnnouncerContext.Provider value={announcer}>
      <AlmanacView data={DATA} />
    </AnnouncerContext.Provider>
  );
}

function press(key: string) {
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key })); });
}

test("the moon row reads each phase with its day, and the arrows move between the rows", () => {
  setMoonIcons(null);
  const said: string[] = [];
  const m = render(said);
  try {
    const items = [...m.container.querySelectorAll('[role="listitem"]')];
    assert.equal(items.length, 8, "four across, two rows, no spacers to land on");
    const read = items.map((i) => i.querySelector(".sr-only")!.textContent);
    assert.deepEqual(read.slice(4), [
      "Last Quarter, Tuesday, December 1.",
      "New Moon, Tuesday, December 8.",
      "First Quarter, Thursday, December 17.",
      "Full Moon, Wednesday, December 23.",
    ]);
    assert.equal(read[3], "Moon now: Waning Gibbous, 82.4 percent illuminated.");
    assert.equal(m.container.querySelector("img"), null, "a unit with no moon art shows the names alone");
    press("ArrowRight");
    press("ArrowDown");
    assert.equal(said[said.length - 1], "Last Quarter, Tuesday, December 1. 5 of 8.");
    press("ArrowRight");
    press("ArrowUp");
    assert.equal(said[said.length - 1], "Sunset at 5:16 PM. 2 of 8.");
  } finally {
    m.unmount();
  }
});

test("with a unit's moon art, each phase gets its picture, hidden from screen readers", () => {
  const ws4000 = DEVICES.find((d) => d.id === "ws4000-v1")!.visuals.moonIcons!;
  setMoonIcons(ws4000);
  const m = render([]);
  try {
    const imgs = [...m.container.querySelectorAll("img")];
    assert.deepEqual(imgs.map((i) => i.getAttribute("src")), [ws4000.last, ws4000.new, ws4000.first, ws4000.full]);
    for (const img of imgs) {
      assert.equal(img.getAttribute("alt"), "", "the name beside it is the text");
      assert.ok(img.closest('[aria-hidden="true"]') || img.getAttribute("aria-hidden") === "true");
    }
  } finally {
    m.unmount();
    setMoonIcons(null);
  }
});

test("only the units with moon art name a set", () => {
  const withArt = DEVICES.filter((d) => d.visuals.moonIcons).map((d) => d.id).sort();
  assert.deepEqual(withArt, ["weatherscan-local", "weatherscan-v1", "weatherscan-v2", "ws4000-v1", "ws4000-v2"]);
});

// CI checks out the code without the media library.
const HAS_MEDIA = existsSync(join(process.cwd(), "assets/shared/icons/legacy/ws4000-moon"));

test("every moon picture a unit names is on disk", { skip: !HAS_MEDIA && "media library not present" }, () => {
  for (const d of DEVICES) {
    for (const src of Object.values(d.visuals.moonIcons ?? {})) {
      assert.ok(existsSync(join(process.cwd(), src)), `${d.id}: ${src}`);
    }
  }
});
