/**
 * Write each alert sound to a WAV file, to listen to outside the app.
 *
 * Usage: node scripts/render-alert-cues.mjs [out-dir]   (default: inbox/alert-cues, which git ignores)
 *
 * The samples come from src/audio/alertCues.ts, the same code the app plays.
 */
import { build } from "esbuild";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "inbox/alert-cues"));
const bundle = path.join(root, `.cues-${process.pid}.mjs`);

await build({
  entryPoints: [path.join(root, "src/audio/alertCues.ts")],
  bundle: true, format: "esm", platform: "node", outfile: bundle, logLevel: "warning"
});
try {
  const { CUE_LEVELS, renderCue } = await import(pathToFileURL(bundle).href);
  mkdirSync(outDir, { recursive: true });
  const rate = 44100;
  CUE_LEVELS.forEach((level, i) => {
    const file = path.join(outDir, `${i + 1}-${level}.wav`);
    writeFileSync(file, wav(renderCue(level, rate), rate));
    console.log(file);
  });
} finally {
  rmSync(bundle, { force: true });
}

/** 16-bit mono PCM, with a quarter second of silence after. */
function wav(samples, rate) {
  const pad = Math.round(rate / 4);
  const n = samples.length + pad;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buf;
}
