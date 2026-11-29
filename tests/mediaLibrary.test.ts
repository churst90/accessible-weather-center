/**
 * The media library downloader (electron/mediaLibrary.ts): the manifest as
 * package-assets.mjs writes it, packs unpacked only inside their own
 * folder, downloads carried on after a stop, and unpacked packs moved in at
 * the next start.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as zlib from "node:zlib";
import {
  applyStaged, download, extractPack, markReady, packFile, packStates, parseManifest, readRecord, safeEntryPath, stagedPacks,
  stagingFor, RECORD_FILE, type MediaPack
} from "../electron/mediaLibrary";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "awc-media-"));
const SHA = "a".repeat(64);
const never = new AbortController().signal;

test("the manifest is read as package-assets.mjs writes it, and a bad entry is left out", () => {
  const packs = parseManifest({
    createdAt: "2026-11-29T00:00:00Z",
    archives: [
      { category: "shared/music", file: "assets-shared-music.tar.gz", bytes: 504045496, rawBytes: 533383888, sha256: SHA },
      { category: "data", file: "assets-data.tar.gz", bytes: 80378, rawBytes: 299591, sha256: SHA },
      { category: "../etc", file: "assets-..-etc.tar.gz", bytes: 1, rawBytes: 1, sha256: SHA },
      { category: "shared/fonts", file: "evil.exe", bytes: 1, rawBytes: 1, sha256: SHA },
      { category: "shared/icons", file: "assets-shared-icons.tar.gz", bytes: -1, rawBytes: 1, sha256: SHA },
      { category: "shared/sfx", file: "assets-shared-sfx.tar.gz", bytes: 1, rawBytes: 1, sha256: "nope" }
    ]
  });
  assert.deepEqual(packs.map((p) => p.category), ["shared/music", "data"]);
  assert.equal(packFile("devices/weatherscan-v2"), "assets-devices-weatherscan-v2.tar.gz");
  assert.throws(() => parseManifest({ archives: [] }));
  assert.throws(() => parseManifest("<html>"));
});

test("only plain paths inside the pack's own folder are written", () => {
  const root = path.resolve("/x/stage");
  assert.equal(safeEntryPath(root, "shared/music", "shared/music/a/b.mp3"), path.join(root, "shared", "music", "a", "b.mp3"));
  assert.equal(safeEntryPath(root, "shared/music", "./shared/music/"), path.join(root, "shared", "music"));
  for (const bad of ["/etc/passwd", "shared/music/../../x", "shared/fonts/a.woff2", "shared/musicx/a", "shared/music/a:b", "shared/music/a\\b", "shared//music/a"]) {
    assert.equal(safeEntryPath(root, "shared/music", bad), null, bad);
  }
});

function header(name: string, size: number, type: string, prefix = ""): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, "utf8");
  h.write("0000644\0", 100, "latin1");
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  h.write(type, 156, "latin1");
  h.write("ustar\0", 257, "latin1");
  h.write("00", 263, "latin1");
  if (prefix) h.write(prefix, 345, "utf8");
  return h;
}
function entry(name: string, data: string, type = "0", prefix = ""): Buffer {
  const d = Buffer.from(data);
  return Buffer.concat([header(name, d.length, type, prefix), d, Buffer.alloc((512 - (d.length % 512)) % 512)]);
}
const tarGz = (...entries: Buffer[]) => zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

test("a pack unpacks its files and folders, and nothing that climbs out, links, or belongs to another pack", async () => {
  const dir = tmp();
  const archive = path.join(dir, "p.tar.gz");
  const longName = `shared/sfx/${"x".repeat(120)}.mp3`;
  const paxRec = (k: string, v: string) => { const body = ` ${k}=${v}\n`; let n = body.length + 2; if (`${n}${body}`.length !== n) n++; return `${n}${body}`; };
  fs.writeFileSync(archive, tarGz(
    entry("shared/sfx/", "", "5"),
    entry("shared/sfx/a.mp3", "AAAA"),
    entry("././@LongLink", `${longName}\0`, "L"),
    entry(longName.slice(0, 99), "long"),
    entry("PaxHeaders/x", paxRec("path", "shared/sfx/pax name.mp3"), "x"),
    entry("ignored", "pax"),
    entry("b.mp3", "prefixed", "0", "shared/sfx/sub"),
    entry("shared/sfx/link", "", "2"),
    entry("shared/sfx/../../escape.txt", "no"),
    entry("shared/music/other.mp3", "no")
  ));
  const out = path.join(dir, "stage");
  const files = await extractPack(archive, out, "shared/sfx", never, () => {});
  assert.equal(files, 4);
  assert.equal(fs.readFileSync(path.join(out, "shared/sfx/a.mp3"), "utf8"), "AAAA");
  assert.equal(fs.readFileSync(path.join(out, longName), "utf8"), "long");
  assert.equal(fs.readFileSync(path.join(out, "shared/sfx/pax name.mp3"), "utf8"), "pax");
  assert.equal(fs.readFileSync(path.join(out, "shared/sfx/sub/b.mp3"), "utf8"), "prefixed");
  assert.ok(!fs.existsSync(path.join(out, "shared/sfx/link")));
  assert.ok(!fs.existsSync(path.join(dir, "escape.txt")));
  assert.ok(!fs.existsSync(path.join(out, "shared/music")));
});

test("a pack cut short is an error, not a quiet half", async () => {
  const dir = tmp();
  const archive = path.join(dir, "p.tar.gz");
  const whole = Buffer.concat([entry("data/a.js", "x".repeat(2000))]);
  fs.writeFileSync(archive, zlib.gzipSync(whole.subarray(0, 1024)));
  await assert.rejects(extractPack(archive, path.join(dir, "s"), "data", never, () => {}));
});

const hasTar = spawnSync("tar", ["--version"]).status === 0;

test("a pack made by tar, as package-assets.mjs makes them, unpacks the same", { skip: !hasTar && "no tar here" }, async () => {
  const dir = tmp();
  const src = path.join(dir, "src");
  const deep = path.join(src, "devices", "intellistar2", "a".repeat(60), "b".repeat(60));
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(path.join(deep, `${"c".repeat(80)}.webp`), "deep");
  fs.writeFileSync(path.join(src, "devices", "intellistar2", "top.mp3"), Buffer.alloc(70_000, 7));
  const archive = path.join(dir, "assets-devices-intellistar2.tar.gz");
  assert.equal(spawnSync("tar", ["-czf", archive, "-C", src, "devices/intellistar2"]).status, 0);
  const out = path.join(dir, "stage");
  let read = 0;
  assert.equal(await extractPack(archive, out, "devices/intellistar2", never, (n) => { read = n; }), 2);
  assert.equal(read, fs.statSync(archive).size);
  assert.equal(fs.readFileSync(path.join(out, path.relative(src, deep), `${"c".repeat(80)}.webp`), "utf8"), "deep");
  assert.deepEqual(fs.readFileSync(path.join(out, "devices/intellistar2/top.mp3")), Buffer.alloc(70_000, 7));
});

/** A server holding `body`, which may honour Range. */
function server(body: Buffer, honourRange: boolean, seen: string[]) {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range ?? "";
    seen.push(range);
    const m = /^bytes=(\d+)-$/.exec(range);
    if (m && honourRange) {
      const from = Number(m[1]);
      return new Response(body.subarray(from), { status: 206, headers: { "content-range": `bytes ${from}-${body.length - 1}/${body.length}` } });
    }
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

test("a stopped download carries on from where it stopped", async () => {
  const dir = tmp();
  const body = Buffer.from("0123456789abcdef");
  const dest = path.join(dir, "f.tar.gz");
  fs.writeFileSync(`${dest}.part`, body.subarray(0, 6));
  const seen: string[] = [];
  let last = 0;
  await download("u", dest, body.length, never, (n) => { last = n; }, server(body, true, seen));
  assert.deepEqual(seen, ["bytes=6-"]);
  assert.deepEqual(fs.readFileSync(dest), body);
  assert.equal(last, body.length);
  assert.ok(!fs.existsSync(`${dest}.part`));
});

test("a server that ignores Range sends the whole file, which replaces the partial one", async () => {
  const dir = tmp();
  const body = Buffer.from("0123456789abcdef");
  const dest = path.join(dir, "f.tar.gz");
  fs.writeFileSync(`${dest}.part`, "XXXXXX");
  await download("u", dest, body.length, never, () => {}, server(body, false, []));
  assert.deepEqual(fs.readFileSync(dest), body);
});

test("a refusal from the server is an error, and the partial download stays to carry on from", async () => {
  const dir = tmp();
  const dest = path.join(dir, "f.tar.gz");
  fs.writeFileSync(`${dest}.part`, "012");
  const refuse = (async () => new Response("no", { status: 503 })) as typeof fetch;
  await assert.rejects(download("u", dest, 16, never, () => {}, refuse), /503/);
  assert.equal(fs.readFileSync(`${dest}.part`, "utf8"), "012");
});

const pack = (category: string, sha = SHA): MediaPack => ({ category, file: packFile(category), bytes: 1, rawBytes: 1, sha256: sha });

test("an unpacked pack goes in at the next start, replacing the old one, and its version is recorded", async () => {
  const dir = tmp();
  const assets = path.join(dir, "assets");
  const staging = path.join(dir, "media-staging");
  const trash = path.join(dir, "media-old");
  fs.mkdirSync(path.join(assets, "shared", "icons"), { recursive: true });
  fs.writeFileSync(path.join(assets, "shared", "icons", "old.png"), "old");
  fs.mkdirSync(path.join(assets, "shared", "fonts"), { recursive: true });

  const icons = pack("shared/icons", "b".repeat(64));
  fs.mkdirSync(path.join(stagingFor(staging, icons.category), "shared", "icons"), { recursive: true });
  fs.writeFileSync(path.join(stagingFor(staging, icons.category), "shared", "icons", "new.png"), "new");
  await markReady(staging, icons);
  // Stopped partway through unpacking: no ready mark.
  fs.mkdirSync(path.join(stagingFor(staging, "shared/music"), "shared", "music"), { recursive: true });

  assert.deepEqual(await stagedPacks(staging), ["shared/icons"]);
  assert.deepEqual(await applyStaged(staging, assets, trash), ["shared/icons"]);
  assert.deepEqual(fs.readdirSync(path.join(assets, "shared", "icons")), ["new.png"]);
  assert.deepEqual(fs.readdirSync(staging), [], "the unfinished one is thrown away");
  assert.deepEqual(await readRecord(assets), { "shared/icons": "b".repeat(64) });
  assert.ok(fs.existsSync(path.join(assets, RECORD_FILE)));

  const states = await packStates([pack("shared/icons", "b".repeat(64)), pack("shared/fonts"), pack("shared/music")], assets);
  assert.deepEqual(states, { "shared/icons": "current", "shared/fonts": "present", "shared/music": "missing" });
  assert.equal((await packStates([pack("shared/icons", "c".repeat(64))], assets))["shared/icons"], "update");
});
