import { describe, expect, it } from "vitest";
import { mediaUpdateText } from "../src/core/media/mediaNotice";
import type { MediaStatus } from "../src/core/media/mediaTypes";

const label = (c: string) => ({ "shared/sounds": "Station sounds", "shared/music": "Music", "shared/fonts": "Fonts" })[c] ?? c;
const pack = (category: string, state: "missing" | "current" | "update" | "present") => ({ category, bytes: 1, rawBytes: 1, state });

describe("mediaUpdateText", () => {
  it("names the one pack with an update", () => {
    const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update"), pack("shared/music", "current")] };
    expect(mediaUpdateText(s, label)).toBe("A media update is available: Station sounds.");
  });

  it("lists several", () => {
    const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update"), pack("shared/music", "update"), pack("shared/fonts", "update")] };
    expect(mediaUpdateText(s, label)).toBe("Media updates are available: Station sounds, Music and Fonts.");
  });

  it("says nothing of packs never installed, or of nothing new", () => {
    expect(mediaUpdateText({ supported: true, packs: [pack("shared/music", "missing"), pack("shared/sounds", "current"), pack("shared/fonts", "present")] }, label)).toBeNull();
    expect(mediaUpdateText({ supported: true, packs: [] }, label)).toBeNull();
  });

  it("says nothing of an update already downloaded and waiting for a restart", () => {
    const s: MediaStatus = { supported: true, packs: [pack("shared/sounds", "update")], staged: ["shared/sounds"] };
    expect(mediaUpdateText(s, label)).toBeNull();
  });

  it("says nothing when the list couldn't be fetched, a download is running, or there's no media library", () => {
    const packs = [pack("shared/sounds", "update")];
    expect(mediaUpdateText({ supported: true, packs, error: "Couldn't reach weather.codyhurst.com." }, label)).toBeNull();
    expect(mediaUpdateText({ supported: true, packs, progress: { phase: "download", category: "shared/sounds", index: 1, count: 1, done: 0, total: 1 } as MediaStatus["progress"] }, label)).toBeNull();
    expect(mediaUpdateText({ supported: false, reason: "web" }, label)).toBeNull();
  });
});
