// Import the DOM shim before anything that touches React or `document`.
import { mount as mountBare, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as said from "../src/core/said";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { summarize, HOURS_SHOWN } from "../src/core/scenes/scenes/HourlyForecastScene";
import { TemperatureTrendScene } from "../src/core/scenes/scenes/TemperatureTrendScene";
import { CurrentConditionsView } from "../src/ui/scenes/CurrentConditionsView";
import { DetailedConditionsView } from "../src/ui/scenes/DetailedConditionsView";
import { HourlyForecastView } from "../src/ui/scenes/HourlyForecastView";
import { ExtendedForecastView } from "../src/ui/scenes/ExtendedForecastView";
import { FeelsLikeView } from "../src/ui/scenes/FeelsLikeView";
import { TemperatureTrendView } from "../src/ui/scenes/TemperatureTrendView";
import { TravelCitiesView } from "../src/ui/scenes/TravelCitiesView";
import { OvernightForecastView } from "../src/ui/scenes/OvernightForecastView";
import { PrecipOutlookView } from "../src/ui/scenes/PrecipOutlookView";
import { AirportDelaysView } from "../src/ui/scenes/AirportDelaysView";
import { MarineView } from "../src/ui/scenes/MarineView";
import { SceneUnavailable } from "../src/ui/scenes/SceneUnavailable";
import { WeatherscanFrame } from "../src/ui/weatherscan/WeatherscanFrame";
import { SCENE_TITLE_ID, SpokenItem } from "../src/ui/scenes/sceneSemantics";
import type { HourlyForecastPoint, Observation, Place } from "../src/core/types";

/**
 * "Visual and semantic are siblings" (README), checked on the DOM.
 *
 * What a screen reader reaches is the sr-only words and nothing painted. The
 * failure this guards against is the one that shipped: an item with a good
 * sentence on it AND its glyphs exposed, so browse mode read "78 degrees"
 * then "78°", and a missing value as a label followed by silence.
 */

const PLACE: Place = {
  id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true, timeZone: "America/New_York",
} as Place;

const OBS: Observation = {
  placeId: "p1", observedAt: new Date(Date.UTC(2026, 10, 27, 17)),
  temperatureF: 78, feelsLikeF: 80, dewpointF: 61, humidityPct: 55,
  windDirDeg: 225, windSpeedMph: 12, windGustMph: 20, pressureInHg: 29.92,
  visibilityMi: null, conditionText: "Partly Cloudy", conditionIcon: null, ceilingFt: null,
} as unknown as Observation;

function hour(i: number, temperatureF: number, precipProbabilityPct = 0): HourlyForecastPoint {
  return {
    time: new Date(Date.UTC(2026, 10, 27, 17 + i)), temperatureF, precipProbabilityPct,
    windSpeedMph: 5, windDirDeg: 180, shortForecast: "Chance Showers And Thunderstorms",
  };
}

const HOURS = [70, 72, 75, 78, 77, 74, 66, 61, 59, 58].map((t, i) => hour(i, t, i === 4 ? 40 : 0));

/** The views announce arrow readouts, so each needs a queue to speak into. */
function mount(node: React.ReactElement) {
  return mountBare(<AnnouncerContext.Provider value={new AnnouncementQueue()}>{node}</AnnouncerContext.Provider>);
}

/** What a screen reader could reach: text not inside an aria-hidden subtree. */
function exposedText(root: Element): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out.push(n.textContent ?? ""); return; }
    if (n.nodeType !== 1) return;
    if ((n as Element).getAttribute("aria-hidden") === "true") return;
    n.childNodes.forEach(walk);
  };
  walk(root);
  return out.join(" ").replace(/\s+/g, " ").trim();
}

function views(): Array<[string, React.ReactElement]> {
  return [
    ["Current Conditions", <CurrentConditionsView data={{ place: PLACE, observation: OBS }} />],
    ["Detailed Conditions", <DetailedConditionsView data={{ place: PLACE, observation: OBS } as never} />],
    ["Hourly", <HourlyForecastView data={{ place: PLACE, hours: HOURS.slice(0, HOURS_SHOWN), summary: summarize(HOURS.slice(0, HOURS_SHOWN), PLACE.timeZone) }} />],
    ["Extended", <ExtendedForecastView data={{ place: PLACE, periods: [], days: [
      { key: "mon", label: "MON", name: "Monday", shortForecast: "Showers And Thunderstorms", detailedForecast: "", isDaytime: true, highF: 78, lowF: 61 },
    ] } as never} />],
    ["Feels Like", <FeelsLikeView data={{ place: PLACE, actualF: 78, feelsLikeF: 80, windChillActive: false, heatIndexActive: true, advisory: "" }} />],
    ["Temperature Trend", <TemperatureTrendView data={{ place: PLACE, hours: HOURS.map((h) => ({ time: h.time, tempF: h.temperatureF })),
      currentF: 70, highF: 78, lowF: 58, trend: "falling", summary: "" }} />],
    ["Travel Cities", <TravelCitiesView data={{ place: PLACE, cities: [
      { name: "Denver", state: "CO", tempF: null, condition: null },
      { name: "Miami", state: "FL", tempF: 84, condition: "Thunderstorms" },
    ] }} />],
    ["Overnight", <OvernightForecastView data={{ place: PLACE, available: true, period: {
      name: "Tonight", temperatureF: 58, windDirText: "SW", windSpeedText: "5 to 10 mph", precipProbabilityPct: 30,
      shortForecast: "Chance Showers", detailedForecast: "A chance of showers.", isDaytime: false,
    } } as never} />],
    ["Precip Outlook", <PrecipOutlookView data={{ place: PLACE, maxPrecipPct: 40, summary: "Showers likely.",
      hours: [{ time: HOURS[0].time, precipPct: 40, forecast: "Chance Showers" }] } as never} />],
    ["Airport Delays", <AirportDelaysView data={{ place: PLACE, available: true, reason: "", fetchedAt: new Date(), delays: [
      { iata: "ATL", name: "Hartsfield-Jackson", kind: "ground-delay", reason: "weather", avgDelayMinutes: null, maxDelayMinutes: null, closureStart: null, closureReopen: null },
    ] } as never} />],
    ["Marine Forecast", <MarineView data={{ place: PLACE, zoneName: "Tampa Bay waters", reason: "", items: [
      { label: "In effect", text: "Small Craft Advisory until 7:00 PM EST." },
      { label: "Tonight", text: "South winds 5 to 10 knots. Bay and inland waters light chop." },
      { label: "Tides at St. Petersburg, Tampa Bay", text: "Low at 12:25 PM, minus 0.2 feet; high at 8:28 PM, 1.4 feet." },
    ] }} />],
    ["Unavailable", <SceneUnavailable title="Airport Delays" reason="No delays reported nationwide." />],
  ];
}

for (const [name, node] of views()) {
  test(`${name}: the region is named by the frame's heading, not a label of its own`, () => {
    const m = mount(node);
    try {
      const section = m.container.querySelector("section");
      assert.ok(section, "a section");
      assert.equal(section.getAttribute("aria-labelledby"), SCENE_TITLE_ID);
      assert.equal(section.getAttribute("aria-label"), null);
    } finally { m.unmount(); }
  });

  test(`${name}: no glyph reaches a screen reader`, () => {
    const m = mount(node);
    try {
      const heard = exposedText(m.container);
      assert.doesNotMatch(heard, /°|—|·|%|inHg|mm\/hr|\/hr|T-\u2060?Storms|\bmph\b|\bmi\b|\bft\b/, heard);
    } finally { m.unmount(); }
  });
}

for (const [name, node] of views()) {
  test(`${name}: each walkable item is its painted parts hidden, then one sentence`, () => {
    const m = mount(node);
    try {
      const items = [...m.container.querySelectorAll('[role="listitem"]')];
      for (const item of items) {
        const kids = [...item.children];
        const last = kids.pop()!;
        assert.equal(last.className, "sr-only");
        assert.ok(last.textContent!.trim().length > 0, "the sentence is not empty");
        for (const k of kids) assert.equal(k.getAttribute("aria-hidden"), "true", k.outerHTML.slice(0, 80));
      }
    } finally { m.unmount(); }
  });
}

test("Current Conditions says the wind and a missing value in words", () => {
  const m = mount(<CurrentConditionsView data={{ place: PLACE, observation: OBS }} />);
  try {
    const heard = exposedText(m.container);
    assert.match(heard, /Wind, southwest at 12 miles per hour\./);
    assert.match(heard, /Visibility, unavailable\./);
  } finally { m.unmount(); }
});

test("a city with no report says unavailable, not silence, and a reported one is said once", () => {
  const m = mount(<TravelCitiesView data={{ place: PLACE, cities: [
    { name: "Denver", state: "CO", tempF: null, condition: null },
    { name: "Miami", state: "FL", tempF: 84, condition: "Thunderstorms" },
  ] }} />);
  try {
    const heard = exposedText(m.container);
    assert.match(heard, /Denver CO unavailable unavailable/);
    assert.equal(heard.match(/84 degrees/g)?.length, 1, heard);
  } finally { m.unmount(); }
});

test("Overnight says the wind and the low in words, once", () => {
  const [, node] = views().find(([n]) => n === "Overnight")!;
  const m = mount(node);
  try {
    const heard = exposedText(m.container);
    assert.match(heard, /Wind, southwest at 5 to 10 miles per hour\./);
    assert.equal(heard.match(/58 degrees/g)?.length, 1, heard);
  } finally { m.unmount(); }
});

test("an empty scene says its title once: the frame's heading", () => {
  const m = mount(<SceneUnavailable title="Airport Delays" reason="No delays reported nationwide." />);
  try {
    assert.doesNotMatch(exposedText(m.container), /Airport Delays/);
  } finally { m.unmount(); }
});

test("an Extended Forecast with no days says so, in the same words as its narration", () => {
  const m = mount(<ExtendedForecastView data={{ place: PLACE, periods: [], days: [], title: "Extended Forecast" } as never} />);
  try {
    assert.equal(exposedText(m.container), `Extended Forecast for ${PLACE.name} is not available.`);
    assert.equal(m.container.querySelector('[role="list"], [role="listitem"]'), null, "no empty grid");
  } finally { m.unmount(); }
});

test("the heading that names every region says which place", () => {
  const m = mount(<WeatherscanFrame sceneTitle="Hourly Forecast" scenePlace="Testville" alertCount={0}><SceneUnavailable title="x" /></WeatherscanFrame>);
  try {
    const h2 = m.container.querySelector(`#${SCENE_TITLE_ID}`);
    assert.ok(h2, "the region's labelledby target exists");
    assert.equal(h2.textContent!.replace(/\s+/g, " ").trim(), "Hourly Forecast for Testville");
    assert.equal(m.container.querySelector("section")!.getAttribute("aria-labelledby"), SCENE_TITLE_ID);
  } finally { m.unmount(); }
});

test("SpokenItem hides text, fragments and components, not just elements", () => {
  const Cell = () => <b>78°</b>;
  const m = mount(
    <div role="list">
      <SpokenItem speech="78 degrees" focused={false} className="c">
        {"72°"}
        <>{"—"}</>
        <Cell />
        <i>T-Storms</i>
      </SpokenItem>
    </div>
  );
  try {
    assert.equal(exposedText(m.container), "78 degrees");
    assert.equal(m.container.querySelector("i")!.getAttribute("aria-hidden"), "true", "an element keeps its own place for the CSS");
  } finally { m.unmount(); }
});

const cases: Array<[string, said.Said, said.Said]> = [
  ["degrees", said.degrees(78), { text: "78°", speech: "78 degrees" }],
  ["missing degrees", said.degrees(null), { text: "—", speech: "unavailable" }],
  ["missing, with a reason", said.degrees(null, "not reported"), { text: "—", speech: "not reported" }],
  ["one mile", said.miles(1), { text: "1 mi", speech: "1 mile" }],
  ["minutes", said.minutes(41), { text: "41 min", speech: "41 minutes" }],
  ["pressure", said.inchesOfMercury(30.1), { text: "30.10 inHg", speech: "30.10 inches of mercury" }],
  ["compass wraps", said.compass(350), { text: "N", speech: "north" }],
  ["compass, negative", said.compass(-45), { text: "NW", speech: "northwest" }],
  ["calm", said.wind(0, 90), { text: "Calm", speech: "calm" }],
  ["variable", said.wind(6, null), { text: "6 mph", speech: "variable at 6 miles per hour" }],
  ["a gust no stronger is not a gust", said.wind(12, 225, 12), { text: "SW 12 mph", speech: "southwest at 12 miles per hour" }],
  ["untracked storm", said.motion(null, null), { text: "—", speech: "not yet known" }],
  ["stationary storm", said.motion(0, 90), { text: "Stationary", speech: "stationary" }],
  ["condition", said.condition("Chance Showers And Thunderstorms"),
    { text: "Chance Showers / T-\u2060Storms", speech: "Chance Showers And Thunderstorms" }],
  ["condition with", said.condition("Rain With Thunder"), { text: "Rain w/ Thunder", speech: "Rain With Thunder" }],
];
for (const [name, got, want] of cases) {
  test(`said: ${name}`, () => assert.deepEqual(got, want));
}

test("the hourly summary covers only the hours on screen, with when", () => {
  const shown = HOURS.slice(0, HOURS_SHOWN);
  assert.equal(
    summarize(shown, PLACE.timeZone),
    "Next 8 hours: high of 78 degrees at 3 PM, low of 61 degrees at 7 PM. Chance of precipitation is highest at 4 PM, 40 percent."
  );
  assert.equal(summarize([hour(0, 50), hour(1, 50)], PLACE.timeZone), "Next 2 hours: 50 degrees throughout. No chance of precipitation in these hours.");
  assert.equal(summarize([], PLACE.timeZone), "");
});

test("the trend summary says when the high and the low come", async () => {
  const ctx = {
    place: PLACE,
    weather: { getHourly: async () => HOURS, getObservation: async () => OBS },
  } as never;
  const r = await new TemperatureTrendScene().prepare(ctx);
  assert.equal(
    r.data.summary,
    "Temperature falling over the next 10 hours. Currently 78 degrees, with a high of 78 degrees at 3 PM and a low of 58 degrees at 9 PM."
  );
});
