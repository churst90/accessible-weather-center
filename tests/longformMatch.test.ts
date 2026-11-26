import { test } from "node:test";
import assert from "node:assert/strict";
import { findLongformMatch } from "../src/audio/manifests/longformSchema";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import type { NarratorId } from "../src/audio/manifests/narratorSchema";

setClipReferenceTable(fullTable as never);

/**
 * The longform recordings are whole sentences, picked for a forecast period
 * by word overlap, and they are tried before anything else. The overlap
 * score alone picked clips that said more than the forecast did:
 *
 *   "Sunny. Southwest wind 5 to 10 mph."   -> "A mix of clouds and sun with gusty winds"
 *   "Clear. Calm wind."                    -> "Clear and windy"
 *   "Freezing rain likely before 9am."     -> "Cloudy with occasional rain throughout the day"
 *   "Slight chance of storms. Partly sunny" -> "Mostly cloudy with showers and a few thunderstorms"
 *
 * Every row here is NWS's own wording. `never` is what the clip, if one is
 * picked, must not say; `must` is what it must say if it is picked.
 */
const NARRATORS: NarratorId[] = ["allan-jackson", "jim-cantore"];

type Row = { text: string; never?: RegExp; must?: RegExp; matches?: true };
const ROWS: Row[] = [
  { text: "Sunny, with a high near 75. Southwest wind 5 to 10 mph.", never: /cloud|wind|gust|shower|rain/i, matches: true },
  { text: "Mostly sunny, with a high near 68. North wind around 5 mph.", never: /cloud|wind|gust/i, must: /mostly sunny/i, matches: true },
  { text: "Partly sunny, with a high near 71. West wind 5 to 10 mph becoming northwest in the afternoon.", never: /becoming|wind|mostly/i },
  { text: "Mostly cloudy, with a high near 61. South wind 10 to 15 mph, with gusts as high as 25 mph.", never: /wind|gust|sun/i },
  { text: "Cloudy, with a low around 44. East wind around 5 mph.", never: /few|passing|interval|partly|mostly|sun|clear|wind/i, matches: true },
  { text: "Mostly clear, with a low around 38. Northwest wind 5 to 10 mph becoming light and variable.", never: /becoming|wind|sun|cloud/i, matches: true },
  { text: "Clear, with a low around 29. Calm wind.", never: /wind|cloud/i, matches: true },
  { text: "Partly cloudy, with a low around 52. South wind around 5 mph.", never: /wind|mostly/i, must: /partly cloudy/i, matches: true },
  { text: "A chance of showers after 1pm. Mostly cloudy, with a high near 64. Chance of precipitation is 40%.", never: /early|midnight|night|thunder/i },
  { text: "Showers likely, mainly before 3pm. Cloudy, with a high near 58. Chance of precipitation is 60%.", never: /late|night|thunder/i },
  { text: "Rain. High near 52. East wind 10 to 15 mph. Chance of precipitation is 90%.", never: /wind|snow|shower/i },
  { text: "Showers and thunderstorms likely. Some of the storms could be severe. Mostly cloudy, with a high near 82.", must: /shower.*thunder|thunder.*shower/i, matches: true },
  { text: "A slight chance of showers and thunderstorms after 2pm. Partly sunny, with a high near 88.", never: /mostly|cloudy|early|wind/i },
  { text: "Snow likely, mainly after 9pm. Cloudy, with a low around 25. New snow accumulation of 1 to 3 inches possible.", never: /rain|early|wind/i, must: /snow/i, matches: true },
  { text: "Patchy fog before 9am. Otherwise, mostly sunny, with a high near 70.", must: /fog/i },
  { text: "Areas of fog after 2am. Otherwise, mostly cloudy, with a low around 48.", must: /fog/i, never: /early|partly/i },
  { text: "Sunny and breezy, with a high near 66. Northwest wind 15 to 25 mph, with gusts as high as 40 mph.", must: /wind/i, never: /cloud/i, matches: true },
  { text: "Mostly cloudy, then gradually becoming sunny, with a high near 62. North wind 5 to 10 mph.", must: /sun|clear/i },
  { text: "Freezing rain likely before 9am. Cloudy, with a high near 33.", must: /freezing rain/i, never: /occasional|late/i },
  { text: "Isolated showers before 3pm. Partly sunny, with a high near 77. South wind 5 to 10 mph.", never: /cloudy|occasional|wind|late/i },
  { text: "Hot, with a high near 98. Sunny.", never: /cloud|wind|shower/i },
  { text: "Mostly clear, with a low around 61. Southeast wind around 5 mph. Wind chill values as low as 50.", never: /wind|cloud/i, matches: true },
];

test("a longform clip never says weather the forecast doesn't", () => {
  const wrong: string[] = [];
  for (const n of NARRATORS) {
    for (const r of ROWS) {
      const c = findLongformMatch(r.text, n);
      if (!c) continue;
      if (r.never?.test(c.text)) wrong.push(`  ${n}: "${r.text}"\n      -> "${c.text}"`);
      if (r.must && !r.must.test(c.text)) wrong.push(`  ${n}: "${r.text}"\n      -> "${c.text}" (leaves out ${r.must})`);
    }
  }
  assert.deepEqual(wrong, [], `\n${wrong.join("\n")}`);
});

test("plain forecasts still get a longform clip", () => {
  // The gate must not be so tight that nothing passes.
  for (const n of NARRATORS) {
    for (const r of ROWS.filter((r) => r.matches)) {
      assert.ok(findLongformMatch(r.text, n), `${n}: nothing for "${r.text}"`);
    }
  }
});

test("only Allan Jackson and Jim Cantore have longform clips, and only for real text", () => {
  assert.equal(findLongformMatch("Sunny, with a high near 75.", "default" as NarratorId), null);
  assert.equal(findLongformMatch("", "allan-jackson"), null);
  assert.equal(findLongformMatch("High near 75. West wind 5 to 10 mph.", "allan-jackson"), null, "no weather in it");
});
