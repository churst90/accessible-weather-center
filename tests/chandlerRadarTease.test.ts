import { test } from "node:test";
import assert from "node:assert/strict";
import { composeCurrentConditions, composeLocalForecast } from "../src/audio/PhraseComposer";
import type { Observation, ForecastPeriod } from "../src/core/types";

/**
 * "Coming up, a look at your local radar, but first…" is Chandler's only
 * when the app says the radar is coming later in this pass; otherwise his
 * titles are the plain ones. Other narrators have no such lines.
 */

const OBS = { temperatureF: 72, conditionText: "Sunny" } as Observation;
const PERIODS = [{ name: "Tonight", temperature: 50, temperatureUnit: "F", shortForecast: "Clear", isDaytime: false }] as ForecastPeriod[];
const said = (s: { clip: { text: string } | null }[]) => s.map((x) => x.clip?.text ?? "").join(" | ");

test("Chandler says the radar is coming up only when it is", () => {
  for (let i = 0; i < 40; i++) {
    assert.match(said(composeCurrentConditions(OBS, "Here", "chandler", null, true)), /^Coming up, a look at your local radar, but first the current( local)? conditions/);
    assert.match(said(composeLocalForecast(PERIODS, "Here", "chandler", true)), /^Coming up, a look at your local radar, but first the 36 hour forecast/);
    assert.doesNotMatch(said(composeCurrentConditions(OBS, "Here", "chandler", null, false)), /coming up/i);
    assert.doesNotMatch(said(composeLocalForecast(PERIODS, "Here", "chandler", false)), /coming up/i);
  }
});

test("a narrator without the lines keeps their own titles", () => {
  for (let i = 0; i < 20; i++) {
    assert.doesNotMatch(said(composeCurrentConditions(OBS, "Here", "allan-jackson", null, true)), /coming up/i);
    assert.doesNotMatch(said(composeLocalForecast(PERIODS, "Here", "allan-jackson", true)), /coming up/i);
  }
});
