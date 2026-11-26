/**
 * Settings and Help pause the scene rotation, and give back only the pause
 * they took.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, React } from "./dom";
import { usePauseWhileOpen } from "../src/a11y/usePauseWhileOpen";
import type { SchedulerStatus } from "../src/core/scenes/SceneScheduler";

function fakeLoop(status: SchedulerStatus) {
  const log: string[] = [];
  const loop = {
    scheduler: {
      getStatus: () => status,
      pause: () => { status = "paused"; log.push("pause"); },
      resume: () => { status = "running"; log.push("resume"); }
    },
    sequencer: { stop: () => { log.push("stop clip"); } },
    announcer: { cancel: () => { log.push("cancel speech"); } }
  };
  return { loop, log, status: () => status };
}

function Host({ open, loop }: { open: boolean; loop: ReturnType<typeof fakeLoop>["loop"] }) {
  usePauseWhileOpen(open, loop);
  return null;
}

test("opening a dialog pauses the loop and silences it; closing resumes", () => {
  const f = fakeLoop("running");
  const m = mount(<Host open={false} loop={f.loop} />);
  try {
    m.rerender(<Host open loop={f.loop} />);
    assert.deepEqual(f.log, ["cancel speech", "pause", "stop clip"]);
    m.rerender(<Host open={false} loop={f.loop} />);
    assert.equal(f.status(), "running");
    assert.deepEqual(f.log.slice(3), ["resume"]);
  } finally {
    m.unmount();
  }
});

test("a loop paused with Space stays paused after the dialog closes", () => {
  const f = fakeLoop("paused");
  const m = mount(<Host open={false} loop={f.loop} />);
  try {
    m.rerender(<Host open loop={f.loop} />);
    m.rerender(<Host open={false} loop={f.loop} />);
    assert.equal(f.status(), "paused");
    assert.deepEqual(f.log, [], "it touched a loop it didn't pause");
  } finally {
    m.unmount();
  }
});
