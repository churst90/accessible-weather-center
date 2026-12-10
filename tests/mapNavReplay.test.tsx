// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { MapNavView } from "../src/ui/mapnav/MapNavView";
import { REPLAY_GROUP, replayWaitMs } from "../src/ui/mapnav/ReplayMode";
import { ARCHIVE_BASE, type ArchiveIO } from "../src/radar/level3/archive";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { KEY_LISTS } from "../src/a11y/keyHelp";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { StormScanner } from "../src/core/radar/StormScanner";
import type { RainViewerClient } from "../src/core/weather/RainViewerClient";
import type { WeatherService } from "../src/core/weather/WeatherService";
import type { Place } from "../src/core/types";

/**
 * Map Navigation's Replay mode, over the archive as the fixtures serve it:
 * the Paducah radar's two scans as the Mayfield tornado crossed.
 */

const PLACE: Place = { id: "home", name: "Mayfield", state: "KY", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const DIR = "tests/fixtures/level3";
const FILES = readdirSync(DIR);

const bucket: ArchiveIO = {
  async text(url) {
    const prefix = new URL(url).searchParams.get("prefix")!;
    return FILES.filter((f) => f.startsWith(prefix)).map((k) => `<Key>${k}</Key>`).join("");
  },
  async bytes(url) {
    return new Uint8Array(readFileSync(`${DIR}/${decodeURIComponent(url.slice(ARCHIVE_BASE.length + 1))}`));
  }
};
const offline: ArchiveIO = {
  text: async () => { throw new Error("offline"); },
  bytes: async () => { throw new Error("offline"); }
};
/** Never answers, to be cancelled. */
const slow: ArchiveIO = { text: () => new Promise(() => {}), bytes: () => new Promise(() => {}) };

interface Said { text: string; channel: string; group?: string; keep?: boolean }

/** Now's rain and a warning over the replay's town, which a replay must never say. */
const LIVE_RAIN = { band: "heavy", precipType: "rain", mmPerHour: 12 };
const LIVE_WARNING = {
  id: "w1", event: "Tornado Warning", headline: "Tornado Warning until 5 PM", description: "", instruction: null,
  severity: "Extreme", certainty: "Observed", urgency: "Immediate",
  sent: new Date(), effective: new Date(), expires: new Date(Date.now() + 3_600_000),
  polygon: [[-89.5, 36], [-87.5, 36], [-87.5, 37.5], [-89.5, 37.5], [-89.5, 36]], affectedZones: []
};

function mapNav(io: ArchiveIO, { live = false }: { live?: boolean } = {}) {
  const said: Said[] = [];
  const dropped: string[] = [];
  const announcer = {
    announce: (text: string, channel = "polite", opts: { group?: string; keep?: boolean } = {}) => { said.push({ text, channel, ...opts }); },
    drop: (g: string) => { dropped.push(g); },
    cancel() {}
  } as unknown as AnnouncementQueue;
  const scanner = {
    getSnapshot: () => ({ storms: [] }),
    subscribe: () => () => {},
    probeAt: () => ({ cell: live ? LIVE_RAIN : null, nearestStorm: null, stormDistanceMi: null })
  } as unknown as StormScanner;
  const weather = {
    getActiveAlerts: async () => (live ? [LIVE_WARNING] : []),
    getRadarSites: async () => [],
    reverseGeocode: () => new Promise(() => {})
  } as unknown as WeatherService;
  const rv = { getManifest: async () => ({ host: "", radar: { past: [], nowcast: [] } }) } as unknown as RainViewerClient;
  const settings = new SettingsStore();
  settings.update({ radarWording: "plain" });
  const busy: boolean[] = [];
  const view = (active: boolean) => (
    <MapNavView place={PLACE} stormScanner={scanner} rainviewer={rv} weather={weather}
      announcer={announcer} settings={settings} replayIO={io} onReplayBusy={(b) => busy.push(b)} active={active} />
  );
  const m = mount(view(true));
  return { m, said, dropped, busy, rerender: (active: boolean) => m.rerender(view(active)) };
}

function key(k: string, target: EventTarget = document.activeElement ?? document.body): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => { target.dispatchEvent(e); });
  return e;
}

const listbox = () => document.querySelector('[role="listbox"]') as HTMLElement;
const heading = () => document.querySelector("#mapnav-panel h3")?.textContent ?? "";

/** Settles until `ok`, as fixture files are read off the disk. */
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 200 && !ok(); i++) await settle();
  assert.ok(ok(), what);
}

async function intoReplay(io: ArchiveIO, opts: { live?: boolean } = {}) {
  const r = mapNav(io, opts);
  await settle();
  key("PageUp"); // From Storms, past the Grid Explorer.
  r.said.length = 0;
  key("PageUp");
  await settle();
  return r;
}

test("the past storms are listed, with what each lacks; nothing starts but by Enter", async () => {
  const { m, said, busy } = await intoReplay(bucket);
  try {
    assert.deepEqual(said.map((s) => s.text), ["Map navigation: Replay mode. No replay running."]);
    assertFocused(listbox());
    assert.equal(listbox().getAttribute("aria-label"), "Past storms");
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.getAttribute("aria-label"));
    assert.equal(options.length, 4);
    assert.equal(options[0], "Mayfield, Kentucky, December 10, 2021, from the Paducah radar.");
    assert.match(options[1]!, /^Rolling Fork, Mississippi, March 24, 2023, from the Jackson radar\. For this storm the archive has the radar's rotation and storm tracking, but not its tornado signatures or hail estimates\. The app still measures rotation and debris from the radar's pictures, and NOAA's mosaic gives hail and rotation near Rolling Fork\.$/);
    assert.equal(options[2], "Joplin, Missouri, May 22, 2011, from the Springfield radar. Radar data only; the app finds the storms itself. About 40 megabytes.");
    assert.equal(options[3], "Moore, Oklahoma, May 20, 2013, from the Oklahoma City radar. Radar data only; the app finds the storms itself. About 120 megabytes.");
    said.length = 0;
    key("End");
    assert.deepEqual(said, [], "the focused list reads its own option");
    assert.ok(busy.every((b) => !b), "nothing loading");
  } finally {
    m.unmount();
  }
});

test("a replay plays at once, as droppable speech that is never an alert, and steps back to read what was there", async () => {
  const { m, said, dropped, busy } = await intoReplay(bucket);
  try {
    key("Enter");
    assert.equal(said.at(-1)!.text, "Getting the archived scans for Mayfield, about 21 of them.");
    await until(() => said.some((s) => s.group === REPLAY_GROUP), "the first scan is narrated");
    const first = said.find((s) => s.group === REPLAY_GROUP)!;
    assert.equal(first.channel, "polite");
    assert.ok(!first.keep, "droppable");
    assert.match(first.text, /^Replay of Mayfield, December 10, 2021, from 9:23 PM, 2 scans from the Paducah radar\. Space pauses\. Replay, 9:23 PM\. Possible tornado/);
    assert.ok(said.every((s) => s.channel !== "alert"), "never the alert channel");
    assert.equal(busy.at(-1), true);
    await until(() => listbox()?.getAttribute("aria-label") === "Storms", "the replay's storms are listed");
    assertFocused(listbox(), "focus into the storms");
    assert.match(heading(), /^Replay of Mayfield, Kentucky: scan 1 of 2, 9:23 PM, playing, normal speed$/);

    said.length = 0;
    key(" ");
    assert.deepEqual(said.map((s) => s.text), ["Paused at 9:23 PM."]);
    assert.match(heading(), /paused/);

    said.length = 0;
    key(".");
    await until(() => said.length > 0, "the next scan");
    assert.equal(said[0].channel, "navigation");
    assert.match(said[0].text, /^Scan 2 of 2\. Replay, 9:29 PM\. .* End of the replay, 9:29 PM\. Space or less than to run it again, Escape to go back to live\.$/);

    said.length = 0;
    key(",");
    await until(() => said.length > 0, "back a scan");
    assert.match(said[0].text, /^Replay, scan 1 of 2\. Paducah radar, 9:23 PM scan: 34 storms; 3 rotating;/, "what was there, not what changed");
    said.length = 0;
    key(",");
    assert.match(said[0].text, /^The first scan\. Replay, scan 1 of 2\./);
    said.length = 0;
    key(">");
    await until(() => said.length > 0, "the furthest heard");
    assert.match(said[0].text, /^Replay, scan 2 of 2\. Paducah radar, 9:29 PM scan:/, "heard already: read, not narrated");

    said.length = 0;
    key("r", listbox());
    assert.match(said[0].text, /^Replay, 9:29 PM: /, "a readout says it's the replay's");
    said.length = 0;
    key("v", listbox());
    assert.doesNotMatch(said[0].text, /old|ago/, "the scan is as fresh as the replay's time");
    said.length = 0;
    key("c", listbox());
    assert.equal(said[0].text, "Replay, 9:29 PM: NOAA keeps the storm model's data only a day, so replays don't have it.");
    said.length = 0;
    key("w");
    assert.deepEqual(said.map((s) => s.text), ["Replay of Mayfield, Kentucky, December 10, 2021: scan 2 of 2, 9:29 PM, paused, normal speed."]);
    said.length = 0;
    key("]");
    key("]");
    key("[");
    assert.deepEqual(said.map((s) => s.text), [
      "Fast speed: the next scan after 4 seconds, or longer when there's more to say.",
      "Fast speed: the next scan after 4 seconds, or longer when there's more to say.",
      "Normal speed: the next scan after 8 seconds, or longer when there's more to say."
    ]);

    said.length = 0;
    key("Escape", listbox());
    assert.deepEqual(said.map((s) => s.text), ["Replay ended. Back to live. The map is back on Mayfield, and the Grid Explorer on Rain and snow."]);
    assert.deepEqual(dropped, [REPLAY_GROUP], "what it had queued goes with it");
    await settle();
    assert.equal(listbox().getAttribute("aria-label"), "Past storms");
    assertFocused(listbox(), "back on the list");
    assert.equal(busy.at(-1), false, "Escape is the app's again");
    assert.equal(heading(), "", "no replay left showing");
  } finally {
    m.unmount();
  }
});

test("a replay loading can be cancelled, one that can't load says so, and leaving Map Navigation ends one", async () => {
  {
    const { m, said, busy } = await intoReplay(slow);
    try {
      key("Enter");
      assert.equal(busy.at(-1), true);
      said.length = 0;
      key(".");
      assert.deepEqual(said, [], "keys don't queue behind the load");
      key("Escape");
      assert.deepEqual(said.map((s) => s.text), ["Cancelled."]);
      await settle();
      assertFocused(listbox());
      assert.equal(busy.at(-1), false);
    } finally {
      m.unmount();
    }
  }
  {
    const { m, said } = await intoReplay(offline);
    try {
      key("Enter");
      await until(() => said.some((s) => /couldn't/.test(s.text)), "the failure is said");
      assert.equal(said.at(-1)!.text, "The Mayfield replay couldn't be loaded: offline.");
      await settle();
      assert.equal(listbox().getAttribute("aria-label"), "Past storms", "still in the list");
    } finally {
      m.unmount();
    }
  }
  {
    const { m, said, dropped, rerender, busy } = await intoReplay(bucket);
    try {
      key("Enter");
      await until(() => said.some((s) => s.group === REPLAY_GROUP), "playing");
      said.length = 0;
      rerender(false);
      await settle();
      assert.ok(said.every((s) => !/Replay ended/.test(s.text)), "quietly");
      assert.deepEqual(dropped, [REPLAY_GROUP]);
      assert.equal(busy.at(-1), false);
    } finally {
      m.unmount();
    }
  }
});

test("a replay that loads after you've left the mode waits, silent, until you come back and press Space", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const held: ArchiveIO = { text: async (u) => { await gate; return bucket.text(u); }, bytes: bucket.bytes };
  const { m, said } = await intoReplay(held);
  try {
    key("Enter");
    key("PageDown"); // To the Grid Explorer while it loads.
    await settle();
    said.length = 0;
    await act(async () => { release(); });
    for (let i = 0; i < 40; i++) await settle();
    assert.ok(said.every((s) => s.group !== REPLAY_GROUP), "nothing narrated in another mode");
    assert.deepEqual(said, [], "nor anything else");
    key("PageUp");
    await settle();
    assert.match(said.at(-1)!.text, /Replay mode\. Replay of Mayfield, ready: 2 scans from the Paducah radar\. Space plays it\.$/);
    key(" ", document.getElementById("mapnav-panel")!);
    await until(() => said.some((s) => s.group === REPLAY_GROUP), "it plays");
    assert.match(said.find((s) => s.group === REPLAY_GROUP)!.text, /^Replay of Mayfield, December 10, 2021, from 9:23 PM, 2 scans/, "with its opening words");
  } finally {
    m.unmount();
  }
});

test("the pace waits on the words, never less than the speed's least", () => {
  assert.equal(replayWaitMs("short", "normal"), 8_000);
  assert.equal(replayWaitMs("x".repeat(360), "normal"), 20_000);
  assert.equal(replayWaitMs("x".repeat(30), "fast"), 4_000);
  assert.equal(replayWaitMs("x".repeat(360), "slow"), 30_000);
  assert.match(KEY_LISTS["mapnav-replay"].rows.map((r) => r.does).join(" "), /Stepping back reads what was there, not what changed/);
});

/** The map's text version. */
const mapText = () =>
  [...document.querySelectorAll("p.sr-only")].map((p) => p.textContent ?? "").find((t) => /radar map centered/i.test(t)) ?? "";
const labels = () => [...document.querySelectorAll("#mapnav-panel dt")].map((d) => d.textContent);

test("a replay loaded is what the map and the Grid Explorer show, with nothing of now's, until it ends", async () => {
  const { m, said } = await intoReplay(bucket, { live: true });
  try {
    assert.match(mapText(), /^Radar map centered on your location/);
    key("Enter");
    await until(() => listbox()?.getAttribute("aria-label") === "Storms", "the replay's storms are listed");
    key(" ");
    await until(() => /the 9:23 PM scan/.test(mapText()), "the map shows the replay's scan");
    const map = mapText();
    assert.match(map, /^Replay of Mayfield, Kentucky, December 10, 2021: radar map centered on Mayfield, with rings/);
    assert.match(map, /Showing reflectivity from the Paducah radar, the 9:23 PM scan\./);
    assert.doesNotMatch(map, /\bold\b|Warning areas|Storm markers|RainViewer/, "nothing of now's");

    // The Grid Explorer: the replay's time, its radar, its town.
    said.length = 0;
    key("PageDown");
    await settle();
    assert.match(
      said[0].text,
      /Grid Explorer mode\. Each press moves \d+ miles?\. Reading the Mayfield replay, paused at 9:23 PM\. Home goes to Mayfield\. Rain and snow isn't archived, so L leaves it out\. Live alerts still speak\. Escape in Replay mode goes back to live\.$/
    );
    assert.ok(labels().includes("Replay") && !labels().includes("Precipitation") && !labels().includes("Alerts Here"), "the rows are the replay's");
    said.length = 0;
    key("ArrowUp");
    await until(() => said.some((s) => /\d+ dBZ/.test(s.text)), "the replay's value");
    for (const s of said) {
      assert.match(s.text, /^Replay: /, "every read says it's the replay's");
      assert.doesNotMatch(s.text, /Heavy rain|Tornado Warning|\bold\b/i, "nothing of now's");
    }
    said.length = 0;
    key("Enter");
    await until(() => said.some((s) => /Paducah radar/.test(s.text)), "the full read");
    assert.match(said.at(-1)!.text, /^Replay, 9:23 PM\. /);
    assert.doesNotMatch(said.at(-1)!.text, /Heavy rain|alert|Tornado Warning|ago/i, "nothing of now's, and no age");
    said.length = 0;
    key("L");
    await until(() => said.some((s) => /Mayfield replay's 9:23 PM scan from the Paducah radar/.test(s.text)), "velocity, the replay's");
    assert.match(said[0].text, /^Velocity, 2 of 4/, "Rain and snow isn't among them");
    said.length = 0;
    key("L", document.body);
    key("L", document.body);
    key("L", document.body);
    assert.match(said.at(-1)!.text, /^Reflectivity, 1 of 4/, "round past correlation, not to Rain and snow");
    said.length = 0;
    key(">");
    assert.deepEqual(said.map((s) => s.text), ["Replay: Already the replay's latest scan."]);

    // Elsewhere, the map's note says it's the replay; the replay moving on moves the map.
    key("PageUp");
    said.length = 0;
    key("PageUp");
    await settle();
    assert.match(said[0].text, /The map is showing the Mayfield replay's reflectivity\.$/);
    assert.match(document.querySelector(".ws-map-nav-layer-note")!.textContent!, /^The map is showing the Mayfield replay's reflectivity from the Paducah radar, 9:23 PM\./);
    key("PageDown");
    await settle();
    key(".");
    await until(() => /the 9:29 PM scan/.test(mapText()), "the map follows the replay");

    // Ended: all of it is now's again.
    said.length = 0;
    key("Escape", listbox());
    await settle();
    assert.match(mapText(), /^Radar map centered on your location/);
    said.length = 0;
    key("PageDown");
    await settle();
    assert.doesNotMatch(said[0].text, /Replay/);
    said.length = 0;
    key("ArrowUp");
    assert.doesNotMatch(said[0].text, /^Replay/);
    assert.match(said[0].text, /Tornado Warning/, "now's warning is read again");
  } finally {
    m.unmount();
  }
});
