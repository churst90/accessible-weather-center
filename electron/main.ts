import { app, BrowserWindow, Tray, Menu, nativeImage, Notification, ipcMain, protocol, net, screen, shell } from "electron";
import type { NotificationConstructorOptions } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import * as os from "node:os";
import { spawn } from "node:child_process";
import { parseZoom, stepZoom, zoomKey } from "./zoom";
import { AUTOSTART_FILE, BACKGROUND_ARG, autostartDir, autostartEntry, autostartExec } from "./autostart";
import {
  MEDIA_BASE, applyStaged, download, extractPack, markReady, packStates, parseManifest, sha256File, stagedPacks, stagingFor,
  type MediaPack
} from "./mediaLibrary";
import { DOWNLOADS_PAGE, UPDATE_BASE, compareVersions, installKind, newest, parseSums } from "./updater";
import { LEVEL3_GATEWAY, LEVEL3_MAX_BYTES, level3Path } from "./level3Gateway";
import { PROBSEVERE_BASE, PROBSEVERE_MAX_BYTES, probSeverePath } from "./probSevereGateway";

const isDev = process.env.NODE_ENV === "development";
/** Started at login (autostart.ts): open to the tray, in the background.
 *  A Mac can't pass arguments to a login item, so it asks instead. */
const startedAtLogin =
  process.argv.includes(BACKGROUND_ARG) ||
  (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin === true);

const PRODUCT_NAME = "Accessible Weather Center";
/** Must match electron-builder.yml's appId: Windows matches toasts to the
 *  Start-menu shortcut the installer creates with this id. */
const APP_ID = "com.codyhurst.accessibleweathercenter";

// The runtime name was the package slug, so Orca read "accessible dash
// weather dash center" as the source of every notification. setName also
// moves the default userData directory, which holds the settings and the
// media library, so it is pinned to where it was.
{
  const userData = app.getPath("userData");
  app.setName(PRODUCT_NAME);
  app.setPath("userData", userData);
}
// Without an AppUserModelID, Windows may drop the toasts. The portable build
// installs no Start-menu shortcut, so it may drop them anyway; the tray menu
// says so when Windows reports it.
if (process.platform === "win32") app.setAppUserModelId(isDev ? process.execPath : APP_ID);
// Chromium on Linux turns its accessibility tree on only when it detects a
// screen reader, and that detection is unreliable. Orca needs the tree.
if (process.platform === "linux") app.commandLine.appendSwitch("force-renderer-accessibility");

/** A second launch reveals this instance rather than starting another one,
 *  which would poll, sound and notify twice. */
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();

/**
 * Custom scheme the packaged app is served from.
 *
 * Why not file://: every media URL the renderer builds is root-relative
 * ("/assets/shared/narration/..."), because that is what the web deployment needs.
 * Loaded over file://, those resolve against the filesystem root — the app
 * would look for /assets/shared/narration on the system drive and 404 everything.
 * Serving the app from a scheme with a host gives "/" a meaning we control,
 * so the same URLs work in Electron and in a browser with no branching in
 * the renderer.
 */
const APP_SCHEME = "awc-asset";
const APP_ORIGIN = `${APP_SCHEME}://app`;

// Must be called before `app.ready`. `standard` gives the scheme normal URL
// parsing and a real origin; `stream` is what lets <audio> issue Range
// requests against it, which media playback and seeking depend on.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false }
  }
]);

/**
 * Where the media library lives, in priority order:
 *   1. AWC_ASSETS_DIR                      — explicit override
 *   2. <userData>/assets                   — where Settings and scripts/fetch-assets.mjs put it
 *   3. <resources>/assets                  — if bundled into the installer
 *   4. <repo>/assets                       — running unpackaged from source
 *
 * Resolved once per launch. The app is designed to run without any of these
 * (system fonts, no music, screen-reader narration only), so a miss here is
 * degraded, not fatal.
 */
function resolveAssetsDir(): string | null {
  const candidates = [
    process.env.AWC_ASSETS_DIR,
    path.join(app.getPath("userData"), "assets"),
    path.join(process.resourcesPath ?? "", "assets"),
    path.join(__dirname, "..", "assets")
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch {
      // Unreadable candidate — try the next one.
    }
  }
  return null;
}

let assetsDir: string | null = null;

/**
 * Serve the app bundle and the media library over APP_SCHEME.
 *
 * "/assets/*" maps into the media library; everything else maps into the
 * built renderer in dist/. Requests are delegated to net.fetch against a
 * file:// URL rather than read manually, so Range requests, MIME sniffing
 * and streaming all behave the way <audio> expects.
 */
function registerAppProtocol(): void {
  assetsDir = resolveAssetsDir();
  const distDir = path.join(__dirname, "..", "dist");
  if (!assetsDir) {
    console.warn("[awc] No assets directory found. Running without media.");
  }

  protocol.handle(APP_SCHEME, async (request) => {
    let rel: string;
    try {
      // Malformed percent-encoding ("%ZZ") throws. Left uncaught this
      // rejected the handler's promise rather than returning a response.
      rel = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (rel === "/" || rel === "") rel = "/index.html";

    let root: string;
    if (rel.startsWith("/assets/")) {
      if (!assetsDir) return new Response("Media library not installed", { status: 404 });
      root = assetsDir;
      rel = rel.slice("/assets".length);
    } else {
      root = distDir;
    }

    // Contain the request inside its root. Without this, "/../../etc/passwd"
    // in a URL the renderer was tricked into requesting would escape.
    const target = path.join(root, rel);
    const rootResolved = path.resolve(root) + path.sep;
    if (!path.resolve(target).startsWith(rootResolved)) {
      return new Response("Forbidden", { status: 403 });
    }

    try {
      // path.resolve() collapses ".." lexically but does not follow symlinks,
      // so a link inside the media library could still point outside it. The
      // library is user-installed content unpacked from a tarball, which is
      // exactly the kind of thing that can carry one. A missing file throws
      // here and falls through to the 404 below, which is what we want anyway.
      //
      // The root is realpath'd too, not just the target: a 1.3 GB library is
      // a very plausible thing to symlink onto a second drive, and comparing
      // a resolved target against an unresolved root would 403 that entire
      // install.
      const realTarget = await fs.promises.realpath(target);
      const realRoot = await fs.promises.realpath(root);
      if (!realTarget.startsWith(realRoot + path.sep)) {
        return new Response("Forbidden", { status: 403 });
      }
      return await net.fetch(pathToFileURL(realTarget).toString());
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

/**
 * Last-resort handlers for the main process.
 *
 * This app lives in the tray and is meant to run for days. An uncaught
 * exception in main takes the whole process down, and the default Electron
 * behaviour is to die without a window, a dialog or a sound — for a user who
 * is blind and relying on it for severe-weather alerts, the app simply stops
 * existing with no indication that it ever did. That is the worst failure
 * mode this codebase has.
 *
 * So: write the stack somewhere retrievable, and say something out loud
 * before going. We deliberately do NOT keep running after an uncaught
 * exception — the process state is unknown at that point, and a weather app
 * that silently reports stale conditions is more dangerous than one that
 * stopped. Unhandled rejections are logged but not fatal, because in practice
 * they come from aborted fetches during shutdown.
 */
function installCrashHandlers(): void {
  // Resolved lazily. These handlers are installed before `app.ready`, and
  // deferring keeps us clear of any question about when userData is known.
  const logDir = (): string => path.join(app.getPath("userData"), "logs");
  const logPath = (): string => path.join(logDir(), "main-crash.log");

  const record = (kind: string, err: unknown): void => {
    const stack = err instanceof Error ? (err.stack ?? err.message) : String(err);
    const entry = `\n[${new Date().toISOString()}] ${kind}\n${stack}\n`;
    console.error(`[awc] ${kind}:`, stack);
    try {
      fs.mkdirSync(logDir(), { recursive: true });
      fs.appendFileSync(logPath(), entry);
    } catch {
      // If we cannot even write the log, the console line above is all we get.
    }
  };

  process.on("uncaughtException", (err) => {
    record("uncaughtException", err);
    // Notification, not dialog: dialog.showErrorBox blocks, and a blocking
    // modal on a dying process is how you get an app that can't be closed.
    try {
      if (Notification.isSupported()) {
        new Notification({
          title: "Accessible Weather Center has stopped",
          body: `An unexpected error occurred. Details were written to ${logPath()}`,
          urgency: "critical"
        }).show();
      }
    } catch {
      // Notification can itself throw if the process is far enough gone.
    }
    app.exit(1);
  });

  process.on("unhandledRejection", (reason) => {
    record("unhandledRejection", reason);
  });
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
/** Set by before-quit, so every quit path (tray menu, Ctrl+Q, OS shutdown
 *  or logoff) gets past the close handler that otherwise hides to the tray. */
let isQuitting = false;
/** The "still running in the tray" notice is shown once per session. Every
 *  Alt+F4 would make it noise; never would leave a user who forgot where the
 *  app went with no clue. */
let trayHintShown = false;

/**
 * Stock GNOME shows no tray icons, so a window hidden there could not be got
 * back. Ubuntu's GNOME ("ubuntu:GNOME") and MATE, KDE, Xfce and Cinnamon
 * have a tray. A heuristic: Electron cannot ask whether a tray host exists.
 */
const hasNoTray = process.platform === "linux" && process.env.XDG_CURRENT_DESKTOP === "GNOME";

function createWindow(): void {
  // The minimum used to be a fixed 800x600, more than a 1366x768 screen at
  // 150% scaling has room for.
  const work = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1280, work.width),
    height: Math.min(800, work.height),
    minWidth: Math.min(800, work.width),
    minHeight: Math.min(600, work.height),
    title: PRODUCT_NAME,
    backgroundColor: "#0a1f4a",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // This window is designed to run hidden in the tray for days, and
      // Chromium throttles timers in a hidden or occluded page hard — to 1Hz,
      // then to a one-per-minute budget after five minutes. Two things in
      // this app are timer-driven and safety-relevant: AlertWatcher's 60s
      // poll (any jitter pushes it past the next minute-aligned wake,
      // invisibly) and the AnnouncementQueue drain. Neither may degrade in
      // the state the app spends most of its life in.
      backgroundThrottling: false
    }
  });
  mainWindow.setMenuBarVisibility(false);

  // Navigation hardening: the renderer displays remote-derived strings
  // (alert text, FAA XML, Icecast metadata). A crafted link or redirect
  // must not be able to navigate the window or spawn new ones.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowed = isDev ? url.startsWith("http://localhost:5173") : url.startsWith(APP_ORIGIN);
    if (!allowed) event.preventDefault();
  });

  if (isDev) {
    mainWindow.loadURL("http://localhost:5173");
    if (process.env.AWC_DEVTOOLS === "1") {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
  }

  // Kept in its own file: it is the window's, not one of the renderer's
  // settings, and is wanted before the page has loaded them.
  const zoomFile = path.join(app.getPath("userData"), "zoom.txt");
  let zoom = 1;
  try { zoom = parseZoom(fs.readFileSync(zoomFile, "utf8").trim()); } catch { /* first run */ }
  mainWindow.webContents.on("did-finish-load", () => mainWindow?.webContents.setZoomFactor(zoom));

  mainWindow.once("ready-to-show", () => {
    // Started at login: straight to the background, as a close would put
    // it, never on screen and never focused. Without a tray it waits
    // minimized on the taskbar, as a close leaves it there too.
    if (startedAtLogin && !shownOnce) {
      quietStart = true;
      if (hasNoTray) {
        mainWindow?.showInactive();
        mainWindow?.minimize();
      }
      setBackground(true);
      return;
    }
    mainWindow?.show();
    // The page itself, not just the window: on Windows a shown window can
    // hold focus while its page doesn't, and a screen reader then hears no
    // focus inside it.
    mainWindow?.webContents.focus();
  });
  mainWindow.once("show", () => { shownOnce = true; });

  // The app menu is null, so there is no built-in Quit accelerator, nor the
  // zoom keys (zoom.ts). Taken
  // here rather than through the renderer's KeyboardRouter, which ignores
  // keys while a dialog is open.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    const mod = process.platform === "darwin" ? input.meta : input.control;
    if (input.type === "keyDown" && mod && !input.shift && !input.alt && input.key.toLowerCase() === "q") {
      event.preventDefault();
      app.quit();
      return;
    }
    const dir = input.type === "keyDown" ? zoomKey(input, process.platform === "darwin") : null;
    if (dir) {
      event.preventDefault();
      zoom = stepZoom(zoom, dir);
      mainWindow?.webContents.setZoomFactor(zoom);
      try { fs.writeFileSync(zoomFile, String(zoom)); } catch { /* the zoom still applies */ }
    }
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      if (hasNoTray) mainWindow?.minimize();
      else hideWindow();
      // Closing puts the app in the background: alerts only. A plain
      // minimize doesn't, so music can still play from the taskbar.
      setBackground(true);
      showTrayHintOnce();
    }
  });

  for (const e of ["show", "hide", "minimize", "restore"] as const) {
    mainWindow.on(e as "show", () => updateTray());
  }
  // Hidden from the tray menu is closed too; shown or restored is back.
  // A page reloaded while hidden starts out thinking it's on screen.
  mainWindow.webContents.on("did-finish-load", () => {
    if (background) setBackground(true);
  });
  mainWindow.on("hide", () => setBackground(true));
  // Shown quietly to be minimized at login is not the user bringing it back.
  mainWindow.on("show", () => { if (!quietStart) setBackground(false); });
  mainWindow.on("restore", () => { quietStart = false; setBackground(false); });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

/**
 * The tray icon, from the app bundle rather than the media library.
 *
 * This used to read `<assets>/logos/app-icon-180.png`. Two things were wrong
 * with that. The path was off by a directory — the file is under
 * `shared/logos/` — and `nativeImage.createFromPath` returns an *empty image*
 * for a missing file instead of throwing, so the try/catch never fired and
 * the tray silently got a blank icon. It was blank in every packaged build,
 * because `assets/` is the 1.3 GB media library that installers deliberately
 * do not bundle.
 *
 * `public/tray-icon.png` is copied into `dist/` by Vite and shipped by
 * electron-builder, so it is present in every install regardless of whether
 * the user ever fetched the media library.
 */
function resolveTrayIcon(): Electron.NativeImage {
  const candidates = [
    path.join(__dirname, "..", "dist", "tray-icon.png"),
    // Dev server, before `npm run build` has populated dist/.
    path.join(__dirname, "..", "public", "tray-icon.png")
  ];
  for (const candidate of candidates) {
    const image = nativeImage.createFromPath(candidate);
    // The real emptiness check the old catch block was reaching for.
    if (!image.isEmpty()) return image.resize({ width: 16, height: 16 });
  }
  console.warn("[awc] Tray icon not found; using an empty image.");
  return nativeImage.createEmpty();
}

/**
 * Closing the window only hides it, which a screen reader user hears as the
 * app vanishing. Say where it went, once. An OS notification only: no click
 * handler, nothing raised or focused.
 */
function showTrayHintOnce(): void {
  if (trayHintShown) return;
  trayHintShown = true;
  const quitKey = process.platform === "darwin" ? "Command+Q" : "Ctrl+Q";
  void notify({
    title: `${PRODUCT_NAME} is still running`,
    body: hasNoTray
      ? `It is minimized, so alerts keep coming. To quit, press ${quitKey} while the app window is open.`
      : `It is in the system tray. To quit, choose Quit from the tray icon menu, or press ${quitKey} while the app window is open.`
  });
}

let background = false;
/** Set once the window has been on screen, so a window made again later
 *  (the tray's Show, after a crash) never starts hidden. */
let shownOnce = false;
/** Started at login and not yet brought back by the user. */
let quietStart = false;

/**
 * Tell the page whether it's in the background. Closed to the tray, it
 * keeps watching for alerts but stops the music, the narration and the
 * weather radio; it plays only the alert sounds.
 */
function setBackground(on: boolean): void {
  background = on;
  if (!mainWindow || mainWindow.webContents.isDestroyed()) return;
  mainWindow.webContents.send("window:background", on);
}

/** Bring the window back: shown, restored if minimized, focused. Only ever
 *  called for something the user did; an alert never calls it. */
function revealWindow(): void {
  quietStart = false;
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.focus();
}

/**
 * Hide the window to the tray. On Linux it gives up focus first: Chromium
 * leaves a window hidden while focused marked active in the accessibility
 * tree, and Orca, looking for the active window, could then land in it and
 * read the weather from a window that isn't on screen. The order matters:
 * a blur after the hide does nothing.
 */
function hideWindow(): void {
  if (process.platform === "linux") mainWindow?.blur();
  mainWindow?.hide();
}

/** Shown, and not minimized. `isVisible()` alone is true for a minimized
 *  window, so the tray hid it instead of bringing it back. */
function isWindowShown(): boolean {
  return !!mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized();
}

type NotifyResult = { ok: true; confirmed: boolean } | { ok: false; reason: string };

/** The last refusal, for the tray menu. Cleared by a confirmed toast. */
let notifyProblem: string | null = null;
/** Windows collects a notification that nothing references, and its click
 *  handler with it, so each is held until it closes. */
const liveNotifications = new Set<Notification>();

/**
 * Show a notification and report what became of it. "failed" is a refusal.
 * Some Linux daemons never confirm, so five seconds with no word either way
 * counts as sent but unconfirmed, not as a failure.
 */
function notify(opts: NotificationConstructorOptions, onClick?: () => void): Promise<NotifyResult> {
  const settle = (r: NotifyResult): NotifyResult => {
    const next = r.ok ? (r.confirmed ? null : notifyProblem) : r.reason;
    if (next !== notifyProblem) {
      notifyProblem = next;
      updateTray();
    }
    return r;
  };
  if (!Notification.isSupported()) {
    return Promise.resolve(settle({ ok: false, reason: "no notification service was found" }));
  }
  return new Promise((resolve) => {
    const n = new Notification(opts);
    let done = false;
    const finish = (r: NotifyResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(settle(r));
    };
    const timer = setTimeout(() => finish({ ok: true, confirmed: false }), 5000);
    liveNotifications.add(n);
    n.on("close", () => liveNotifications.delete(n));
    n.on("show", () => finish({ ok: true, confirmed: true }));
    n.on("failed", (_e, error) => {
      console.warn("[awc] notification failed:", error);
      liveNotifications.delete(n);
      finish({ ok: false, reason: "the system refused the notification" });
    });
    if (onClick) n.on("click", onClick);
    n.show();
  });
}

/** What the renderer last reported about alerts. */
let trayStatus = { tooltip: "No alerts", status: "No alerts in effect" };

/** "&" marks a mnemonic in a menu label; a literal one is doubled. */
const literal = (label: string) => label.replace(/&/g, "&&");

/**
 * The tray menu carries the alert state, because a status-notifier tooltip
 * is not reliably read aloud. The status lines are enabled, not greyed out:
 * GTK menus skip insensitive items when arrowing, so Orca would never reach
 * them. Choosing one opens the window, which the user asked for.
 */
function updateTray(): void {
  if (!tray) return;
  // A Linux tray reads the icon's own id first, which is the app's name.
  // Windows cuts a tooltip at 127 characters.
  tray.setToolTip(process.platform === "linux" ? trayStatus.tooltip : `${PRODUCT_NAME}: ${trayStatus.tooltip}`.slice(0, 127));
  const shown = isWindowShown();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: literal(trayStatus.status), click: revealWindow },
      ...(notifyProblem
        ? [{ label: literal(`Desktop notifications may not be working. Last problem: ${notifyProblem}.`), click: revealWindow }]
        : []),
      { type: "separator" },
      shown
        ? { label: "&Hide window", click: hideWindow }
        : { label: "&Show window", click: revealWindow },
      { label: "&Quit", click: () => app.quit() }
    ])
  );
}

function createTray(): void {
  tray = new Tray(resolveTrayIcon());
  updateTray();
  tray.on("click", () => {
    if (isWindowShown()) hideWindow();
    else revealWindow();
  });
}

// Fetch weatherUSA's Icecast status JSON and return the list of mount
// points that are actually serving audio. We do this in main rather than
// renderer because radio.weatherusa.net doesn't send an
// Access-Control-Allow-Origin header, so browser fetch would be blocked.
//
// Also tolerates a known malformed-JSON quirk: some entries embed
// `"title": - ,` with an unquoted dash as the value. We patch that before
// JSON.parse so the whole response doesn't fail.
ipcMain.handle("nwr:fetchActiveStations", async () => {
  type Source = {
    bitrate?: number;
    server_name?: string;
    server_description?: string;
    listenurl?: string;
  };
  try {
    const res = await fetch("https://radio.weatherusa.net/status-json.xsl", {
      // app.getVersion() reads package.json, so this cannot drift the way the
      // hardcoded string did — it sat at 0.9.6 for three releases.
      headers: { "User-Agent": `AccessibleWeatherCenter/${app.getVersion()}` }
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    let text = await res.text();
    text = text.replace(/"title":\s*-\s*,/g, '"title":null,');
    text = text.replace(/"title":\s*-\s*}/g, '"title":null}');
    const data = JSON.parse(text) as { icestats?: { source?: Source[] | Source } };
    // Icecast returns a bare object (not a one-element array) when only a
    // single mount is live.
    const raw = data.icestats?.source;
    const sources = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const active = sources
      .filter((s) => s.bitrate || s.server_name)
      .map((s) => {
        const m = s.listenurl?.match(/NWR\/(.+?)\.mp3/);
        return m
          ? {
              callSign: m[1],
              description: (s.server_description || "").trim(),
              name: (s.server_name || "").trim()
            }
          : null;
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    return { ok: true, stations: active };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// The radar's newest detection product (storm tracking, mesocyclones, TVS,
// hail, structure) from the NWS gateway, which sends no CORS headers. The
// page passes the Last-Modified it already has; between scans the answer is
// a 304 and no bytes move. `file` asks for a past scan, or the listing
// that dates them.
ipcMain.handle("radar:level3", async (_evt, req: { site?: unknown; product?: unknown; since?: unknown; file?: unknown }) => {
  const path = level3Path(req?.site, req?.product, req?.file ?? "sn.last");
  if (!path) return { ok: false, error: "not a radar product" };
  const headers: Record<string, string> = { "User-Agent": `AccessibleWeatherCenter/${app.getVersion()}` };
  if (typeof req.since === "string" && req.since.length < 64) headers["If-Modified-Since"] = req.since;
  try {
    const res = await fetch(LEVEL3_GATEWAY + path, { headers, signal: AbortSignal.timeout(20_000) });
    if (res.status === 304) return { ok: true, changed: false };
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > LEVEL3_MAX_BYTES) return { ok: false, error: "too large" };
    return { ok: true, changed: true, bytes, lastModified: res.headers.get("Last-Modified") };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// NOAA's ProbSevere storm chances, from NCEP, which sends no CORS headers:
// one hour's listing (`file` "") or one file.
ipcMain.handle("radar:probsevere", async (_evt, req: { file?: unknown; hour?: unknown }) => {
  const path = probSeverePath(req?.file, req?.hour);
  if (path === null) return { ok: false, error: "not a ProbSevere file" };
  try {
    const res = await fetch(PROBSEVERE_BASE + path, {
      headers: { "User-Agent": `AccessibleWeatherCenter/${app.getVersion()}` },
      signal: AbortSignal.timeout(20_000)
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const text = await res.text();
    if (text.length > PROBSEVERE_MAX_BYTES) return { ok: false, error: "too large" };
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

ipcMain.handle("notify", (_evt, payload: { title?: unknown; body?: unknown; urgency?: unknown; silent?: unknown }) => {
  return notify(
    {
      title: str(payload?.title, 200),
      body: str(payload?.body, 1000),
      urgency: payload?.urgency === "critical" ? "critical" : "normal",
      silent: payload?.silent === true
    },
    // Clicking the toast is the user asking for the window.
    revealWindow
  );
});

ipcMain.handle("tray:status", (_evt, payload: { tooltip?: unknown; status?: unknown }) => {
  trayStatus = { tooltip: str(payload?.tooltip, 127), status: str(payload?.status, 200) };
  updateTray();
});

// Start at login (autostart.ts). Off by default: nothing is written until
// the user switches it on in Settings.
ipcMain.handle("login:get", (): { supported: boolean; on: boolean } => {
  if (!app.isPackaged) return { supported: false, on: false };
  if (process.platform === "linux") {
    return { supported: true, on: fs.existsSync(path.join(autostartDir(process.env, os.homedir()), AUTOSTART_FILE)) };
  }
  return { supported: true, on: app.getLoginItemSettings({ args: [BACKGROUND_ARG] }).openAtLogin };
});

ipcMain.handle("login:set", (_evt, on: unknown): { ok: true } | { ok: false; reason: string } => {
  // A development build would start the bare Electron binary at login.
  if (!app.isPackaged) return { ok: false, reason: "Only the installed app can start at login." };
  try {
    if (process.platform === "linux") {
      const dir = autostartDir(process.env, os.homedir());
      const file = path.join(dir, AUTOSTART_FILE);
      if (on === true) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, autostartEntry(autostartExec(process.env, process.execPath)));
      } else {
        fs.rmSync(file, { force: true });
      }
    } else {
      app.setLoginItemSettings({ openAtLogin: on === true, args: [BACKGROUND_ARG] });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("app:quit", () => {
  app.quit();
});

// The media library downloader (mediaLibrary.ts), for Settings. Only the
// installed app has one: a development build reads the repository's assets/,
// and AWC_ASSETS_DIR means someone manages the library by hand.
const mediaPaths = () => {
  const ud = app.getPath("userData");
  return {
    assets: path.join(ud, "assets"),
    staging: path.join(ud, "media-staging"),
    downloads: path.join(ud, "media-downloads"),
    trash: path.join(ud, "media-old")
  };
};
const mediaBase = () => (process.env.AWC_MEDIA_BASE || MEDIA_BASE).replace(/\/+$/, "");
const mediaUnsupported = (): string | null =>
  !app.isPackaged ? "Only the installed app can download its media library."
  : process.env.AWC_ASSETS_DIR ? "The media library's folder is set by AWC_ASSETS_DIR, so it's managed by hand."
  : null;

interface MediaProgress {
  category: string;
  /** 1-based. */
  index: number;
  count: number;
  phase: "download" | "check" | "unpack";
  /** Over the whole job, downloading and unpacking each counted once. */
  done: number;
  total: number;
}

let mediaJob: AbortController | null = null;
let mediaProgress: MediaProgress | null = null;
let mediaManifest: MediaPack[] | null = null;
let mediaSentAt = 0;

function sendMediaProgress(p: MediaProgress, force: boolean): void {
  mediaProgress = p;
  const now = Date.now();
  if (!force && now - mediaSentAt < 250) return;
  mediaSentAt = now;
  if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("media:progress", p);
}

/** What went wrong, in words. fetch says only "fetch failed". */
function mediaError(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") return "weather.codyhurst.com didn't answer. Check your internet connection and try again.";
  if (err instanceof TypeError) return "Couldn't reach weather.codyhurst.com. Check your internet connection and try again.";
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOSPC") return "The disk is full.";
  if (code === "EACCES" || code === "EPERM") return "The app wasn't allowed to write to its media folder.";
  return err instanceof Error ? err.message : String(err);
}

async function fetchMediaManifest(): Promise<MediaPack[]> {
  const res = await fetch(`${mediaBase()}/assets-manifest.json`, {
    signal: AbortSignal.timeout(20_000),
    headers: { "User-Agent": `AccessibleWeatherCenter/${app.getVersion()}`, "Cache-Control": "no-cache" }
  });
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  mediaManifest = parseManifest(await res.json());
  return mediaManifest;
}

ipcMain.handle("media:status", async () => {
  const reason = mediaUnsupported();
  if (reason) return { supported: false, reason };
  const p = mediaPaths();
  const staged = await stagedPacks(p.staging);
  try {
    const packs = await fetchMediaManifest();
    const states = await packStates(packs, p.assets);
    return {
      supported: true,
      packs: packs.map((k) => ({ category: k.category, bytes: k.bytes, rawBytes: k.rawBytes, state: states[k.category] })),
      staged,
      progress: mediaJob ? mediaProgress : null
    };
  } catch (err) {
    return { supported: true, error: mediaError(err), staged, progress: mediaJob ? mediaProgress : null };
  }
});

ipcMain.handle("media:install", async (_evt, wanted: unknown) => {
  const reason = mediaUnsupported();
  if (reason) return { ok: false, reason };
  if (mediaJob) return { ok: false, reason: "A download is already running." };
  const job = new AbortController();
  mediaJob = job;
  const p = mediaPaths();
  try {
    const manifest = mediaManifest ?? (await fetchMediaManifest());
    const names = new Set(Array.isArray(wanted) ? wanted.filter((w): w is string => typeof w === "string") : []);
    const packs = manifest.filter((k) => names.has(k.category));
    if (packs.length === 0) return { ok: false, reason: "No packs were chosen." };

    // Room for the biggest download plus everything unpacked: each
    // download is deleted once it's unpacked.
    const need = Math.max(...packs.map((k) => k.bytes)) + packs.reduce((s, k) => s + k.rawBytes, 0);
    await fs.promises.mkdir(p.downloads, { recursive: true });
    try {
      const st = await fs.promises.statfs(p.downloads);
      const free = st.bavail * st.bsize;
      if (free < need + 200 * 1024 ** 2) {
        return { ok: false, reason: `Not enough room on the disk: these need about ${Math.ceil(need / 1024 ** 2)} MB and ${Math.floor(free / 1024 ** 2)} MB is free.` };
      }
    } catch { /* not every system says */ }

    const total = packs.reduce((s, k) => s + k.bytes * 2, 0);
    let before = 0;
    for (const [i, k] of packs.entries()) {
      const at = (phase: MediaProgress["phase"], done: number, force = false) =>
        sendMediaProgress({ category: k.category, index: i + 1, count: packs.length, phase, done: before + done, total }, force);
      const archive = path.join(p.downloads, k.file);

      at("download", 0, true);
      // A finished download from a try that stopped while unpacking is kept.
      let ok = fs.existsSync(archive) && (await sha256File(archive, job.signal)) === k.sha256;
      if (!ok) {
        await fs.promises.rm(archive, { force: true });
        await download(`${mediaBase()}/${k.file}`, archive, k.bytes, job.signal, (n) => at("download", n));
        at("check", k.bytes, true);
        ok = (await sha256File(archive, job.signal)) === k.sha256;
        if (!ok) {
          await fs.promises.rm(archive, { force: true });
          throw new Error(`The download of one pack, ${k.category}, was damaged on the way. Try again.`);
        }
      }

      at("unpack", k.bytes, true);
      const stage = stagingFor(p.staging, k.category);
      await fs.promises.rm(stage, { recursive: true, force: true });
      await extractPack(archive, stage, k.category, job.signal, (n) => at("unpack", k.bytes + n));
      await markReady(p.staging, k);
      await fs.promises.rm(archive, { force: true });
      before += k.bytes * 2;
    }
    return { ok: true, staged: await stagedPacks(p.staging) };
  } catch (err) {
    if (job.signal.aborted) {
      // A pack stopped partway through unpacking is thrown away; its
      // download is kept, as is a partial download, to carry on from.
      if (mediaProgress?.phase === "unpack") {
        await fs.promises.rm(stagingFor(p.staging, mediaProgress.category), { recursive: true, force: true }).catch(() => {});
      }
      return { ok: false, stopped: true, reason: "Stopped." };
    }
    return { ok: false, reason: mediaError(err) };
  } finally {
    mediaJob = null;
    mediaProgress = null;
  }
});

ipcMain.handle("media:cancel", () => {
  mediaJob?.abort();
});

/** Start again, which moves the unpacked packs into place. Opens to the
 *  window, even if this run was started at login. */
ipcMain.handle("media:restart", () => {
  if (mediaJob) return;
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== BACKGROUND_ARG) });
  app.quit();
});

// ─── Updates ────────────────────────────────────────────────────────────────
// The page asks (Settings, and on its own at start and every few hours);
// nothing here runs unasked. See updater.ts.

const updateBase = () => (process.env.AWC_UPDATE_BASE || UPDATE_BASE).replace(/\/+$/, "");
const updatesDir = () => path.join(app.getPath("userData"), "updates");
const updateKind = () => installKind(process.platform, process.env);
let updateJob: AbortController | null = null;
let updateSentAt = 0;

/** What went wrong, in words, with the update server's name. */
const updateError = (err: unknown) => mediaError(err);

async function findUpdate() {
  const res = await fetch(`${updateBase()}/SHA256SUMS`, {
    signal: AbortSignal.timeout(20_000),
    headers: { "User-Agent": `AccessibleWeatherCenter/${app.getVersion()}`, "Cache-Control": "no-cache" }
  });
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  return newest(parseSums(await res.text()), updateKind());
}

ipcMain.handle("update:check", async () => {
  const current = app.getVersion();
  const kind = updateKind();
  if (!app.isPackaged && !process.env.AWC_UPDATE_BASE) {
    return { supported: false, current, kind, reason: "Only the installed app checks for updates." };
  }
  try {
    const found = await findUpdate();
    const latest = found?.latest ?? current;
    return { supported: true, current, kind, latest, available: compareVersions(latest, current) > 0 };
  } catch (err) {
    return { supported: true, current, kind, error: updateError(err) };
  }
});

ipcMain.handle("update:install", async () => {
  const kind = updateKind();
  if (kind === "manual") return { ok: false, reason: "This copy of the app is updated from the downloads page." };
  if (updateJob) return { ok: false, reason: "The update is already downloading." };
  const job = new AbortController();
  updateJob = job;
  try {
    const found = await findUpdate();
    if (!found?.file || compareVersions(found.latest, app.getVersion()) <= 0) return { ok: false, reason: "There's no newer version now." };
    const { file, sha256 } = found.file;
    const url = `${updateBase()}/${encodeURIComponent(file)}`;
    const head = await fetch(url, { method: "HEAD", signal: AbortSignal.any([job.signal, AbortSignal.timeout(20_000)]) });
    const total = Number(head.headers.get("content-length"));
    if (!head.ok || !Number.isSafeInteger(total) || total <= 0) throw new Error(`The server answered ${head.status}.`);

    const dir = updatesDir();
    await fs.promises.mkdir(dir, { recursive: true });
    // Only this version's download is kept, to carry on from.
    for (const name of await fs.promises.readdir(dir)) {
      if (name !== file && name !== `${file}.part`) await fs.promises.rm(path.join(dir, name), { recursive: true, force: true });
    }
    const dest = path.join(dir, file);
    const send = (done: number, force = false) => {
      const now = Date.now();
      if (!force && now - updateSentAt < 250) return;
      updateSentAt = now;
      if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("update:progress", { done, total });
    };
    send(0, true);
    let ok = fs.existsSync(dest) && (await sha256File(dest, job.signal)) === sha256;
    if (!ok) {
      await fs.promises.rm(dest, { force: true });
      await download(url, dest, total, job.signal, (n) => send(n));
      send(total, true);
      ok = (await sha256File(dest, job.signal)) === sha256;
      if (!ok) {
        await fs.promises.rm(dest, { force: true });
        throw new Error("The download was damaged on the way. Try again.");
      }
    }

    const args = process.argv.slice(1).filter((a) => a !== BACKGROUND_ARG);
    if (kind === "portable") {
      // A running .exe can't be replaced, so the new one goes beside it.
      const beside = path.join(process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(dest), file);
      if (beside !== dest) await fs.promises.copyFile(dest, beside);
      return { ok: true, version: found.latest, then: "portable", path: beside };
    }
    if (kind === "appimage") {
      // Renamed over the running one, which Linux allows: the old one stays
      // open until the app quits, and the next start is the new one.
      const target = process.env.APPIMAGE!;
      const next = `${target}.new`;
      await fs.promises.copyFile(dest, next);
      await fs.promises.chmod(next, 0o755);
      await fs.promises.rename(next, target);
      await fs.promises.rm(dest, { force: true });
      // A moment for the screen reader to say so before the window goes.
      setTimeout(() => {
        app.relaunch({ execPath: target, args });
        app.quit();
      }, 2500);
      return { ok: true, version: found.latest, then: "restart" };
    }
    // The Windows installer, quietly over this one, the way it was installed
    // (for you or for everyone, and where), then the app again. A moment
    // first for the screen reader to say so.
    setTimeout(() => {
      spawn(dest, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref();
      app.quit();
    }, 2500);
    return { ok: true, version: found.latest, then: "restart" };
  } catch (err) {
    if (job.signal.aborted) return { ok: false, stopped: true, reason: "Stopped." };
    return { ok: false, reason: updateError(err) };
  } finally {
    updateJob = null;
  }
});

ipcMain.handle("update:cancel", () => {
  updateJob?.abort();
});

ipcMain.handle("update:downloads", () => shell.openExternal(DOWNLOADS_PAGE));

// Installed before `whenReady` so a failure during startup is still caught.
installCrashHandlers();

app.on("second-instance", () => revealWindow());

app.whenReady().then(async () => {
  if (!isPrimaryInstance) return;
  // Packs downloaded last run go in before anything reads the library.
  if (!mediaUnsupported()) {
    const p = mediaPaths();
    try {
      const moved = await applyStaged(p.staging, p.assets, p.trash);
      if (moved.length > 0) console.log(`[awc] Media library: installed ${moved.join(", ")}`);
    } catch (err) {
      console.warn("[awc] Media library: couldn't install the downloaded packs:", err);
    }
    void fs.promises.rm(p.trash, { recursive: true, force: true }).catch(() => {});
  }
  // The installer an update ran from, once it's surely done with it.
  setTimeout(() => {
    if (!updateJob) void fs.promises.rm(updatesDir(), { recursive: true, force: true }).catch(() => {});
  }, 120_000);
  // Kill the default native menu entirely — this app is keyboard-driven
  // and the menu just clutters the frame. DevTools can still be opened
  // with AWC_DEVTOOLS=1 at launch.
  Menu.setApplicationMenu(null);
  // Dev loads from the Vite server, which already serves /assets via its own
  // middleware; the custom scheme is only needed for packaged builds.
  if (!isDev) registerAppProtocol();
  createWindow();
  createTray();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  // Stay alive in tray on all platforms — this is a background-capable app.
});

app.on("before-quit", () => {
  isQuitting = true;
});
