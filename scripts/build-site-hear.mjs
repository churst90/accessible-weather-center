#!/usr/bin/env node
// Build the website's "Hear it" script (scripts/site-hear/entry.ts) into the
// site repo next to this one: ../awc-site/www/js/hear.js. The site's wx.js
// loads it on the first press. Rebuild when the narration changes; deploy
// with the site's deploy.sh.
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../awc-site/www/js/hear.js");
await build({
  entryPoints: [path.join(here, "site-hear/entry.ts")],
  bundle: true,
  format: "iife",
  globalName: "AWCHear",
  minify: true,
  target: "es2020",
  legalComments: "none",
  banner: { js: "/* Accessible Weather Center: the app's current-conditions narration. Built by scripts/build-site-hear.mjs in the app repository. */" },
  outfile: out
});
console.log(`wrote ${out}`);
