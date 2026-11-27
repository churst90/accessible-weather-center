import { test } from "node:test";
import assert from "node:assert/strict";
import { composeAlerts, composeCurrentConditions, composeLocalForecast } from "../src/audio/PhraseComposer";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import { pickSceneIntro } from "../src/audio/manifests/narratorSchema";
import { Sem, getLibrary } from "../src/audio/manifests/semanticRegistry";
import { setProductEra } from "../src/audio/manifests/sceneSegments";
import type { ForecastPeriod, Observation, WeatherAlert } from "../src/core/types";

setClipReferenceTable(fullTable as never);

/**
 * Allen Jackson said "Your" until November 2004 and "Our" after (TWC
 * Archive; docs/reference/vocal-local.md). The app's IntelliStar 1 is the
 * 2007-era unit, but it drew from both sets at random.
 */

function onUnit<T>(themeId: string, f: () => T): T {
  setProductEra(themeId);
  try { return f(); } finally { setProductEra("intellistar2"); }
}

function everyRandom(f: () => void): void {
  const real = Math.random;
  try {
    for (let r = 0; r < 1; r += 0.02) { Math.random = () => r; f(); }
  } finally { Math.random = real; }
}

function alert(event: string): WeatherAlert {
  return {
    id: event, event, headline: `${event} in effect`, description: "", instruction: null,
    severity: "Extreme", certainty: "Observed", urgency: "Immediate",
    sent: new Date(0), effective: new Date(0), expires: new Date(3_600_000),
    polygon: null, affectedZones: [], affectedAreaDescription: "Testville",
  };
}

const obs = { placeId: "p", observedAt: new Date(2026, 5, 1, 12), temperatureF: 70, feelsLikeF: null, dewpointF: null,
  humidityPct: null, windDirDeg: null, windSpeedMph: null, windGustMph: null, pressureInHg: null,
  visibilityMi: null, conditionText: "Cloudy", conditionIcon: null } as Observation;

const period = { startTime: new Date(2026, 10, 1, 12), endTime: new Date(2026, 10, 1, 18), name: "Today",
  isDaytime: true, temperatureF: 50, windDirText: "", windSpeedText: "", precipProbabilityPct: null,
  shortForecast: "Rain", detailedForecast: null } as unknown as ForecastPeriod;

test("the IntelliStar 1's Jackson never says 'your'", () => {
  onUnit("intellistar1", () => everyRandom(() => {
    for (const [scene, era] of [["current"], ["radar"], ["extended", "7-day"], ["alerts"], ["localforecast"], ["traffic"]] as const) {
      const c = pickSceneIntro("allan-jackson", scene, era as "7-day" | undefined);
      assert.doesNotMatch(c?.text ?? "", /\byour\b/i, `${scene}: ${c?.text}`);
    }
    const scripts = [
      composeCurrentConditions(obs, "Testville", "allan-jackson"),
      composeLocalForecast([period], "Testville", "allan-jackson"),
      ...["Tornado Warning", "Severe Thunderstorm Warning", "Flash Flood Warning", "Winter Storm Watch"]
        .map((e) => composeAlerts([alert(e)], "Testville", "allan-jackson")),
    ];
    for (const s of scripts) {
      for (const g of s) assert.doesNotMatch(g.clip?.text ?? "", /\byour\b/i, g.clip?.src);
    }
  }));
});

test("a warning on the IntelliStar 1 is issued for 'our area'", () => {
  const said = (unit: string) => onUnit(unit, () =>
    getLibrary("allan-jackson").resolve(Sem.named("alert_tornado"))?.text ?? "");
  assert.match(said("intellistar1"), /tornado warning has been issued for our area/i);
  // A unit whose years straddle the switch keeps the earlier recording.
  assert.match(said("weatherstarxl"), /for your area/i);
});

test("the rule is Jackson's, so another voice on the IntelliStar 1 is untouched", () => {
  const seen = new Set<string>();
  onUnit("intellistar1", () => everyRandom(() => {
    seen.add(pickSceneIntro("jim-cantore", "current")?.text ?? "");
  }));
  assert.ok([...seen].some((t) => /\byour\b/i.test(t)), [...seen].join(" | "));
});

test("the IntelliStar 1 still titles the screens it has 'our' recordings for", () => {
  onUnit("intellistar1", () => {
    for (const [scene, era] of [["current"], ["radar"], ["extended", "7-day"], ["traffic"]] as const) {
      assert.ok(pickSceneIntro("allan-jackson", scene, era as "7-day" | undefined), scene);
    }
  });
});
