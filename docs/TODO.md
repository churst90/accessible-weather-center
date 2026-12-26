# TODO

Open work, grouped by size. Finished releases, the audits' full findings and the research notes are filed in [`archive/TODO-2026-11-26.md`](archive/TODO-2026-11-26.md). It keeps every measurement and line reference that this list shortens. Line numbers in both files date from 2026-09, so re-check them before editing.

- **S** — under an hour; a line or two in one or two files.
- **M** — one sitting; several files plus tests.
- **L** — several sittings, or a design decision comes first.
- **Waiting** — blocked on something code cannot supply: a capture, a recording, a certificate, a real screen reader, or a decision.

## Next up (after 0.21.0)

In order. Each is described in full below or in its own section.

0. ~~**Notifications beyond home warnings.**~~ Done and released in 0.15.0 (2026-11-28): warnings at favorites, mesoscale discussions, the AFD reader (`T`) and AFD update notifications (`F`). The full record is in the CHANGELOG. What remains of the reader is L5.
0b. **Earthquakes and tonight's sky.** Done 2026-11-28, released in 0.17.0: USGS earthquake notices and Map Navigation's Earthquakes mode (`E` in Favorites), and the `S` reader with the aurora notice. Still open: a mutation run over `src/core/quakes` and `src/core/sky`; real-USGS-text probes of `near` wording for places outside the US (the "km SSW of" titles); the aurora notice at favorites, if anyone asks for it.
1. **The website** (weather.codyhurst.com). Redesigned 2026-11-27, with 0.14.0. The source is kept outside this repo, in `../awc-site`, with its own local history and `deploy.sh`. Done: plain-language copy, the broadcast styling, a Resources page, counted launches and downloads, and the accessibility lead's findings on the old site. The "Hear it" button on the home weather panel done 2026-12-12: it plays the narrator clips for those conditions, only on a press (site commit 6488db8, `js/hear.js`). Whether it has been deployed to the live site is not recorded here.
2. **"Your weather" on the home page.** Done 2026-11-27 as a small script in the site (`js/wx.js`), not a bundle of the app's code: current conditions for a ZIP or the browser's location, read from api.weather.gov in the visitor's browser, so the server never sees where they are. "Hear it" did need the app's phrase code, but not a `/widget/` bundle: `scripts/build-site-hear.mjs` bundles `composeCurrentConditions` and a small gapless player into the site's `js/hear.js` (2026-12-12), and the clips are the media library the site already serves at `/assets/`.
3. **W1, a real screen reader.** NVDA (2026-11-26) and Orca on MATE (2026-11-29) both reported working by Cody. JAWS and VoiceOver still untried.
4. **L2 follow-ups:** text spacing (1.4.12) done 2026-11-29: no text cut under the four overrides in any theme at 320, 1280 and 1920 wide, measured scene by scene with a Playwright probe. The px-to-rem pass done 2026-12-12: every font size is in rem, so the default font size is followed as well as zoom. No text newly cut at a 24 px default in any theme at 1280 and 320 wide, by the same probe; the IntelliStar 2's "Coming up" row now wraps, capped at half its window (at 320 wide and a 32 px default it took all of it). Canvas text on the radar map (9–13 px) and the px media queries are left as they were.
5. **M6, radar after the snow fix,** then **M7, narration and audio.**
6. **Cody's 2026-11-29 list,** released in 0.18.0 with the media library downloader in Settings (`electron/mediaLibrary.ts`; untested on a real Windows install yet): storm outlooks done 2026-11-29 (SPC Day 1–3, `O` in Favorites); hurricanes done 2026-11-29 (NHC forecast track, `H` in Favorites; untested against a live storm, since the season is over: tested on Melissa's advisory 30 from the NHC archive). River and coastal floods done 2026-11-29 (NWPS gauges within 15 miles, `R` in Favorites; tested live on the Tar, Neuse and St. Johns floods). Marine forecast scene done 2026-11-29 (nearest coastal waters zone and NOAA tides, home only; Great Lakes, Alaska and Marianas forecasts aren't in the API's zone forecast, so it's empty there: a follow-up could read the NSH/CWF text products). Fire weather outlooks done 2026-11-29 (SPC Day 1–2 wind/RH and dry thunderstorms, with storm outlooks' `O`; labels checked against the 2026 archive). Then a talk about storm chaser and meteorologist streams. Reading the current outlooks again, with SPC's own text, done 2026-12-26 (`O` from the scenes, `core/spc/OutlookReport.ts`); not in it: the hatched "significant" areas and Days 4–8.
7. **Sean's NVDA feedback (2026-11-29),** released in 0.19.0 with the updater (`electron/updater.ts`, `src/core/update/`) and Settings in tabs. Fixed: Settings read twice, the stage lost to NVDA (now a `Tab` stop, refocused on window focus), empty Map Navigation panels, media Choose all/none. Kept native selects (Alt+Down opens). Custom names for favorites done 2026-12-26 (`N` in Favorites; `Place.label`). Waiting: the silent Windows update (`/S --updated --force-run`) and a for-everyone install's elevation, untested until 0.19.0 updates to a later version on real Windows.

## Cody's list (2026-11-26)

- [x] **Radar says "rain" during snow.** Fixed and released in 0.14.0. The radar now reads rain, snow, and rain-and-snow.
- [x] **Desktop notifications on Windows and Linux.** → L1. Done in code 2026-11-27. Cody confirmed notifications and alerts on MATE 2026-11-29, and the earthquake and sky notices. Sean confirmed they work on Windows 2026-12-15. An AppIndicator desktop is still to try.
- [x] **All visual correctness fixes.** → S2 and M2. Done 2026-11-27, except the WeatherStar 4000 v2's light radar basemap outside high contrast (S2, kept for period accuracy).
- [x] **The whole keyboard batch.** → M1. Done 2026-11-27.
- [x] **Mutation testing.** Every planned target done 2026-11-26; scores and follow-ups in M10.
- [x] **Release archives.** Checked; nothing needed tidying. Windows ships a `-setup.exe` installer and a single-file `-portable.exe`. Linux ships an AppImage (portable), a `.deb` (installer) and a `.tar.gz` with one top-level folder.
- [ ] **Dead-code and comment cleanup.** This is ongoing: do it in the files each task touches. The radar decoder was done with the snow fix. → M11 for a whole-tree pass.

NVDA: Cody reported on 2026-11-26 that speech and reading behave correctly. One deliberate check is still worth making: clear the settings, relaunch, and confirm the first-run ZIP prompt is spoken (Waiting W1). JAWS and VoiceOver have never been tried.

---

## Small

### S1. Keyboard and focus one-liners
- [x] **Settings steals focus every 10-30 seconds.** Fixed 2026-11-26: `ModalDialog` reads `onClose` through a ref and keys its focus effect on `[open]` only, so no call site has to remember `useCallback`.
- [x] **Submitting a ZIP drops focus to `<body>`.** Fixed 2026-11-26: the field is `readOnly` during the lookup (not `aria-disabled`, which NVDA would read as "unavailable" on a field you can still arrow through) and the button is `aria-disabled`. A short ZIP in favorites is now refused out loud. Open from the review: FirstRunSetup speaks its error and also renders it as `role="alert"`, so NVDA may say it twice; favorites shows no visible error text.
- [x] **`,` and `?` don't pause the rotation** the way `m` and `n` do. Fixed 2026-11-26 (`usePauseWhileOpen`): the dialog pauses and silences the loop, and closing it resumes only a pause it took.
- [x] **`Space` is missing from the startup announcement.** Fixed 2026-11-26.
- [x] **No `isEditable` bail** in `useArrowList` and `useArrowGrid`. Fixed 2026-11-26. The review also found Enter on Favorites' Add button opening the highlighted place instead of clicking; fixed with `isActivatable`.
- [x] **Turning voice clips off shortens every scene by 3 s.** Fixed 2026-11-26: the delay now applies with or without narration.
- [x] **A scene that failed gets a 5-second hold, the shortest in the app.** Fixed 2026-11-26: it gets the scene's own `defaultHoldMs`.
- [x] **A stalled narration clip freezes the loop.** Fixed 2026-11-26: the scheduler waits at most 90 s for narration, and a failed clip counts as finished.
- [x] **`storm-approaching` re-announces the same storm on every scan.** Already guarded: `StormScanner.emitPerStormEvents` keys every announcement on the tracker's persistent storm id. Pinned by `tests/StormScanner.test.ts` (2026-11-26).
- [x] **No keyboard path to quit, and hide-to-tray is silent.** Fixed 2026-11-26: Ctrl+Q (Command+Q on Mac) in the main process, listed in Help; the first hide each session shows an OS notification saying where the app went.

### S2. Visual and motion one-liners
- [x] **An app "Reduce motion" setting,** OR'd into `useReducedMotion`. Today only the OS preference stops the looping weather and alert icons, so someone who hasn't set it has no way to pause them (2.2.2). One switch should move every animated icon and the radar loop to stills together. From the accessibility review of the alert icons, 2026-11-28. Done 2026-11-28: Settings → Display → Reduce motion sets `body[data-motion="reduce"]`, which `useReducedMotion` and every reduced-motion CSS block also follow, so the switch and the OS preference each stop the same things.
- [ ] **Reduced motion shows only three cities on the city ticker** (`weatherscan.css`, the reduce rule hides each stop after the third). Screen readers get all of them from the sr-only list, but someone reading by eye loses the rest. Wrap them instead, as the LDL and the WS4000 bar now do. From the accessibility review of Reduce motion, 2026-11-28.
- [ ] **Moon pictures, alert icons and weather icons come from module globals** set in a theme effect, so a theme switch while the Almanac is up repaints its moons only on the next render. Visual only.
- [ ] **WS4000-v2 radar on a near-white basemap.** Heavy returns are 1.04:1 against it. Switching to `dark_all` (`sceneRegistry.tsx:103`) is one line, but it is a period-accuracy trade; see archive "Visual layer". Deferred 2026-11-27: high contrast already switches to the dark basemap.
- [x] **High contrast switches off during a severe alert on IntelliStar 2.** A specificity bug: `weatherscan.css:430` beats `:231`. Fixed 2026-11-27: a later, more specific high-contrast rule.
- [x] **One `@media (prefers-contrast: more)` block** that reuses the high-contrast declarations. Also read `nativeTheme.shouldUseHighContrastColors` in main. Done 2026-11-27 in the renderer instead: high contrast is on whenever the system asks for more contrast or forced colours, live, so it works in the browser build too. The Settings hint says so.
- [x] **Four themes paint text on an undarkened photo.** Move the scrim into the base `.ws-frame` rule (`weatherscan.css:250`). Fixed 2026-11-27: a photo always comes with `--ws-photo-scrim` (`setSceneBackdrop` in `themes.ts`); a theme with no photo gets none.
- [x] **The focused-cell border loses on 7 of 10 themes.** A specificity bug (`weatherscan.css:899`). Fixed 2026-11-27: the focused rules carry `body[data-theme]`.
- [x] **The "Incomplete Data" swatch is invisible on the pink header** (1.24:1). Fixed 2026-11-27: a black edge and a white inner ring.
- [x] **Radar animation ignores reduced motion** in `LocalRadarView` and `MapNavView`. Pass the existing preference through. Fixed 2026-11-27 (204e24f).
- [x] **`ws-severe-pulse` and four transitions have no reduced-motion guard** (`weatherscan.css:445,665,896,1477,1920`). Fixed 2026-11-27. The startup splash keeps its fade on purpose.
- [x] **Seven conditions have no reduced-motion still.** Fixed 2026-11-27: every set has a still of its own art for every condition (`iconSets.ts`, tested), and under reduced motion a theme shows that still or nothing, never an animation.
- [x] **Two low-contrast elements: the IntelliStar 2 LOT8s window wash and the WeatherStar XL `.ws-status-bar`.** Each needs a scrim or a text shadow. Fixed 2026-11-27: the LOT8s layer has a text shadow and IntelliStar 2's severe photos the scrim; XL's status bar was already 70% black, and high contrast blanks both.
- [x] **WS4000-v2 header text runs from 1.48:1 to 2.84:1.** High contrast doesn't reach `.ws-header::before`. Fixed 2026-11-27 for high contrast, which now blanks the header's pseudo-element bands. The period colours stay otherwise.

### S3. Markup one-liners
All done 2026-11-27 (204e24f).
- [x] **Temperature Trend's direction arrow has no accessible text.** Its `aria-label` sits on a `div` and is dropped (`TemperatureTrendView.tsx:52`). Copy the pressure-glyph pattern from `CurrentConditionsView`.
- [x] **The PRECIP legend exposes nothing to assistive tech** (`PrecipLegend.tsx:44`). Use `role="img"` or an `sr-only` sentence.
- [x] **Five more `aria-label`s on generic elements are dropped:** `CurrentConditionsView:56`, `LocalForecastView:33`, `CityTicker:81`, `Lot8sFrame:121`, `PrecipLegend:46`.
- [x] **`role="list"` on a `<dl>`** (`OvernightForecastView:59`) and an orphan `listitem` (`FeelsLikeView:40`).
- [x] **A stray `aria-live`** in `FeelsLikeView:56`.
- [x] **`PrecipOutlookView` has no `<caption>`.** In `LocalRadarView` and `DetailedConditionsView` the `aria-label` hides the caption.
- [x] **Visual headings that aren't headings,** and a duplicate `<h2>` in `SceneUnavailable`.
- [x] **Sliders announce bare numbers.** Add `aria-valuetext`.
- [x] **Scene-toggle groups in Settings are styled `div`s.** Make them `fieldset` and `legend`.
- [x] **Unavailable products narrate and then deny themselves.** `App.tsx:427` should check availability before speaking.
- [x] **Speech text gaps:** no unit on "Feels like 95" or on the trend highs and lows; `%` instead of "percent"; "45 minute delay" is always singular; raw NWS enums come before the alert headline.
- [x] **No `sr-only` sentence states the radar's scale and range.** The map attribution sits inside `aria-hidden`.

### S4. Desktop shell one-liners (do these first in L1)
- [x] **Closing the window on a desktop with no tray strands the app.** Closing now minimizes when `XDG_CURRENT_DESKTOP` is exactly `GNOME` (stock GNOME has no tray; Ubuntu's `ubuntu:GNOME` does). A heuristic: Electron cannot ask whether a tray host exists.
- [x] **Single-instance lock.** A second launch reveals the first window.
- [x] **`force-renderer-accessibility` on Linux.**
- [x] **The runtime app name was the slug.** Now "Accessible Weather Center"; `userData` is pinned to its old directory so settings and the media library stay put.
- [x] **Tray restore used `isVisible()`.** One `revealWindow()` (restore, show, focus) serves the tray, a toast click and a second launch.
- [x] **`minimizeToTray` deleted** from the bridge and main.
- [x] **`minWidth`/`minHeight` are capped to the work area.** Whether the scenes reflow that small is L2.
- [x] **Auto-launch on login**, as a setting. Done 2026-11-29, off by default: Settings → Startup. `setLoginItemSettings` on Windows and macOS, an XDG autostart file on Linux (`electron/autostart.ts`). Started at login it goes straight to background mode and never shows or focuses the window. Still to try on Windows, and on MATE whether marco flashes the window on a no-tray desktop.

### S5. Housekeeping
- [x] **Unused Allan Jackson intro keys `dailyPlanner` and `thirtySixHour`.** Already wired: `ERA_INTRO_KEYS` in `sceneSegments.ts` picks them on his pre-2004 units (WeatherStar XL, Weatherscan Local), and `npm run clips:explain` shows them playing. Checked 2026-11-28.
- [x] **Dead Jim Cantore radar clip references.** Already gone: `narratorSchema.ts` now records why he has no radar intro, and the matrix test pins it. Checked 2026-11-28.
- [x] **Font loads.** Done 2026-11-28, and smaller than it looked:
  - "Akko Pro" was never declared, so the IS2 LOT8s bar fell back to Interstate. It now loads `akkopro-light.ttf` at weight 300.
  - `akkopro-thin.otf` is not AkkoPro-Thin. Its internal family is Akko *Rounded* Pro, a different design, so it stays unused. The real Thin (IS2 TextForecastFS, 51pt and 80pt) is a sourcing item.
  - `Star 4 Radar` is the WeatherStar 4000 v1's radar city-label face. The app draws no city labels of its own (they come baked into the CARTO tiles), so it has nowhere authentic to go until the radar labels cities itself.
  - The nine unloaded Star3000 weights (Heavy, Outline, Extended and so on): the one WS3000 capture shows a single regular weight, so there is no reference for using them.
- [ ] **Run `nginx -t` before the first reload on the OVH box.**

## Medium

### M1. Keyboard batch (Cody's item)
The design notes in the archive ("Next session — start here", item 5) came out of the keyboard review and aren't derivable from the code. Read them before starting.
- [x] **Make the three listboxes reachable:** `tabIndex={0}`, stable option ids, and `aria-activedescendant` on the two MapNav lists. `PlacesMode.tsx:183` needs only the `tabIndex`. **No per-container keydown handlers.**
- [x] **Map Nav swallows `Tab`** (`MapNavView.tsx:251`). This must ship with the listboxes or it becomes a trap. Make the mode strip a real `tablist`, which also un-hides the mode tabs (`:464`).
- [x] **Grid Explorer readout becomes a `<dl>`** (`MapNavView.tsx:588`).
- [x] **"Single-key shortcuts" checkbox in Settings** that calls `KeyboardRouter.setEnabled()`. This is the WCAG 2.1.4 answer.
- [x] **Escape while a dialog is open** should silence speech. Done 2026-11-27 as silence *and* close: the dialog pattern says Escape closes, and a dialog that ignored it would strand keyboard users. Favorites and Map Nav already silenced on the way out; Escape stays their exit, since with single-key shortcuts off it is the only one.

### M2. Visual batch, the parts that aren't one-liners
- [x] **High contrast misses ~60 hard-coded colours** (header bands, alert chrome, tickers, LDL, LOT8s, the radar canvas). Done 2026-11-27: one block of overrides in `weatherscan.css`, and `tests/highContrastCoverage.test.ts` fails on any class painted a fixed colour that it misses. The radar canvas was done in 204e24f.
- [x] **Alert severity is shown only as a coloured dot.** Done 2026-11-27 (7d8506b): the level as a word and a shape.
- [x] **Radar band is colour-only on the canvas.** Done 2026-11-27 (204e24f): band letters, shapes and hatching.
- [x] **Travel Cities `div role=table` with `display: contents`.** Done 2026-11-27: a native table with the city as row header.

### M3. Reading time and the rotation
Done 2026-11-27. Ctrl+Space pauses too, so the loop can be paused with single-key shortcuts off.
- [x] **Arrowing through a scene doesn't extend its hold.** Reset the hold timer on scene-local navigation.
- [x] **No adjustable scene length.** Add a global 0.5×-10× multiplier; this also covers the old "scene-duration overrides" item.
- [x] **Extended Forecast narrates ~45 s of speech into a 16 s hold,** and narrates more days than it shows.
- [x] **The `setTimeout(…, 0)` race decides whether narration is waited for** (`SceneScheduler.ts:351`).
- [x] **No "say that again" key.**
- [x] **No setting to suppress radar nowcasts.** NWS alerts stay exempt.
- [x] **Eligibility predicate on `Scene`.** Alerts with nothing active, and Airport Delays and Traffic with no upstream data, should be skipped.

### M4. Scene semantics
- [x] **Seven scenes read every value twice** (label on the `listitem` plus exposed children). Build the "visual and semantic are siblings" rule the README promises.
- [x] **Section names don't match the heading.** Use `aria-labelledby` to the frame's `<h2>`.
- [x] **An em-dash reads as silence for missing values.** Say "not yet known", "stationary" or "unavailable" instead.
- [x] **One formatter producing a display string and a speech string** (°, mi, inHg, mm/hr, "T-Storms").
- [x] **Hourly:** no summary sentence; it shows 8 of the 12 hours it fetches and narrates hours you can't reach. Temperature Trend doesn't say when the peak occurs.

Done 2026-11-27. `src/core/said.ts` is the one formatter; `src/ui/scenes/sceneSemantics.tsx` holds `SceneSection`, `SpokenItem` and `SaidValue`. Found on the way: the Star4000, Star3000 and StarJR fonts draw dashes and arrows as blank glyphs, so a missing value and the trend arrow were invisible on those machines. Their `@font-face` rules now leave those ranges to the fallback font. The accessibility-lead review then caught Overnight still unconverted, the place name missing from every region, two formatters on Radar and Airport Delays, and empty scenes reading their title three times; all fixed, with tests. The corner "AWC · LIVE" bug that overlapped the last column's percentage on Hourly and Temperature Trend was fixed in L2 (060dc16): it now sits beside the scene title, which wraps before reaching it.

### M5. Forms and errors
- [x] **The NWR station picker is a bare `<datalist>`.** Replace it with a real combobox.
- [x] **Errors that reach nobody:** the station-list fetch, PlacesMode's add-ZIP error, and `aria-invalid` on first run. `SettingsStore.update()` doesn't validate.
- [x] **First run is a keyboard trap when offline.** Add a skip, manual coordinates, or quit.
- [x] **Per-scene empty states.**

Done 2026-11-27. First run takes coordinates typed by hand and, in the desktop app, has Quit; `placeFromCoordinates` is in `core/places/zipLookup.ts`. `ui/semantic/FieldError.tsx` is the one error pattern, and `ui/settings/StationCombobox.tsx` the picker. `SettingsStore` checks every key against a rule. Found on the way: both ZIP forms' `pattern` attribute made Enter on a short ZIP show Chromium's own tooltip and never run the app's check, so the forms are now `noValidate`; the call-sign rule as first written would have refused weatherUSA's second mounts (`KEC55_2`); and the Extended Forecast drew an empty grid with no days. The other scenes already had empty states from M4. The accessibility-lead review then caught a refused call sign being shown but never said (Enter leaves focus in place, blur has moved on), the field claiming "expanded" with nothing listed, and the ZIP/coordinates toggle still working mid-lookup; all fixed, with tests.

### M6. Radar, building on the snow fix
- [x] **Wire the Weatherscan V2 legend art.** Done 2026-11-28, differently: the radar is now repainted from RainViewer's colours in TWC's ramp (`RadarRamp.ts`), and the key is drawn on the map from the same stops rather than from the PNGs. The stops' colours are the 13 `legendColors` and the snow pair from `LocalDoppler.prod` (`twc_wxscan_dynamic-2.13_p1`); the dBZ each sits at is ours, placed so every spoken band starts on one. The PNG snow art is cyan, which matches neither that script nor the map, so it stays unused. There is no Mix swatch: RainViewer types a pixel rain or snow, never mix. The WS4000 v2 paints in its own eight header steps instead; under high contrast it moves to the dark map and Weatherscan's ramp, because its near-black step would vanish, and its header key hides.
- [ ] **Pre-2007 devices get a light/heavy key;** from May 2007 the mix and snow swatches appear only when frozen precipitation is detected. The map's key now switches on snow in the loop for every unit painted in Weatherscan's ramp; what remains is keeping the pre-2007 units on Light/Heavy always.
- [x] **Surface `isNew` and `intensifiedBands` from `StormTracker`,** plus a frame-to-frame delta sentence. Notices half done 2026-11-29: the scanner's new, approaching and intensified events are one notice per storm a scan, spoken, toasted and chimed (`stormNotices.ts`, the "radar" cue). The delta sentence done the same day: the tracker counts new, stronger, weaker and gone against the frame before (`RadarChange`), and the radar scene says it after the storm count.
- [x] **Announce the preset name on scene entry** ("Local Doppler Radar"). Done 2026-11-29: the scene takes its title from the device profile's product name, so the heading and the entry speech match. Up Next still lists the generic scene titles, as it already does for the Extended Forecast.
- [x] **Beam-height honesty in probe results:** the radar site, range and beam height. A distant "no echo" isn't "no precipitation". Done 2026-11-29: `core/radar/beam.ts` (0.5 degree tilt, 4/3-earth), sites from `api.weather.gov/radar/stations`, on Map Navigation's `Enter` readout. The arrow-key brief readout still says "Clear."; it is meant to be short.

### M7. Narration and audio
- [ ] **Paginate the Local Forecast,** one period per page across three to four pages.
- [ ] **Regional Forecast scene.** Chandler has 32 clips waiting; Amy has one.
- [ ] **Allergy/pollen scene,** for Amy's one unused clip.
- [x] **Gapless clip playback** (decode to `AudioBuffer`), done 2026-12-12: started on the audio clock, 80 ms apart as before, decoded clips cached.
- [x] **Crossfade between music tracks**, done 2026-12-12: 3 seconds, equal-power, at natural ends only.
- [x] **Recency-weighted clip choice**, done 2026-12-12: a scene intro rests until half its pool has played since.
- [x] **Widen Chandler's pools.** Done 2026-12-12, by the library's own transcription (`Chandler/index.txt`): 153 of 202 in use, up from 98. The rest are out on purpose (narratorSchema.ts says why).
- [x] **Chandler's "Coming up, a look at your local radar, but first…" lines.** Done 2026-12-12: the 26 clips open the current conditions or the 36-hour forecast, half the time, only when the radar comes later in the same pass with the loop running (`SceneScheduler.comesLater`), and on one of the two scenes a pass. Left out: his radar lines about the precipitation's movement (lr 2, 10, 11), as the radar can show one still scan and the loop isn't 90 minutes; and "Today's regional forecast", which waits for a Regional Forecast scene (above).

### M8. NWR
- [x] **No on-screen indicator of which station is playing.** Done 2026-12-26: in the header, as plain text; `Shift+0` says it.
- [x] **No key to cycle call signs.** Done 2026-12-26: `9` and `Shift+9`, nearest to home first (`audio/WeatherRadio.ts`).
- [x] **The station directory is short.** Done 2026-12-26: all of the relay's stations, 118 that day, up from 34, each placed by the Weather Service's transmitter list (`scripts/build-nwr-transmitters.py`). The other 900 or so transmitters aren't relayed, so there is nothing to play.

### M9. Assets that are already on disk
- [ ] **Weatherscan Local "transition slides."** Six files, unused, and not what the archive called them (looked at 2026-11-28). They aren't title cards. They are per-scene panel overlays, black for transparent, the same 2894×2160 as the neighborhood photos: Now is the conditions panel with Humidity, Pressure, Wind and Gusts labels; Extended the five-column frame; Almanac the "Moon Phases" frame; Radar the light-to-heavy strip; Satellite "PAST 10 HOURS"; Near_36 an empty frame. They only make sense on a fixed 4:3 Weatherscan Local layout. Over today's reflowing, zoomable cells the baked-in labels would sit beside the wrong data. → a fixed-layout Weatherscan Local, like `Lot8sFrame` for IS2.
- [x] **Alert icons.** Done 2026-11-28. The IntelliStar 2's animated glyphs (`shared/icons/42x42sa/`) stand before each event name in the Alerts scene, on the IS2 theme only (`visuals.alertIconSet`), since no earlier unit drew them. `alertIcons.ts` maps NWS event names, including the 2024-25 renames, and leaves an icon off where none fits. Decorative (`alt=""`, `aria-hidden`). Under reduced motion a still from `build-icon-stills.py` (the resting frame, not a motion blur), or nothing. The red-disc `lot8-sa` copies are for the LOT8s bar, which shows no alerts yet.
- [x] **Moon-phase icons for the Almanac.** No rounding needed: all four sets have only the primary phases because the real almanacs showed the *next four primary phases*, each with its date and icon. The Almanac shows the current phase as text. Build that row (dates from SunCalc, each era's own set, speech per cell), then the icons have their place. Done 2026-11-28: `nextMoonPhases` (Meeus ch. 49, true phases, within a minute or two of the published times) and a second Almanac row, dated in the place's zone, each cell read as "New Moon, Tuesday, December 8". `visuals.moonIcons` on the five units with art: both WS4000s (`legacy/ws4000-moon`), Weatherscan Local (`backgrounds/moon`), V1 (`chrome/*Moon`) and V2 (`moonphases/`, with FIRST and LAST swapped: FIRST.png is lit on the left, which is a last quarter seen from the US). Not yet matched: the WS4000 capture (`docs/reference/ws4000/4000-v1-Almanac.jpg`) shows greyscale photographic moons, in the order New, First, Last, Full, not the cartoon `ws4000-moon` set, which may be a later build's.
- [x] **Weatherscan Local is on the wrong icon set.** Fixed 2026-11-27, with the XL, IS1 and the other two Weatherscans; see the icon table in `legacy-eras.md`. `WI00-47` stay unused: they are Apple CgBI PNGs that browsers cannot decode.
- [ ] **Traffic flow colours and highway shields.**
- [ ] **HD WebP coverage is 29 of 47 conditions;** the rest fall back to low-res GIFs. Fidelity only, as the fallback chain is sound.
- [x] **`check-asset-refs.mjs --unused`** with an allowlist for interpolated pools, so the asset audit stops being done by hand. Done 2026-11-28: `npm run assets:unused`. Dynamic references count as patterns, bare directories as icon-set bases, and `POOLS` lists narration, music, data and inbox. First run: 2,409 of 14,055 media files (294 MB) unreached. The large ones are IS2 `backgrounds/Holidays/` (345 files, 108 MB) and its `jr/holidays/` copy, `intellistar1/icons/regional/` (69, 30 MB), V2 `chrome/` PNG originals (47 MB), the IS1 blur pool, 396 Helvetica faces, and `shared/sfx/`.

### M10. Mutation testing
- [x] **Set up Stryker** (29d5bac). Run it on demand, never in CI, capped: `STRYKER_TARGET=<name> timeout 3600 taskset -c 0-3 nice -n 19 npm run test:mutation`. `stryker.config.mjs` has one target per module below, each listing the test files that cover it. Reports go to `reports/mutation/<target>.html`, which is gitignored.
- [x] **Fixed a test-runner race that faked kills.** Stryker runs its workers in one sandbox, and both runs shared `.test-dist`. Each run's opening cleanup could delete the other's bundles or junit report, so 298 of 873 "kills" in one pass were runs where every test passed. Each run now gets its own `.test-dist-<pid>`. The first radar score, 67.9%, was inflated by this.
- [x] **Radar (2026-11-26).** Honest baseline 62.8%: 1,066 mutants, 12.5 min.

  | File | Score | Where the gaps are |
  |---|---|---|
  | IntensityLegend | 91% | Nothing worth chasing |
  | StormScanner | 79% | Was ~60%. The scan loop is now tested over fake tiles: frame dedupe, errors, place change, probe, polling |
  | RainViewerSampler | 78% | Was 40%. Fake Image and OffscreenCanvas in `tests/fakeTiles.ts` |
  | StormClusterer | 73% | Neighbour-loop bounds, the `minCells` default |
  | TileMath | 71% | Mostly URL strings |
  | Palette | 42% | Table rows, see below |
  | StormTracker | 40% | **Next.** Storm matching across frames, movement and ETA. These feed every "approaching" announcement |
  | MapTileCache | 11% | Base-map display cache and a tile-brightness diagnostic. Low value, left alone |

  Palette rows: RainViewer's table repeats white for 65–74 dBZ and green for 75–95, and the last row of each run wins the lookup. So white always decodes as 74 and green as 95. That's harmless, since both are extreme. Emptying any earlier row in a run changes nothing, so those mutants can't be killed. The rest survive only because no fixture decodes them. One pixel per distinct colour would kill them.
- [x] **StormTracker tests** (50f7826): 40% → 80%. Radar overall 62.8% → 66.2%.
- [x] **Targets worked through, 2026-11-26.** Each got tests for its meaningful survivors. What's left is equivalent: guards with a second guard behind them, cleanup that nothing observes, and regex variants no real input hits.

  | Target | Before | After | Commit | Found along the way |
  |---|---|---|---|---|
  | `queue` (AnnouncementQueue, modality) | 64% | 80% | d26a6cc | 82% after kept polite news (with discussions). Its one survivor arms a timer for an empty held queue, which then does nothing |
  | `alerts` (AlertWatcher) | 83% | 93% | 315c136 | |
  | `favorites` (FavoriteAlertWatcher) | 95% | 100% | (with the feature) | A re-sync rebuilt every watcher and would have re-told warnings already told |
  | `time` (core/time.ts) | 85% | 92% | 5b4b0b0 | |
  | `scheduler` (SceneScheduler) | 54% | 87% | ddc9e09 | Two open questions, below |
  | `keyboard` (KeyboardRouter) | 55% | 89% | 87b87f3 | **Bug, fixed:** the 2.1.4 off-switch didn't silence Space |
  | `places` (PlacesStore) | 42% | 92% | 3aa3ed3 | |
  | `weather` (WeatherService, NwsClient) | 44% | 91% | cbb7a58 | **Bug, fixed:** a 0.02 inHg change read steady or rising depending on float rounding |
  | `discussions` (discussion, DiscussionWatcher) | 82% | 97% | (with the feature) | Run on all 14 real SPC and WPC products. **Bugs, fixed:** WPC's "DISCUSSION....A band" (four dots) left a stray dot at the start; a sentence starting with a time ("12Z observed…") wasn't split, so a summary taken from the discussion ran past its 300-character cap; "north of Ft. Lauderdale" ended a sentence. The 14 left are equivalent: the polygon edge rule mirrored, `±1` month in either order, header anchors no real product reaches |
  | `afd` (afd, afdSpeech, AfdStore) | 73% | 89% | (with the feature) | Run on 21 real AFDs from seven offices, then each one changed one way other offices write it: CRLF, no `$$`, text on the heading line, Oxnard's stamps without the dot or across a month end. No bugs from the survivors; the real-text probe before them found point temperatures with no low/high joined by commas, not "and". Speech and store 100%. The 74 left are the parser's: regex anchors on text already trimmed and single-spaced, wrap-loop limits a blank-line check already stops, stray lines between `&&` and the next section that fold to an empty note |
  | `afdWatch` (AfdWatcher, offices) | 98% | 99% | (with the feature) | Run on the fixtures' 14 real consecutive issues at seven offices. The probe found the update note can't be trusted for what changed: Miami's "New AVIATION" issue also redid the point table and the headlines, so changes are by text. One survivor killed with a test (a correction under the same issue time isn't news), then the spoken list capped at three after the accessibility review; the one left is `null` for `undefined` from a failed fetch, the same to the check after it |
  | `phrases` (PhraseComposer) | 32% | 65% | 90c2b35 | 1,670 mutants. The rest are mostly the guessers' long regex tables and text-only segments. Tests added after the rerun (b07feae) aren't in the 65%. **Bugs, fixed:** five forecast clips played the wrong weather (80921fc); watches and advisories were announced as warnings (150c3c1); longform clips added weather the forecast didn't say, for most ordinary periods (0ba732a); "becoming northwest" was never spoken, and wind ranges were said wrong (90c2b35); feels-like played as a bare second temperature, and holiday periods went unnamed (b07feae) |

- [x] **Space-to-pause swallowed Space on buttons.** Fixed 2026-11-26 after accessibility-lead review: `shouldHandle` now receives the event, and `toggle-pause` refuses when not in scene mode or when `e.target` is a button or link. Checkboxes, radios and selects were already exempt as inputs. Test in screen-reader focus mode: browse mode presses buttons itself, which hides the bug.
- [x] **Forecast wording.** Fixed 2026-11-26 (b2d3f44). (1) Night periods now take the late-night twin of each afternoon clip (7xx3 → 7xx0, e.g. "rain developing late") when the forecast has time words, and the untimed clip otherwise. The extended-forecast 7xxx clips, which all say "afternoon and evening", are never used at night. (2) "Becoming Sunny" gets 9003, "clouds giving way to sun in the afternoon". (3) The wind is read after a longform clip, since none names a direction or speed.
- [x] **Nothing reads `fallbackText`.** This is by design: the screen reader gets the scene's `speech` (App.tsx), and the voice plays clips only. The comments that claimed otherwise are corrected (b2d3f44). The consequence stands: Amy, Chandler and Silent say only their titles, and text-only parts of Jackson's and Cantore's scripts are silent in the voice. See the outline in docs/reference/vocal-local.md for whether that should change.
- [ ] **Narration doesn't match the record.** Voices partly done 2026-11-26: the 4000 v2 and the Jr now default to silent. The 4000 v1 was relabelled 1992–95 on 2026-11-27 and keeps Chandler. Screens done for the IntelliStar 1, the same day: it reads Now, Local Forecast and alerts, says only the title on Week Ahead, radar and traffic, and is silent on the rest. The 4000 and Jr speak when they were silent, every screen is narrated when the IntelliStar 1 read only four, current conditions are introduced twice, and "Your" and "Our" are mixed. The plan is in docs/reference/vocal-local.md, "What should change in the app" (Cody to decide which).
- [x] **Scheduler questions (Cody to decide).** (1) `upcoming()` lists the on-air scene only if it is still enabled, which contradicts its comment. (2) With a single enabled scene, each hold re-enters it, so it re-narrates every cycle. Decided 2026-11-28: (1) list the on-air scene until it ends, done; (2) keep re-narrating every cycle, as now.

  No tests at all yet, so nothing to mutate until they exist: **SunCalc** (decides day or night narration; write its tests first), SettingsStore, zipLookup, FaaClient.

### M11. Structure and tooling
- [ ] **Whole-tree dead-code pass.** `ts-prune` or `knip` to list unused exports, then delete. Comments trimmed to the ones that earn their place.
- [ ] **Move persistence to Electron `userData`.** localStorage is origin-scoped, so dev and packaged builds don't share settings.
- [ ] **Type the IPC bridge end to end.**
- [ ] **Loop integration test:** mock `WeatherService`, run the scheduler, and assert the speech and event sequences.
- [ ] **Code-split by device.**
- [ ] **Mount `AnnouncementRegion` in its own `createRoot`** so an `App` crash can't take speech with it.
- [ ] **Docs:** `accessibility-rules.md`, `data-sources.md`, `themes.md`.
- [ ] **Phase 4 leftovers:** pull shortcut registration out of `App.tsx`, move narration dispatch into scenes, and per-theme frame variants. Low payoff until a feature needs them.

## Large

### L1. Desktop notifications and the tray (Cody's item)
Tray-minimised is the everyday mode, and a hidden window has no accessibility tree. The toast *is* the warning. Start with S4.
- [x] **Windows:** `app.setAppUserModelId()`, matching the installer's appId. Sean confirmed toasts work on Windows 2026-12-15 (which build was not said). The portable build installs no Start-menu shortcut, so Windows may still drop its toasts; the tray menu and the window say so if it reports a failure.
- [x] **Linux:** `notify` returns shown, refused, or unconfirmed (five seconds with no word; some daemons never confirm). A refusal is put in the tray menu and said when the window is next open; Settings has a "Send test notification" button.
- [ ] **Try the tray and toasts on a real desktop.** Done: MATE (Cody, 2026-11-29) and Windows (Sean, 2026-12-15). Still open: an AppIndicator desktop, and on MATE whether a critical toast staying until dismissed (mate-notification-daemon 1.28 has no persistence) suits a long Flood Warning.
- [x] **Updates are classified** through NWS `references`: new, replaced (another event), upgraded (any rise in severity, certainty, urgency or an impact tag such as `tornadoDamageThreat`), extended, cancelled, or continued. Only continued is quiet: one polite line, no tone, no toast. A forgotten or unseen earlier message counts as new. `critical` urgency for warnings only (Linux; Windows ignores it).
- [x] **Toast text:** the event and what changed, then until when (in the place's zone), the instruction's first sentence if it is 300 characters or less, and the home place, or the county list cut between counties. No ellipses; every line ends in punctuation.
- [x] **The storm's town in its notification** (Cody's ask, 2026-12-13): "The storm is near Brent, Alabama." ("The hail is…", "The rotation passed…"), or the county past 10 miles from a town, from NWS `/points` at the storm's position, waiting at most 2 seconds (`core/alerts/stormTown.ts`). Radar detections, mosaic hail and rotation, lightning jumps, ProbSevere, StormScanner and warnings' motion; notifications only, not the narration. Storm reports already name their town.
- [x] **Tray menu:** the alerts in effect as the first, enabled item (GTK skips disabled items), a notification problem if there is one, a Show/Hide toggle and Quit, with mnemonics. The tooltip says the same.
- [x] **Custom alert sound on the toast.** Toasts are silent and the app plays its own tone. Not yet heard with the window hidden on a real desktop. Decided 2026-11-26: the app never pops up or takes focus on an alert. The notification, with its own sound, is the whole tray-user path. Windows toasts take a custom sound only through the toast XML's `audio` element, and libnotify's `sound-file` hint is honoured by some daemons and not others. So play the sound from the app itself (the window is hidden, not closed) and keep the toast silent, so it is never doubled.
- [ ] **Accelerators lost with `Menu.setApplicationMenu(null)`.** Zoom is back (`electron/zoom.ts`, L2) and Ctrl+Q / Cmd+Q quits (`electron/main.ts`). Still missing on macOS: Cmd+W and the clipboard commands.
- [ ] **macOS needs a one-colour template tray icon.**

### L2. Text scaling
- [x] **Nothing reflows.** `.ws-frame` is `100vh` with `overflow: hidden`, and two themes size their text in `vh`. At 175% the bottom of every scene is clipped.
- [x] **Text spacing (1.4.12).** Done 2026-11-29: no text cut under the four overrides in any theme at 320, 1280 and 1920 wide (see Next up, item 4). Original worry: several boxes with a fixed height and `overflow: hidden`, and a few `line-height: 1` rules, may clip text when a user's stylesheet widens line, letter or word spacing. Test with the text-spacing bookmarklet.
- [x] **Base font size.** Done 2026-12-12: text is in `rem`, so it follows a changed default font size as well as zoom.

Done 2026-11-27. `.ws-stage` scrolls; under 480px tall the whole frame does. `WeatherscanFrame` scrolls the `aria-current` item into view and takes Shift+Up / Shift+Down to scroll, which the two arrow hooks now ignore. The column grids wrap under 900px wide. Each `vh` font size is `max(vh, rem)`, the rem being its size on a 720-tall window, so zoom enlarges it from there (on a tall screen 200% gives about 1.3x, not 2x: the vh size was already larger). Found on the way: the desktop app couldn't zoom at all, since the null app menu took Electron's zoom keys with it; `electron/zoom.ts` puts them back and keeps the factor in `zoom.txt`. The accessibility-lead review caught the stage having no keyboard scroll for text between items, a 400% window leaving the stage almost no height, and the moved corner bug meeting a long title; all fixed, with tests.

### L3. Radar engine
Most of this was built under `docs/radar-design.md`, whose phases 1 to 8 were done 2026-12-06 to 2026-12-12 and released through 0.20.0. That file has the full record; what is listed here is what's left. Rewritten 2026-12-15.
- [ ] **Extract `src/core/radar` behind a provider interface.** RainViewer stays the baseline; NWS Level III is the US enhancement and falls back loudly. Today RainViewer is wired straight into `bootstrap.ts`, `StormScanner`, `App.tsx`, `MapNavView` and the radar scenes, and `src/radar/` (Level III) runs beside it as a second engine. This is the boundary the standalone build needs.
- [ ] **The standalone radar build and its manual** (`docs/radar-design.md`, phase 8 and "Standalone product").
- [x] **Level III products:** velocity couplets, correlation coefficient (debris), hail index, storm cell attributes. Done in `docs/radar-design.md` phases 2 and 7, with our own Vrot and debris from the lowest tilts and Level II for the Joplin and Moore replays.
- [ ] **Hydrometeor class** (the real rain/mix/snow). Nothing reads it yet.
- [ ] **Lenses:** Sweep (clock face), Range walk, and Metro/Regional zoom tiers. No design beyond this line; talk it through with Cody first, and any sound with him too. The Grid Explorer already reads every layer with `L` (phase 5).
- [ ] **Time as derived statements:** "closed 8 miles in 30 minutes; reaches you around 4:15". Arrival times and the scan-to-scan `RadarChange` sentence exist; the "closed X miles in Y minutes" wording does not.
- [x] **Storm shape:** lines and bow echoes, with the line's axis and motion (`src/radar/level3/lines.ts`, 2026-12-10 and 12).
- [ ] **Scenario generator** (clearly labelled simulation), for training, demos, and deterministic radar tests. The replay code (`src/radar/level3/replay.ts`) is the place to start.
- [ ] **Spatial index** (`rbush`), only if storm lookups prove slow.

### L4. Satellite as its own product
- [ ] **Four satellite products ran in ~11k markets; we render none.** The data source decision (GOES) comes first.

### L5. Text products reader (`T`)
- [x] **AFD sections as navigable structure,** with the issuing office and time always shown (`T`, 2026-11-27).
- [x] **"What changed" against the previous issue** (2026-11-28). `afdChanges.ts` compares the two texts section by section. It matches names loosely, because Anchorage rewords them, and it catches a section moved unchanged, as when Honolulu's DISCUSSION becomes PREV DISCUSSION. The reader's entry and headings say it, and the `F` notices share the same comparison. `AfdStore.previous` gets the issue before from the same product list, so it works on the first open. A new issue doesn't fetch twice.
- [ ] **The rest of the reader:** glossary on demand, other text products, and cross-links to the storm engine. Full design in `docs/archive/TODO-2026-11-26.md` ("Text products reader"). The glossary must not paraphrase: look up a term, never reword the forecaster.

### L6. Per-device fidelity
- [ ] **Source a rundown per device,** model flavors (several rundowns per unit), and keep broadcast durations as ordering only.
- [ ] **Per-theme scene renderers:** WS4000 v1 Current Conditions, WS4000 v2 footer and radar chrome, the WS4000 3-day panels, and the IS1 pre-2007 layouts. Captures for all of these exist.
- [ ] **Alert chrome per era.**
- [ ] **Era CSS for hero, feels, trend, almanac, travel and narrative.** Per-scene backgrounds for IS1, IS2 and WSXL.
- [ ] **Transitions per device:** slide or fade by era, slide cards on Weatherscan Local, and reduced motion honoured.
- [ ] **Optional-package scenes:** Air Quality, School Day, Outdoor Activity, and the Weatherscan Plus packs.
- [x] **"Up Next" screen.** The art exists in three places. Done 2026-11-28 as an optional Weatherscan Local scene on its own neighborhood plate (`neighborhood/upnext.webp`), off by default: the next three scenes the loop will reach, skipping switched-off ones and ones that came up empty last time round. Not used: `plus/Plus_UpNext.webp` is the Weatherscan Plus frame (no Plus mode yet), and `shared/icons/dashboard/` are IS2 product glyphs that suit the LOT8s rundown better. No narrator clip exists for it.
- [ ] **Time-of-day scene weighting.**
- [ ] **Per-unit "not available" screens** in period fonts.

### L7. Alerts beyond NWS
- [ ] **AlertEngine:** user-defined triggers, plus a persistent 24-hour alert log.

### L8. Background polling in the main process
- [ ] **Slimmed poll loop while hidden.**

### L9. Clip verifier UI
- [ ] **About 70% of `clipSchema.ts` entries are guesses.** Build a one-key confirm/wrong walker that writes a sidecar file.

### L10. Wake phrase (Cody's item)
"Hey Weather Center, are we under a tornado warning?" answered without opening the app. Raised by Scott Berry on issue #1, 2026-12-12.
- [ ] **Recognition stays on the device.** No audio leaves the machine, and listening is off by default. That means a local wake-word engine and a small recognizer for a short list of questions: alerts in effect, now, today, tonight. Check the licences: some pretrained wake-word models are non-commercial, so they can't ship under the GPL.
- [ ] **Speaking the answer with the window hidden.** A hidden window has no accessibility tree, so the screen reader can't say it. The answer needs its own speech path, and that changes the rule that the tray plays alerts only.
- [ ] **One answer layer.** A question turns into a text and speech answer from `core/`, and a wake phrase, a hotkey or another program asking all use that same layer.

### Later
- [ ] **Mobile:** Capacitor wrap, notifications, touch equivalents.
- [ ] **Spanish mode.** The hardware had it; 27 icons exist.
- [ ] **WeatherStar I/II.**
- [ ] **RTL-SDR backend for NWR.**
- [ ] **Sonification.** Undecided, and optional if built.

## Waiting

### W1. A real screen reader
- [ ] **NVDA, fresh install:** clear settings, relaunch, and confirm the ZIP prompt speaks with the dialog open.
- [ ] **JAWS:** check `role="alert"` + `aria-live` speaks once, and that focus mode works with the PC cursor.
- [ ] **VoiceOver** largely ignores `role="application"`. Confirm it and note it in the README.
- [ ] **A sighted look at the inset stage focus ring.**

### W2. A packaged build against the real 1.3 GB library
- [ ] **Range requests, seeking, Windows, macOS.** Linux has launched degraded only.

### W3. Certificates (the 1.0 gate)
- [ ] **Windows code signing and Apple notarization.** The updater shipped in 0.19.0 without them (`electron/updater.ts`): it installs on Windows and the Linux AppImage, and points macOS, the `.deb` and the `.tar.gz` at the downloads page.

### W4. Recordings
Searched 2026-11-28. The best evidence is the units' own intro tables, `AudioIntroConfig.xml`, which [kokoraii/weatherhds1](https://github.com/kokoraii/weatherhds1/tree/master/public/audio/AudioConfig) (GPL-3.0) carries for both IntelliStars. The repo has the XML only, no audio. Cantore's IS2 table has intros for Current Conditions and the Daypart forecast and nothing else. Allen's IS1 table adds Local Radar and the 7-Day. Neither has an Almanac, Precip Outlook or Airport intro. twcarchive.com refuses automated reads, so its Vocal Local page is unchecked. Where the XML came from isn't stated, so it is strong evidence, not proof.
- [ ] **Almanac and Precip Outlook intros.** Probably never recorded for the IntelliStars. Silence there is authentic. Still open for Weatherscan, which is Amy's and Chandler's: a Weatherscan airchecks question for W5.
- [x] **A Jim Cantore radar intro.** Not in the IS2's intro table, so it was never recorded. The IS2 played its radar unnarrated, which is what the app does.
- [ ] **Airport clips** for everyone but Amy. No IntelliStar table has an airport intro. Amy's `Local-LocalAirportConditions` is the Weatherscan's. Only Chandler is left as a question, under the same W5 airchecks question.

### W5. Captures and airchecks
- [ ] **WS3000 text pages, WSJr Current Conditions, IS1 2007 and 2013, IS2 Jr LDL.**
- [ ] **LOT8s bar logo art** (`TWC-Logo{Black,Red}`, `LOT8-LOGO-SD`). The bar renders them as text today.
- [ ] **A dated source for the WeatherStar XL's era.**
- [ ] **Weatherscan Local's narrator; whether Weatherscan narration was "more simplified"; the weatherscan-v1 naming era; and the remembered blue flash transition.** Don't build that transition from memory.

### W6. Decisions for Cody
- [ ] **Chandler (pre-2004 recordings) on IS2, and Amy (post-2004 name) on Weatherscan Local.** Re-source, reassign, or accept.
- [ ] **Extended-forecast narration era per device.**
- [ ] **Local Forecast from real ZFP text?**
- [ ] **IS2 holiday backgrounds** (132 MB, unreferenced): build a seasonal pool or drop them from the tarballs.
- [ ] **IS1 blur pool** (254 files): use it or drop it.
- [x] **LICENSE.** GPL version 3 or later, 2026-11-28 (`LICENSE`, README "License"). The media library, `docs/reference/` captures and trademarks are excluded.

### Recorded decisions, not tasks
- **`sponsorSlot` stays unconsumed.** The IS2 sponsor packs are real advertisers.
- **CARTO is retiring raster basemaps.** The proxy makes swapping providers a one-line server change. Esri Canvas is keyless and verified; note its tile order is row before column.
