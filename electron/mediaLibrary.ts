/**
 * The media library downloader: fetches the packs scripts/package-assets.mjs
 * makes, checks each against the manifest's SHA-256, and unpacks it.
 *
 * Plain Node, no Electron, so it can be tested. main.ts wires it to the
 * Settings panel.
 *
 * A pack is unpacked into a staging folder while the app runs, and moved
 * into the library only at the next start (applyStaged), before anything
 * reads from it. Windows refuses to move a folder whose files are open, and
 * the music folder is open whenever music plays; at startup nothing is.
 *
 * The extractor is written here rather than run as `tar`: Windows has had
 * tar.exe only since 1803, and a hand-rolled reader can refuse what a pack
 * should never hold (links, absolute paths, "..", anything outside its own
 * folder), which matters for files fetched from the network.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as zlib from "node:zlib";

export const MEDIA_BASE = "https://weather.codyhurst.com/files";

export interface MediaPack {
  /** "shared/music", "devices/intellistar2", "data". */
  category: string;
  /** "assets-shared-music.tar.gz". */
  file: string;
  /** Download size. */
  bytes: number;
  /** Unpacked size. */
  rawBytes: number;
  sha256: string;
}

const CATEGORY = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)?$/;
const HEX64 = /^[0-9a-f]{64}$/;

/** "shared/music" -> "assets-shared-music.tar.gz", as package-assets.mjs names it. */
export const packFile = (category: string) => `assets-${category.replace(/\//g, "-")}.tar.gz`;

/** The manifest's packs. A pack whose entry is malformed is left out
 *  rather than trusted; a manifest with none at all is an error. */
export function parseManifest(json: unknown): MediaPack[] {
  const list = (json as { archives?: unknown } | null)?.archives;
  if (!Array.isArray(list)) throw new Error("The list of packs couldn't be read.");
  const packs: MediaPack[] = [];
  for (const a of list as Array<Record<string, unknown>>) {
    const { category, file, bytes, rawBytes, sha256 } = a ?? {};
    if (typeof category !== "string" || !CATEGORY.test(category)) continue;
    if (file !== packFile(category)) continue;
    if (typeof sha256 !== "string" || !HEX64.test(sha256)) continue;
    if (!Number.isSafeInteger(bytes) || (bytes as number) <= 0) continue;
    if (!Number.isSafeInteger(rawBytes) || (rawBytes as number) < 0) continue;
    packs.push({ category, file, bytes: bytes as number, rawBytes: rawBytes as number, sha256 });
  }
  if (packs.length === 0) throw new Error("The list of packs was empty.");
  return packs;
}

/** Which packs this app installed, and which version: category -> SHA-256.
 *  Kept in the library folder, so it goes wherever the library goes. */
export const RECORD_FILE = ".awc-installed.json";

export type PackState =
  /** Not on this computer. */
  | "missing"
  /** Installed here, and the newest. */
  | "current"
  /** Installed here, and the server has a newer one. */
  | "update"
  /** The folder is there, put there by hand, so its version is unknown. */
  | "present";

export async function readRecord(assetsDir: string): Promise<Record<string, string>> {
  try {
    const r = JSON.parse(await fsp.readFile(path.join(assetsDir, RECORD_FILE), "utf8")) as unknown;
    if (r && typeof r === "object" && !Array.isArray(r)) {
      return Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    }
  } catch { /* none yet */ }
  return {};
}

export async function packStates(packs: readonly MediaPack[], assetsDir: string): Promise<Record<string, PackState>> {
  const record = await readRecord(assetsDir);
  const out: Record<string, PackState> = {};
  for (const p of packs) {
    const there = fs.existsSync(path.join(assetsDir, p.category));
    out[p.category] = !there ? "missing" : !record[p.category] ? "present" : record[p.category] === p.sha256 ? "current" : "update";
  }
  return out;
}

export function sha256File(file: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    const s = fs.createReadStream(file, { signal });
    s.on("error", reject).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex")));
  });
}

/**
 * Download `url` to `dest`, carrying on from `dest.part` if an earlier try
 * stopped partway. `onBytes` gets the bytes on disk so far.
 */
export async function download(
  url: string,
  dest: string,
  expectedBytes: number,
  signal: AbortSignal,
  onBytes: (n: number) => void,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const part = `${dest}.part`;
  let have = 0;
  try { have = (await fsp.stat(part)).size; } catch { /* a fresh start */ }
  if (have > expectedBytes) {
    await fsp.rm(part, { force: true });
    have = 0;
  }
  if (have < expectedBytes) {
    const res = await fetchFn(url, { signal, headers: have > 0 ? { Range: `bytes=${have}-` } : {} });
    // 206 carries on from `have`. A 200 is the whole file again: a server
    // that ignores Range, so start over rather than append it.
    const resumed = res.status === 206 && (res.headers.get("content-range") ?? "").startsWith(`bytes ${have}-`);
    if (!resumed && res.status !== 200) throw new Error(`The server answered ${res.status}.`);
    if (!res.body) throw new Error("The server sent nothing.");
    if (!resumed) have = 0;
    onBytes(have);
    let n = have;
    const count = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        n += chunk.length;
        onBytes(n);
        cb(null, chunk);
      }
    });
    await pipeline(
      Readable.fromWeb(res.body as import("node:stream/web").ReadableStream<Uint8Array>),
      count,
      fs.createWriteStream(part, { flags: resumed ? "a" : "w" }),
      { signal }
    );
  }
  await fsp.rename(part, dest);
}

/** Pulls exact amounts from a stream of chunks. */
class Chunks {
  private readonly it: AsyncIterator<Buffer>;
  private buf: Buffer = Buffer.alloc(0);
  constructor(source: AsyncIterable<Buffer>) {
    this.it = source[Symbol.asyncIterator]();
  }
  /** Up to `max` bytes, as soon as any are there; empty at the end. */
  async some(max: number): Promise<Buffer> {
    if (this.buf.length === 0) {
      const r = await this.it.next();
      if (r.done) return Buffer.alloc(0);
      this.buf = r.value;
    }
    const out = this.buf.subarray(0, max);
    this.buf = this.buf.subarray(out.length);
    return out;
  }
  /** Exactly `n` bytes, or an error if the stream ends first. */
  async exactly(n: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    let got = 0;
    while (got < n) {
      const b = await this.some(n - got);
      if (b.length === 0) throw new Error("The pack ended early.");
      parts.push(b);
      got += b.length;
    }
    return parts.length === 1 ? parts[0] : Buffer.concat(parts, n);
  }
}

const cstr = (b: Buffer) => {
  const z = b.indexOf(0);
  return b.subarray(0, z < 0 ? b.length : z).toString("utf8");
};

function octal(b: Buffer): number {
  // GNU tar writes sizes over 8 GB in base 256, flagged by the top bit.
  // Nothing in a pack is near that, so it's refused rather than read.
  if (b[0] & 0x80) throw new Error("A file in the pack is too large.");
  const s = cstr(b).trim();
  const n = s === "" ? 0 : parseInt(s, 8);
  if (!Number.isFinite(n) || n < 0) throw new Error("The pack is damaged.");
  return n;
}

/** pax records: "<len> key=value\n". */
function paxPath(data: Buffer): string | null {
  let at = 0;
  let found: string | null = null;
  while (at < data.length) {
    const sp = data.indexOf(0x20, at);
    if (sp < 0) break;
    const len = parseInt(data.subarray(at, sp).toString("ascii"), 10);
    if (!(len > 0)) break;
    const rec = data.subarray(sp + 1, at + len - 1).toString("utf8");
    const eq = rec.indexOf("=");
    if (eq > 0 && rec.slice(0, eq) === "path") found = rec.slice(eq + 1);
    at += len;
  }
  return found;
}

/**
 * The name inside `root` an entry may be written to, or null to refuse it:
 * only plain relative paths inside `category`, nothing a Windows folder
 * can't hold.
 */
export function safeEntryPath(root: string, category: string, name: string): string | null {
  const rel = name.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  if (rel === "" || rel.startsWith("/") || /[\\:*?"<>|\x00-\x1f]/.test(rel)) return null;
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  if (rel !== category && !rel.startsWith(`${category}/`)) return null;
  const out = path.join(root, ...parts);
  return out.startsWith(path.resolve(root) + path.sep) ? out : null;
}

/**
 * Unpack the .tar.gz `archive` into `root`, keeping only regular files and
 * folders under `category`. Anything else (links, devices, a path that
 * climbs out) is skipped. `onBytes` gets the compressed bytes read so far.
 */
export async function extractPack(
  archive: string,
  root: string,
  category: string,
  signal: AbortSignal,
  onBytes: (n: number) => void
): Promise<number> {
  const input = fs.createReadStream(archive, { signal });
  input.on("data", () => onBytes(input.bytesRead));
  const gunzip = zlib.createGunzip();
  input.on("error", (e) => gunzip.destroy(e));
  const r = new Chunks(input.pipe(gunzip));
  const made = new Set<string>();
  const mkdir = async (dir: string) => {
    if (made.has(dir)) return;
    await fsp.mkdir(dir, { recursive: true });
    made.add(dir);
  };
  let longName: string | null = null;
  let files = 0;
  for (;;) {
    signal.throwIfAborted();
    const h = await r.exactly(512);
    if (h.every((b) => b === 0)) break; // end of archive
    const size = octal(h.subarray(124, 136));
    const type = String.fromCharCode(h[156] || 0x30);
    const ustar = h.subarray(257, 263).toString("latin1") === "ustar\0";
    let name = cstr(h.subarray(0, 100));
    if (ustar) {
      const prefix = cstr(h.subarray(345, 500));
      if (prefix) name = `${prefix}/${name}`;
    }
    if (longName !== null) {
      name = longName;
      longName = null;
    }
    const padded = Math.ceil(size / 512) * 512;

    if (type === "L" || type === "x") {
      const data = await r.exactly(padded);
      longName = type === "L" ? cstr(data.subarray(0, size)) : paxPath(data.subarray(0, size));
      continue;
    }
    const target = type === "0" || type === "5" ? safeEntryPath(root, category, name) : null;
    if (type === "5" && target) await mkdir(target);
    if (type === "0" && target) {
      await mkdir(path.dirname(target));
      const fh = await fsp.open(target, "w");
      try {
        let left = size;
        while (left > 0) {
          const b = await r.some(Math.min(left, 1 << 20));
          if (b.length === 0) throw new Error("The pack ended early.");
          await fh.write(b);
          left -= b.length;
        }
      } finally {
        await fh.close();
      }
      if (padded > size) await r.exactly(padded - size);
      files++;
      continue;
    }
    // Skipped: read past its data.
    let left = padded;
    while (left > 0) {
      const b = await r.some(Math.min(left, 1 << 20));
      if (b.length === 0) throw new Error("The pack ended early.");
      left -= b.length;
    }
  }
  if (files === 0) throw new Error("The pack held no files.");
  return files;
}

/** Written beside a staged pack once it has fully unpacked. */
const READY_FILE = "ready.json";

/** The staging folder for one pack. */
export const stagingFor = (stagingRoot: string, category: string) => path.join(stagingRoot, category.replace(/\//g, "-"));

export async function markReady(stagingRoot: string, pack: MediaPack): Promise<void> {
  await fsp.writeFile(path.join(stagingFor(stagingRoot, pack.category), READY_FILE), JSON.stringify({ category: pack.category, sha256: pack.sha256 }));
}

/** Categories unpacked and waiting for the next start. */
export async function stagedPacks(stagingRoot: string): Promise<string[]> {
  const out: string[] = [];
  let names: string[] = [];
  try { names = await fsp.readdir(stagingRoot); } catch { return out; }
  for (const n of names.sort()) {
    try {
      const r = JSON.parse(await fsp.readFile(path.join(stagingRoot, n, READY_FILE), "utf8")) as { category?: unknown };
      if (typeof r.category === "string" && CATEGORY.test(r.category)) out.push(r.category);
    } catch { /* unfinished */ }
  }
  return out;
}

/**
 * Move every fully unpacked pack into the library, replacing what was
 * there, and record its version. Run at startup, before the library is
 * read. A half-unpacked pack is thrown away. Returns the categories moved.
 */
export async function applyStaged(stagingRoot: string, assetsDir: string, trashRoot: string): Promise<string[]> {
  let names: string[];
  try { names = await fsp.readdir(stagingRoot); } catch { return []; }
  const moved: string[] = [];
  const record = await readRecord(assetsDir);
  for (const n of names) {
    const dir = path.join(stagingRoot, n);
    try {
      const ready = JSON.parse(await fsp.readFile(path.join(dir, READY_FILE), "utf8")) as { category?: unknown; sha256?: unknown };
      const category = ready.category;
      if (typeof category !== "string" || !CATEGORY.test(category) || stagingFor(stagingRoot, category) !== dir) throw new Error("bad");
      const from = path.join(dir, ...category.split("/"));
      const to = path.join(assetsDir, ...category.split("/"));
      await fsp.mkdir(path.dirname(to), { recursive: true });
      let old: string | null = null;
      if (fs.existsSync(to)) {
        await fsp.mkdir(trashRoot, { recursive: true });
        old = path.join(trashRoot, `${n}-${Date.now()}`);
        await fsp.rename(to, old);
      }
      try {
        await fsp.rename(from, to);
      } catch (e) {
        // Put the old one back rather than leave a hole.
        if (old) await fsp.rename(old, to).catch(() => {});
        throw e;
      }
      if (typeof ready.sha256 === "string") record[category] = ready.sha256;
      moved.push(category);
    } catch {
      // Unfinished or unreadable: dropped below, and downloaded again if asked.
    }
    await fsp.rm(dir, { recursive: true, force: true });
  }
  if (moved.length > 0) await fsp.writeFile(path.join(assetsDir, RECORD_FILE), JSON.stringify(record, null, 2));
  return moved;
}
