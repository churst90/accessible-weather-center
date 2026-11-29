/**
 * Updates (electron/updater.ts): the newest version read from the
 * SHA256SUMS file each release already uploads, and the file this copy
 * installs, by how it was installed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, installKind, newest, parseSums } from "../electron/updater";

const H = (c: string) => c.repeat(64);
// As on the server: the media packs, older releases, and a release half uploaded.
const SUMS = [
  `${H("a")}  assets-shared-music.tar.gz`,
  `${H("b")}  Accessible.Weather.Center-0.9.6-windows-x64-setup.exe`,
  `${H("c")}  Accessible.Weather.Center-0.18.0-windows-x64-setup.exe`,
  `${H("d")}  Accessible.Weather.Center-0.18.0-windows-x64-portable.exe`,
  `${H("e")}  Accessible.Weather.Center-0.18.0-linux-x86_64.AppImage`,
  `${H("f")}  Accessible.Weather.Center-0.18.0-linux-amd64.deb`,
  `${H("1")} *Accessible.Weather.Center-0.19.0-windows-x64-setup.exe`,
  `${H("2")}  ../evil-0.99.0-windows-x64-setup.exe`,
  "not a sum line",
  ""
].join("\r\n");

test("versions compare as numbers, not text", () => {
  assert.ok(compareVersions("0.18.0", "0.9.6") > 0);
  assert.ok(compareVersions("0.18.1", "0.18.0") > 0);
  assert.ok(compareVersions("1.0.0", "0.99.99") > 0);
  assert.equal(compareVersions("0.18.0", "0.18.0"), 0);
  assert.ok(compareVersions("0.18.0", "nonsense") > 0, "an unreadable version is never newer");
});

test("the sums file is read line by line, and a name with a path is refused", () => {
  const sums = parseSums(SUMS);
  assert.equal(sums.length, 7);
  assert.deepEqual(sums[6], { sha256: H("1"), file: "Accessible.Weather.Center-0.19.0-windows-x64-setup.exe" });
  assert.ok(!sums.some((s) => s.file.includes("..")));
});

test("each kind of install finds its own file, and a version not up for it isn't offered", () => {
  const sums = parseSums(SUMS);
  assert.deepEqual(newest(sums, "setup"), { latest: "0.19.0", file: { sha256: H("1"), file: "Accessible.Weather.Center-0.19.0-windows-x64-setup.exe" } });
  assert.equal(newest(sums, "portable")?.latest, "0.18.0", "0.19.0's portable isn't uploaded yet");
  assert.equal(newest(sums, "appimage")?.file?.sha256, H("e"));
  assert.deepEqual(newest(sums, "manual"), { latest: "0.19.0" }, "told of any newer version, to fetch from the downloads page");
  assert.equal(newest(parseSums(`${H("a")}  assets-shared-music.tar.gz`), "setup"), null);
});

test("how this copy was installed decides what updates it", () => {
  assert.equal(installKind("win32", {}), "setup");
  assert.equal(installKind("win32", { PORTABLE_EXECUTABLE_FILE: "C:\\x.exe" }), "portable");
  assert.equal(installKind("linux", { APPIMAGE: "/home/u/AWC.AppImage" }), "appimage");
  assert.equal(installKind("linux", {}), "manual");
  assert.equal(installKind("darwin", {}), "manual");
});
