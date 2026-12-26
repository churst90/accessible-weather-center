import { act, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { OutlookReader, OUTLOOK_KEYS } from "../src/ui/report/OutlookReader";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { Place } from "../src/core/types";

const HOME: Place = { id: "h", name: "Moore", state: "OK", coord: { lat: 35.3, lon: -97.5 }, isHome: true, timeZone: "America/Chicago" };

test("O's reader says the risk on opening, and reads a discussion a paragraph at a time", async () => {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const outlooks = {
    report: async (place: Place) => ({
      place,
      sections: [
        { title: "Storms on Monday", paragraphs: ["Slight Risk, level 2 of 5.", "Issued at 1 PM."] },
        { title: "Forecaster's discussion, storms on Monday", paragraphs: ["SUMMARY. One.", "Two."], long: true }
      ]
    })
  };
  const m = mount(<OutlookReader places={[HOME]} outlooks={outlooks} announcer={announcer} first active />);
  const key = (k: string) => {
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
    return said[said.length - 1];
  };
  try {
    assert.deepEqual(said, ["Loading the storm and fire outlooks for Moore, OK."]);
    await settle();
    assert.equal(said[1], `Storm and fire outlooks for Moore, OK. ${OUTLOOK_KEYS} Storms on Monday, section 1 of 2, 2 paragraphs. Slight Risk, level 2 of 5.`);
    assert.equal(key("Enter"), "Storms on Monday. Slight Risk, level 2 of 5. Issued at 1 PM.");
    key("ArrowRight");
    key("ArrowRight");
    assert.equal(key("ArrowRight"), "End of storms on Monday. Down arrow for forecaster's discussion, storms on Monday.");
    assert.equal(key("ArrowDown"), "Forecaster's discussion, storms on Monday, section 2 of 2, 2 paragraphs.");
    assert.equal(key("Enter"), "SUMMARY. One.");
    assert.equal(key("ArrowRight"), "Two.");
    assert.equal(key("Enter"), "Two.");
    assert.equal(document.querySelector('[data-focused="true"]')?.textContent, "Two.");
  } finally {
    m.unmount();
  }
});
