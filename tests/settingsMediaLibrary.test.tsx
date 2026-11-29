/**
 * Settings' Media library: the packs listed by name with their size and
 * whether they're here, the theme in use's pack ticked, progress told
 * through the app's announcer, and Restart now once packs are unpacked.
 */
import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { defaultChoice, packLabel, sizeText } from "../src/ui/settings/MediaLibrarySection";
import type { MediaInstallResult, MediaProgress, MediaStatus } from "../src/core/media/mediaTypes";

type Bridge = NonNullable<Window["awc"]>;
const MB = 1024 ** 2;

const PACKS: NonNullable<MediaStatus["packs"]> = [
  { category: "shared/music", bytes: 504 * MB, rawBytes: 533 * MB, state: "missing" },
  { category: "shared/icons", bytes: 104 * MB, rawBytes: 110 * MB, state: "update" },
  { category: "shared/fonts", bytes: 17 * MB, rawBytes: 32 * MB, state: "present" },
  { category: "devices/intellistar2", bytes: 227 * MB, rawBytes: 228 * MB, state: "missing" },
  { category: "devices/weatherscan-v2", bytes: 57 * MB, rawBytes: 58 * MB, state: "missing" }
];

interface Fake {
  installed: string[][];
  finish?: (r: MediaInstallResult) => void;
  progress?: (p: MediaProgress) => void;
  restarts: number;
}

function withBridge(status: () => MediaStatus, fake: Fake): () => void {
  const w = window as unknown as { awc?: Bridge };
  const real = w.awc;
  w.awc = {
    notify: async () => ({ ok: true, confirmed: true }),
    setTrayStatus: async () => {},
    fetchActiveNwrStations: async () => ({ ok: false, error: "offline" }),
    media: {
      status: async () => status(),
      install: (c: string[]) => { fake.installed.push(c); return new Promise<MediaInstallResult>((r) => { fake.finish = r; }); },
      cancel: async () => {},
      restart: async () => { fake.restarts++; },
      onProgress: (fn: (p: MediaProgress) => void) => { fake.progress = fn; return () => {}; }
    }
  } as Bridge;
  return () => { w.awc = real; };
}

const flush = async () => {
  await new Promise((r) => setTimeout(r, 20));
  act(() => {});
};

const section = () => [...document.querySelectorAll("legend")].find((l) => l.textContent === "Media library")?.parentElement ?? null;
const boxes = () => [...section()!.querySelectorAll("label")].map((l) => [l.textContent!.trim(), (l.querySelector("input") as HTMLInputElement).checked] as const);
const button = (name: string) => [...section()!.querySelectorAll("button")].find((b) => b.textContent!.startsWith(name)) as HTMLButtonElement | undefined;

test("sizes and names are said plainly", () => {
  assert.equal(sizeText(504 * MB), "504 MB");
  assert.equal(sizeText(1300 * MB), "1.3 GB");
  assert.equal(sizeText(80_000), "under 1 MB");
  assert.equal(packLabel("shared/narration"), "Narrators' voices");
  assert.equal(packLabel("devices/intellistar2"), "IntelliStar 2 / 2 Jr HD theme");
  assert.equal(packLabel("devices/weatherstarxl"), "WeatherStar XL theme");
  assert.equal(packLabel("shared/new-thing"), "shared/new-thing");
  assert.deepEqual([...defaultChoice(PACKS, "intellistar2", ["shared/icons"])], ["shared/music", "devices/intellistar2"]);
});

test("the packs are listed with their size and state, the theme in use's own ticked, and progress is told", async () => {
  const fake: Fake = { installed: [], restarts: 0 };
  let staged: string[] = [];
  const restore = withBridge(() => ({ supported: true, packs: PACKS, staged }), fake);
  const store = new SettingsStore();
  store.update({ theme: "intellistar2" });
  const said: string[] = [];
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} announce={(t) => said.push(t)} />);
  try {
    await flush();
    assert.deepEqual(boxes(), [
      ["Music, 504 MB, not installed", true],
      ["Weather icons, 104 MB, update available", true],
      ["Fonts, 17 MB, installed", false],
      ["IntelliStar 2 / 2 Jr HD theme, 227 MB, not installed, the theme you're using", true],
      ["Weatherscan V2 L-bar theme, 57 MB, not installed", false]
    ]);
    const select = [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith("Visual theme"))!.querySelector("select")!;
    assert.match(document.getElementById(select.getAttribute("aria-describedby")!)!.textContent!, /aren't installed/);

    const go = button("Download and install")!;
    assert.equal(go.textContent, "Download and install, 3 chosen, 835 MB");
    act(() => { go.click(); });
    await flush();
    assert.deepEqual(fake.installed, [["shared/music", "shared/icons", "devices/intellistar2"]]);
    assert.equal(go.getAttribute("aria-disabled"), "true");
    assert.ok(button("Stop download"));

    const total = 835 * MB * 2;
    act(() => fake.progress!({ category: "shared/music", index: 1, count: 3, phase: "download", done: 0, total }));
    act(() => fake.progress!({ category: "shared/music", index: 1, count: 3, phase: "download", done: total * 0.1, total }));
    act(() => fake.progress!({ category: "shared/music", index: 1, count: 3, phase: "unpack", done: total * 0.3, total }));
    act(() => fake.progress!({ category: "shared/icons", index: 2, count: 3, phase: "download", done: total * 0.6, total }));
    assert.deepEqual(said, [
      "Download started: 3 items, 835 MB.", "Downloading Music, 1 of 3.", "Media library download, 25 percent.", "Downloading Weather icons, 2 of 3."
    ]);
    assert.ok(section()!.querySelector('progress[aria-label="Media library download"]'));
    assert.match(section()!.textContent!, /Downloading Weather icons, 2 of 3\. 60 percent done overall\./);

    act(() => { go.click(); });
    assert.equal(said.at(-1), "Already downloading.");
    const stop = button("Stop download")!;
    stop.focus();
    act(() => { stop.click(); });
    act(() => { stop.click(); });
    assert.equal(said.filter((t) => t === "Stopping the download.").length, 1);
    assert.equal(stop.getAttribute("aria-disabled"), "true");

    staged = ["shared/music", "shared/icons", "devices/intellistar2"];
    await act(async () => { fake.finish!({ ok: true, staged }); });
    await flush();
    assert.equal(document.activeElement, go, "focus goes to Download and install, not out of the dialog");
    assert.match(said.at(-1)!, /^Media library downloaded\. Restart the app/);
    assert.equal(go.getAttribute("aria-disabled"), "false");
    assert.equal(button("Stop download"), undefined);
    assert.match(boxes()[0][0], /ready after a restart/);
    const restart = button("Restart now")!;
    act(() => { restart.click(); });
    assert.equal(fake.restarts, 1);
  } finally {
    m.unmount();
    restore();
  }
});

test("a download found running after a reload is watched to its end", async () => {
  const fake: Fake = { installed: [], restarts: 0 };
  let running: MediaProgress | null = { category: "shared/music", index: 1, count: 2, phase: "download", done: 10, total: 100 };
  const restore = withBridge(() => ({ supported: true, packs: PACKS, staged: [], progress: running }), fake);
  const said: string[] = [];
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} announce={(t) => said.push(t)} />);
  try {
    await flush();
    assert.ok(button("Stop download"));
    act(() => fake.progress!({ ...running!, done: 20 }));
    assert.deepEqual(said, [], "its pack isn't said again");
    running = null;
    await act(async () => { await new Promise((r) => setTimeout(r, 3100)); });
    await flush();
    assert.equal(button("Stop download"), undefined);
  } finally {
    m.unmount();
    restore();
  }
});

test("a failure is said in words, and the browser build has no media library", async () => {
  const fake: Fake = { installed: [], restarts: 0 };
  const restore = withBridge(() => ({ supported: true, packs: PACKS, staged: [] }), fake);
  const said: string[] = [];
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} announce={(t) => said.push(t)} />);
  try {
    await flush();
    act(() => { button("Choose all")!.click(); });
    assert.deepEqual(boxes().map(([, on]) => on), [true, true, false, true, true], "not Fonts, installed already");
    assert.equal(said.at(-1), "4 chosen, 892 MB. Installed ones are left out.");
    act(() => { button("Choose none")!.click(); });
    assert.ok(boxes().every(([, on]) => !on));
    assert.equal(said.at(-1), "None chosen.");
    assert.equal(button("Download and install")!.textContent, "Download and install, nothing chosen");
    said.length = 0;
    act(() => { button("Download and install")!.click(); });
    assert.deepEqual(said, ["Choose at least one pack first."]);
    said.length = 0;
    act(() => { [...section()!.querySelectorAll("input")][0].click(); });
    act(() => { button("Download and install")!.click(); });
    await act(async () => { fake.finish!({ ok: false, reason: "The disk is full." }); });
    await flush();
    assert.deepEqual(said, ["Download started: 1 item, 504 MB.", "The media library couldn't be installed. The disk is full. Choose Download and install to try again."]);
    assert.match(section()!.textContent!, /The disk is full\./);
  } finally {
    m.unmount();
    restore();
  }
  const m2 = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} />);
  try {
    await flush();
    assert.equal(section(), null);
  } finally {
    m2.unmount();
  }
});
