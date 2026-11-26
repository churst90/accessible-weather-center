import { test } from "node:test";
import assert from "node:assert/strict";
import { composeLocalForecast, composeCurrentConditions } from "../src/audio/PhraseComposer";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import type { ForecastPeriod, Observation } from "../src/core/types";
import type { NarratorId } from "../src/audio/manifests/narratorSchema";

setClipReferenceTable(fullTable as never);

const NARRATORS: NarratorId[] = ["allan-jackson", "jim-cantore"];

/**
 * "Partly sunny" has no longform clip, so these periods always take the path
 * that reads the wind. A longform clip would stand in for the wind entirely.
 */
function period(detail: string, windDirText = "W", windSpeedText = "5 to 10 mph"): ForecastPeriod {
  return {
    startTime: new Date(0), endTime: new Date(0), name: "Tuesday", isDaytime: true,
    temperatureF: 71, windDirText, windSpeedText, precipProbabilityPct: null,
    shortForecast: "Partly Sunny", detailedForecast: `Partly sunny, with a high near 71. ${detail}`
  };
}

/** The wind clips of a period, as "Folder/File" without the extension. */
function wind(p: ForecastPeriod, n: NarratorId) {
  return composeLocalForecast([p], "Testville", n)
    .filter((s) => s.clip && /\/Winds?_/.test(s.clip.src))
    .map((s) => ({ clip: s.clip!.src.split("/").slice(-2).join("/").replace(/\.mp3$/, ""), text: s.fallbackText }));
}

test("a wind that turns is named, whichever way NWS spells the direction", () => {
  // "becoming northwest" matched nothing: "north" was tried first and then
  // failed the word boundary, so the commonest change was never spoken.
  const cases: Array<[string, string]> = [
    ["northwest", "NW"], ["northeast", "NE"], ["southwest", "SW"], ["southeast", "SE"],
    ["north", "N"], ["south", "S"], ["east", "E"], ["west", "W"],
    ["nnw", "NNW"], ["wsw", "WSW"], ["se", "SE"], ["n", "N"],
  ];
  for (const n of NARRATORS) {
    for (const [word, code] of cases) {
      const clips = wind(period(`West wind 5 to 10 mph becoming ${word} in the afternoon.`), n);
      const bec = clips.filter((c) => /Wind_Becoming\//.test(c.clip));
      assert.deepEqual(bec.map((c) => c.clip), [`Wind_Becoming/Bec_${code}`], `${n} "${word}"`);
      assert.equal(bec[0].text, `becoming ${word}.`);
    }
  }
});

test("'becoming' that isn't a direction turns no wind", () => {
  for (const n of NARRATORS) {
    for (const d of ["West wind becoming light and variable.", "Becoming sunny.", "Becoming nearly calm."]) {
      assert.ok(!wind(period(d), n).some((c) => /Becoming|Shifting/.test(c.clip)), `${n}: ${d}`);
    }
  }
});

test("a wind that shifts is named, unless it was already said to become something", () => {
  for (const n of NARRATORS) {
    assert.deepEqual(
      wind(period("Wind shifting to southeast."), n).filter((c) => /Shifting/.test(c.clip)).map((c) => c.clip),
      ["Wind_Shifting/Shift_SE"], n
    );
    const both = wind(period("West wind becoming north, then shifting to east."), n);
    assert.ok(!both.some((c) => /Shifting/.test(c.clip)), `${n}: one change is enough`);
    assert.ok(both.some((c) => /Bec_N$/.test(c.clip)), n);
  }
});

test("a rising or falling wind is said with the numbers NWS gave", () => {
  // Every range was bucketed by its midpoint, so "25 to 35" said "20 to 30".
  const ranges: Array<[number, number, string]> = [
    [5, 10, "5_10"], [10, 15, "10_15"], [10, 20, "10_20"], [15, 25, "15_25"], [20, 30, "20_30"],
    [25, 35, "25_35"], [25, 40, "25_40"], [35, 50, "35_50"], [40, 60, "40_60"],
    // Not recorded as such: the midpoint picks the nearest bucket.
    [15, 20, "10_20"], [30, 40, "25_35"],
  ];
  for (const n of NARRATORS) {
    for (const [lo, hi, file] of ranges) {
      const up = wind(period(`Increasing to ${lo} to ${hi} mph in the afternoon.`), n);
      assert.ok(up.some((c) => c.clip === `Wind_Increasing/Inc_${file}`), `${n} up ${lo}-${hi}: ${up.map((c) => c.clip)}`);
      assert.ok(up.some((c) => c.text === `increasing to ${lo} to ${hi} miles per hour.`), `${n} up ${lo}-${hi} text`);
      for (const verb of ["diminishing", "decreasing"]) {
        const down = wind(period(`North wind 40 to 60 mph ${verb} to ${lo} to ${hi} mph.`, "N", "40 to 60 mph"), n);
        assert.ok(down.some((c) => c.clip === `Wind_Diminishing/Dim_${file}`), `${n} ${verb} ${lo}-${hi}: ${down.map((c) => c.clip)}`);
      }
    }
  }
});

test("the forecast wind is said at the speed NWS gave", () => {
  const cases: Array<[string, string, string]> = [
    ["5 to 10 mph", "AT_5_10", "at 5 to 10 miles per hour"],
    ["15 to 25 mph", "AT_15_25", "at 15 to 25 miles per hour"],
    ["20 to 30 mph", "AT_20_30", "at 20 to 30 miles per hour"],
    ["25 to 35 mph", "AT_25_35", "at 25 to 35 miles per hour"],
    ["15 to 20 mph", "AT_10_20", "at 15 to 20 miles per hour"],
    ["10 mph", "AT_5_10", "at 10 miles per hour"],
    ["3 mph", "AT_Below_5", "at 3 miles per hour"],
  ];
  for (const n of NARRATORS) {
    for (const [speed, file, text] of cases) {
      const clips = wind(period("", "NW", speed), n);
      assert.deepEqual(
        clips.map((c) => c.clip),
        ["Wind_Dir1/NW_W", `Wind_At_Speed/${file}`],
        `${n} ${speed}`
      );
      assert.equal(clips[1].text, text, `${n} ${speed}`);
      assert.equal(clips[0].text, "northwest winds");
    }
  }
});

test("a direction the clips can't say is spoken instead, and no wind says nothing", () => {
  for (const n of NARRATORS) {
    const s = composeLocalForecast([period("", "VRB", "5 mph")], "Testville", n);
    assert.ok(s.some((g) => !g.clip && g.fallbackText === "Winds VRB at 5 mph."), n);
    const calm = composeLocalForecast([period("", "N", "0 mph")], "Testville", n);
    assert.ok(!calm.some((g) => /wind/i.test(g.fallbackText)), `${n}: nothing about a 0 mph wind`);
    const none = composeLocalForecast([period("", "", "")], "Testville", n);
    assert.ok(!none.some((g) => /wind/i.test(g.fallbackText)), n);
  }
});

test("a turn and a change of speed read as one sentence where a clip allows", () => {
  for (const n of NARRATORS) {
    const clips = wind(period("West wind becoming northwest and increasing to 15 to 25 mph."), n);
    const i = clips.findIndex((c) => /Bec_NW/.test(c.clip));
    assert.ok(i >= 0, n);
    const next = clips[i + 1];
    assert.match(next.clip, /Inc_15_25$/, n);
    // "and increasing" when the narrator recorded it, plain "increasing" when not.
    const joined = /And/i.test(next.clip.split("/")[0]);
    assert.equal(next.text, `${joined ? "and " : ""}increasing to 15 to 25 miles per hour.`, n);

    const down = wind(period("West wind becoming northwest and diminishing to 5 to 10 mph."), n);
    const d = down[down.findIndex((c) => /Bec_NW/.test(c.clip)) + 1];
    assert.match(d.clip, /Dim_5_10$/, n);
    assert.equal(d.text, `${/And/i.test(d.clip.split("/")[0]) ? "and " : ""}diminishing to 5 to 10 miles per hour.`, n);

    // Rising then falling: the fall is its own sentence.
    const both = wind(period("Increasing to 15 to 25 mph, then diminishing to 5 to 10 mph."), n);
    assert.ok(both.some((c) => c.clip === "Wind_Diminishing/Dim_5_10"), `${n}: ${both.map((c) => c.clip)}`);
  }
});

test("observed wind: direction, speed bucket, and calm", () => {
  const obs = (windSpeedMph: number, windDirDeg: number | null): Observation => ({
    timestamp: new Date(0), stationId: "KTST", textDescription: "Clear", temperatureF: 60,
    dewpointF: 40, relativeHumidityPct: 50, windSpeedMph, windDirDeg, windGustMph: null,
    pressureInHg: 30, visibilityMiles: 10, heatIndexF: null, windChillF: null,
  } as unknown as Observation);
  for (const n of NARRATORS) {
    const at = (o: Observation) => composeCurrentConditions(o, "Testville", n)
      .filter((s) => s.clip && /\/Winds?_/.test(s.clip.src))
      .map((s) => `${s.clip!.src.split("/").pop()!.replace(".mp3", "")}|${s.fallbackText}`);
    assert.deepEqual(at(obs(12, 225)), ["SW_W|southwest winds", "AT_10_15|at 12 miles per hour"], n);
    // 350 rounds to north, not north-northwest's neighbour.
    assert.equal(at(obs(5, 350))[0].split("|")[0], "N_W", n);
    assert.equal(at(obs(5, 10))[0].split("|")[0], "N_W", n);
    assert.equal(at(obs(5, 12))[0].split("|")[0], "NNE_W", n);
    assert.deepEqual(at(obs(30, null)).map((x) => x.split("|")[0]), ["AT_20_30"], n);
    assert.deepEqual(at(obs(31, null)).map((x) => x.split("|")[0]), ["AT_25_35"], n);
    // NWS reports calm as 0 degrees at 0 mph. That is not a north wind.
    const calm = at(obs(0, 0));
    assert.equal(calm.length, 1, `${n}: ${calm}`);
    assert.match(calm[0], /\|Winds calm\.$/, n);
  }
});

test("a period read from a longform recording still says its wind", () => {
  // The longform clip covers the sky, never the wind, and the early return
  // after it dropped the wind entirely.
  for (const n of NARRATORS) {
    const p: ForecastPeriod = {
      startTime: new Date(0), endTime: new Date(0), name: "Tonight", isDaytime: false,
      temperatureF: 38, windDirText: "NW", windSpeedText: "5 to 10 mph", precipProbabilityPct: null,
      shortForecast: "Mostly Clear",
      detailedForecast: "Mostly clear, with a low around 38. Northwest wind 5 to 10 mph becoming southwest after midnight.",
    };
    const s = composeLocalForecast([p], "Testville", n);
    const lf = s.findIndex((g) => g.clip && /Longform/.test(g.clip.src));
    assert.ok(lf >= 0, `${n}: the longform path is what this tests`);
    const after = s.slice(lf).filter((g) => g.clip && /\/Winds?_/.test(g.clip.src)).map((g) => g.clip!.src.split("/").slice(-2).join("/").replace(/\.mp3$/, ""));
    assert.deepEqual(after, ["Wind_Dir1/NW_W", "Wind_At_Speed/AT_5_10", "Wind_Becoming/Bec_SW"], n);
  }
});
