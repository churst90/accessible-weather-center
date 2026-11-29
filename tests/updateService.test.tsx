/**
 * Updates as the page runs them (UpdateService, Settings → Updates): a newer
 * version told once a run, Check now always answered, and the download's
 * progress and outcome said.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, mount, React } from "./dom";
import { FIRST_CHECK_MS, UpdateService } from "../src/core/update/UpdateService";
import type { UpdateBridge, UpdateInstallResult, UpdateProgress, UpdateStatus } from "../src/core/update/updateTypes";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";

function fakeBridge(status: () => UpdateStatus) {
  const f = {
    progress: undefined as ((p: UpdateProgress) => void) | undefined,
    finish: undefined as ((r: UpdateInstallResult) => void) | undefined,
    cancels: 0,
    pages: 0,
    bridge: {
      check: async () => status(),
      install: () => new Promise<UpdateInstallResult>((r) => { f.finish = r; }),
      cancel: async () => { f.cancels++; },
      openDownloads: async () => { f.pages++; },
      onProgress: (fn) => { f.progress = fn; return () => { f.progress = undefined; }; }
    } as UpdateBridge
  };
  return f;
}

const NEWER: UpdateStatus = { supported: true, current: "0.18.0", kind: "setup", latest: "0.19.0", available: true };

test("a newer version is told once a run, and Check now always answers", async () => {
  let status = NEWER;
  const f = fakeBridge(() => status);
  const said: string[] = [];
  const found: string[] = [];
  const u = new UpdateService(f.bridge, { say: (t) => said.push(t), found: (s) => found.push(s.latest!) });
  await u.check(false);
  await u.check(false);
  assert.deepEqual(found, ["0.19.0"]);
  assert.deepEqual(said, [], "a check nobody asked for says nothing more");
  await u.check(true);
  assert.deepEqual(said, ["Version 0.19.0 is available. You have 0.18.0."]);
  status = { ...NEWER, latest: "0.18.0", available: false };
  await u.check(true);
  assert.equal(said.at(-1), "You have the newest version, 0.18.0.");
  status = { supported: true, current: "0.18.0", kind: "setup", error: "Couldn't reach weather.codyhurst.com." };
  await u.check(true);
  assert.equal(said.at(-1), "Couldn't check for updates. Couldn't reach weather.codyhurst.com.");
  assert.equal(new UpdateService(undefined, { say: () => {}, found: () => {} }).supported, false);
});

test("Check now finding a version first doesn't chime it as well", async () => {
  const f = fakeBridge(() => NEWER);
  const found: string[] = [];
  const u = new UpdateService(f.bridge, { say: () => {}, found: (s) => found.push(s.latest!) });
  await u.check(true);
  await u.check(false);
  assert.deepEqual(found, []);
});

test("Settings shows the version, updates with progress told, and stops", async () => {
  const f = fakeBridge(() => NEWER);
  const said: string[] = [];
  const u = new UpdateService(f.bridge, { say: (t) => said.push(t), found: () => {} });
  await u.check(false);
  const store = new SettingsStore();
  let notes = 0;
  const m = mount(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} updates={u} onWhatsNew={() => { notes++; }} />);
  try {
    const section = [...document.querySelectorAll("legend")].find((l) => l.textContent === "Updates")!.parentElement!;
    const button = (name: string) => [...section.querySelectorAll("button")].find((b) => b.textContent === name);
    assert.match(section.textContent!, new RegExp(`This is version ${__APP_VERSION__.replace(/\./g, "\\.")}\\.`));
    assert.match(section.textContent!, /Version 0\.19\.0 is available\. You have 0\.18\.0\./);

    const auto = [...section.querySelectorAll("label")].find((l) => l.textContent!.includes("Check for updates automatically"))!.querySelector("input")!;
    assert.equal(auto.checked, true);
    act(() => { auto.click(); });
    assert.equal(store.get().checkForUpdates, false);

    act(() => { button(`What's new in ${__APP_VERSION__}`)!.click(); });
    assert.equal(notes, 1);

    const go = button("Update to version 0.19.0")!;
    act(() => { go.click(); });
    assert.equal(go.getAttribute("aria-disabled"), "true");
    const bar = () => section.querySelector<HTMLProgressElement>('progress[aria-label="Update download progress"]');
    assert.equal(bar()!.hasAttribute("value"), false, "busy until the size is known");
    act(() => f.progress!({ done: 30, total: 100 }));
    act(() => f.progress!({ done: 60, total: 100 }));
    assert.equal(bar()!.getAttribute("aria-valuetext"), "60 percent");
    assert.match(section.textContent!, /60 percent downloaded\./);
    const stop = button("Stop download")!;
    act(() => { stop.focus(); stop.click(); });
    act(() => { stop.click(); });
    assert.equal(f.cancels, 1);
    await act(async () => { f.finish!({ ok: false, reason: "Stopped.", stopped: true }); });
    assert.equal(document.activeElement, go, "focus moves to the update button, not lost with Stop");
    assert.deepEqual(said, [
      "Downloading version 0.19.0.", "Update download, 25 percent.", "Update download, 50 percent.",
      "Stopping the update download.", "Update download stopped. Choose the update button again to carry on."
    ]);
    assert.equal(button("Stop download"), undefined);

    act(() => { go.click(); });
    await act(async () => { f.finish!({ ok: true, version: "0.19.0", then: "restart" }); });
    assert.match(said.at(-1)!, /^Version 0\.19\.0 is ready\. The app will close, update and open again/);
  } finally {
    m.unmount();
  }
});

test("a copy that can't update itself offers the downloads page; a portable gets the new file beside it", async () => {
  for (const kind of ["manual", "portable"] as const) {
    const f = fakeBridge(() => ({ ...NEWER, kind }));
    const said: string[] = [];
    const u = new UpdateService(f.bridge, { say: (t) => said.push(t), found: () => {} });
    await u.check(false);
    const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} updates={u} />);
    try {
      const section = [...document.querySelectorAll("legend")].find((l) => l.textContent === "Updates")!.parentElement!;
      const names = [...section.querySelectorAll("button")].map((b) => b.textContent);
      if (kind === "manual") {
        assert.ok(!names.includes("Update to version 0.19.0"));
        act(() => { [...section.querySelectorAll("button")].find((b) => b.textContent === "Open the downloads page in your browser")!.click(); });
        assert.equal(f.pages, 1);
      } else {
        act(() => { [...section.querySelectorAll("button")].find((b) => b.textContent === "Download version 0.19.0")!.click(); });
        await act(async () => { f.finish!({ ok: true, version: "0.19.0", then: "portable", path: "D:\\AWC\\new.exe" }); });
        assert.equal(said.at(-1), "Version 0.19.0 is saved as D:\\AWC\\new.exe. Quit this one with Control+Q, then start that one.");
      }
    } finally {
      m.unmount();
    }
  }
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} playAlertSound={async () => {}} />);
  try {
    assert.ok(![...document.querySelectorAll("legend")].some((l) => l.textContent === "Updates"), "none in the browser");
  } finally {
    m.unmount();
  }
});

test("checks soon after start, then every 10 minutes by default, or as often as Settings says", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let checks = 0;
  const f = fakeBridge(() => { checks++; return NEWER; });
  const u = new UpdateService(f.bridge, { say: () => {}, found: () => {} });
  const settings = new SettingsStore();
  assert.equal(settings.get().updateCheckMinutes, 10);
  // A check is async: let it finish before the next can start.
  const tick = async (ms: number) => { t.mock.timers.tick(ms); for (let k = 0; k < 5; k++) await Promise.resolve(); };
  const stop = u.start(() => settings.get().checkForUpdates, () => settings.get().updateCheckMinutes * 60_000);
  try {
    await tick(FIRST_CHECK_MS);
    assert.equal(checks, 1, "soon after start");
    await tick(10 * 60_000);
    assert.equal(checks, 2, "10 minutes on");
    settings.update({ updateCheckMinutes: 60 });
    u.rescheduled();
    await tick(10 * 60_000);
    assert.equal(checks, 2, "hourly now, counted from the last check");
    await tick(50 * 60_000);
    assert.equal(checks, 3);
    await tick(30 * 60_000);
    settings.update({ updateCheckMinutes: 10 });
    u.rescheduled();
    await tick(0);
    assert.equal(checks, 4, "back to 10 minutes, already past: checks now");
    settings.update({ checkForUpdates: false });
    await tick(2 * 60 * 60_000);
    assert.equal(checks, 4, "off is off");
  } finally {
    stop();
    t.mock.timers.reset();
  }
});
