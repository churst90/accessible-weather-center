import { test } from "node:test";
import assert from "node:assert/strict";
import { composeCurrentConditions } from "../src/audio/PhraseComposer";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import type { Observation } from "../src/core/types";
import type { NarratorId } from "../src/audio/manifests/narratorSchema";

setClipReferenceTable(fullTable as never);

const NARRATORS: NarratorId[] = ["allan-jackson", "jim-cantore"];

function obs(o: Partial<Observation> = {}): Observation {
  return {
    placeId: "p", observedAt: new Date(2026, 5, 1, 12), temperatureF: 30, feelsLikeF: null, dewpointF: null,
    humidityPct: null, windDirDeg: null, windSpeedMph: null, windGustMph: null, pressureInHg: null,
    visibilityMi: null, conditionText: "Cloudy", conditionIcon: null, ...o,
  } as Observation;
}

/** Run with Math.random pinned, so the scene intro is a known pool entry. */
function withRandom<T>(r: number, f: () => T): T {
  const real = Math.random;
  Math.random = () => r;
  try { return f(); } finally { Math.random = real; }
}

const said = (s: ReturnType<typeof composeCurrentConditions>) => s.filter((g) => g.clip).map((g) => g.clip!.text);

test("the scene is announced, then led into, and 'currently' is said once", () => {
  for (const n of NARRATORS) {
    for (let r = 0; r < 1; r += 0.02) {
      const s = withRandom(r, () => composeCurrentConditions(obs(), "Testville", n));
      const words = said(s).join(" ").toLowerCase();
      assert.ok((words.match(/\bcurrently\b/g) ?? []).length <= 1, `${n} r=${r}: ${words}`);
      // The temperature always comes after an introduction, never first.
      const temp = s.findIndex((g) => g.fallbackText === "30 degrees");
      assert.ok(temp >= 1, `${n} r=${r}`);
      assert.ok(s.slice(0, temp).some((g) => g.clip), `${n} r=${r}: something introduces the reading`);
      if (n === "allan-jackson" && !/^currently/i.test(s[0].clip?.text ?? "")) {
        // A scene title is followed by his "Currently, the temperature is".
        assert.match(s[1].clip?.text ?? "", /^currently/i, `r=${r}: ${s[0].clip?.text}`);
        assert.equal(s[1].fallbackText, "Currently, the temperature is");
      }
    }
  }
});

test("a narrator with no clips is all text, naming the place", () => {
  for (const n of ["amy-bargeron", "chandler", "silent"] as NarratorId[]) {
    const s = composeCurrentConditions(obs({ windSpeedMph: 10, windDirDeg: 270 }), "Testville", n);
    assert.ok(!s.some((g) => g.clip && /Temps|CC_|Wind/.test(g.clip.src)), `${n}: no data clips`);
    assert.ok(s.some((g) => g.fallbackText === "Current conditions for Testville: the temperature is"), n);
    assert.ok(s.some((g) => g.fallbackText === "30 degrees"), n);
    assert.ok(s.some((g) => g.fallbackText === "Wind west at 10 miles per hour."), n);
    const calm = composeCurrentConditions(obs({ windSpeedMph: 0 }), "Testville", n);
    assert.ok(calm.some((g) => g.fallbackText === "Winds calm."), n);
    const none = composeCurrentConditions(obs({ windSpeedMph: null }), "Testville", n);
    assert.ok(!none.some((g) => /wind/i.test(g.fallbackText)), n);
    const noDir = composeCurrentConditions(obs({ windSpeedMph: 7 }), "Testville", n);
    assert.ok(noDir.some((g) => g.fallbackText === "Wind  at 7 miles per hour."), n);
  }
});

test("15 mph is where the sky becomes a windy sky", () => {
  for (const n of NARRATORS) {
    const cond = (mph: number | null) => composeCurrentConditions(obs({ windSpeedMph: mph }), "T", n)
      .find((g) => g.fallbackText.toLowerCase().includes("cloudy"))!;
    const calm = cond(null), light = cond(14), windy = cond(15);
    assert.ok(calm.clip && light.clip && windy.clip, n);
    assert.equal(light.clip!.src, calm.clip!.src, `${n}: 14 mph is not windy`);
    assert.notEqual(windy.clip!.src, light.clip!.src, `${n}: 15 mph is`);
    assert.match(windy.clip!.text, /wind/i, `${n}: "${windy.clip!.text}"`);
    assert.doesNotMatch(light.clip!.text, /wind/i, n);
  }
});

test("an unrecognised sky is said as text, and no sky says nothing", () => {
  for (const n of NARRATORS) {
    const odd = composeCurrentConditions(obs({ conditionText: "Volcanic Ash" }), "T", n);
    const seg = odd.find((g) => /volcanic ash/i.test(g.fallbackText));
    assert.ok(seg, n);
    assert.equal(seg!.clip, null, n);
    const none = composeCurrentConditions(obs({ conditionText: null }), "T", n);
    assert.ok(!none.some((g) => /^(under|with) /.test(g.fallbackText)), n);
  }
});

test("a missing temperature is not read as a number", () => {
  for (const n of NARRATORS) {
    const s = composeCurrentConditions(obs({ temperatureF: null }), "T", n);
    assert.ok(!s.some((g) => / degrees$/.test(g.fallbackText)), n);
  }
});

test("gusts and feels-like are said only when they add something", () => {
  for (const n of NARRATORS) {
    const text = (o: Partial<Observation>) => composeCurrentConditions(obs(o), "T", n).map((g) => g.fallbackText);
    assert.ok(text({ windSpeedMph: 20, windGustMph: 35 }).includes("with gusts up to 35 miles per hour."), n);
    assert.ok(!text({ windSpeedMph: 20, windGustMph: 0 }).some((t) => /gust/.test(t)), n);
    assert.ok(!text({ windSpeedMph: 20, windGustMph: null }).some((t) => /gust/.test(t)), n);

    assert.ok(text({ feelsLikeF: 25 }).includes("Feels like 25 degrees."), `${n}: 5 colder`);
    assert.ok(text({ feelsLikeF: 35 }).includes("Feels like 35 degrees."), `${n}: 5 warmer`);
    assert.ok(!text({ feelsLikeF: 26 }).some((t) => /feels/i.test(t)), `${n}: 4 is too close to matter`);
    assert.ok(!text({ feelsLikeF: 25, temperatureF: null }).some((t) => /feels/i.test(t)), n);
  }
});

test("feels-like plays no bare number clip", () => {
  // Nobody recorded "feels like", so the number clip played alone and was
  // heard as a second, unexplained temperature.
  for (const n of NARRATORS) {
    const s = composeCurrentConditions(obs({ feelsLikeF: 18, windSpeedMph: 20, windDirDeg: 315 }), "T", n);
    const fl = s.find((g) => g.fallbackText === "Feels like 18 degrees.")!;
    assert.equal(fl.clip, null, n);
    assert.equal(s.filter((g) => g.clip && /Temps/.test(g.clip.src)).length, 1, `${n}: one temperature clip`);
  }
});

test("humidity, pressure and visibility close the reading, in that order", () => {
  for (const n of NARRATORS) {
    const last = (o: Partial<Observation>) => {
      const s = composeCurrentConditions(obs(o), "T", n);
      return s[s.length - 1];
    };
    assert.deepEqual(last({ humidityPct: 80, pressureInHg: 30.01, visibilityMi: 4 }),
      { clip: null, fallbackText: "Humidity 80 percent. Pressure 30.01 inches. Visibility 4 miles." }, n);
    assert.equal(last({ pressureInHg: 29.9 }).fallbackText, "Pressure 29.9 inches.", n);
    assert.equal(last({ visibilityMi: 0 }).fallbackText, "Visibility 0 miles.", n);
    assert.equal(last({ humidityPct: 0 }).fallbackText, "Humidity 0 percent.", n);
    assert.doesNotMatch(last({}).fallbackText, /Humidity|Pressure|Visibility/, n);
  }
});
