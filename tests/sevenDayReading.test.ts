import { test } from "node:test";
import assert from "node:assert/strict";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import { composeExtendedForecast, composeLocalForecast } from "../src/audio/PhraseComposer";
import type { PhraseScript } from "../src/audio/PhraseComposer";
import type { ForecastPeriod } from "../src/core/types";

setClipReferenceTable(fullTable as never);

/**
 * The 7-day, read a period at a time on the XL and the IntelliStar 2, as it
 * read a real St. Louis week: the wind on every half-day, the API's 2 and 7
 * percent chances in the synthetic voice, "Chance Light Rain" as "with a
 * light rain", and "Partly Sunny" as "under sunny skies". The detailed texts
 * here are that week's, which take the condition-code path, not a longform.
 */

function period(over: Partial<ForecastPeriod>): ForecastPeriod {
  return {
    startTime: new Date(2026, 10, 30, 6),
    endTime: new Date(2026, 10, 30, 18),
    name: "Monday",
    isDaytime: true,
    temperatureF: 50,
    windDirText: "S",
    windSpeedText: "5 mph",
    precipProbabilityPct: 0,
    shortForecast: "Partly Sunny",
    detailedForecast: "Partly sunny, with a high near 50.",
    ...over,
  };
}

const week = (periods: ForecastPeriod[], narrator: "allan-jackson" | "jim-cantore" = "allan-jackson") =>
  composeExtendedForecast(periods, "Saint Louis", narrator, "7-day");
const srcs = (s: PhraseScript) => s.map((x) => (x.clip ? decodeURIComponent(x.clip.src) : ""));
const texts = (s: PhraseScript) => s.map((x) => x.fallbackText);
const saysWind = (s: PhraseScript) => srcs(s).some((x) => /\/Wind/i.test(x)) || texts(s).some((t) => /\bwinds?\b/i.test(t));

test("a week's reading gives the wind only when it matters", () => {
  assert.equal(saysWind(week([period({ windSpeedText: "5 to 10 mph" })])), false, "5 to 10 mph is not news");
  assert.equal(saysWind(week([period({ windSpeedText: "10 to 15 mph" })])), true, "15 at the top is");
  assert.equal(
    saysWind(week([period({ windSpeedText: "5 to 10 mph", detailedForecast: "Partly sunny, with a high near 50. South wind 5 to 10 mph, with gusts as high as 25 mph." })])),
    true,
    "and so are gusts"
  );
  // The 36-hour is not a week: it keeps its wind.
  assert.equal(saysWind(composeLocalForecast([period({ windSpeedText: "5 to 10 mph" })], "Saint Louis")), true);
});

test("a chance is said as NWS's text says it, to the nearest 10, and not below 20", () => {
  const chance = (pct: number) =>
    texts(week([period({ shortForecast: "Chance Light Rain", detailedForecast: "A chance of rain. Partly sunny, with a high near 63.", precipProbabilityPct: pct })]))
      .filter((t) => /percent chance/.test(t));
  assert.deepEqual(chance(2), []);
  assert.deepEqual(chance(7), []);
  assert.deepEqual(chance(19), ["20 percent chance of rain."]);
  assert.deepEqual(chance(98), ["100 percent chance of rain."]);
});

test("a day that is only a chance of rain reads its sky, and the percentage says the chance", () => {
  const friday = week([period({ name: "Friday", shortForecast: "Chance Light Rain", detailedForecast: "A chance of rain. Partly sunny, with a high near 63. Chance of precipitation is 30%.", precipProbabilityPct: 30 })]);
  assert.ok(srcs(friday).some((s) => s.endsWith("Wx_Phrases_Ext_Fcast/3000.mp3")), "under partly cloudy skies");
  assert.ok(!srcs(friday).some((s) => s.endsWith("Wx_Phrases_Ext_Fcast/1201.mp3")), "not with a light rain");
  assert.ok(texts(friday).includes("30 percent chance of rain."));

  const thursday = week([period({ name: "Thursday", shortForecast: "Partly Sunny then Slight Chance Light Rain", detailedForecast: "A slight chance of rain after noon. Partly sunny, with a high near 63. Chance of precipitation is 20%.", precipProbabilityPct: 19 })]);
  assert.ok(srcs(thursday).some((s) => s.endsWith("Wx_Phrases_Ext_Fcast/3000.mp3")));
  assert.ok(texts(thursday).includes("20 percent chance of rain."));
  assert.ok(!texts(thursday).some((t) => /slight chance of a rain shower/i.test(t)), "the percentage already said it");

  const night = week([period({ name: "Sunday Night", isDaytime: false, shortForecast: "Chance Light Rain then Partly Cloudy", detailedForecast: "A chance of rain before 7pm. Partly cloudy, with a low around 29.", precipProbabilityPct: 26 })]);
  assert.ok(srcs(night).some((s) => s.endsWith("Wx_Phrases_Ext_Fcast/3000.mp3")));
});

test("rain that is more than a chance, or ice, or a chance too small to say, keeps its word", () => {
  const rainy = (shortForecast: string, pct: number) =>
    // A sky in the detailed text, so there is one to take if the rule were wrong.
    srcs(week([period({ shortForecast, detailedForecast: "Partly sunny, with a high near 50.", precipProbabilityPct: pct })]));
  assert.ok(rainy("Chance Light Rain then Light Rain Likely", 60).some((s) => s.endsWith("Ext_Fcast/1201.mp3")));
  assert.ok(rainy("Slight Chance Light Rain then Light Rain", 80).some((s) => s.endsWith("Ext_Fcast/1201.mp3")));
  assert.ok(!rainy("Chance Freezing Rain", 40).some((s) => s.endsWith("Ext_Fcast/3000.mp3")), "an ice chance is not a partly cloudy day");
  assert.ok(!rainy("Chance Wintry Mix", 40).some((s) => s.endsWith("Ext_Fcast/3000.mp3")), "nor is a wintry mix");
  const iceFurtherDown = srcs(week([period({ shortForecast: "Chance Snow", detailedForecast: "A chance of snow, possibly mixed with freezing rain. Partly sunny, with a high near 33.", precipProbabilityPct: 40 })]));
  assert.ok(!iceFurtherDown.some((s) => s.endsWith("Ext_Fcast/3000.mp3")), "ice in the detailed text counts too");
  const sleetMixingIn = srcs(week([period({ shortForecast: "Chance Rain", detailedForecast: "A chance of rain, with sleet mixing in after midnight. Mostly cloudy, with a high near 36.", precipProbabilityPct: 40 })]));
  assert.ok(!sleetMixingIn.some((s) => s.endsWith("Ext_Fcast/3000.mp3") || s.endsWith("Ext_Fcast/3400.mp3")));
  // NWS words this Slight Chance at 20, but a grid can say 10: then no
  // percentage carries the chance, and the clip must.
  assert.ok(rainy("Slight Chance Light Rain", 10).some((s) => s.endsWith("Ext_Fcast/1201.mp3")));
});

test("a mix of sun and clouds is not a wintry mix", () => {
  const day = week([period({ shortForecast: "Chance Light Rain", detailedForecast: "A chance of rain. Partly sunny, then a mix of sun and clouds, with a high near 58.", precipProbabilityPct: 30 })]);
  assert.ok(!srcs(day).some((s) => s.endsWith("Ext_Fcast/1201.mp3")), "not with a light rain");
  assert.ok(texts(day).includes("30 percent chance of rain."));
});

test("partly sunny is partly cloudy, and a sunny day isn't 'mainly clear'", () => {
  const saturday = week([period({ name: "Saturday" })]);
  assert.ok(srcs(saturday).some((s) => s.endsWith("Wx_Phrases_Ext_Fcast/3000.mp3")), "not 3200, under sunny skies");

  const monday = (shortForecast: string, isDaytime: boolean) =>
    srcs(week([period({ shortForecast, isDaytime, name: isDaytime ? "Monday" : "Monday Night", detailedForecast: `${shortForecast}. High near 44, with temperatures falling to around 40 in the afternoon. Southwest wind around 2 mph.` })], "jim-cantore"));
  const day = monday("Sunny", true);
  assert.ok(day.some((s) => s.endsWith("Wx_Phrases_Curr_Cond/3200.mp3")), "under sunny skies");
  assert.ok(!day.some((s) => s.endsWith("Wx_Phrases_Shortcast/3200.mp3")), "not mainly clear");
  assert.ok(!monday("Clear", false).some((s) => s.endsWith("Wx_Phrases_Curr_Cond/3200.mp3")), "a clear night is never sunny");
});
