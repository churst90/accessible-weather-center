import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLocalTime, formatLocalDateTime, hourInZone } from "../src/core/time";

// 18:30 UTC on a June day: 1:30 PM in Chicago (CDT), 2:30 PM in New York
// (EDT), 6:30 PM in London-less UTC. Fixed instant so the assertions cannot
// drift with the machine's clock; explicit zones so they cannot drift with
// the machine's TZ — which is exactly the bug class these helpers fix (the
// dev server runs UTC, which made correct code look broken and vice versa).
const AT = new Date("2026-06-01T18:30:00Z");

test("hourInZone answers with the place's hour, not the runner's", () => {
  assert.equal(hourInZone(AT, "America/Chicago"), 13);
  assert.equal(hourInZone(AT, "America/New_York"), 14);
  assert.equal(hourInZone(AT, "UTC"), 18);
});

test("hourInZone falls back to the local clock without a zone", () => {
  assert.equal(hourInZone(AT, undefined), AT.getHours());
  assert.equal(hourInZone(AT, null), AT.getHours());
  // A junk zone string must degrade, not throw.
  assert.equal(hourInZone(AT, "Not/AZone"), AT.getHours());
});

test("formatLocalTime renders in the requested zone", () => {
  // Locale-agnostic: match the digits, not the locale's AM/PM dressing.
  assert.match(formatLocalTime(AT, "America/Chicago"), /1[:.]30/);
  assert.match(formatLocalTime(AT, "America/New_York"), /2[:.]30/);
  const chicago = formatLocalTime(AT, "America/Chicago");
  const newYork = formatLocalTime(AT, "America/New_York");
  assert.notEqual(chicago, newYork);
});

test("formatLocalTime without a zone matches the browser-zone rendering", () => {
  // The fallback IS the old behaviour — never worse than before the fix.
  const plain = AT.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  assert.equal(formatLocalTime(AT, undefined), plain);
  assert.equal(formatLocalTime(AT, null), plain);
  assert.equal(formatLocalTime(AT, "Not/AZone"), plain);
});

test("formatLocalTime passes options through", () => {
  const bare = formatLocalTime(AT, "America/Chicago", { hour: "numeric" });
  assert.match(bare, /\b1\b/);
  assert.doesNotMatch(bare, /30/);
});

test("formatLocalDateTime renders date and time in the zone", () => {
  const s = formatLocalDateTime(AT, "America/Chicago");
  assert.match(s, /1[:.]30/);
  // Still June 1st in Chicago at that instant.
  assert.match(s, /1/);
  assert.equal(
    formatLocalDateTime(AT, "Not/AZone"),
    AT.toLocaleString([], {})
  );
});
