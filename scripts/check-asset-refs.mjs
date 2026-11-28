/**
 * Validates that every `/assets/...` path referenced in the source actually
 * exists on disk, and with --unused, lists what on disk nothing refers to.
 *
 * The app builds asset URLs as plain strings — narration clips, background
 * pools, icons, fonts. Nothing type-checks them, and a missing file shows up
 * only at runtime as a silent 404: a background that doesn't paint, or worse
 * for this app's audience, a narration clip that simply never speaks. This
 * script is the compile-time-ish check that doesn't otherwise exist, and it
 * is what makes an asset re-encode (scripts/build-web-assets.mjs, which
 * changes .wav -> .mp3 and .png -> .webp) safe to land.
 *
 * Resolution strategy: literals are read directly; `${CONST}` interpolations
 * are resolved against single-line `const X = "..."` declarations in the same
 * file, which covers how every manifest in this repo is written. Paths that
 * interpolate a runtime value (a loop counter, a function parameter) can't be
 * resolved statically and are reported as "dynamic" so the count stays
 * visible rather than silently passing.
 *
 * --unused turns the question round. A file counts as used when a static
 * reference names it, when a dynamic one matches it (each `${...}` read as
 * any run of characters within one path segment), when it sits directly in a
 * directory named as a base (an icon set: "/assets/shared/icons/large"), or
 * when it is under one of the POOLS below, whose files are chosen from data
 * at run time rather than named in code. What is left is media nothing can
 * reach: art waiting for a screen, or dead weight. Only media counts; a
 * README or a licence beside the art is not an asset.
 *
 * Usage: node scripts/check-asset-refs.mjs [--assets assets] [--verbose] [--unused]
 */
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const flagIdx = argv.indexOf("--assets");
const ASSETS = path.resolve(ROOT, flagIdx >= 0 && argv[flagIdx + 1] ? argv[flagIdx + 1] : "assets");
const VERBOSE = argv.includes("--verbose");
const UNUSED = argv.includes("--unused");
const SRC_DIR = path.join(ROOT, "src");

/**
 * Directories whose files the app picks from data, not from a path in code.
 * Each says where the names come from, so an entry can be checked rather
 * than trusted.
 */
const POOLS = [
  { dir: "shared/narration/", why: "narrator clips, named by public/clip-index.json" },
  { dir: "shared/music/", why: "the music library, listed by the catalog the site serves" },
  { dir: "data/", why: "city and station tables, fetched by name" },
  { dir: "inbox/", why: "not shipped: art waiting to be sorted" },
];

const MEDIA = /\.(webp|png|gif|apng|jpe?g|bmp|svg|mp3|wav|ogg|otf|ttf|woff2?|tiga)$/i;

async function walk(dir, test, acc = []) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, test, acc);
    else if (test(entry.name)) acc.push(full);
  }
  return acc;
}

/** Single-line `const NAME = "value"` / backtick equivalents, with any
 *  already-known consts substituted so chained bases resolve. */
function collectConsts(source) {
  const consts = new Map();
  const re = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::\s*string)?\s*=\s*(["'`])([^"'`\n]*)\2\s*;/g;
  // Two passes so `const B = `${A}/sub`` resolves regardless of declaration order.
  for (let pass = 0; pass < 2; pass++) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(source))) {
      const [, name, , raw] = m;
      const resolved = raw.replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (whole, ref) =>
        consts.has(ref) ? consts.get(ref) : whole
      );
      consts.set(name, resolved);
    }
  }
  return consts;
}

const results = { checked: 0, missing: [], dynamic: [], files: 0 };
/** For --unused: exact paths, directory bases, and dynamic patterns. */
const used = new Set();
const bases = new Set();

function checkFile(file, source) {
  const consts = collectConsts(source);
  const rel = path.relative(ROOT, file);

  // Any quoted run that mentions /assets/ or interpolates a const we know,
  // and CSS's unquoted url(/assets/...).
  const literal = /(["'`])((?:[^"'`\\\n]|\\.)*?)\1|url\(\s*(\/assets\/[^)'"\s]+)\s*\)/g;
  let m;
  while ((m = literal.exec(source))) {
    const raw = m[2] ?? m[3];
    if (!raw.includes("/assets/") && !/^\$\{[A-Za-z_$][\w$]*\}/.test(raw)) continue;

    const resolved = raw.replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (whole, ref) =>
      consts.has(ref) ? consts.get(ref) : whole
    );
    if (!resolved.startsWith("/assets/")) continue;
    // Needs an extension to be a file reference (bare dirs are icon-set bases).
    if (!path.extname(resolved)) {
      if (!resolved.includes("${")) bases.add(resolved.replace(/\/$/, "").slice("/assets/".length));
      else results.dynamic.push({ file: rel, ref: resolved });
      continue;
    }

    if (resolved.includes("${")) {
      results.dynamic.push({ file: rel, ref: resolved });
      continue;
    }
    results.checked++;
    used.add(resolved.slice("/assets/".length));
    const onDisk = path.join(ASSETS, resolved.slice("/assets/".length));
    if (!fs.existsSync(onDisk)) results.missing.push({ file: rel, ref: resolved });
  }
}

const files = await walk(SRC_DIR, (n) => /\.tsx?$/.test(n));
results.files = files.length;
for (const f of files) checkFile(f, await fsp.readFile(f, "utf8"));

console.log(`asset dir : ${ASSETS}`);
console.log(`sources   : ${results.files} files`);
console.log(`resolved  : ${results.checked} static refs`);
console.log(`dynamic   : ${results.dynamic.length} refs (runtime-interpolated, not checkable here)`);
console.log(`missing   : ${results.missing.length}`);

if (VERBOSE && results.dynamic.length) {
  const seen = new Set();
  console.log("\ndynamic patterns:");
  for (const d of results.dynamic) {
    const key = `${d.file}|${d.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`  ${d.file}: ${d.ref}`);
  }
}

if (UNUSED) await reportUnused();

if (results.missing.length) {
  console.log("\nMISSING:");
  for (const m of results.missing.slice(0, 60)) console.log(`  ${m.file}: ${m.ref}`);
  if (results.missing.length > 60) console.log(`  … and ${results.missing.length - 60} more`);
  process.exit(1);
}
console.log("\nAll statically-resolvable asset references exist.");

async function reportUnused() {
  // Stylesheets, the page and the Electron main process name assets too,
  // though they aren't checked above.
  const extra = [
    ...(await walk(SRC_DIR, (n) => /\.css$/.test(n))),
    ...(await walk(path.join(ROOT, "electron"), (n) => /\.ts$/.test(n))),
    path.join(ROOT, "index.html"),
  ].filter((f) => fs.existsSync(f));
  for (const f of extra) checkFile(f, await fsp.readFile(f, "utf8"));

  const patterns = results.dynamic.map((d) => {
    const rel = d.ref.slice("/assets/".length);
    const re = rel
      .split(/\$\{[^}]*\}/)
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]*");
    // An unresolved base, as in "/assets/${dir}/x.webp", would match all of
    // assets/; only a pattern with a real directory in front can vouch for files.
    return /^[^$]*\//.test(rel) ? new RegExp(`^${re}${path.extname(rel) ? "$" : "(/|$)"}`) : null;
  }).filter(Boolean);

  const onDisk = (await walk(ASSETS, (n) => MEDIA.test(n))).map((f) => path.relative(ASSETS, f).split(path.sep).join("/"));
  const unused = onDisk.filter((rel) => {
    if (used.has(rel)) return false;
    if (bases.has(path.posix.dirname(rel))) return false;
    if (POOLS.some((p) => rel.startsWith(p.dir))) return false;
    return !patterns.some((re) => re.test(rel));
  });

  const byDir = new Map();
  for (const rel of unused) {
    const dir = path.posix.dirname(rel);
    const size = fs.statSync(path.join(ASSETS, rel)).size;
    const e = byDir.get(dir) ?? { count: 0, bytes: 0, names: [] };
    e.count++; e.bytes += size; e.names.push(path.posix.basename(rel));
    byDir.set(dir, e);
  }
  const total = unused.reduce((n, rel) => n + fs.statSync(path.join(ASSETS, rel)).size, 0);
  console.log(`\nunused    : ${unused.length} of ${onDisk.length} media files, ${(total / 1048576).toFixed(1)} MB, in ${byDir.size} directories`);
  console.log(`pools     : ${POOLS.map((p) => p.dir).join(", ")} (chosen from data at run time)`);
  for (const [dir, e] of [...byDir].sort((a, b) => a[0].localeCompare(b[0]))) {
    const names = VERBOSE || e.count <= 4 ? e.names.join(", ") : `${e.names.slice(0, 3).join(", ")}, …`;
    console.log(`  ${dir}/  ${e.count} file${e.count === 1 ? "" : "s"}, ${(e.bytes / 1024).toFixed(0)} KB: ${names}`);
  }
}
