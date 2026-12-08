import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import * as path from "node:path";
import * as fs from "node:fs";

/**
 * Serves the project-root /assets directory at /assets/* in dev. The user's
 * music + clip libraries live there and are too large to copy under /public.
 * In Electron production builds we'll resolve /assets/* to a sibling folder
 * via a custom protocol — for now this only handles dev.
 */
function serveAssetsPlugin(): Plugin {
  const root = path.resolve(__dirname, "assets");
  return {
    name: "serve-assets",
    configureServer(server) {
      server.middlewares.use("/assets", (req, res, next) => {
        try {
          const decoded = decodeURIComponent((req.url ?? "/").split("?")[0]);
          const filePath = path.join(root, decoded);
          if (!filePath.startsWith(root)) {
            res.statusCode = 403;
            res.end("forbidden");
            return;
          }
          if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            next();
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          const type =
            ext === ".mp3" ? "audio/mpeg" :
            ext === ".ogg" ? "audio/ogg" :
            ext === ".json" ? "application/json" :
            ext === ".png" ? "image/png" :
            ext === ".svg" ? "image/svg+xml" :
            "application/octet-stream";
          res.setHeader("Content-Type", type);
          res.setHeader("Accept-Ranges", "bytes");
          fs.createReadStream(filePath).pipe(res);
        } catch (err) {
          res.statusCode = 500;
          res.end(String(err));
        }
      });
    }
  };
}

/**
 * Warns loudly when a production build runs without the media library.
 *
 * This is not cosmetic. Vite resolves the `url("/assets/shared/fonts/...")`
 * references in weatherscan.css against the project root AT BUILD TIME: with
 * the library present it fingerprints 26 font files into the bundle and
 * rewrites the URLs to relative ones; with it absent it silently leaves the
 * absolute URLs in place, they 404 at runtime, and every theme falls back to
 * system fonts. No error, no warning, a build that looks fine and isn't.
 *
 * Building on a server fresh from `git clone` hits this every time, because
 * `assets/` is gitignored. Build where the library lives — or use
 * deploy/publish.sh, which builds locally and uploads both.
 */
function warnMissingAssetsPlugin(): Plugin {
  return {
    name: "warn-missing-assets",
    apply: "build",
    buildStart() {
      const fontsDir = path.resolve(__dirname, "assets", "shared", "fonts");
      let fontCount = 0;
      try {
        fontCount = fs.readdirSync(fontsDir).length;
      } catch {
        fontCount = 0;
      }
      if (fontCount === 0) {
        this.warn(
          "\n" +
          "  ******************************************************************\n" +
          "  *  assets/shared/fonts is missing or empty.                      *\n" +
          "  *                                                                *\n" +
          "  *  Fonts will NOT be bundled. The built CSS will keep absolute    *\n" +
          "  *  /assets/shared/fonts/... URLs, which 404 unless the media      *\n" +
          "  *  library is served from the same origin — every theme falls   *\n" +
          "  *  back to system fonts.                                          *\n" +
          "  *                                                                *\n" +
          "  *  Build on a machine that has assets/, or use:                   *\n" +
          "  *      bash deploy/publish.sh --host user@host                    *\n" +
          "  *  which builds locally and uploads the library too.              *\n" +
          "  ******************************************************************\n"
        );
      }
    }
  };
}

/**
 * Single source of truth for the app version: package.json.
 *
 * The renderer needs it for the NWS User-Agent, which their API terms ask to
 * carry a real version and contact. Hardcoding it in the source meant it went
 * stale the moment package.json was bumped — the Electron main process spent
 * three releases identifying itself as 0.9.6. Injected here, and identically
 * in scripts/run-tests.mjs so the test bundles resolve it too.
 */
const appVersion = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8")
).version as string;

export default defineConfig({
  plugins: [react(), serveAssetsPlugin(), warnMissingAssetsPlugin()],
  base: "./",
  // WHATS-NEW.md as well, for the What's new dialog (src/core/update/whatsNew.ts).
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __WHATS_NEW__: JSON.stringify(fs.readFileSync(fileURLToPath(new URL("./WHATS-NEW.md", import.meta.url)), "utf8"))
  },
  resolve: {
    alias: {
      "@core": fileURLToPath(new URL("./src/core", import.meta.url)),
      "@a11y": fileURLToPath(new URL("./src/a11y", import.meta.url)),
      "@audio": fileURLToPath(new URL("./src/audio", import.meta.url)),
      "@ui": fileURLToPath(new URL("./src/ui", import.meta.url)),
      "@platform": fileURLToPath(new URL("./src/platform", import.meta.url)),
      // Without its wasm build; see the file.
      "satellite.js": fileURLToPath(new URL("./src/core/sky/satelliteNoWasm.ts", import.meta.url))
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Bundle output goes to dist/static/, NOT the default dist/assets/.
    //
    // Two unrelated things would otherwise both be called "assets": the
    // hashed JS/CSS/font bundle Vite emits, and the ~1.3 GB media library
    // served from the site root at /assets/. On the web deploy the app is
    // mounted at /app/, so the default would put the bundle at
    // /app/assets/* right next to /assets/* — two different directories,
    // one name, in the same nginx config. `static` keeps them legible.
    //
    // Note the split is real: files reachable from CSS (fonts, LDL.png) are
    // fingerprinted INTO the bundle by Vite, while the `/assets/...` strings
    // built at runtime in TypeScript pass through untouched and are served
    // from the media library.
    assetsDir: "static"
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Dev-time twin of the nginx `/nwr/` block in
      // deploy/nginx/weather.codyhurst.com.conf. radio.weatherusa.net sends
      // no CORS headers, so neither the station directory nor the WebAudio
      // stream can be loaded cross-origin from a browser. Proxying puts both
      // on our own origin. Applies to `npm run dev` in a browser AND to
      // dev-mode Electron, which loads from localhost:5173.
      "/nwr": {
        target: "https://radio.weatherusa.net",
        changeOrigin: true,
        // Live audio: don't let the dev server buffer the stream.
        ws: false,
        rewrite: (p) => p.replace(/^\/nwr/, "")
      },
      // Dev-time twin of the nginx `/level3/` block: the NWS gateway's
      // newest radar detection products, which come with no CORS headers.
      "/level3": {
        target: "https://tgftp.nws.noaa.gov",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/level3/, "/SL.us008001/DF.of/DC.radar")
      },
      // Dev-time twin of the nginx `/probsevere/` block: NOAA's ProbSevere
      // storm chances, from NCEP, which sends no CORS headers.
      "/probsevere": {
        target: "https://mrms.ncep.noaa.gov",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/probsevere/, "/ProbSevere/PROBSEVERE")
      }
    }
  }
});
