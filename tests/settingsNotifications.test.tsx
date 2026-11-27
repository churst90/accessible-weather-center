import { mount, React, act } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import { notificationProblem, dismissNotificationProblem } from "../src/core/alerts/desktopNotify";
import type { NotifyResult } from "../src/core/alerts/desktopNotify";

type Bridge = NonNullable<Window["awc"]>;

function withBridge(result: NotifyResult, sent: unknown[]): () => void {
  const w = window as unknown as { awc?: Bridge };
  const real = w.awc;
  w.awc = {
    notify: async (n) => { sent.push(n); return result; },
    setTrayStatus: async () => {},
    fetchActiveNwrStations: async () => ({ ok: false, error: "offline" })
  } as Bridge;
  return () => { w.awc = real; };
}

const flush = async () => {
  await new Promise((r) => setTimeout(r, 20));
  act(() => {});
};

function testButton(): HTMLButtonElement {
  const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === "Send test notification");
  assert.ok(b, "the test button is there");
  return b as HTMLButtonElement;
}

const status = (b: HTMLElement) => b.closest("fieldset")!.querySelector('[role="status"]')!.textContent;

test("the test button reports a refusal in words, and remembers it", async () => {
  const sent: unknown[] = [];
  const restore = withBridge({ ok: false, reason: "the system refused the notification" }, sent);
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    await flush();
    const b = testButton();
    assert.equal(b.closest("fieldset")!.querySelector("legend")!.textContent, "Notifications");
    act(() => { b.click(); });
    await flush();
    assert.equal(sent.length, 1);
    assert.equal(status(b), "Desktop notifications may not be working. Last problem: the system refused the notification.");
    assert.equal(notificationProblem(), status(b));
  } finally {
    m.unmount();
    restore();
    dismissNotificationProblem();
  }
});

test("an unconfirmed toast is not called a success or a failure", async () => {
  const restore = withBridge({ ok: true, confirmed: false }, []);
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    await flush();
    const b = testButton();
    act(() => { b.click(); });
    await flush();
    assert.equal(status(b), "Sent. The system did not say whether it was shown, so check that it appeared.");
    assert.equal(notificationProblem(), null);
  } finally {
    m.unmount();
    restore();
  }
});

test("the browser build, with no bridge, shows no notification settings", async () => {
  const m = mount(<SettingsPanel store={new SettingsStore()} open onClose={() => {}} flavors={[]} />);
  try {
    await flush();
    assert.equal([...document.querySelectorAll("legend")].some((l) => l.textContent === "Notifications"), false);
  } finally {
    m.unmount();
  }
});
