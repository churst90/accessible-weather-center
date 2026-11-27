import { test } from "node:test";
import assert from "node:assert/strict";
import { AlertsScene } from "../src/core/scenes/scenes/AlertsScene";
import type { WeatherAlert } from "../src/core/types";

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
  assert.match(s, /^2 active alerts for Moore\. Emergency: Tornado Warning, until 3:15 PM\./);
  assert.match(s, /Advisory: Wind Advisory, until 3:15 PM\./);
  assert.match(s, /NWS Norman OK\. NWS rates it severity Extreme, urgency Immediate, certainty Observed\./);
  assert.doesNotMatch(s, /\.\./, "the headline's own period is not doubled");
});
