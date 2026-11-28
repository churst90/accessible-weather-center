// Import the DOM shim before anything that touches React or `document`.
import { act, mount as mountBare, React } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useReducedMotion } from "../src/ui/useReducedMotion";
import { AnnouncerContext } from "../src/a11y/AnnouncerContext";
import { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import { AlertsView } from "../src/ui/scenes/AlertsView";
import { setAlertIconBase } from "../src/ui/weatherscan/alertIcons";
import { SettingsPanel } from "../src/ui/settings/SettingsPanel";
import { SettingsStore } from "../src/core/settings/SettingsStore";
import type { Place, WeatherAlert } from "../src/core/types";

/**
 * The app's own Reduce motion setting, for anyone who hasn't set the
 * system's (WCAG 2.2.2). App.tsx writes it, OR-ed with the system's, to
 * body[data-motion]; the icons, the radar and the CSS all follow that.
 */

function Probe({ out }: { out: boolean[] }) {
  out.push(useReducedMotion());
  return null;
}

test("useReducedMotion follows body[data-motion], live", async () => {
  delete document.body.dataset.motion;
  const seen: boolean[] = [];
  const m = mountBare(<Probe out={seen} />);
  try {
    assert.equal(seen[seen.length - 1], false, "the system doesn't ask and the setting is off");
    await act(async () => { document.body.dataset.motion = "reduce"; await new Promise((r) => setTimeout(r, 0)); });
    assert.equal(seen[seen.length - 1], true);
    await act(async () => { document.body.dataset.motion = "full"; await new Promise((r) => setTimeout(r, 0)); });
    assert.equal(seen[seen.length - 1], false);
  } finally {
    m.unmount();
    delete document.body.dataset.motion;
  }
});

const IS2 = "/assets/shared/icons/42x42sa";
const PLACE = { id: "p1", name: "Testville", state: "TN", coord: { lat: 36, lon: -82 }, isHome: true, timeZone: "America/New_York" } as Place;
const at = new Date(Date.UTC(2026, 10, 28, 18));
const ALERT = {
  id: "a1", event: "Tornado Warning", headline: "Tornado Warning until 2 PM", description: "", instruction: null,
  severity: "Extreme", certainty: "Observed", urgency: "Immediate", sent: at, effective: at, expires: at,
} as WeatherAlert;

test("with the setting on, an alert icon is the still, from the first render", () => {
  setAlertIconBase(IS2);
  document.body.dataset.motion = "reduce";
  try {
    const m = mountBare(
      <AnnouncerContext.Provider value={new AnnouncementQueue()}>
        <AlertsView data={{ place: PLACE, alerts: [ALERT] }} />
      </AnnouncerContext.Provider>
    );
    assert.equal(m.container.querySelector(".ws-list-row img")!.getAttribute("src"), "/assets/shared/icons/stills/42x42sa/alerttornado.png");
    m.unmount();
  } finally {
    setAlertIconBase(null);
    delete document.body.dataset.motion;
  }
});

test("the setting is a checkbox under Display, saved, and only ever a boolean", () => {
  const store = new SettingsStore();
  assert.equal(store.get().reduceMotion, false, "off by default: the system's preference covers most people");
  const m = mountBare(<SettingsPanel store={store} open onClose={() => {}} flavors={[]} />);
  try {
    const box = [...document.querySelectorAll("label")].find((l) => l.textContent?.includes("Reduce motion"))!
      .querySelector("input") as HTMLInputElement;
    assert.equal(box.type, "checkbox");
    assert.match(document.getElementById(box.getAttribute("aria-describedby")!)!.textContent!, /system asks for reduced motion/);
    act(() => { box.click(); });
    assert.equal(store.get().reduceMotion, true);
  } finally {
    m.unmount();
  }
  store.update({ reduceMotion: "yes" as unknown as boolean });
  assert.equal(store.get().reduceMotion, true, "a non-boolean is refused");
  store.update({ reduceMotion: false });
});

test("every reduced-motion CSS rule also applies under the setting", () => {
  const css = readFileSync(join(process.cwd(), "src/ui/weatherscan/weatherscan.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((b) => b[1]);
  assert.ok(blocks.length >= 5);
  const selectors = blocks.flatMap((b) => [...b.matchAll(/([^{}]+)\{/g)].flatMap((r) => r[1].split(",").map((s) => s.trim())));
  const flat = css.replace(/\s+/g, " ");
  const missing = selectors.filter((sel) => {
    const direct = flat.includes(`body[data-motion="reduce"] ${sel} {`);
    const inIs = new RegExp(`body\\[data-motion="reduce"\\] :is\\([^)]*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[,)]`).test(flat);
    return !direct && !inIs;
  });
  assert.deepEqual(missing, []);
});

/** Motion left on under reduced motion, deliberately, and why. */
const MOTION_KEPT: Record<string, string> = {
  ".ws-startup-splash": "a single 600 ms fade out, once at start-up; nothing loops or slides",
};

test("everything the stylesheet animates is stilled under reduced motion, or kept on purpose", () => {
  // The mirror test above only checks the reduce blocks against each other.
  // This one starts from the other end, so a new animation without a
  // reduced-motion rule fails here rather than moving for someone who asked
  // it not to.
  const css = readFileSync(join(process.cwd(), "src/ui/weatherscan/weatherscan.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const reduceBlock = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g;
  const stilled = [...css.matchAll(reduceBlock)].map((b) => b[1]).join("\n").replace(/\s+/g, " ");
  const moving: string[] = [];
  for (const rule of css.replace(reduceBlock, "").matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim();
    if (selector.startsWith('body[data-motion="reduce"]')) continue;
    const decl = rule[2].match(/(?:^|;)\s*(?:animation(?:-name)?|transition)\s*:\s*([^;]+)/);
    if (!decl || /^none\b/.test(decl[1].trim())) continue;
    moving.push(...selector.split(",").map((s) => s.trim().replace(/\s+/g, " ")));
  }
  assert.ok(moving.length >= 8, `found ${moving.length} animated selectors; the parse has gone wrong`);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const uncovered = moving.filter((sel) => !MOTION_KEPT[sel] && !new RegExp(`${esc(sel)}(?![\\w-])`).test(stilled));
  assert.deepEqual(uncovered, []);
  for (const kept of Object.keys(MOTION_KEPT)) assert.ok(moving.includes(kept), `${kept} no longer animates; drop it from MOTION_KEPT`);
});
