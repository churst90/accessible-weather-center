import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { getNarrator } from "../src/audio/manifests/narratorSchema";

/**
 * Every clip of Chandler's the app plays says what its text claims, by the
 * library's own transcription. The media isn't in CI, so this runs where the
 * assets are.
 */

const INDEX = "assets/shared/narration/Chandler/index.txt";
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

test("each of Chandler's clips in use says its text", { skip: !fs.existsSync(INDEX) && "no media here" }, () => {
  const said = new Map<string, string>();
  for (const line of fs.readFileSync(INDEX, "utf8").split("\n").slice(1)) {
    const m = /^(\S+)\.flac, "(.*)"$/.exec(line.trim());
    if (m) said.set(m[1], m[2]);
  }
  const clips = Object.values(getNarrator("chandler").sceneIntros).flatMap((c) => c ?? []);
  assert.ok(clips.length > 100, `${clips.length} in use`);
  for (const c of clips) {
    const key = c.file.replace(/^.*\/Chandler\//, "").replace(/\.mp3$/, "");
    assert.ok(said.has(key), `${key} isn't in the index`);
    // Case and punctuation aside: the index has "national weather service" once.
    assert.equal(norm(c.text), norm(said.get(key)!), key);
    assert.ok(fs.existsSync(`assets/shared/narration/Chandler/${key}.mp3`), `${key}.mp3`);
  }
});
