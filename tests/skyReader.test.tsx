// Import the DOM shim before anything that touches React or `document`.
import { act, assertFocused, mount, React, settle } from "./dom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SkyReader, SKY_KEYS } from "../src/ui/sky/SkyReader";
import type { SkyReport } from "../src/core/sky/SkyService";
import type { AnnouncementQueue } from "../src/a11y/AnnouncementQueue";
import type { Place } from "../src/core/types";

/**
 * Tonight's sky, S from the scenes: the forecast discussion's keys over a
 * report of sections and paragraphs, for home and then each favorite.
 */

const HOME: Place = { id: "home", name: "Memphis", state: "TN", coord: { lat: 35.15, lon: -90.05 }, isHome: true, timeZone: "America/Chicago" };
const FAV: Place = { id: "fav", name: "Duluth", state: "MN", coord: { lat: 46.79, lon: -92.1 }, isFavorite: true, timeZone: "America/Chicago" };
const OTHER: Place = { id: "other", name: "Somewhere", state: "KS", coord: { lat: 38, lon: -98 } };

const report = (place: Place): SkyReport => ({
  place,
  sections: [
    { title: "Tonight", paragraphs: [`Sunset at 4:48 PM in ${place.name}.`, "The moon is full, 100 percent lit."] },
    { title: "Planets", paragraphs: ["Saturn, easy to see, is high in the south."] },
    { title: "Space station", paragraphs: ["No passes you can see in the next five days."] }
  ]
});

function sky(opts: { places?: Place[]; first?: boolean; fail?: () => boolean } = {}) {
  const said: string[] = [];
  const announcer = { announce: (t: string) => { said.push(t); }, cancel() {} } as unknown as AnnouncementQueue;
  const asked: string[] = [];
  const service = {
    report: async (p: Place) => {
      asked.push(p.id);
      if (opts.fail?.()) throw new Error("down");
      return report(p);
    }
  };
  const m = mount(<SkyReader places={opts.places ?? [HOME]} sky={service} announcer={announcer} first={opts.first ?? true} active />);
  return { m, said, asked };
}

function key(k: string): void {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
}
const last = (said: string[]) => said[said.length - 1];
const marked = () => [...document.querySelectorAll('[data-focused="true"]')].map((e) => e.textContent);

test("entry says it's loading, then the place, the keys the first time, and the first section", async () => {
  const { m, said } = sky();
  try {
    assertFocused(document.querySelector('[aria-label="Tonight\'s sky"]'));
    assert.deepEqual(said, ["Loading tonight's sky for Memphis, TN."]);
    await settle();
    assert.equal(last(said), `Tonight's sky for Memphis, TN. ${SKY_KEYS} Tonight, section 1 of 3, 2 paragraphs.`);
    assert.equal(document.querySelector("h3")?.textContent, "Tonight's sky, Memphis, TN");
  } finally {
    m.unmount();
  }
});

test("later entries leave the keys out", async () => {
  const { m, said } = sky({ first: false });
  try {
    await settle();
    assert.equal(last(said), "Tonight's sky for Memphis, TN. Tonight, section 1 of 3, 2 paragraphs.");
  } finally {
    m.unmount();
  }
});

test("arrows walk sections and paragraphs, Enter reads a section, and the mark follows", async () => {
  const { m, said } = sky();
  try {
    await settle();
    key("ArrowRight");
    assert.equal(last(said), "Sunset at 4:48 PM in Memphis.");
    assert.deepEqual(marked(), ["Sunset at 4:48 PM in Memphis."]);
    key("ArrowRight");
    key("ArrowRight");
    assert.equal(last(said), "End of tonight. Down arrow for planets.");
    key("ArrowLeft");
    key("ArrowLeft");
    assert.equal(last(said), "Tonight, section 1 of 3, 2 paragraphs.");
    assert.deepEqual(marked(), ["Tonight"]);
    key("ArrowDown");
    assert.equal(last(said), "Planets, section 2 of 3, 1 paragraph.");
    key("Enter");
    assert.equal(last(said), "Planets. Saturn, easy to see, is high in the south.");
    key("End");
    key("ArrowDown");
    assert.equal(last(said), "Last section. Space station, section 3 of 3, 1 paragraph.");
    key("Home");
    key("ArrowUp");
    assert.equal(last(said), "First section. Tonight, section 1 of 3, 2 paragraphs.");
  } finally {
    m.unmount();
  }
});

test("Page Down goes to each favorite, home first; places that aren't favorites are left out", async () => {
  const { m, said, asked } = sky({ places: [OTHER, FAV, HOME], first: false });
  try {
    await settle();
    assert.deepEqual(asked, ["home"]);
    key("PageDown");
    await settle();
    assert.deepEqual(asked, ["home", "fav"]);
    assert.equal(last(said), "Tonight's sky for Duluth, MN, 2 of 2. Tonight, section 1 of 3, 2 paragraphs.");
    key("PageDown");
    assert.equal(last(said), "Duluth, MN, 2 of 2.");
    key("]");
    assert.equal(last(said), "Duluth, MN, 2 of 2.");
    key("[");
    await settle();
    assert.match(last(said), /^Tonight's sky for Memphis, TN, 1 of 2\./);
  } finally {
    m.unmount();
  }
});

test("with one place, Page Down names it and says where favorites come from", async () => {
  const { m, said } = sky();
  try {
    await settle();
    key("PageDown");
    assert.equal(last(said), "Only Memphis, TN is listed. To add places, press M from the scenes for Favorites.");
  } finally {
    m.unmount();
  }
});

test("a failure is said, and Enter tries again", async () => {
  let failing = true;
  const { m, said, asked } = sky({ fail: () => failing });
  try {
    await settle();
    assert.equal(last(said), "Couldn't work out tonight's sky for Memphis, TN. Enter to try again.");
    failing = false;
    key("Enter");
    await settle();
    assert.equal(asked.length, 2);
    assert.match(last(said), /^Tonight's sky for Memphis, TN\./);
  } finally {
    m.unmount();
  }
});

test("with no home, it says to set one", async () => {
  const { m, said, asked } = sky({ places: [] });
  try {
    await settle();
    assert.equal(asked.length, 0);
    assert.match(last(said), /^Set a home location first/);
    said.length = 0;
    key("ArrowDown");
    key("PageDown");
    assert.equal(said.length, 2, "every key says it, not silence");
    assert.ok(said.every((t) => t.startsWith("Set a home location first")));
  } finally {
    m.unmount();
  }
});
