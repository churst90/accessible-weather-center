# Accessible Weather Center — two issues found 2026-08-31

Found while capturing screenshots of the live app at `https://weather.codyhurst.com/app/`
for the codyhurst.com main site. Home location for all testing: ZIP **63101** (St. Louis, MO).

Repo: `/home/debian/src/accessible-weather-center`. Redeploy with `~/bin/awc-update.sh`.

**Status:** Issue 1's server-side half is already done and live (CARTO key + caching nginx
tile proxy). One small app change remains. Issue 2 is untouched.

Two issues. **Issue 1 blocks screenshots and is externally caused. Issue 2 is a real but
narrower correctness bug than it first looks — read the "what is NOT wrong" note.**

---

## Issue 1 — Radar basemap tiles come back watermarked "API KEY REQUIRED"

**Severity: high.** Every map surface in the app is unusable for demos or documentation.
Affects both the Local Radar scene and the `N` Map Navigation view (Storms / Alerts /
Grid Explorer tabs).

### What you see

The precipitation overlay, range rings, home marker, city labels and the PRECIP legend
all render correctly. The base layer underneath is tiled with diagonal grey text reading
`API KEY REQUIRED` / `carto.com/basemaps/apikey`, repeated across every tile.

### Root cause

CARTO ended anonymous access to their raster basemap CDN. The app requests tiles from
the legacy keyless endpoint:

`src/core/radar/MapTileCache.ts:71-76`

```ts
static baseUrl(z: number, x: number, y: number, style: BaseMapStyle = "dark"): string {
  const sub = ["a", "b", "c", "d"][(x + y) % 4];
  const set = style === "light" ? "light_all" : "dark_all";
  return `https://${sub}.basemaps.cartocdn.com/${set}/${z}/${x}/${y}.png`;
}
```

**The reason nothing in the app noticed:** CARTO does not return 401, 403, or an error
body. It returns **HTTP 200 with a valid `image/png`** and the watermark rendered into
the pixels. So `loadImage()` resolves successfully, `onerror` never fires, the `catch` in
`getTile()` never runs, and no retry or failover path is reachable. From the app's point
of view the tile loaded fine.

Verified directly from the server:

```
$ curl -sS -D- -o tile.png https://a.basemaps.cartocdn.com/light_all/7/31/47.png
HTTP/2 200
content-type: image/png
cache-control: public,max-age=15552000
x-powered-by: Express
```

That PNG, upscaled, shows the watermark baked in. Same for `dark_all`. Adding the
`rastertiles/` path prefix or dropping the `a.` subdomain changes nothing.

### The fix — server side is DONE, one app change left

I got a CARTO key and put a caching tile proxy on `weather.codyhurst.com` so the key
never reaches the browser. **This is live and tested.** All you have to do is point the
app at it.

#### What already exists on the server

- `https://weather.codyhurst.com/tiles/{set}/{z}/{x}/{y}.png` where `{set}` is
  `dark_all` or `light_all`. Verified returning clean, unwatermarked tiles.
- nginx adds `?key=<the key>` server-side. The key lives in `/etc/nginx/carto-key.conf`
  (mode 600, root) and a copy is at `~/carto-api-key.txt`. **It is not in the repo and
  must never be put there.**
- Shared on-disk cache, 180-day retention. `X-Cache-Status: MISS` then `HIT` confirmed.
  This is a cache every visitor shares, so after the first person loads a given area,
  CARTO is not contacted again at all.
- Style is allowlisted to those two sets, so it cannot be used as an open proxy.
  `voyager` and path traversal both 404.

#### The app change

`src/core/radar/MapTileCache.ts:71-76` — replace the CARTO host with our proxy:

```ts
/** Base URL for proxied basemap tiles. Absolute on purpose — see note below. */
const TILE_BASE = import.meta.env.VITE_TILE_BASE ?? "https://weather.codyhurst.com/tiles";

static baseUrl(z: number, x: number, y: number, style: BaseMapStyle = "dark"): string {
  const set = style === "light" ? "light_all" : "dark_all";
  return `${TILE_BASE}/${set}/${z}/${x}/${y}.png`;
}
```

Three things to get right:

1. **Use an absolute URL, not a root-relative `/tiles/...`.** AWC also ships as an
   Electron desktop app, where the page is not served from `weather.codyhurst.com` and a
   root-relative path would resolve against `file://` or `app://` and fail. Making it an
   env var with an absolute default keeps both builds working.
2. **The subdomain sharding (`a`–`d`) goes away.** That trick existed for HTTP/1.1
   connection parallelism against CARTO. Our origin is HTTP/2, which multiplexes, so it
   is not needed — and it would break the cache anyway.
3. **Attribution is a licence condition, not a nicety.** The map must visibly credit both
   OpenStreetMap and CARTO, and their logo must not be removed or obscured. Check the
   radar and Map Navigation views actually render this; if they do not, add it. The proxy
   sets an `X-Map-Attribution` header as a machine-readable reminder, but a response
   header is not attribution to a viewer.

Nothing else changes — `getTile`, `preload`, the LRU and the RainViewer overlay path are
all untouched.

#### Free-tier context

5,000,000 tile requests per calendar month. I measured a real session against the live
app: **0 tiles** until a map scene appears, **9** for one Local Radar view, **18** for a
session that also opens Map Navigation. That is ~277,000 radar sessions/month before the
cap, before the shared server cache is even counted. This is not a constraint.

### Still worth doing: make this class of failure visible

A tile that loads successfully but is not what you asked for currently produces no signal
at all — that is the whole reason this went unnoticed. Cheapest useful check: after the
first successful basemap tile, compare byte length against a known-good range or sample a
few pixels, and log loudly if it looks like a placeholder. A one-line console warning
would have saved this entire investigation.

### Longer-term caveat

CARTO says the raster (PNG) basemaps are **being retired** — they are "considering
stopping data updates" and recommend migrating to vector, and the key requirement is
coming to vector too. The proxy softens this: swapping providers later is one
`proxy_pass` line on the server, with no app rebuild. But it is not permanent. If you
ever want out of CARTO entirely, Esri Canvas is keyless and I verified it works
(`services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`
— note **row before column**), at the cost of the positron styling that
`src/devices/profiles/ws4000-v2.ts:80` documents as its deliberate match.

---

## Issue 2 — Times are formatted in the *viewer's* timezone, not the *location's*

**Severity: medium.** Correct for a viewer in the same timezone as the location they are
looking at, which is the common case. Wrong whenever those differ.

### What is NOT wrong — read this first

My first pass reported that sunrise/sunset and the hourly forecast were rendering in UTC
and badly broken. **That was an artifact of my test environment, not a bug.** This server
is `Etc/UTC`, so the headless browser I captured with was also UTC, and the app faithfully
formatted in the browser's zone. A real visitor in St. Louis sees correct times. I am
sorry for the false alarm.

Re-tested with explicit browser timezones, same ZIP 63101 throughout:

| Browser timezone | Sunrise shown | Correct for St. Louis? |
|---|---|---|
| `America/Chicago` | 6:29 AM | ✅ yes |
| `America/New_York` | 7:29 AM | ❌ off by one hour |
| `UTC` | 11:29 AM | ❌ off by five hours |

Hourly forecast, same pattern:

| Browser timezone | Daylight hours shown |
|---|---|
| `America/Chicago` | 12PM–5PM Sunny, 6PM onward Clear ✅ |
| `UTC` | 6PM–10PM Sunny, 11PM onward Clear ❌ |

So the underlying data is right and the day/night icon logic is right. Only the
formatting reference frame is wrong.

### The actual bug

Every date/time formatter in the app calls `toLocale*String` **without a `timeZone`
option**, which means "use the browser's zone" — not "use the zone of the place being
reported on."

`src/core/scenes/scenes/AlmanacScene.ts:28-29`

```ts
sunrise: sun.sunrise.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
sunset:  sun.sunset.toLocaleTimeString([],  { hour: "numeric", minute: "2-digit" }),
```

This is systemic, not one call site. Roughly twenty of them, none passing `timeZone`:

- `src/core/scenes/scenes/AlmanacScene.ts:28,29`
- `src/core/scenes/scenes/HourlyForecastScene.ts:33`
- `src/ui/scenes/HourlyForecastView.tsx:25,50`
- `src/ui/scenes/TemperatureTrendView.tsx:6`
- `src/ui/scenes/PrecipOutlookView.tsx:64`
- `src/ui/scenes/AlertsView.tsx:10,48` — alert expiry times
- `src/ui/scenes/LocalRadarView.tsx:47` — radar capture time
- `src/ui/scenes/RadarMapCanvas.tsx:227` — frame timestamps
- `src/audio/PhraseComposer.ts:445,599` — **the spoken output, so a screen-reader user
  hears the wrong time too**

`grep -rn "toLocaleTimeString\|toLocaleDateString\|toLocaleString" src/ | grep -v timeZone`
finds the full set.

### Why it matters despite being "usually right"

- **Favorites (`M`) is exactly the broken case.** The whole point of saving places is
  looking at somewhere you are not. Save a location in another zone and its sunrise,
  hourly forecast and alert expiry times are all silently shifted.
- **Alert expiry is a life-safety string.** "Expires 8:00 PM" meaning 8 PM *your* time
  when the warning ends at 8 PM *there* is the kind of wrong that matters.
- It is inconsistent with the app's own framing — the on-screen clock showing the
  viewer's local time is correct behaviour; the *weather* times should not follow it.

**Deliberate exception:** the wall clocks in the Weatherscan / WeatherStar chrome
(`WeatherscanFrame.tsx:84`, `WeatherscanLBar.tsx:137-138`, `Lot8sFrame.tsx:101`,
`LdlCrawl.tsx:112`, `Ws4000Footer.tsx:110`) *should* keep using the viewer's zone. Those
are simulating a TV set in the room with you. Do not "fix" those.

### Suggested fix

Nothing in the codebase currently captures the location's timezone —
`grep -rn "timeZone" src/` returns no hits outside the formatter calls themselves. But
you do not need a new API call to get it:

**The data is already in a response you already fetch.** `NwsClient.resolveGridpoint()`
and `NwsClient.reverseGeocode()` both GET `/points/{lat},{lon}`
(`src/core/weather/NwsClient.ts:103` and `:117`) and both throw away
`properties.timeZone`. Confirmed live:

```
$ curl -sS "https://api.weather.gov/points/38.6270,-90.1994"
properties.timeZone: "America/Chicago"
```

So:

1. Add `timeZone: string` to `NwsPointsResponse['properties']`, and surface it on
   `NwsGridpoint` and/or `LocationInfo` — `reverseGeocode` is the natural home since it
   already returns city/state/county for the location.
2. Store it alongside the active location wherever home/favorites are held, so it travels
   with the place rather than being re-derived.
3. Thread it into the scene builders and views, and pass `{ timeZone }` to every
   formatter in the list above. A single `formatLocalTime(date, tz, opts)` helper is
   worth adding so this cannot drift again, and so the audio path and the visual path
   cannot disagree — which is the failure mode this app cares most about.
4. Fall back to `Intl.DateTimeFormat().resolvedOptions().timeZone` if the field is
   missing, so behaviour is never worse than today.

Also check whether the day/night icon selection derives from a formatted hour string. If
it does, it needs the same treatment; if it derives from the raw `Date` and the sun
times, it is already correct and needs nothing.

---

## Test notes

- Capture harness: `playwright-core` + the chromium at `~/.cache/ms-playwright/chromium-1187`.
  Set `timezoneId` on the browser context — **this server is UTC, so an unset timezone
  will make correct behaviour look broken.** That is what caught me out.
- First run shows a ZIP prompt; fill the single text input and click Continue, then allow
  ~14s for data to land.
- `Space` pauses the scene cycle, it does not advance it. `Tab` steps scenes. `N` opens
  Map Navigation, `M` favorites.
- Scenes verified clean and correct today: Current Conditions, Local Forecast, Extended
  Forecast, Travel Cities. Those first three are what now ship on codyhurst.com.
- Radar and Almanac screenshots were deliberately **not** published to codyhurst.com —
  radar because of the watermark, almanac because it was captured before I understood
  Issue 2. The almanac scene is fine to screenshot from a Central-time browser.
