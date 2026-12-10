import { test } from "node:test";
import assert from "node:assert/strict";
import { alertLevel, cueFor, interrupts, loudest } from "../src/core/alerts/alertLevel";
import type { WeatherAlert } from "../src/core/types";

function alert(event: string, over: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id: event, event, headline: `${event} issued May 20 at 3:00PM CDT by NWS Norman OK`,
    description: "", instruction: null, severity: "Severe", certainty: "Likely", urgency: "Expected",
    sent: new Date(0), effective: new Date(0), expires: new Date(3_600_000),
    polygon: null, affectedZones: [], affectedAreaDescription: "Cleveland, OK",
    ...over
  };
}

test("the event decides the level, not NWS's severity field", () => {
  const cases: Array<[string, WeatherAlert["severity"], string]> = [
    ["Tornado Warning", "Extreme", "actNow"],
    ["Severe Thunderstorm Warning", "Severe", "actNow"],
    ["Flash Flood Warning", "Severe", "actNow"],
    ["Snow Squall Warning", "Severe", "actNow"],
    ["Special Marine Warning", "Moderate", "actNow"],
    ["Winter Storm Warning", "Moderate", "prepare"],
    ["Flood Warning", "Moderate", "prepare"],
    ["Hurricane Warning", "Extreme", "prepare"],
    ["Tornado Watch", "Extreme", "watch"],
    ["Winter Storm Watch", "Moderate", "watch"],
    ["Wind Advisory", "Moderate", "advisory"],
    ["Special Weather Statement", "Moderate", "advisory"],
    ["Hazardous Weather Outlook", "Minor", "advisory"]
  ];
  for (const [event, severity, level] of cases) {
    assert.equal(alertLevel(alert(event, { severity })), level, event);
  }
});

test("event names match whatever their case or padding", () => {
  assert.equal(alertLevel(alert("  TORNADO WARNING ")), "actNow");
  assert.equal(alertLevel(alert("FLOOD WATCH")), "watch");
});

test("a Tornado Emergency arrives as a Tornado Warning, and is heard as an emergency", () => {
  // NWS Norman, 20 May 2013, as the CAP description carries it: hard-wrapped.
  const description =
    "...TORNADO EMERGENCY FOR MOORE AND SOUTH OKLAHOMA CITY...\n\n" +
    "AT 252 PM CDT...A LARGE AND EXTREMELY DANGEROUS TORNADO WAS LOCATED\nNEAR NEWCASTLE. THIS IS A PARTICULARLY DANGEROUS\nSITUATION. TAKE COVER NOW!";
  assert.equal(alertLevel(alert("Tornado Warning", { description })), "emergency");
  assert.equal(
    alertLevel(alert("Flash Flood Warning", { description: "This is a FLASH FLOOD\nEMERGENCY for southeastern Harris County." })),
    "emergency"
  );
});

test("the impact tags raise a warning to emergency", () => {
  const tagged = (event: string, tags: Record<string, string>) => alertLevel(alert(event, { threatTags: tags }));
  assert.equal(tagged("Tornado Warning", { tornadoDamageThreat: "CATASTROPHIC" }), "emergency");
  assert.equal(tagged("Tornado Warning", { tornadoDamageThreat: "CONSIDERABLE" }), "emergency");
  assert.equal(tagged("Flash Flood Warning", { flashFloodDamageThreat: "CATASTROPHIC" }), "emergency");
  assert.equal(tagged("Severe Thunderstorm Warning", { thunderstormDamageThreat: "DESTRUCTIVE" }), "emergency");
  // The base tiers are an ordinary warning.
  assert.equal(tagged("Tornado Warning", { tornadoDetection: "RADAR INDICATED" }), "actNow");
  assert.equal(tagged("Severe Thunderstorm Warning", { thunderstormDamageThreat: "CONSIDERABLE" }), "actNow");
  assert.equal(tagged("Flash Flood Warning", { flashFloodDamageThreat: "CONSIDERABLE" }), "actNow");
});

test("'emergency' alone is not an emergency", () => {
  const description = "Emergency management reports flooding on several roads.\nContact your local emergency services if trapped.";
  assert.equal(alertLevel(alert("Flash Flood Warning", { description })), "actNow");
  // Only a warning's emergency is one: a watch's text naming the phrase stays a watch.
  assert.equal(alertLevel(alert("Flood Watch", { description: "A flash flood emergency is possible." })), "watch");
});

test("a PDS watch is Prepare, an ordinary watch is Watch", () => {
  const pds = "THE NWS STORM PREDICTION CENTER HAS ISSUED A\n* TORNADO WATCH FOR PORTIONS OF\n...THIS IS A PARTICULARLY DANGEROUS SITUATION...";
  assert.equal(alertLevel(alert("Tornado Watch", { description: pds })), "prepare");
  assert.equal(alertLevel(alert("Tornado Watch", { description: "TORNADO WATCH 151 REMAINS VALID UNTIL 10 PM CDT" })), "watch");
});

test("an event this list has never seen, rated Extreme and Immediate, is not left as a chime", () => {
  assert.equal(alertLevel(alert("Evacuation Immediate", { severity: "Extreme", urgency: "Immediate" })), "actNow");
  assert.equal(alertLevel(alert("Some New Hazard Message", { severity: "Extreme", urgency: "Immediate" })), "actNow");
  assert.equal(alertLevel(alert("Some New Hazard Message", { severity: "Extreme", urgency: "Expected" })), "advisory");
});

test("only Prepare and above take over the rotation", () => {
  assert.deepEqual(
    (["emergency", "actNow", "prepare", "watch", "advisory", "allClear", null] as const).map(interrupts),
    [true, true, true, false, false, false, false]
  );
});

test("the sound for each kind of change", () => {
  const tor = alert("Tornado Warning");
  assert.equal(cueFor(tor, { kind: "new" }), "actNow");
  assert.equal(cueFor(tor, { kind: "upgraded" }), "actNow");
  assert.equal(cueFor(alert("Tornado Warning", { threatTags: { tornadoDamageThreat: "CATASTROPHIC" } }), { kind: "upgraded" }), "emergency");
  assert.equal(cueFor(tor, { kind: "replaced", fromEvent: "Tornado Watch" }), "actNow");
  assert.equal(cueFor(tor, { kind: "extended" }), "advisory", "an extension is news, not a new threat");
  const cancel = { ...tor, messageType: "Cancel" };
  assert.equal(cueFor(cancel, { kind: "cancelled" }), "allClear");
  assert.equal(cueFor(alert("Wind Advisory", { messageType: "Cancel" }), { kind: "cancelled" }), null);
  assert.equal(cueFor(alert("Tornado Watch", { messageType: "Cancel" }), { kind: "cancelled" }), null);
});

test("a batch plays its most urgent sound once", () => {
  assert.equal(loudest(["watch", "actNow", "advisory"]), "actNow");
  assert.equal(loudest(["allClear", "advisory"]), "advisory");
  assert.equal(loudest(["allClear", null]), "allClear");
  assert.equal(loudest([null, null]), null);
  assert.equal(loudest([]), null);
});
