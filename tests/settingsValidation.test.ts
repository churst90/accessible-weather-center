import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, SettingsStore, validatePatch } from "../src/core/settings/SettingsStore";

/**
 * The store refuses a value it can't use, one setting at a time.
 *
 * A stored scene length of 0 froze the loop; a volume of 40, a percentage
 * where a fraction belongs, clipped every sound. Neither came from the
 * panel, whose controls can't produce them: they came from a settings file
 * edited by hand or written by an older version.
 */

function withStorage(stored: unknown, body: () => void): void {
  const g = globalThis as { localStorage?: unknown };
  const real = g.localStorage;
  const data = new Map<string, string>();
  if (stored !== undefined) data.set("awc.settings.v1", typeof stored === "string" ? stored : JSON.stringify(stored));
  g.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
  try { body(); } finally { g.localStorage = real; }
}

/** console.warn is the store's report of a refusal; keep test output quiet. */
function quietly<T>(body: () => T): T {
  const warn = console.warn;
  console.warn = () => {};
  try { return body(); } finally { console.warn = warn; }
}

test("a bad stored value falls back to its default, and the good ones stay", () => {
  withStorage({ sceneLength: 0, musicVolume: 40, alertVolume: 0.3, theme: "nope", narrator: "allan-jackson", autoCycle: "yes" }, () => {
    const s = new SettingsStore().get();
    assert.equal(s.sceneLength, DEFAULT_SETTINGS.sceneLength);
    assert.equal(s.musicVolume, DEFAULT_SETTINGS.musicVolume);
    assert.equal(s.theme, DEFAULT_SETTINGS.theme);
    assert.equal(s.autoCycle, DEFAULT_SETTINGS.autoCycle);
    assert.equal(s.alertVolume, 0.3);
    assert.equal(s.narrator, "allan-jackson");
  });
});

test("a retired theme is migrated before it is checked", () => {
  withStorage({ theme: "classic90s" }, () => {
    assert.equal(new SettingsStore().get().theme, "ws4000-v2");
  });
});

test("the radars' detections, once under the storms switch, keep it: off stays off, on or unset is on", () => {
  const radar = (stored: Record<string, unknown>) => {
    let got: boolean[] = [];
    withStorage(stored, () => {
      const s = new SettingsStore().get();
      got = [s.radarNowcasts, s.radarDetections];
    });
    return got;
  };
  assert.deepEqual(radar({ radarNowcasts: false }), [false, false]);
  assert.deepEqual(radar({ radarNowcasts: true }), [true, true]);
  assert.deepEqual(radar({}), [true, true]);
  assert.deepEqual(radar({ radarNowcasts: false, radarDetections: true }), [false, true], "a choice made since is kept");
});

test("a stored file that isn't settings at all gives the defaults", () => {
  for (const raw of ["null", "5", "{not json"]) {
    withStorage(raw, () => {
      assert.deepEqual(new SettingsStore().get(), DEFAULT_SETTINGS, raw);
    });
  }
});

test("update keeps the valid part of a patch and tells no one about the rest", () => {
  withStorage(undefined, () => {
    const store = new SettingsStore();
    let calls = 0;
    store.subscribe(() => calls++);
    calls = 0;
    quietly(() => store.update({ nwrVolume: 0.5, postNarrationDelay: 99 }));
    assert.equal(store.get().nwrVolume, 0.5);
    assert.equal(store.get().postNarrationDelay, DEFAULT_SETTINGS.postNarrationDelay);
    assert.equal(calls, 1);
    quietly(() => store.update({ mapGridStepMi: 7 }));
    assert.equal(store.get().mapGridStepMi, DEFAULT_SETTINGS.mapGridStepMi);
    assert.equal(calls, 1, "an all-invalid patch changes nothing, so it notifies no one");
  });
});

const cases: Array<[string, Record<string, unknown>, boolean]> = [
  ["volume at the top", { musicVolume: 1 }, true],
  ["volume above it", { musicVolume: 1.01 }, false],
  ["volume not a number", { alertVolume: Number.NaN }, false],
  ["delay at the top", { postNarrationDelay: 10 }, true],
  ["delay below zero", { postNarrationDelay: -1 }, false],
  ["a scene length preset", { sceneLength: 1.5 }, true],
  ["a scene length between presets", { sceneLength: 1.25 }, false],
  ["a grid step preset", { mapGridStepMi: 25 }, true],
  ["clip confidence", { clipConfidence: "guess" }, true],
  ["clip confidence, unknown", { clipConfidence: "maybe" }, false],
  ["no narrator: the theme's", { narrator: null }, true],
  ["a narrator that doesn't exist", { narrator: "nobody" }, false],
  ["a call sign", { nwrCallSign: "KEC49" }, true],
  ["a call sign being typed", { nwrCallSign: "KE" }, true],
  ["a second mount at one transmitter", { nwrCallSign: "KEC55_2" }, true],
  ["no call sign", { nwrCallSign: null }, true],
  ["a call sign with a space", { nwrCallSign: "KEC 49" }, false],
  ["flavors", { enabledFlavors: { current: false } }, true],
  ["flavors, not booleans", { enabledFlavors: { current: "off" } }, false],
  ["a key the store doesn't have", { colour: "red" }, false],
];
for (const [name, patch, valid] of cases) {
  test(`validatePatch: ${name}`, () => {
    const { ok, rejected } = validatePatch(patch as never);
    assert.equal(rejected.length === 0, valid, JSON.stringify(rejected));
    assert.equal(Object.keys(ok).length, valid ? 1 : 0);
  });
}

test("the radar's wording and how much it tells: unknown values and old files without them get the defaults", () => {
  withStorage({ musicVolume: 0.4 }, () => {
    const s = new SettingsStore().get();
    assert.equal(s.radarWording, "both");
    assert.equal(s.radarMaxTier, 3);
  });
  withStorage({ radarWording: "jargon", radarMaxTier: 5 }, () => {
    const s = quietly(() => new SettingsStore().get());
    assert.equal(s.radarWording, DEFAULT_SETTINGS.radarWording);
    assert.equal(s.radarMaxTier, DEFAULT_SETTINGS.radarMaxTier);
  });
  withStorage({ radarWording: "plain", radarMaxTier: 1 }, () => {
    const s = new SettingsStore().get();
    assert.equal(s.radarWording, "plain");
    assert.equal(s.radarMaxTier, 1);
  });
});

test("storm reports are on unless turned off, and a file without the switch gets it on", () => {
  withStorage({ musicVolume: 0.4 }, () => assert.equal(new SettingsStore().get().stormReports, true));
  withStorage({ stormReports: false }, () => assert.equal(new SettingsStore().get().stormReports, false));
  withStorage({ stormReports: "no" }, () => assert.equal(quietly(() => new SettingsStore().get()).stormReports, true));
});
