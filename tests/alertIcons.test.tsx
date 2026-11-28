import { mount as mountBare, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { AlertsView } from "../src/ui/scenes/AlertsView";
import { alertIconName, alertIconSrc, setAlertIconBase } from "../src/ui/weatherscan/alertIcons";
import { DEVICES } from "../src/devices/registry";
import type { Place, WeatherAlert } from "../src/core/types";

const IS2 = "/assets/shared/icons/42x42sa";

// Real NWS event names, including the 2024-25 renames (Extreme Heat, Cold
// Weather Advisory, Extreme Cold), and the ones whose words overlap.
const TABLE: [string, string | null][] = [
  ["Tornado Warning", "alerttornado"],
  ["Tornado Watch", "alerttornado"],
  ["Severe Thunderstorm Warning", "alerttstorm"],
  ["Severe Thunderstorm Watch", "alerttstorm"],
  ["Hurricane Warning", "alerthurricane"],
  ["Inland Hurricane Watch", "alerthurricane"],
  ["Typhoon Warning", "alerthurricane"],
  ["Hurricane Force Wind Warning", "alertwindy"],
  ["Tropical Storm Warning", "alerttropicalstorm"],
  ["Inland Tropical Storm Watch", "alerttropicalstorm"],
  ["Storm Surge Warning", "alertflood"],
  ["Flash Flood Warning", "alertflood"],
  ["Flood Advisory", "alertflood"],
  ["Coastal Flood Watch", "alertflood"],
  ["Lakeshore Flood Advisory", "alertflood"],
  ["Winter Storm Warning", "alertsnow"],
  ["Winter Weather Advisory", "alertsnow"],
  ["Blizzard Warning", "alertsnow"],
  ["Lake Effect Snow Warning", "alertsnow"],
  ["Snow Squall Warning", "alertsnow"],
  ["Ice Storm Warning", "alerticy"],
  ["Freezing Rain Advisory", "alerticy"],
  ["Heavy Freezing Spray Warning", "alerticy"],
  ["Freezing Fog Advisory", "alertfog"],
  ["Dense Fog Advisory", "alertfog"],
  ["Marine Dense Fog Advisory", "alertfog"],
  ["Freeze Warning", "alertfreeze"],
  ["Hard Freeze Watch", "alertfreeze"],
  ["Frost Advisory", "alertfrost"],
  ["Wind Chill Warning", "alertcold"],
  ["Cold Weather Advisory", "alertcold"],
  ["Extreme Cold Warning", "alertcold"],
  ["Excessive Heat Warning", "alertheat"],
  ["Extreme Heat Warning", "alertheat"],
  ["Heat Advisory", "alertheat"],
  ["Red Flag Warning", "alertfire"],
  ["Fire Weather Watch", "alertfire"],
  ["Fire Warning", "alertfire"],
  ["Extreme Fire Danger", "alertfire"],
  ["Dense Smoke Advisory", "alertsmoke"],
  ["Air Quality Alert", "alertpollution"],
  ["Air Stagnation Advisory", "alertpollution"],
  ["Ashfall Warning", "alertash"],
  ["Blowing Dust Advisory", "alertdust"],
  ["Dust Storm Warning", "alertdust"],
  ["Avalanche Warning", "alertavalanche"],
  ["Earthquake Warning", "alertearthquake"],
  ["High Wind Warning", "alertwindy"],
  ["Wind Advisory", "alertwindy"],
  ["Extreme Wind Warning", "alertwindy"],
  ["Lake Wind Advisory", "alertwindy"],
  ["Gale Warning", "alertwindy"],
  ["Storm Warning", "alertwindy"],
  // No glyph fits: better none than a wrong one.
  ["Special Weather Statement", null],
  ["Tsunami Warning", null],
  ["Small Craft Advisory", null],
  ["High Surf Advisory", null],
  ["Hydrologic Outlook", null],
  ["Child Abduction Emergency", null],
];

test("each NWS event gets the glyph for its hazard, or none", () => {
  for (const [event, want] of TABLE) assert.equal(alertIconName(event), want, event);
});

test("only the IntelliStar 2 draws alert icons", () => {
  for (const d of DEVICES) {
    assert.equal(d.visuals.alertIconSet, d.id === "intellistar2" ? IS2 : undefined, d.id);
  }
  assert.equal(alertIconSrc("Tornado Warning", false, null), null);
});

test("reduced motion gets the set's still, never the animation", () => {
  assert.equal(alertIconSrc("Tornado Warning", false, IS2), `${IS2}/alerttornado.webp`);
  assert.equal(alertIconSrc("Tornado Warning", true, IS2), "/assets/shared/icons/stills/42x42sa/alerttornado.png");
});

const ASSETS = path.resolve(import.meta.dirname ?? __dirname, "..", "assets");
test("every alert icon and still is on disk", { skip: !existsSync(path.join(ASSETS, "shared/icons/stills/42x42sa")) && "media library or its stills not present (scripts/build-icon-stills.py)" }, () => {
  const missing: string[] = [];
  for (const [event, want] of TABLE) {
    if (!want) continue;
    for (const reduced of [false, true]) {
      const url = alertIconSrc(event, reduced, IS2)!;
      if (!existsSync(path.join(ASSETS, url.replace(/^\/assets\//, "")))) missing.push(url);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

// ─── The Alerts scene ───

const PLACE = { id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true, timeZone: "America/New_York" } as Place;
const at = new Date(Date.UTC(2026, 10, 28, 18));
const ALERT = {
  id: "a1", event: "Tornado Warning", headline: "Tornado Warning until 2 PM", description: "", instruction: null,
  severity: "Extreme", certainty: "Observed", urgency: "Immediate", sent: at, effective: at, expires: at,
} as WeatherAlert;

function mount(node: React.ReactElement) {
  return mountBare(<AnnouncerContext.Provider value={new AnnouncementQueue()}>{node}</AnnouncerContext.Provider>);
}

test("the icon is decorative and the event name is still the text", () => {
  setAlertIconBase(IS2);
  try {
    const m = mount(<AlertsView data={{ place: PLACE, alerts: [ALERT] }} />);
    const img = m.container.querySelector(".ws-list-row img")!;
    assert.ok(img, "the IntelliStar 2 shows an icon");
    assert.equal(img.getAttribute("alt"), "");
    assert.equal(img.getAttribute("aria-hidden"), "true");
    assert.equal(m.container.querySelector(".ws-list-row-name")!.textContent, "Tornado Warning");
    m.unmount();
  } finally {
    setAlertIconBase(null);
  }
});

test("a unit without alert icons shows none", () => {
  setAlertIconBase(null);
  const m = mount(<AlertsView data={{ place: PLACE, alerts: [ALERT] }} />);
  assert.equal(m.container.querySelector(".ws-list-row img"), null);
  m.unmount();
});
