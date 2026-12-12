/**
 * The media library's news at start (core/media/mediaNotice.ts): a pack you
 * have with a newer copy on the website, named; nothing else.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaUpdateText } from "../src/core/media/mediaNotice";
import type { MediaPackState, MediaStatus } from "../src/core/media/mediaTypes";

const NAMES: Record<string, string> = { "shared/sounds": "Station sounds", "shared/music": "Music", "shared/fonts": "Fonts" };
const label = (c: string) => NAMES[c] ?? c;
const pack = (category: string, state: MediaPackState) => ({ category, bytes: 1, rawBytes: 1, state });

test("names the one pack with an update", () => {
  const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update"), pack("shared/music", "current")] };
  assert.equal(mediaUpdateText(s, label), "A media update is available: Station sounds.");
});

test("lists several", () => {
  const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update"), pack("shared/music", "update"), pack("shared/fonts", "update")] };
  assert.equal(mediaUpdateText(s, label), "Media updates are available: Station sounds, Music and Fonts.");
});

test("says nothing of packs never installed, or of nothing new", () => {
  assert.equal(mediaUpdateText({ supported: true, packs: [pack("shared/music", "missing"), pack("shared/sounds", "current"), pack("shared/fonts", "present")] }, label), null);
  assert.equal(mediaUpdateText({ supported: true, packs: [] }, label), null);
});

test("says nothing of an update already downloaded and waiting for a restart", () => {
  const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update")], staged: ["shared/sounds"] };
  assert.equal(mediaUpdateText(s, label), null);
});

test("says nothing when the list couldn't be fetched, a download is running, or there's no media library", () => {
  const packs = [pack("shared/sounds", "update")];
  assert.equal(mediaUpdateText({ supported: true, packs, error: "Couldn't reach weather.codyhurst.com." }, label), null);
  assert.equal(mediaUpdateText({ supported: true, packs, progress: { phase: "download", category: "shared/sounds", index: 1, count: 1, done: 0, total: 1 } as unknown as MediaStatus["progress"] }, label), null);
  assert.equal(mediaUpdateText({ supported: false, reason: "web" }, label), null);
});
