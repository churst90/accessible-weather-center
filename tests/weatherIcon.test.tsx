import { mount, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { WeatherIcon, setIconBase, chooseIcon } from "../src/ui/weatherscan/WeatherIcon";
import { ICON_NAMES, ICON_SETS, iconCandidates } from "../src/ui/weatherscan/iconSets";
import { DEVICES } from "../src/devices/registry";

const MOVING = /\.(gif|webp|apng)$/;

test("under reduced motion every set offers only a still, never an animation", () => {
  for (const base of Object.keys(ICON_SETS)) {
    for (const name of ICON_NAMES) {
      const c = iconCandidates(base, name, true);
      assert.equal(c.length, 1, `${base} ${name}: ${c.join(", ")}`);
      assert.doesNotMatch(c[0], MOVING, `${base} ${name}`);
      assert.match(c[0], /\.png$/, `${base} ${name}`);
    }
  }
  // A text-era base has no stills: nothing rather than its GIF.
  assert.deepEqual(iconCandidates("/assets/shared/icons/legacy/1990-regional", "rain", true), []);
});

test("with motion allowed, a set's still backs up its animation", () => {
  for (const base of Object.keys(ICON_SETS)) {
    for (const name of ICON_NAMES) {
      const c = iconCandidates(base, name, false);
      assert.equal(c[c.length - 1], iconCandidates(base, name, true)[0], `${base} ${name}`);
    }
  }
});

test("each machine that drew icons draws its own era's set", () => {
  const want: Record<string, string> = {
    "ws4000-v1": "/assets/shared/icons",
    "ws4000-v2": "/assets/shared/icons",
    "weatherstarxl": "/assets/shared/icons/large",
    "weatherscan-local": "/assets/shared/icons/large",
    "weatherscan-v1": "/assets/shared/icons/large",
    "intellistar1": "/assets/shared/icons/2006",
    "weatherscan-v2": "/assets/shared/icons/2006",
    "intellistar2": "/assets/shared/icons/68x68",
  };
  for (const d of DEVICES.filter((x) => x.capabilities.icons)) {
    assert.equal(d.visuals.iconSet, want[d.id], d.id);
  }
});

test("every condition chooseIcon can return has an icon in every set", () => {
  const names = new Set(ICON_NAMES);
  for (const text of ["Sunny", "Clear", "Mostly Clear", "Partly Cloudy", "Mostly Cloudy", "Cloudy", "Rain",
    "Showers", "Scattered Showers", "Thunderstorms", "Scattered Thunderstorms", "Thunder", "Snow",
    "Light Snow", "Heavy Snow", "Scattered Snow Showers", "Blowing Snow", "Thunder Snow", "Sleet",
    "Freezing Rain", "Freezing Rain and Sleet", "Freezing Rain and Snow", "Rain and Sleet", "Rain and Snow",
    "Snow and Sleet", "Ice and Snow", "Wintry Mix", "Fog", "Haze", "Windy", "Volcanic Ash", null, "trace"]) {
    for (const isDay of [true, false]) {
      const name = chooseIcon(text, isDay);
      assert.ok(names.has(name), `${text} -> ${name}`);
    }
  }
});

test("an unknown condition gets the set's not-available icon", () => {
  for (const odd of ["volcanic-ash", "toString", "__proto__"]) {
    assert.deepEqual(iconCandidates("/assets/shared/icons/2006", odd, false),
      iconCandidates("/assets/shared/icons/2006", "no-data", false), odd);
  }
});

const ASSETS = path.resolve(import.meta.dirname ?? __dirname, "..", "assets");
test("every icon and still is on disk", { skip: !existsSync(path.join(ASSETS, "shared/icons/stills/ws4000")) && "media library or its stills not present (scripts/build-icon-stills.py)" }, () => {
  const missing: string[] = [];
  for (const base of Object.keys(ICON_SETS)) {
    for (const name of ICON_NAMES) {
      for (const url of iconCandidates(base, name, false)) {
        const rel = decodeURIComponent(url.replace(/^\/assets\//, ""));
        if (!existsSync(path.join(ASSETS, rel))) missing.push(url);
      }
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

// ─── The component ───

function withReducedMotion<T>(on: boolean, f: () => T): T {
  const real = window.matchMedia;
  (window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
    matches: on && q.includes("prefers-reduced-motion"), media: q,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  });
  try { return f(); } finally { (window as unknown as { matchMedia: unknown }).matchMedia = real; }
}

const img = (m: ReturnType<typeof mount>) => m.container.querySelector("img");
const fail = (m: ReturnType<typeof mount>) => act(() => { img(m)!.dispatchEvent(new window.Event("error") as never); });

test("reduced motion shows the still from the first render, and nothing if it fails", () => {
  setIconBase("/assets/shared/icons/68x68");
  withReducedMotion(true, () => {
    const m = mount(<WeatherIcon name="rain" size={80} />);
    assert.equal(img(m)!.getAttribute("src"), "/assets/shared/icons/stills/68x68/rain.png");
    assert.equal(img(m)!.getAttribute("alt"), "");
    assert.equal(img(m)!.getAttribute("aria-hidden"), "true");
    fail(m);
    assert.equal(img(m), null, "a failed still must not advance to the animation");
    m.unmount();
  });
  setIconBase("/assets/shared/icons");
});

test("with motion allowed the animation shows, and its still stands in if it fails", () => {
  setIconBase("/assets/shared/icons/large");
  withReducedMotion(false, () => {
    const m = mount(<WeatherIcon name="rain" />);
    assert.equal(img(m)!.getAttribute("src"), "/assets/shared/icons/large/Ra.apng");
    fail(m);
    assert.equal(img(m)!.getAttribute("src"), "/assets/shared/icons/1998/Rain.png");
    fail(m);
    assert.equal(img(m), null);
    m.unmount();
  });
  setIconBase("/assets/shared/icons");
});
