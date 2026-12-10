/**
 * The radar's notifications on an outbreak day (notices.ts): a few go out
 * as they come, the rest of a batch gathered into one, tornadoes never.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gathered, NOTICE_BURST, NOTICE_WINDOW_MS, NoticeGate } from "../src/radar/level3/notices";
import type { RadarNotice } from "../src/radar/level3/service";

const normal = (title: string): RadarNotice => ({ title, body: `${title}. More.`, urgency: "normal" });
const critical = (title: string): RadarNotice => ({ title, body: title, urgency: "critical" });

test("a few go out as themselves; past that, a batch's rest are one that names them", () => {
  const gate = new NoticeGate();
  assert.deepEqual(gate.pass([normal("Large hail, storm A1"), normal("Rotation, storm B2")], 0).length, 2);
  const next = gate.pass([normal("Hail near you"), normal("Rotation, storm C3"), normal("Rotation, storm D4"), normal("Bow echo, storm E5")], 60_000);
  assert.equal(NOTICE_BURST, 3);
  assert.deepEqual(next.map((n) => n.title), ["Hail near you", "3 radar notices"]);
  assert.equal(next[1].body, "Rotation, storm C3. Rotation, storm D4. Bow echo, storm E5. Map Navigation's Storms mode has them all.");
  assert.equal(next[1].urgency, "normal");
});

test("a tornado signature or debris is always its own, and doesn't use up the others' share", () => {
  const gate = new NoticeGate();
  gate.pass([normal("a"), normal("b"), normal("c")], 0);
  const out = gate.pass([critical("Debris, storm W0"), normal("d"), critical("Possible tornado, storm X1"), normal("e")], 1000);
  assert.deepEqual(out.map((n) => n.title), ["Debris, storm W0", "Possible tornado, storm X1", "2 radar notices"]);
});

test("one left over goes out as itself, and the share comes back as the window passes", () => {
  const gate = new NoticeGate();
  gate.pass([normal("a"), normal("b"), normal("c")], 0);
  assert.deepEqual(gate.pass([normal("d")], 1000).map((n) => n.title), ["d"]);
  assert.deepEqual(gate.pass([normal("e"), normal("f")], NOTICE_WINDOW_MS).map((n) => n.title), ["e", "f"]);
});

test("a long list names as many as fit, then how many more", () => {
  const many = Array.from({ length: 12 }, (_, i) => normal(`Rotation, storm A${i}, 12 miles north-northwest of Springfield`));
  const n = gathered(many);
  assert.equal(n.title, "12 radar notices");
  const [list, tail] = n.body.split(" Map Navigation");
  assert.equal(tail, "'s Storms mode has them all.");
  assert.ok(list.length <= 200, `${list.length}`);
  assert.match(list, /^Rotation, storm A0, 12 miles north-northwest of Springfield\. Rotation, storm A1, .*\. And \d+ more\.$/);
  const named = n.body.split(". Rotation").length;
  assert.equal(Number(/And (\d+) more/.exec(n.body)![1]) + named, 12);
});
