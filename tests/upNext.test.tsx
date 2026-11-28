// Import the DOM shim before anything that touches React or `document`.
import { act, mount, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SceneScheduler } from "../src/core/scenes/SceneScheduler";
import { UpNextScene, type UpNextData } from "../src/core/scenes/scenes/UpNextScene";
import { UpNextView } from "../src/ui/scenes/UpNextView";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { Scene, SceneContext, RenderedScene } from "../src/core/scenes/Scene";
import type { Place } from "../src/core/types";
import type { WeatherService } from "../src/core/weather/WeatherService";
import { getSceneBackground } from "../src/core/settings/backgroundCatalog";
import { productAvailability } from "../src/devices";
import { SettingsStore } from "../src/core/settings/SettingsStore";

/**
 * Up Next: the next few products in the rotation, as the scheduler will
 * actually reach them.
 */

const PLACE: Place = { id: "p1", name: "Testville", coord: { lat: 36, lon: -82 }, isHome: true };
const CTX: SceneContext = { place: PLACE, weather: {} as WeatherService };

function scene(id: string, title = id.toUpperCase(), empty = false): Scene {
  return {
    id, title, defaultHoldMs: 50,
    async prepare(): Promise<RenderedScene> {
      return { id, title, data: {}, speech: title, holdMs: 50, empty };
    },
  };
}

async function upNextAfter(scenes: Scene[], enabled: (id: string) => boolean = () => true) {
  const sched = new SceneScheduler([new UpNextScene(), ...scenes], CTX, enabled);
  sched.setAutoCycle(false);
  await sched.start();
  const cur = sched.getCurrent()!;
  sched.stop();
  return cur as RenderedScene<UpNextData>;
}

test("Up Next lists the next three scenes the rotation will show, and says so", async () => {
  const cur = await upNextAfter([scene("a"), scene("b"), scene("c"), scene("d")]);
  assert.deepEqual(cur.data.titles, ["A", "B", "C"]);
  assert.equal(cur.speech, "Up next: A, B, and C.");
});

test("a scene switched off in Settings is not coming up", async () => {
  const cur = await upNextAfter([scene("a"), scene("b"), scene("c")], (id) => id !== "b");
  assert.deepEqual(cur.data.titles, ["A", "C"]);
  assert.equal(cur.speech, "Up next: A and C.");
});

test("it stops before coming back round to itself", async () => {
  const cur = await upNextAfter([scene("a")]);
  assert.deepEqual(cur.data.titles, ["A"]);
});

test("with nothing else on, it is an empty scene, which the loop passes over", async () => {
  const cur = await upNextAfter([scene("a")], (id) => id === "upnext");
  assert.deepEqual(cur.data.titles, []);
  assert.equal(cur.empty, true);
  assert.equal(cur.speech, "Nothing else is in the rotation.");
});

test("a scene that came up empty last time round is left out, as the loop will pass it again", async () => {
  const sched = new SceneScheduler(
    [new UpNextScene(), scene("a"), scene("alerts", "Alerts", true), scene("b")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  assert.deepEqual((sched.getCurrent()!.data as UpNextData).titles, ["A", "Alerts", "B"], "not seen yet: listed");
  await sched.next(); // a
  await sched.next(); // alerts, empty, shown because asked for
  await sched.next(); // b
  await sched.next(); // round to Up Next
  assert.equal(sched.getCurrent()!.id, "upnext");
  assert.deepEqual((sched.getCurrent()!.data as UpNextData).titles, ["A", "B"]);
  sched.stop();
});

test("the view reads each coming scene in order, and the arrows walk them", () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const m = mount(
    <AnnouncerContext.Provider value={announcer}>
      <UpNextView data={{ place: PLACE, titles: ["Local Forecast", "Local Radar", "Extended Forecast"] }} />
    </AnnouncerContext.Provider>
  );
  try {
    const read = [...m.container.querySelectorAll('[role="listitem"] .sr-only')].map((e) => e.textContent);
    assert.deepEqual(read, ["Next: Local Forecast.", "Then: Local Radar.", "Then: Extended Forecast."]);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })); });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })); });
    assert.match(said[said.length - 1], /^Then: Local Radar\./);
  } finally {
    m.unmount();
  }
});

test("it is the Weatherscan Local's, on its own plate, and off until switched on", () => {
  assert.equal(productAvailability("weatherscan-local", "upnext"), "optional");
  assert.equal(getSceneBackground("weatherscan-local", "upnext"), "/assets/devices/weatherscan-local/backgrounds/neighborhood/upnext.webp");
  assert.equal(new SettingsStore().isFlavorEnabled("upnext"), false);
});

test("a scene that can tell it has nothing to show is left out from the first pass, and back as soon as it has", async () => {
  let alerts = 0;
  const alertsScene: Scene = {
    ...scene("alerts", "Active Alerts", false),
    async isEmpty() { return alerts === 0; },
  };
  const sched = new SceneScheduler([new UpNextScene(), alertsScene, scene("a"), scene("b")], CTX);
  sched.setAutoCycle(false);
  await sched.start();
  assert.deepEqual((sched.getCurrent()!.data as UpNextData).titles, ["A", "B"], "no alerts: not coming up");
  alerts = 1;
  for (let i = 0; i < 3; i++) await sched.next();
  await sched.next();
  assert.equal(sched.getCurrent()!.id, "upnext");
  assert.deepEqual((sched.getCurrent()!.data as UpNextData).titles, ["Active Alerts", "A", "B"], "an alert in effect: coming up");
  sched.stop();
});
