import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forgetRecentIntros, getNarrator, pickSceneIntro } from "../src/audio/manifests/narratorSchema";

/**
 * A scene's intro isn't said again until half its pool has played since, so
 * the same one doesn't come round twice running however the dice fall.
 */

beforeEach(() => forgetRecentIntros());

function withRandom<T>(r: number, f: () => T): T {
  const real = Math.random;
  Math.random = () => r;
  try { return f(); } finally { Math.random = real; }
}

const scenes = (id: Parameters<typeof getNarrator>[0]) =>
  Object.entries(getNarrator(id).sceneIntros).filter(([, c]) => (c?.length ?? 0) > 1).map(([s]) => s);

test("with the dice stuck, the same intro is still not said twice running", () => {
  for (const scene of scenes("jim-cantore")) {
    const said = Array.from({ length: 12 }, () => withRandom(0, () => pickSceneIntro("jim-cantore", scene)!.file));
    for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1], `${scene}: ${said.join(", ")}`);
  }
});

test("an intro waits until half its pool has played since", () => {
  const scene = scenes("jim-cantore").sort(
    (a, b) => getNarrator("jim-cantore").sceneIntros[b]!.length - getNarrator("jim-cantore").sceneIntros[a]!.length
  )[0];
  const n = new Set(getNarrator("jim-cantore").sceneIntros[scene]!.map((c) => c.file)).size;
  const real = Math.random;
  try {
    const said: string[] = [];
    for (let i = 0; i < 200; i++) said.push(pickSceneIntro("jim-cantore", scene)!.file);
    for (let i = 0; i < said.length; i++) {
      const gap = said.slice(Math.max(0, i - Math.floor(n / 2)), i);
      assert.ok(!gap.includes(said[i]), `${scene} (${n}) at ${i}: ${said.slice(i - 4, i + 1).join(", ")}`);
    }
    assert.equal(new Set(said).size, n, "every one is still said");
  } finally { Math.random = real; }
});

test("a pool of one is said every time, and scenes keep their own memory", () => {
  const one = Object.entries(getNarrator("jim-cantore").sceneIntros).find(([, c]) => c?.length === 1);
  if (one) for (let i = 0; i < 3; i++) assert.equal(pickSceneIntro("jim-cantore", one[0])!.file, one[1]![0].file);
  const [a, b] = scenes("jim-cantore");
  const first = withRandom(0, () => pickSceneIntro("jim-cantore", a)!.file);
  withRandom(0, () => pickSceneIntro("jim-cantore", b));
  assert.notEqual(withRandom(0, () => pickSceneIntro("jim-cantore", a)!.file), first);
});
