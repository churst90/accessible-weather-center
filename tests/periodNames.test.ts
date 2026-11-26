import { test } from "node:test";
import assert from "node:assert/strict";
import { composeLocalForecast, composeExtendedForecast } from "../src/audio/PhraseComposer";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import type { ForecastPeriod } from "../src/core/types";
import type { NarratorId } from "../src/audio/manifests/narratorSchema";

setClipReferenceTable(fullTable as never);

function period(name: string, day = 1): ForecastPeriod {
  // Distinct dates with different skies keep Jackson off his span prose,
  // which names runs of days rather than each period.
  return {
    startTime: new Date(2026, 10, day, 12), endTime: new Date(2026, 10, day, 18), name,
    isDaytime: !/night|overnight/i.test(name), temperatureF: 50, windDirText: "", windSpeedText: "",
    precipProbabilityPct: null, shortForecast: day % 2 ? "Partly Sunny" : "Rain", detailedForecast: null,
  } as unknown as ForecastPeriod;
}

/** The segment naming the period: the one right after the scene intro. */
const named = (s: ReturnType<typeof composeLocalForecast>, i = 1) =>
  ({ file: s[i].clip?.src.split("/").pop() ?? null, text: s[i].fallbackText });

test("each period name has its own clip, mid-forecast", () => {
  const cases: Array<[string, string, string]> = [
    ["Tonight", "TONIGHT1.mp3", "TONIGHT1.mp3"],
    ["Today", "TODAY1.mp3", "TODAY1.mp3"],
    ["This Afternoon", "AFTERNOON1.mp3", "AFTERNOON1.mp3"],
    ["Overnight", "OVERNIGHT.mp3", "OVERNIGHT1.mp3"],
    ["Monday", "MON.mp3", "MON.mp3"], ["Tuesday", "TUE.mp3", "TUE.mp3"], ["Wednesday", "WED.mp3", "WED.mp3"],
    ["Thursday", "THU.mp3", "THU.mp3"], ["Friday", "FRI.mp3", "FRI.mp3"], ["Saturday", "SAT.mp3", "SAT.mp3"],
    ["Sunday", "SUN.mp3", "SUN.mp3"],
    ["Monday Night", "MON7.mp3", "Monday_Night.mp3"], ["Saturday Night", "SAT7.mp3", "Saturday_Night.mp3"],
  ];
  for (const [name, aj, jc] of cases) {
    for (const [n, file] of [["allan-jackson", aj], ["jim-cantore", jc]] as Array<[NarratorId, string]>) {
      assert.deepEqual(named(composeLocalForecast([period(name)], "X", n)), { file, text: `${name},` }, `${n} ${name}`);
    }
  }
});

test("the last period of a list closes with 'and', in the clip and the text alike", () => {
  for (const n of ["allan-jackson", "jim-cantore"] as NarratorId[]) {
    const last = (name: string) => {
      // Blowing dust has no span recording, so Jackson reads period by period.
      const ps = [period("Friday", 1), period(name, 2)].map((p) => ({ ...p, shortForecast: "Blowing Dust" }));
      const s = composeExtendedForecast(ps, "X", n, "7-day");
      return s.filter((g) => g.fallbackText.endsWith(`${name},`)).map((g) => ({ file: g.clip?.src.split("/").pop(), text: g.fallbackText, said: g.clip?.text }));
    };
    assert.deepEqual(last("Sunday"), [{ file: "SUN4.mp3", text: "and Sunday,", said: "and on Sunday." }], n);
    assert.deepEqual(last("Sunday Night"), [{ file: "SUN5.mp3", text: "and Sunday Night,", said: "and Sunday night." }], n);
    // No "and tonight" recording: the clip says "tonight", so the text does too.
    const t = last("Tonight");
    assert.equal(t.length, 1, n);
    assert.equal(t[0].text, "Tonight,", n);
    assert.doesNotMatch(t[0].said ?? "", /^and/i, n);
  }
});

test("a forecast of one period is not closed with 'and'", () => {
  for (const n of ["allan-jackson", "jim-cantore"] as NarratorId[]) {
    const s = composeExtendedForecast([period("Monday")], "X", n, "7-day");
    assert.deepEqual(named(s), { file: "MON.mp3", text: "Monday," }, n);
  }
});

test("every period is named, with or without a recording of its name", () => {
  // NWS names holidays instead of weekdays, and three narrator settings have
  // no period clips at all. The name was dropped with the missing clip.
  for (const n of ["allan-jackson", "jim-cantore", "amy-bargeron", "chandler", "silent"] as NarratorId[]) {
    const s = composeLocalForecast([period("Thanksgiving Day", 1), period("Friday", 2)], "X", n);
    const texts = s.map((g) => g.fallbackText);
    assert.ok(texts.includes("Thanksgiving Day,"), `${n}: ${texts.join(" | ")}`);
    assert.ok(texts.includes("Friday,"), n);
    assert.ok(texts.indexOf("Thanksgiving Day,") < texts.indexOf("Friday,"), n);
    const holiday = s.find((g) => g.fallbackText === "Thanksgiving Day,")!;
    assert.equal(holiday.clip, null, `${n}: no clip claims to say a holiday`);
  }
});

test("period names are read whatever NWS's capitalisation", () => {
  assert.equal(named(composeLocalForecast([period("MONDAY NIGHT")], "X", "jim-cantore")).file, "Monday_Night.mp3");
  assert.equal(named(composeLocalForecast([period("tonight")], "X", "jim-cantore")).file, "TONIGHT1.mp3");
  // Only the day at the start counts: "Night" alone, or a day mid-name, is no clip.
  assert.equal(named(composeLocalForecast([period("Night")], "X", "jim-cantore")).file, null);
  assert.equal(named(composeLocalForecast([period("Day After Monday")], "X", "jim-cantore")).file, null);
});
