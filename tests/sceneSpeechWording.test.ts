import { test } from "node:test";
import assert from "node:assert/strict";
import { AlertsScene } from "../src/core/scenes/scenes/AlertsScene";
import type { WeatherAlert } from "../src/core/types";
import { parseEventMotion } from "../src/core/alerts/warningMotion";

const place = { name: "Moore", state: "OK", coord: { lat: 35.34, lon: -97.49 }, timeZone: "America/Chicago" };

function alert(event: string, over: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id: event, event,
    // NWS's real headline shape, trailing period and all.
    headline: `${event} issued May 20 at 2:40PM CDT until May 20 at 3:15PM CDT by NWS Norman OK.`,
    description: "", instruction: null, severity: "Extreme", certainty: "Observed", urgency: "Immediate",
    sent: new Date(0), effective: new Date(0), expires: new Date("2013-05-20T20:15:00Z"),
    polygon: null, affectedZones: [], affectedAreaDescription: "Cleveland, OK",
    ...over
  };
}

async function speech(alerts: WeatherAlert[]): Promise<string> {
  const scene = new AlertsScene();
  const ctx = { place, weather: { getActiveAlerts: async () => alerts } } as never;
  return (await scene.prepare(ctx)).speech;
}

test("each alert leads with what to do, and NWS's ratings come last", async () => {
  const s = await speech([
    alert("Tornado Warning", { description: "...TORNADO EMERGENCY FOR MOORE..." }),
    alert("Wind Advisory", { severity: "Moderate", certainty: "Likely", urgency: "Expected" })
  ]);
  assert.match(s, /^2 active alerts for Moore\. Emergency: Tornado Warning, until .*3:15 PM CDT\./);
  assert.match(s, /Advisory: Wind Advisory, until .*3:15 PM CDT\./);
  assert.match(s, /NWS Norman OK\. NWS rates it severity Extreme, urgency Immediate, certainty Observed\./);
  assert.doesNotMatch(s, /\.\./, "the headline's own period is not doubled");
});

test("an alert ends when the hazard does, with the day, not when NWS's message lapses", async () => {
  const at = (h: number) => new Date(Date.now() + h * 3_600_000);
  const day = at(48).toLocaleDateString([], { weekday: "long", timeZone: "America/Chicago" });
  const s = await speech([
    alert("Winter Storm Warning", { expires: at(1), ends: at(48) }),
    alert("Flood Warning", { expires: at(1), ends: null, untilFurtherNotice: true })
  ]);
  assert.match(s, new RegExp(`Winter Storm Warning, until ${day},? (at )?\\d+:\\d\\d [AP]M C[SD]T\\.`));
  assert.match(s, /Flood Warning, until further notice\./);
});

test("where the storm is follows the headline, told at the place by name; a cancellation has none", async () => {
  // Moore, 20 May 2013: NWS Norman's 2:40 PM statement, its fix two minutes old.
  const at = new Date(Date.now() - 2 * 60_000).toISOString().replace(/\.\d+Z$/, "-00:00");
  const motion = parseEventMotion(`${at}...tornado...255DEG...17KT...35.31,-97.6`);
  assert.ok(motion);
  const s = await speech([alert("Tornado Warning", { motion })]);
  assert.match(s, /NWS Norman OK\. The storm was 7 miles west of Moore, OK at \d+:\d\d [AP]M, moving east-northeast at 20 miles an hour\. At that pace it (reaches|passes about \d+ miles? to the \w+ of) Moore, OK.* NWS rates it /);
  assert.doesNotMatch(s, /\byou\b/);
  const cancelled = await speech([alert("Tornado Warning", { motion, messageType: "Cancel" })]);
  assert.doesNotMatch(cancelled, /The storm was/);
});

// ─── Extended Forecast: say what the columns show (TODO M3) ───

import { ExtendedForecastScene } from "../src/core/scenes/scenes/ExtendedForecastScene";
import type { ForecastPeriod } from "../src/core/types";

/** NWS's shape: Tonight first after dark, then day/night pairs for a week. */
function week(): ForecastPeriod[] {
  const names = ["Tonight", "Monday", "Monday Night", "Tuesday", "Tuesday Night", "Wednesday", "Wednesday Night",
    "Thursday", "Thursday Night", "Friday", "Friday Night", "Saturday", "Saturday Night", "Sunday"];
  return names.map((name, i) => ({
    name,
    startTime: new Date(Date.UTC(2026, 10, 23, 0) + i * 12 * 3_600_000),
    endTime: new Date(Date.UTC(2026, 10, 23, 12) + i * 12 * 3_600_000),
    isDaytime: !/Night|Tonight/.test(name),
    temperatureF: 40 + i,
    shortForecast: "Sunny",
    detailedForecast: "",
  }) as ForecastPeriod);
}

test("a 3-day Extended Forecast says three columns, not the week behind them", async () => {
  const ctx = { place, themeId: "ws4000-v2", weather: { getForecast: async () => week() } } as never;
  const r = await new ExtendedForecastScene().prepare(ctx);
  const data = r.data;
  assert.equal(data.days.length, 3);
  assert.equal(
    r.speech,
    `${r.title} for Moore. Tonight, Sunny, low 40. Monday, Sunny, high 41, low 42. Tuesday, Sunny, high 43, low 44.`
  );
  assert.deepEqual(data.shownPeriods.map((p) => p.name), ["Tonight", "Monday", "Monday Night", "Tuesday", "Tuesday Night"],
    "the narrator reads past the panel");
});

// ─── A place with a name of its own ───

import { CurrentConditionsScene } from "../src/core/scenes/scenes/CurrentConditionsScene";
import { TravelCitiesScene } from "../src/core/scenes/scenes/TravelCitiesScene";

test("a named place is said by its name alone, and \"at\" it, not \"in\" it", async () => {
  const moms = { ...place, id: "moore", label: "Mom's house" };
  const obs = { temperatureF: 61, conditionText: "Clear" };
  const weather = { getObservation: async () => obs, getActiveAlerts: async () => [] };
  const now = async (p: typeof place) =>
    (await new CurrentConditionsScene().prepare({ place: p, weather } as never)).speech;
  assert.match(await now(moms), /^Currently at Mom's house\. /);
  assert.match(await now(place), /^Currently in Moore, OK\. /);

  const alerts = (await new AlertsScene().prepare({
    place: moms, weather: { getActiveAlerts: async () => [alert("Wind Advisory")] }
  } as never)).speech;
  assert.match(alerts, /^1 active alert for Mom's house\./);
  assert.doesNotMatch(alerts, /Moore/);

  const cities = (await new TravelCitiesScene(() => [moms, { ...place, id: "n", name: "Norman" }] as never).prepare({
    place: { ...place, id: "home" }, weather
  } as never)).speech;
  assert.match(cities, /Mom's house: 61 degrees, Clear\./);
  assert.match(cities, /Norman, OK: 61 degrees, Clear\./);
});
