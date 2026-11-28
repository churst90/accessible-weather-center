import { test } from "node:test";
import assert from "node:assert/strict";
import { withPosition } from "../src/a11y/withPosition";

test("the position follows a full stop, never running into the item's last number", () => {
  assert.equal(withPosition("Wind NW 10", 3, 9), "Wind NW 10. 4 of 9.");
  assert.equal(withPosition("Last Quarter, Tuesday, December 1", 4, 8), "Last Quarter, Tuesday, December 1. 5 of 8.");
  assert.equal(withPosition("Tonight: Clear, low 30.  ", 0, 2), "Tonight: Clear, low 30. 1 of 2.");
  assert.equal(withPosition("Is it raining?", 0, 1), "Is it raining? 1 of 1.");
  assert.equal(withPosition("Then: Local Radar:", 1, 3), "Then: Local Radar. 2 of 3.", "a dangling colon gives way");
  assert.equal(withPosition("Chance of rain (30%).)", 0, 1), "Chance of rain (30%).) 1 of 1.");
  assert.equal(withPosition('He said "stay inside."', 0, 1), 'He said "stay inside." 1 of 1.');
});
