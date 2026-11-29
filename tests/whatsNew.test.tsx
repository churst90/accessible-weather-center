/**
 * What's new (src/core/update/whatsNew.ts, WhatsNewDialog): this version's
 * part of WHATS-NEW.md, shown once on the first start of a newer version.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mount, React } from "./dom";
import { showWhatsNew, whatsNewFor } from "../src/core/update/whatsNew";
import { WhatsNewDialog } from "../src/ui/semantic/WhatsNewDialog";
import { resetModality } from "../src/a11y/modality";

const MD = `# What's new

The short version. The full detail is in [CHANGELOG.md](CHANGELOG.md).

## 0.19.0 — 1 December 2026

Updates, from Settings.

**Updates.** Settings → *Updates* says \`which\` version you have.

- **Start when I log in,** in Settings under Startup.

## 0.18.0 — 29 November 2026

Older.
`;

test("one version's notes, in plain words, each change's name apart", () => {
  const n = whatsNewFor(MD, "0.19.0")!;
  assert.equal(n.date, "1 December 2026");
  assert.deepEqual(n.items, [
    { lead: "", text: "Updates, from Settings." },
    { lead: "Updates.", text: "Settings → Updates says which version you have." },
    { lead: "Start when I log in,", text: "in Settings under Startup." }
  ]);
  assert.equal(whatsNewFor(MD, "0.18.0")!.items.length, 1, "stops at the next version");
  assert.equal(whatsNewFor(MD, "0.17.0"), null);
});

test("the notes built in are this version's", () => {
  const notes = whatsNewFor(readFileSync("WHATS-NEW.md", "utf8"), "0.18.0")!;
  assert.ok(notes.items.some((i) => i.lead === "The media library, from Settings."));
  assert.ok(notes.items.every((i) => !/\*\*|\]\(/.test(i.lead + i.text)), "no markdown left to read out");
});

test("shown on the first start of a newer version, never on a first run", () => {
  assert.equal(showWhatsNew("0.18.0", "0.19.0", true), true);
  assert.equal(showWhatsNew("0.19.0", "0.19.0", true), false);
  assert.equal(showWhatsNew("0.20.0", "0.19.0", true), false, "not after going back to an older one");
  assert.equal(showWhatsNew(null, "0.19.0", true), true, "set up by a version that didn't record itself");
  assert.equal(showWhatsNew(null, "0.19.0", false), false, "a first run");
});

test("the dialog names the version, reads each change, and closes", () => {
  resetModality();
  let closed = 0;
  const m = mount(<WhatsNewDialog open notes={whatsNewFor(MD, "0.19.0")} version="0.19.0" onClose={() => { closed++; }} />);
  try {
    const dialog = document.querySelector('[role="dialog"]')!;
    assert.equal(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent, "What's new in version 0.19.0");
    assert.match(dialog.textContent!, /Released 1 December 2026\./);
    assert.equal(dialog.querySelectorAll("strong").length, 2);
    assert.equal(document.activeElement, dialog.querySelector("h2"), "reading starts at the top, not at Close");
    const close = [...dialog.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Close"))!;
    close.click();
    assert.equal(closed, 1);
  } finally {
    m.unmount();
  }
  const m2 = mount(<WhatsNewDialog open notes={null} version="0.0.1" onClose={() => {}} />);
  try {
    assert.match(document.querySelector('[role="dialog"]')!.textContent!, /aren't in this copy/);
  } finally {
    m2.unmount();
  }
});
