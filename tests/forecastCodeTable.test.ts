import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  guessConditionCode,
  guessCcshForecastCode,
  guessCcefForecastCode,
  nightSkyConditionCode
} from "../src/audio/PhraseComposer";

/**
 * One row per branch of the three forecast-text guessers.
 *
 * conditionCodes.test.ts checks that a clip describes the same broad kind of
 * weather as the forecast. These pin the exact code, because the tables are
 * first-match-wins and a branch placed under a broader one never runs. Four
 * did not: "A Few Snow Showers" played "few showers", "Heavy Freezing Rain"
 * played "with heavy rain", "Rain And Freezing Rain" lost its mix clip, and
 * "Snow And Ice Changing To Rain" dropped the ice. The last test here finds
 * any code no row reaches, which is how those showed up.
 *
 * Rows are [forecast text, time hint, calm code, windy code].
 */
type Hint = "morning" | "afternoon" | "night" | null;
type Row = [string, Hint, number | null, number | null];

const CCSH: Row[] = [
  // Transitions
  ["Rain Changing To Snow", null, 8000, 8010],
  ["Rain Then Ice", null, 8100, 8110],
  ["Snow And Ice Changing To Rain", null, 8300, 8310],
  ["Wintry Mix Changing To Rain", null, 8900, 8910],
  ["Wintry Mix Then Rain", null, 8900, 8910],
  ["Snow Then Rain", null, 8200, 8210],
  ["Snow Changing To Ice", null, 8400, 8410],
  ["Ice Changing To Rain", null, 8500, 8510],
  ["Ice Changing To Snow", null, 8600, 8610],
  ["Snow Changing To Wintry Mix", null, 8800, 8810],
  ["Rain Then Wintry Mix", null, 9500, 9510],
  // Clearing and fog
  ["Patchy Fog Then Clearing", null, 9100, 9110],
  ["Clearing", null, 9000, 9010],
  ["Clearing", "night", 9000, 9010],
  ["Clearing", "afternoon", 9003, 9013],
  // A daytime forecast: "clouds giving way to sun", not "clearing overnight".
  ["Becoming Sunny", null, 9003, 9013],
  ["Becoming Sunny", "morning", 9003, 9013],
  ["Fog Developing", null, 9300, 9310],
  ["Fog Then Mostly Cloudy", null, 9200, 9210],
  ["Fog Then Sunny", null, 9103, 9113],
  ["Blizzard", null, 4300, 4300],
  // Morning
  ["Showers And Thunderstorms", "morning", 6140, 6170],
  ["Thunderstorms", "morning", 6203, 6213],
  ["Rain And Snow", "morning", 6403, 6413],
  ["Rain And Ice", "morning", 6503, 6513],
  ["Freezing Rain And Sleet", "morning", 6603, 6610],
  ["Wintry Mix", "morning", 6703, 6713],
  ["Snow Showers", "morning", 6803, 6813],
  ["Light Snow", "morning", 6904, 6914],
  ["Snow", "morning", 6903, 6913],
  ["Light Rain", "morning", 6304, 6314],
  ["Periods Of Rain", "morning", 6300, 6310],
  ["Rain", "morning", 6303, 6313],
  ["Showers", "morning", 6103, 6113],
  ["Drizzle", "morning", 6003, 6013],
  ["Rain Ending Early", null, 6300, 6310],
  ["Showers Early", null, 6103, 6113],
  // No morning ice code: these fall through to the untimed clips, never to rain.
  ["Freezing Rain", "morning", 1000, 1010],
  ["Sleet", "morning", 1800, 1810],
  // Afternoon, and night (see the night-wording note in docs/TODO.md M10)
  ["Thundershowers", "afternoon", 7143, 7173],
  ["Thunderstorms", "afternoon", 7203, 7213],
  ["Rain And Snow", "afternoon", 7403, 7413],
  ["Rain And Ice", "afternoon", 7503, 7513],
  ["Freezing Rain", "afternoon", 7603, 7613],
  ["Icy Mix", "afternoon", 7603, 7613],
  ["Wintry Mix", "afternoon", 7703, 7713],
  ["Snow Showers", "afternoon", 7803, 7813],
  ["Light Snow", "afternoon", 7904, 7914],
  ["Snow", "afternoon", 7903, 7913],
  ["Light Rain", "afternoon", 7304, 7314],
  ["Rain", "afternoon", 7303, 7313],
  ["Showers", "afternoon", 7103, 7113],
  ["Drizzle", "afternoon", 7003, 7013],
  // Night: rain all night is plain rain; the afternoon clips said
  // "afternoon" for Tonight. Time words pick the late-night twin.
  ["Rain", "night", 1200, 1210],
  ["Showers", "night", 1100, 1110],
  ["Rain Developing", "night", 7300, 7310],
  ["Rain Likely Late", null, 7300, 7310],
  ["Rain After Midnight", "night", 7300, 7310],
  ["Light Rain Overnight", null, 7301, 7311],
  ["Snow Developing", "night", 7900, 7910],
  ["Light Snow Late", null, 7901, 7911],
  ["Thunderstorms Late", null, 7200, 7210],
  ["Thundershowers After Midnight", null, 7140, 7170],
  ["Rain And Snow Overnight", null, 7400, 7410],
  ["Rain And Ice Late", null, 7500, 7510],
  ["Freezing Rain Late", null, 7600, 7610],
  ["Wintry Mix Overnight", null, 7700, 7710],
  ["Snow Showers Late", null, 7800, 7810],
  ["Showers Late", null, 7100, 7110],
  ["Drizzle Late", null, 7000, 7010],
  ["Rain Developing", "afternoon", 7303, 7313],
  ["Rain Late This Afternoon", null, 7303, 7313],
  ["Rain Developing", null, 7303, 7313],
  // Scattered, isolated, a few
  ["Scattered Strong Thunderstorms", null, 5700, 5710],
  ["Scattered Thunderstorms", null, 3800, 3810],
  ["Slight Chance Thunderstorms", null, 3700, 3710],
  ["Isolated Thunderstorms", null, 3700, 3710],
  ["Scattered Snow Showers", null, 4100, 4110],
  ["Scattered Showers", null, 3900, 3910],
  ["Scattered Flurries", null, 4800, 4810],
  ["A Few Showers", null, 4600, 4610],
  ["A Few Snow Showers", null, 4700, 4710],
  ["Sprinkles", null, 4500, 4510],
  // Thunder
  ["Severe Thunderstorms", null, 300, 310],
  ["Strong Thunderstorms", null, 300, 310],
  ["Thunderstorms With Heavy Rain", null, 402, 412],
  ["Showers And Thunderstorms", null, 1140, 1170],
  ["Rain And Thunder", null, 1140, 1170],
  ["Thunderstorms", null, 400, 410],
  ["Snow And Thunder", null, 5600, 5610],
  // Freezing
  ["Heavy Freezing Rain", null, 1002, 1002],
  ["Freezing Rain, Heavy At Times", null, 1002, 1002],
  ["Rain And Freezing Rain", null, 5300, 5310],
  ["Light Freezing Rain And Sleet", null, 5101, 5111],
  ["Freezing Rain And Sleet", null, 5100, 5110],
  ["Sleet And Freezing Rain", null, 5100, 5110],
  ["Light Freezing Rain", null, 1001, 1011],
  ["Freezing Rain", null, 1000, 1010],
  ["Freezing Drizzle And Fog", null, 850, 850],
  ["Freezing Drizzle", null, 800, 810],
  // Heavy
  ["Heavy Rain At Times", null, 4000, 4010],
  ["Rain, Heavy At Times", null, 4000, 4010],
  ["Heavy Snow", null, 4200, 4210],
  ["Snow, Heavy At Times", null, 4200, 4210],
  // Mixed
  ["Blowing Snow", null, 5000, 5000],
  ["Snow And Sleet", null, 5200, 5210],
  ["Rain And Snow Showers", null, 4900, 4910],
  ["Rain And Snow", null, 500, 510],
  ["Snow And Rain", null, 500, 510],
  ["Rain And Sleet", null, 600, 610],
  ["Sleet And Rain", null, 600, 610],
  ["Light Wintry Mix", null, 701, 711],
  ["Wintry Mix", null, 700, 710],
  // Snow
  ["Snow Showers At Times", null, 4100, 4110],
  ["Snow Showers", null, 1400, 1410],
  ["Flurries", null, 1300, 1310],
  ["Light Snow And Fog", null, 1651, 1651],
  ["Light Snow", null, 1601, 1611],
  ["Snow", null, 1600, 1610],
  // Rain
  ["Showers At Times", null, 5500, 5500],
  ["Showers", null, 1100, 1110],
  ["Light Rain And Fog", null, 1251, 1251],
  ["Light Rain", null, 1201, 1211],
  ["Rain With Rumbles", null, 1240, 1270],
  ["Rain", null, 1200, 1210],
  ["Light Sleet", null, 1801, 1801],
  ["Sleet", null, 1800, 1810],
  ["Drizzle And Fog", null, 950, 950],
  ["Drizzle", null, 900, 910],
  ["Fog", null, 2000, 2010],
  ["Haze", null, 2100, 2110],
  // Sky
  ["Cloudy", null, 2600, 2610],
  ["Overcast", null, 2600, 2610],
  ["Mostly Cloudy", null, 2800, 2810],
  ["Partly Cloudy", null, 3000, 3010],
  ["Partly Sunny", null, 3000, 3010],
  ["Few Clouds", null, 3400, 3410],
  ["Sunny", null, 3200, 3210],
  ["Clear", null, 3200, 3210],
  ["Fair", null, 3200, 3210],
  ["Windy", null, null, null]
];

const CCEF: Row[] = [
  ["Rain Then Snow", null, 8000, 8000],
  ["Rain Changing To Snow", null, 8000, 8000],
  ["Snow Then Rain", null, 8200, 8200],
  ["Wintry Mix Then Rain", null, 8300, 8300],
  ["Snow And Freezing Rain", null, 8400, 8400],
  ["Snow And Ice", null, 8400, 8400],
  // Morning
  ["Drizzle", "morning", 6003, 6003],
  ["Rain And Snow", "morning", 6403, 6403],
  ["Wintry Mix", "morning", 6703, 6703],
  ["Snow Showers", "morning", 6803, 6803],
  ["Showers", "morning", 6103, 6103],
  ["Showers And Thunderstorms", "morning", 6143, 6143],
  ["Rain", "morning", 6303, 6303],
  ["Snow", "morning", 6903, 6903],
  ["Mostly Cloudy", "morning", 9003, 9003],
  ["Rain Ending Early", null, 6303, 6303],
  ["Sunny", "morning", 3200, 3200],
  ["Freezing Rain", "morning", 1000, 1000],
  ["Sleet", "morning", 1800, 1800],
  // Afternoon and evening
  ["Rain And Snow", "afternoon", 7403, 7403],
  ["Snow Showers", "afternoon", 7803, 7803],
  ["Showers", "afternoon", 7103, 7103],
  ["Thunderstorms", "afternoon", 7143, 7143],
  ["Rain", "afternoon", 7303, 7303],
  ["Snow", "afternoon", 7903, 7903],
  // These all say "afternoon and evening": a night is never one.
  ["Rain", "night", 1200, 1200],
  ["Rain Developing", "night", 1200, 1200],
  ["Rain Likely Late", null, 7303, 7303],
  ["Rain Likely Late", "night", 1200, 1200],
  ["Rain Overnight", null, 1200, 1200],
  ["Rain Developing", null, 7303, 7303],
  ["Drizzle", "afternoon", 900, 900],
  ["Freezing Rain", "afternoon", 1000, 1000],
  // Scattered
  ["Scattered Strong Thunderstorms", null, 5700, 5700],
  ["Scattered Thunderstorms", null, 3800, 3800],
  ["Slight Chance Thunderstorms", null, 3700, 3700],
  ["Isolated Thunderstorms", null, 3700, 3700],
  ["Scattered Snow Showers", null, 4100, 4100],
  ["Scattered Showers", null, 3900, 3900],
  ["A Few Showers", null, 4500, 4500],
  ["Severe Thunderstorms", null, 300, 300],
  ["Strong Thunderstorms", null, 300, 300],
  // Freezing, ahead of heavy
  ["Freezing Rain And Sleet", null, 5100, 5100],
  ["Rain And Freezing Rain", null, 5300, 5300],
  ["Heavy Freezing Rain", null, 1000, 1000],
  ["Freezing Rain", null, 1000, 1000],
  ["Freezing Drizzle", null, 800, 800],
  ["Heavy Rain", null, 4000, 4000],
  ["Heavy Snow", null, 4200, 4200],
  // Mixed
  ["Snow And Sleet", null, 5200, 5200],
  ["Rain And Snow", null, 500, 500],
  ["Rain And Sleet", null, 600, 600],
  ["Wintry Mix", null, 700, 700],
  // Snow, rain and the rest
  ["Snow Showers", null, 1400, 1400],
  ["Flurries", null, 1300, 1300],
  ["Light Snow", null, 1601, 1601],
  ["Snow", null, 1600, 1600],
  ["Thunderstorms", null, 400, 400],
  ["Showers", null, 1100, 1100],
  ["Light Rain", null, 1201, 1201],
  ["Rain", null, 1200, 1200],
  ["Sleet", null, 1800, 1800],
  ["Drizzle", null, 900, 900],
  ["Fog", null, 2000, 2000],
  ["Haze", null, 2100, 2100],
  ["Cloudy", null, 2600, 2600],
  ["Overcast", null, 2600, 2600],
  ["Mostly Cloudy", null, 2800, 2800],
  ["Partly Cloudy", null, 3000, 3000],
  ["Sunny", null, 3200, 3200],
  ["Mostly Clear", null, 3200, 3200],
  // Every CCEF sky clip says "sunny", so a clear night is handed back.
  ["Mostly Clear", "night", null, null],
  ["Windy", null, null, null]
];

const CC: Row[] = [
  // Never "sunny" after dark.
  ["Mostly Sunny", "night", 3100, 3190],
  ["Fair", "night", 3100, 3190],
  ["Partly Sunny", "night", 2900, 2990],
  ["Mostly Cloudy", "night", 2700, 2790],
  // Thunder
  ["Thunderstorm With Hail", null, 1730, 1730],
  ["Heavy Thunderstorm", null, 402, 402],
  ["Strong Thunderstorm", null, 422, 422],
  ["Severe Thunderstorm", null, 422, 422],
  ["Thunderstorm", null, 400, 400],
  // Ice
  ["Heavy Freezing Rain", null, 1002, 1002],
  ["Freezing Rain", null, 1000, 1010],
  ["Freezing Drizzle", null, 800, 800],
  ["Heavy Sleet And Thunder", null, 1832, 1832],
  ["Heavy Sleet", null, 1802, 1802],
  ["Sleet And Thunder", null, 1811, 1811],
  ["Sleet", null, 1800, 1800],
  ["Ice Pellets", null, 1800, 1800],
  ["Wintry Mix And Thunder", null, 730, 730],
  ["Wintry Mix", null, 720, 720],
  // Snow
  ["Heavy Snow And Thunder", null, 1632, 1632],
  ["Heavy Snow", null, 1402, 1472],
  ["Blowing Snow", null, 1500, 1500],
  ["Drifting Snow", null, 1500, 1500],
  ["Snow Showers", null, 1312, 1312],
  ["Flurries", null, 1310, 1310],
  ["Light Snow", null, 1601, 1601],
  ["Snow And Thunder", null, 1630, 1630],
  ["Rain And Snow", null, 500, 500],
  ["Snow", null, 1600, 1600],
  // Rain
  ["Heavy Rain", null, 1102, 1172],
  ["Light Rain", null, 1101, 1101],
  ["Showers", null, 1100, 2785],
  ["Rain", null, 1200, 1200],
  ["Light Drizzle", null, 901, 901],
  ["Drizzle And Fog", null, 910, 910],
  ["Drizzle", null, 900, 900],
  // Dust, fog, haze, smoke
  ["Dust Storm", null, 1939, 1939],
  ["Sandstorm", null, 1929, 1929],
  ["Blowing Dust", null, 1900, 1900],
  ["Blowing Sand", null, 1910, 1910],
  ["Fog", null, 2000, 2000],
  ["Haze", null, 2100, 2100],
  ["Hazy", null, 2100, 2100],
  ["Smoke", null, 2200, 2200],
  ["Smoky", null, 2200, 2200],
  // Wind only, and only when it leads
  ["Windy", null, 2410, 2410],
  ["Breezy", null, 2410, 2410],
  ["Mostly Cloudy And Windy", null, 2700, 2790],
  // Sky
  ["Overcast", null, 2600, 2690],
  ["Cloudy", null, 2600, 2690],
  ["Mostly Cloudy", null, 2700, 2790],
  ["Partly Cloudy", null, 2900, 2990],
  ["Partly Sunny", null, 2900, 2990],
  ["Mostly Clear", null, 3100, 3190],
  ["Mostly Sunny", null, 3100, 3190],
  ["Clear", null, 3100, 3190],
  ["Sunny", null, 3200, 3290],
  ["Fair", null, 3400, 3390],
  ["Tornado", null, null, null]
];

function check(name: string, rows: Row[], guess: (text: string, hint: Hint, windy: boolean) => number | null) {
  const wrong: string[] = [];
  for (const [text, hint, calm, windy] of rows) {
    for (const [isWindy, want] of [[false, calm], [true, windy]] as const) {
      const got = guess(text, hint, isWindy);
      if (got !== want) wrong.push(`  ${name}("${text}", ${hint}, windy=${isWindy}) = ${got}, want ${want}`);
    }
  }
  assert.deepEqual(wrong, [], `\n${wrong.join("\n")}`);
}

test("shortcast (CCSH) codes, one row per branch", () => {
  check("ccsh", CCSH, guessCcshForecastCode);
});

test("extended-forecast (CCEF) codes, one row per branch", () => {
  check("ccef", CCEF, guessCcefForecastCode);
});

test("current-condition (CC) codes, one row per branch", () => {
  check("cc", CC, (t, h, w) => guessConditionCode(t, w, h));
});

test("no text means no code", () => {
  for (const text of [null, ""]) {
    assert.equal(guessConditionCode(text, false), null);
    assert.equal(guessCcshForecastCode(text, null, false), null);
    assert.equal(guessCcefForecastCode(text, null, false), null);
    assert.equal(nightSkyConditionCode(text, false), null);
  }
});

test("matching ignores case", () => {
  assert.equal(guessCcshForecastCode("A FEW SNOW SHOWERS", null, false), 4700);
  assert.equal(guessCcefForecastCode("heavy freezing rain", null, false), 1000);
  assert.equal(guessConditionCode("THUNDERSTORM", false), 400);
});

/** Every code a guesser can return, read from its source. */
function codesIn(source: string, fn: string): Set<number> {
  const start = source.indexOf(`export function ${fn}(`);
  const end = source.indexOf("\nexport function ", start + 1);
  const body = source.slice(start, end);
  const codes = new Set<number>();
  for (const m of body.matchAll(/return (?:(?:w|isWindy) \? (\d+) : )?(\d+);/g)) {
    if (m[1]) codes.add(Number(m[1]));
    codes.add(Number(m[2]));
  }
  return codes;
}

test("every code in each table is reached by some forecast", (t) => {
  const source = readFileSync("src/audio/PhraseComposer.ts", "utf8");
  // Under mutation testing the source is instrumented and no longer parses
  // this way. This test guards the tables' order, not their logic.
  if (source.includes("stryMutAct")) return t.skip("instrumented source");
  for (const [fn, rows] of [
    ["guessCcshForecastCode", CCSH],
    ["guessCcefForecastCode", CCEF],
    ["guessConditionCode", CC]
  ] as const) {
    const reached = new Set(rows.flatMap(([, , calm, windy]) => [calm, windy]));
    const declared = codesIn(source, fn);
    assert.ok(declared.size > 30, `${fn}: only ${declared.size} codes parsed`);
    const dead = [...declared].filter((c) => !reached.has(c)).sort((a, b) => a - b);
    assert.deepEqual(dead, [], `${fn} has codes no forecast reaches. Add a row, or reorder the table if one can't: ${dead.join(", ")}`);
  }
});
