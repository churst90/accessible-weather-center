import { test } from "node:test";
import assert from "node:assert/strict";
import { PlacesStore, defaultPlaces, SETUP_PENDING_ID } from "../src/core/places/PlacesStore";
import type { Place } from "../src/core/types";

/**
 * Minimal localStorage stand-in. PlacesStore feature-detects the global and
 * no-ops without it, so these tests install one to exercise the real
 * persist/load paths.
 */
function installStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    }
  };
  return map;
}

const KEY = "awc.places.v1";

const NASHVILLE: Place = {
  id: "zip_37201",
  name: "Nashville",
  state: "TN",
  coord: { lat: 36.1665, lon: -86.7844 }
};

test("the seed list is a placeholder, not a real city", () => {
  const seed = defaultPlaces();
  assert.equal(seed.length, 1, "exactly one placeholder");
  assert.equal(seed[0].id, SETUP_PENDING_ID);
  // The regression this guards: a hard-coded home meant every new user, and
  // every visitor to the web build, started in the author's hometown.
  assert.equal(seed[0].state, "");
});

test("empty storage reports first run", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  assert.equal(store.isFirstRun(), true);
});

test("first run does not persist the placeholder", () => {
  const map = installStorage();
  new PlacesStore(defaultPlaces());
  // If construction wrote the seed, the next launch would look configured
  // and the setup prompt would never appear again.
  assert.equal(map.has(KEY), false);
});

test("completeFirstRun replaces the placeholder and marks home", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);

  assert.equal(store.isFirstRun(), false);
  assert.equal(store.list().length, 1, "placeholder is gone");
  assert.equal(store.list()[0].id, NASHVILLE.id);
  assert.equal(store.home()?.name, "Nashville");
  assert.equal(store.home()?.isHome, true);
  assert.ok(
    !store.list().some((p) => p.id === SETUP_PENDING_ID),
    "placeholder must not survive setup"
  );
});

test("completeFirstRun notifies subscribers so pollers re-point", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  let seen: readonly Place[] | null = null;
  store.subscribe((list) => { seen = list; });
  store.completeFirstRun(NASHVILLE);
  assert.ok(seen, "subscriber fired");
  assert.equal(seen![0].name, "Nashville");
});

test("a completed setup survives a reload and is not a first run", () => {
  const map = installStorage();
  new PlacesStore(defaultPlaces()).completeFirstRun(NASHVILLE);
  assert.ok(map.has(KEY), "setup persisted");

  const reloaded = new PlacesStore(defaultPlaces());
  assert.equal(reloaded.isFirstRun(), false);
  assert.equal(reloaded.home()?.name, "Nashville");
});

test("upsert during first run completes setup instead of appending", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  // The Favorites ZIP field is the other way into the store; it must not
  // leave the placeholder behind as a second, unusable "location".
  store.upsert(NASHVILLE);
  assert.equal(store.isFirstRun(), false);
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].id, NASHVILLE.id);
  assert.equal(store.home()?.isHome, true);
});

test("upsert after setup appends normally", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  store.upsert({ id: "zip_37403", name: "Chattanooga", state: "TN", coord: { lat: 35.05, lon: -85.31 } });
  assert.equal(store.list().length, 2);
  assert.equal(store.home()?.name, "Nashville", "home unchanged by a plain add");
});

// ─── After setup: the list the user edits ───
//
// Mutation testing scored the store at 42%. Everything past first run
// (replacing, removing, re-homing, what gets saved and what a corrupt save
// does) could be broken without a test noticing.

const place = (id: string, extra: Partial<Place> = {}): Place =>
  ({ id, name: id, state: "TN", coord: { lat: 36, lon: -86 }, ...extra });

/** A configured store holding home `a`, then `b` and `c`, with its saves visible. */
function configured() {
  const storage = installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(place("a"));
  store.upsert(place("b"));
  store.upsert(place("c"));
  const saved = () => JSON.parse(storage.get(KEY)!) as Place[];
  const homes = () => store.list().filter((p) => p.isHome).map((p) => p.id);
  return { store, storage, saved, homes };
}

test("upsert with a known id replaces it in place, and saves", () => {
  const { store, saved } = configured();
  store.upsert(place("b", { name: "Renamed" }));
  assert.deepEqual(store.list().map((p) => p.name), ["a", "Renamed", "c"]);
  assert.deepEqual(saved().map((p) => p.name), ["a", "Renamed", "c"]);
});

test("byId finds a place, or nothing", () => {
  const { store } = configured();
  assert.equal(store.byId("c")?.id, "c");
  assert.equal(store.byId("zzz"), undefined);
});

test("home is the flagged place, else the first one", () => {
  const storage = installStorage();
  storage.set(KEY, JSON.stringify([place("x"), place("y", { isHome: true })]));
  assert.equal(new PlacesStore(defaultPlaces()).home()?.id, "y");
  storage.set(KEY, JSON.stringify([place("x"), place("y")]));
  assert.equal(new PlacesStore(defaultPlaces()).home()?.id, "x");
});

test("setHome moves the flag, keeps one home, and saves", () => {
  const { store, saved, homes } = configured();
  let told = 0;
  store.subscribe(() => told++);
  store.setHome("c");
  assert.deepEqual(homes(), ["c"]);
  assert.deepEqual(saved().filter((p) => p.isHome).map((p) => p.id), ["c"]);
  assert.equal(told, 1);
});

test("setHome with an unknown id changes nothing and tells no one", () => {
  const { store, storage, homes } = configured();
  const before = storage.get(KEY);
  let told = 0;
  store.subscribe(() => told++);
  store.setHome("zzz");
  assert.deepEqual(homes(), ["a"], "an unknown id must not clear the real home");
  assert.equal(storage.get(KEY), before);
  assert.equal(told, 0);
});

test("removing a place saves and tells subscribers", () => {
  const { store, saved, homes } = configured();
  let told: string[] = [];
  store.subscribe((ps) => (told = ps.map((p) => p.id)));
  store.remove("b");
  assert.deepEqual(store.list().map((p) => p.id), ["a", "c"]);
  assert.deepEqual(saved().map((p) => p.id), ["a", "c"]);
  assert.deepEqual(told, ["a", "c"]);
  assert.deepEqual(homes(), ["a"], "removing a favorite leaves home alone");
});

test("removing home promotes the first remaining place", () => {
  const { store, saved, homes } = configured();
  store.remove("a");
  assert.deepEqual(homes(), ["b"]);
  assert.equal(saved()[0].isHome, true, "the promotion must be saved");
  store.remove("b");
  store.remove("c");
  assert.deepEqual(store.list(), [], "removing the last place leaves an empty list, not a crash");
});

test("removing a non-home place never creates a second home", () => {
  const { store, homes } = configured();
  store.setHome("c");
  store.remove("a");
  assert.deepEqual(homes(), ["c"]);
});

test("unsubscribing stops updates", () => {
  const { store } = configured();
  let told = 0;
  const off = store.subscribe(() => told++);
  off();
  store.upsert(place("d"));
  assert.equal(told, 0);
});

test("the cached NWS grid is not saved, everything else is", () => {
  const { store, saved } = configured();
  store.upsert(place("b", {
    nwsGrid: { office: "OHX", gridX: 50, gridY: 57 } as Place["nwsGrid"],
    timeZone: "America/Chicago"
  }));
  const b = saved().find((p) => p.id === "b")!;
  assert.equal("nwsGrid" in b, false);
  assert.equal(b.timeZone, "America/Chicago");
  assert.ok(store.byId("b")!.nwsGrid, "the live copy keeps its grid");
});

test("a corrupt or empty save is treated as a fresh install", () => {
  for (const raw of ["{not json", "[]", '{"id":"a"}', "", "null"]) {
    const storage = installStorage({ [KEY]: raw });
    const store = new PlacesStore(defaultPlaces());
    assert.equal(store.isFirstRun(), true, `stored ${JSON.stringify(raw)}`);
    assert.equal(store.list()[0].id, SETUP_PENDING_ID);
    assert.equal(storage.get(KEY), raw, "loading must not rewrite storage");
  }
});

test("a full disk does not stop the change taking effect", () => {
  const { store, storage } = configured();
  (globalThis as { localStorage: { setItem: unknown } }).localStorage.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  let told = 0;
  store.subscribe(() => told++);
  store.upsert(place("d"));
  assert.equal(store.byId("d")?.id, "d");
  assert.equal(told, 1);
  assert.equal((JSON.parse(storage.get(KEY)!) as Place[]).length, 3);
});

test("without localStorage the store still works, in memory", () => {
  const g = globalThis as { localStorage?: unknown };
  delete g.localStorage;
  const store = new PlacesStore(defaultPlaces());
  assert.equal(store.isFirstRun(), true);
  store.completeFirstRun(place("a"));
  store.upsert(place("b"));
  assert.deepEqual(store.list().map((p) => p.id), ["a", "b"]);
  installStorage();
});

test("the placeholder sits on the map's center and is home", () => {
  const [p] = defaultPlaces();
  assert.equal(p.name, "Location not set", "what is spoken before setup");
  assert.deepEqual(p.coord, { lat: 39.8283, lon: -98.5795 });
  assert.equal(p.isHome, true);
  assert.notEqual(defaultPlaces(), defaultPlaces(), "each call gets its own list");
});

test("re-saving the first place replaces it rather than adding a copy", () => {
  // Home sits at index 0, and it is the place most often re-saved (its
  // time zone is backfilled after load).
  const { store, homes } = configured();
  store.upsert(place("a", { isHome: true, timeZone: "America/Chicago" }));
  assert.deepEqual(store.list().map((p) => p.id), ["a", "b", "c"]);
  assert.equal(store.home()?.timeZone, "America/Chicago");
  assert.deepEqual(homes(), ["a"]);
});

test("removing an id that is not there changes nothing", () => {
  const { store, homes } = configured();
  store.remove("zzz");
  assert.deepEqual(store.list().map((p) => p.id), ["a", "b", "c"]);
  assert.deepEqual(homes(), ["a"]);
});

test("warnings for a favorite are off until turned on, and the choice persists", () => {
  const map = installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  const knox: Place = { id: "zip_37902", name: "Knoxville", state: "TN", coord: { lat: 35.96, lon: -83.92 } };
  store.upsert(knox);
  assert.equal(store.byId(knox.id)!.watchAlerts, undefined, "a new favorite starts off");
  let notified = 0;
  store.subscribe(() => notified++);
  store.patch(knox.id, { watchAlerts: true });
  assert.equal(store.byId(knox.id)!.watchAlerts, true);
  assert.equal(notified, 1, "subscribers hear it, so the favorites watcher re-syncs");
  const saved = JSON.parse(map.get(KEY)!) as Place[];
  assert.equal(saved.find((p) => p.id === knox.id)!.watchAlerts, true);
  store.patch(knox.id, { watchAlerts: false });
  assert.equal(new PlacesStore(defaultPlaces()).byId(knox.id)!.watchAlerts, false, "restored off after a restart");
  store.patch("nowhere", { watchAlerts: true });
  assert.equal(notified, 2, "an unknown id changes nothing");
});

test("watchDiscussions is its own switch, kept across a restart", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  const knox: Place = { id: "zip_37902", name: "Knoxville", state: "TN", coord: { lat: 35.96, lon: -83.92 } };
  store.upsert(knox);
  let notified = 0;
  store.subscribe(() => notified++);
  store.patch(knox.id, { watchDiscussions: true });
  assert.equal(store.byId(knox.id)!.watchDiscussions, true);
  assert.equal(store.byId(knox.id)!.watchAlerts, undefined, "warnings stay as they were");
  assert.equal(notified, 1);
  assert.equal(new PlacesStore(defaultPlaces()).byId(knox.id)!.watchDiscussions, true, "restored after a restart");
  store.patch("nowhere", { watchDiscussions: true });
  assert.equal(notified, 1, "an unknown id changes nothing");
});

test("watchAfd is its own switch, home's too, kept across a restart", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  const knox: Place = { id: "zip_37902", name: "Knoxville", state: "TN", coord: { lat: 35.96, lon: -83.92 } };
  store.upsert(knox);
  let notified = 0;
  store.subscribe(() => notified++);
  store.patch(knox.id, { watchAfd: true });
  const home = store.list().find((p) => p.isHome)!;
  store.patch(home.id, { watchAfd: true });
  assert.equal(store.byId(knox.id)!.watchAfd, true);
  assert.equal(store.byId(knox.id)!.watchDiscussions, undefined, "discussions stay as they were");
  assert.equal(notified, 2);
  const restored = new PlacesStore(defaultPlaces());
  assert.equal(restored.byId(knox.id)!.watchAfd, true, "restored after a restart");
  assert.equal(restored.byId(home.id)!.watchAfd, true);
  store.patch("nowhere", { watchAfd: true });
  assert.equal(notified, 2, "an unknown id changes nothing");
});

test("a place's name is kept over a restart and when its ZIP is added again", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  const knox: Place = { id: "zip_37902", name: "Knoxville", state: "TN", coord: { lat: 35.96, lon: -83.92 } };
  store.upsert(knox);
  store.patch(knox.id, { label: "Mom's house", watchAlerts: true });
  store.upsert(knox);
  assert.equal(store.byId(knox.id)!.label, "Mom's house");
  assert.equal(store.byId(knox.id)!.watchAlerts, true, "the switches stay too");
  assert.equal(new PlacesStore(defaultPlaces()).byId(knox.id)!.label, "Mom's house");
  store.patch(knox.id, { label: undefined });
  assert.equal("label" in new PlacesStore(defaultPlaces()).byId(knox.id)!, false, "cleared for good");
});

test("adding home's ZIP again leaves it home", () => {
  installStorage();
  const store = new PlacesStore(defaultPlaces());
  store.completeFirstRun(NASHVILLE);
  const home = store.list().find((p) => p.isHome)!;
  const { isHome: _home, ...again } = home;
  store.upsert(again);
  assert.equal(store.byId(home.id)!.isHome, true);
});

test("a stored name that isn't text, or is far too long, is made safe", () => {
  const map = installStorage();
  map.set(KEY, JSON.stringify([
    { ...NASHVILLE, isHome: true, label: 7 },
    { ...NASHVILLE, id: "b", isHome: false, label: "  Lake   house  " },
    { ...NASHVILLE, id: "c", isHome: false, label: "x".repeat(500) }
  ]));
  const [a, b, c] = new PlacesStore(defaultPlaces()).list();
  assert.equal(a.label, undefined);
  assert.equal(b.label, "Lake house");
  assert.equal(c.label!.length, 40);
});

test("patching a place that was removed doesn't bring it back", () => {
  const { store } = configured();
  store.remove("b");
  store.patch("b", { timeZone: "America/Chicago" });
  assert.deepEqual(store.list().map((p) => p.id), ["a", "c"]);
});
