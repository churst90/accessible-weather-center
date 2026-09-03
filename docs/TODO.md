# TODO

Prioritized backlog. Ordered top to bottom within each section. Items marked `[x]` shipped in a prior release; `[ ]` is still open.


## Next session — start here (written 2026-09-03)

Ordered. Items 1-3 are gates: each one can invalidate work built on top of it, so they come before any new feature.

### 1. Commit the working tree — as TWO commits, not one

Nothing in this tree is committed and it holds two unrelated bodies of work stacked on each other. They get harder to separate every hour.

- **Commit A — the 2026-08-31 live-site fixes.** CARTO tile proxy + the systemic timezone bug (~20 `toLocale*String` calls rendering weather times in the viewer's zone instead of the location's). Complete and tested; `src/core/time.ts`, `tests/timeFormat.test.ts`, and the touched scene views. **Its CHANGELOG entry is already written** under `[Unreleased]`.
- **Commit B — the announcer + focus batch** (see the checked-off items under "Safety path" and "The app is never actually focused" below). Needs a CHANGELOG entry of its own; there is none yet.

Untracked files belonging to B: `src/a11y/stageFocus.ts`, `tests/AnnouncementRegion.test.tsx`, `tests/stageFocus.test.tsx`. Belonging to A: `src/core/time.ts`, `tests/timeFormat.test.ts`, `docs/AWC-ISSUES-2026-08-31.md`. `awc-lockfile-happy-dom.patch` predates both.

State at handoff: 371 tests pass, `tsc --noEmit` clean, `npm run lint` clean. (The 4 eslint errors under `tests/` are pre-existing and outside what `npm run lint` covers.)

### 2. Verify the announcer with NVDA on a real build — BEFORE building anything else on it

The batch in item 1B changed the safety path and **none of it could be verified from the dev machine.** Four claims rest on reasoning alone. One fails badly if the reasoning is wrong.

- [ ] **Live regions are still audible with a dialog open.** `ModalDialog` no longer sets `aria-modal="true"`, because Blink implements it by pruning the accessibility tree outside the dialog — which would have pruned the regions in their new `#awc-live` home just as `inert` did in their old one. **If this is wrong, first-run setup is silent on a fresh install**: an unlabelled ZIP field, no feedback, no way for a blind user to recover. Test: open Settings, confirm scene narration is still heard behind it. Then clear localStorage, relaunch, and confirm "enter your five digit ZIP code" actually speaks.
- [ ] **`role="alert"` + `aria-live="assertive"` on the same element speaks ONCE, not twice**, in NVDA and in JAWS. Both are written out deliberately (Orca reads exposed live properties rather than deriving them from the role; older JAWS keyed off the literal attribute). If it double-speaks, drop the explicit `aria-live` from the alert region only.
- [ ] **Keyed-child replacement announces a byte-identical repeat.** The zero-width-space hack is gone; a changing React `key` replaces the `<span>` inside the atomic region instead. Test: press Space twice to hear "Paused." / "Playing." / "Paused." and confirm the third speaks. If it does not, fall back to per-channel id counters — but try this first, the ZWSP leaked U+200B onto braille displays.
- [ ] **NVDA actually enters focus mode.** The whole point of the focus fix, and unobservable from happy-dom. Press `n` — Map Nav should open rather than NVDA's skip-block. Press `3` — active alerts should be read rather than a heading-level-3 jump. Press Down in a data scene — a grid readout, not a virtual-cursor line. Repeat on JAWS with the PC cursor.
- [ ] **VoiceOver largely ignores `role="application"`.** None of the focus work helps on macOS. Confirm and note it in the README rather than discovering it after a release.

### 3. Decide the tray behaviour — a product call, not an engineering one

A hidden `BrowserWindow` is dropped from the platform accessibility tree entirely, so **none of the announcer work reaches a user in the app's intended everyday state.** `electron/main.ts` hides on close. The fix is `mainWindow.show()` (or `showInactive()`) on an Extreme/Severe alert before the announcement fires. That is an app forcing itself onto the screen during a tornado warning: defensible, but it is Cody's decision. Until it lands, the safety path is theoretical for tray users. See also the toast items under "Desktop shell".

### 4. Then: the visual layer as a CORRECTNESS batch

Recommended as the next real work, ahead of per-theme renderers and the optional-package scenes. These are theme items where the defect is load-bearing rather than cosmetic, and the batch is self-contained — it needs no context from the announcer work. All four are detailed under "Visual layer" and "Motion" below.

- The four themes painting scene text onto an undarkened photograph (`weatherscan.css:250`). IntelliStar 1 measures **61.6% of the frame below 4.5:1**, worst pixel 1.00:1. IntelliStar 2 keeps its scrim and measures 0.0% — the mechanism works, it is missing on four themes. Move the overlay into the base `.ws-frame` rule.
- WS4000-v2's radar over the near-white positron basemap: **heaviest returns are white at 1.04:1**. Same tiles over `dark_all` give 3.94-10.19:1. One line in `sceneRegistry.tsx:103`.
- High contrast silently switching off during a severe alert on IntelliStar 2 — `weatherscan.css:430-433` out-specificities `:231-234` despite both carrying `!important`.
- One `@media (prefers-contrast: more)` block reusing declarations that already exist (~30 lines). The audit's own verdict: the highest-leverage small change in the report.

### 5. Then: finish the keyboard batch

Direct continuation of item 1B. **The design guidance below came out of the keyboard review and is not derivable from the code — it is recorded here because it would otherwise be lost.**

- [ ] **Make the three listboxes reachable.** There are three, not four — the audit's fourth (`MapNavView.tsx:588-668`, Grid Explorer's readout) is not a listbox at all, it is unassociated label/value spans and is a separate item. Per container: (1) `tabIndex={0}` on the container; (2) stable option ids — `PlacesMode.tsx:187` already has them, the two MapNav lists need `id={`storm-opt-${s.id}`}` / `id={`alert-opt-${a.id}`}`; (3) `aria-activedescendant` on the two MapNav containers, driven by the existing `stormIdx`/`alertIdx`; (4) focus the container on mode entry; (5) trim the trailing "N of M" out of `describeStormNav`/`describeAlertNav` or the AT's own position announcement doubles it; (6) keep the option highlight on the existing `data-focused` attribute — `:focus-visible` (`weatherscan.css:737`) can never match an option, because options never take DOM focus under `aria-activedescendant`.

  **`PlacesMode.tsx:183` is a one-attribute fix.** Its `aria-activedescendant` is already present and completely inert for want of `tabIndex={0}` on the `<ul>`.

  **Decision to honour: the listbox containers get NO keydown handler of their own.** All arrow handling stays in the existing window-level listeners (`MapNavView.tsx:416`, `PlacesMode.tsx:~80`). Adding per-container handlers later would double-fire against the window ones. This is recorded in the component comments too.

  **Prerequisite already met:** the `Tab` scoping landed in item 1B (`Shortcut.shouldHandle`). Shipping `tabIndex={0}` under the old unconditional `Tab` swallow would have created focusable elements that Tab could not reach.
- [ ] **Wire the character-shortcut off-switch into Settings.** `KeyboardRouter.setEnabled()` is now correctly scoped — it gates only single printable characters, leaving `Tab`, `Shift+Tab` and `Escape` alive (disabling those would fail 2.1.1 in order to satisfy 2.1.4). All that is missing is a "Single-key shortcuts" checkbox, default on. This is what makes the WCAG 2.1.4 claim defensible; do NOT rest it on focus-scoping, which is near-vacuous in a single-window app where the stage always holds focus.
- [ ] **`,` and `?` should call `scheduler.pause()`/`resume()`** the way `m` and `n` do (`App.tsx:612`, `:635`). One line each. The announcer now suppresses `polite` while a modal is open, so the audible symptom is gone, but the rotation still advances unseen behind Settings and the user returns to a different scene than they left.
- [ ] **`MapNavView.tsx:251-263` swallows `Tab`** to cycle its three modes. Not a trap today (nothing else in Map Nav is focusable) but it becomes one the moment the listboxes get `tabIndex={0}` — so it must be resolved in the same batch. Rebind to `F6`, or make the mode strip a real `role="tablist"` with Left/Right arrows, which also closes the `aria-hidden` mode-tabs item at `MapNavView.tsx:464-472`.
- [ ] **`useArrowList.ts:84` and `useArrowGrid.ts:97` have no `isEditable` bail**, unlike `KeyboardRouter.ts:54`. Not exploitable today (modals are covered by `isModalOpen()`, `PlacesMode.tsx:83-86` guards its own input) but it is the same class of "window listener that does not know where focus is" that this whole effort is about. Fix while in there.

### Smaller things noticed during the batch and deliberately not done

- [ ] **`storm-approaching` has no per-storm dedupe.** The 2-minute scanner can re-announce the same storm on consecutive scans (`App.tsx`, the `StormEvent` subscription). Needs an "announced once" guard keyed on storm id.
- [ ] **`Space` is still absent from the startup announcement** (`App.tsx`, the ready message names Tab, arrows, M, N, comma and `?`). The pause key is the app's single most important accessibility affordance and is discoverable only via `?`. One word; left alone only because it was outside the batch.
- [ ] **The stage's focus ring is a judgement call that wants a look.** `.ws-stage-app:focus-visible` is a 3px INSET outline (`outline-offset: -3px`). Every trigger for stage focus is keyboard-driven, so `:focus-visible` matches and the default rule would have drawn a 3px box around nearly the entire screen on every scene change. Inset is defensible under 2.4.13; it has never been seen by a sighted person. Worth one look, and possibly contrast-master's opinion on the token.
- [ ] **`AnnouncementRegion` still renders from inside `App`.** The review preferred mounting it from `main.tsx` as a sibling of `<App/>` so an error above `App.tsx`'s ErrorBoundary cannot take the user's last feedback channel with it. Not done: `buildServices()` is created in an `App` `useMemo`, and hoisting it changes StrictMode and HMR behaviour. Note that a sibling in the same `createRoot` would not actually survive an App crash either — React unmounts the whole root — so doing this properly means a second `createRoot`.

## Accessibility audit (2026-09-02)

Eight specialist agents from the `accessibility-agents` plugin audited the whole app in parallel — live regions, keyboard/focus, ARIA/semantics, dialogs/forms, contrast/motion, images/data presentation, cognitive/timing, and the Electron shell. Read-only; nothing was changed. Findings verified against source, several confirmed by rendering probes or by sampling the real background assets on disk.

The shape of the result: **the audio channel is carefully engineered and the DOM channel is a step behind it.** Most findings are a case where the arrow-key announcement is correct and the corresponding markup — what the user reads when they browse rather than drive — is wrong, missing, or doubled. Three defects are safety-relevant: the alert path can lose warnings, silence them, or never build them.

Confirmed genuinely correct and explicitly **not** on this list: `.sr-only` is a real clip pattern; every `<img>` has an `alt`; every `aria-labelledby`/`describedby`/`activedescendant` id resolves; `ModalDialog` moves and restores focus correctly; the three-channel announcer design is right; crawls are `aria-hidden` with static `sr-only` equivalents; the 60-second data refresh is deliberately silent; `document.title` never churns; heading order is stable across scene changes; pause (`Space`) and the persistent `autoCycle` off-switch both work. Do not re-audit those.

### Safety path — a warning can be lost, silenced, or never spoken

- [x] ~~**`AnnouncementQueue` is latest-wins slots, not a queue.**~~ — rebuilt. Four channels, each with its own policy: `alert` COALESCES a batch into one atomic utterance (a FIFO drained into an assertive region would have made three warnings interrupt each other into three fragments — the diagnosis was right, the obvious fix was not), `polite` is a real FIFO drained one item per commit, `ui` and `navigation` stay latest-wins because a queue there re-creates the original bug in mirror image. Pinned by `tests/AnnouncementRegion.test.tsx`, which renders the region and asserts on the SEQUENCE of DOM mutations. Original: `AnnouncementQueue.ts:53-57` overwrites `state.assertive` and emits; React 18 batches the writes into one commit, so only the last survives. `App.tsx:509-511` loops `for (const a of u.fresh) announce(...)` synchronously — NWS routinely issues a Tornado Warning and a Severe Thunderstorm Warning in the same poll, and the user hears **one**, whichever came last in NWS response order. A rendering probe confirmed three alerts written in one tick left only the third in the DOM. The OS toasts still fire for all three, so a sighted person sees three and a screen-reader user hears one. Fix is a real per-channel FIFO drained one item per commit; that also fixes the next two items.
- [x] ~~**31 writers share the assertive channel; two of them are emergencies.**~~ — split into `alert` (NWS products only, `role="alert"`) and `ui` (chrome, assertive, no role). All 35 writers migrated; volume is debounced. Original: Volume nudges (`App.tsx:1092`, undebounced, one per 5% step), "Paused.", "Music muted.", "Returning to scenes.", every map-nav mode label. Holding `1` to raise volume as a warning lands deletes the warning before it commits. It also trains the user to ignore JAWS's "Alert" prefix, which fires thirty times an hour on volume changes. Split a fourth `alert` channel (weather only, `role="alert"`) from a `ui` channel (mode/transport chrome, assertive, no `role="alert"`).
- [x] ~~**Live regions are inside `#root`, which every modal marks `inert`.**~~ — portaled to a static `#awc-live` host in `index.html`. The portal alone was NOT sufficient: Blink implements `aria-modal="true"` by pruning the accessibility tree outside the dialog, so the regions would have moved from one pruned location to another. `ModalDialog` now drops `aria-modal` and relies on `inert` alone, which is scoped to a subtree we choose. **Verify with NVDA before trusting it** — the cost of being wrong is a silent first-run flow. Original: `App.tsx:918` renders `AnnouncementRegion` inside `#root`; `ModalDialog.tsx:66` sets `inert` on it. An inert subtree is removed from the accessibility tree, so **all three channels go dark for the lifetime of any open dialog** — including severe-weather alerts, since the rotation and `AlertWatcher` keep running behind it. The tone still plays, so the user gets a beep with no words. This also guts `FirstRunSetup`, whose entire feedback model is the announcer: on a fresh install the "enter your five digit ZIP code" prompt is never spoken. Portal `AnnouncementRegion` to `document.body` the way `ModalDialog` already does.
- [ ] **While minimized to the tray the live-region channel does not exist at all.** `electron/main.ts:231-236` hides the window on close; a hidden `BrowserWindow` is dropped from the platform accessibility tree, so `App.tsx:510`'s announcement reaches nobody. Tray-minimized is the app's intended everyday mode, which makes the OS toast the *entire* message — see the toast items under **Desktop shell**. Consider restoring and focusing the window on an Extreme/Severe alert.
- [x] ~~**The repeat-suppression guard fails whenever channels interleave.**~~ — the zero-width-space hack is gone entirely, replaced by a keyed child `<span>`: changing the key replaces the node, which is a structural mutation inside an atomic region, so byte-identical repeats announce with no invisible character reaching braille displays. Original: `AnnouncementRegion.tsx:72-75` appends a zero-width space when `ann.id % 2 === 0`, but `nextId` is one counter shared across all three channels, so two consecutive same-channel announcements can land on the same parity and render byte-identical — no DOM mutation, no announcement. Probe-confirmed. Hits "No active alerts for Springfield." and "Paused."/"Playing." every cycle. Compare against the last text rendered *for that channel*, or give each channel its own counter.
- [x] ~~**Storm nowcasts and NWR status share the polite channel with 40-word scene narration.**~~ — fixed by `polite` becoming a real FIFO rather than by moving them to another channel; a fifth channel would have let a nowcast and a narration play simultaneously from two regions, which is worse than either bug. Still open: the storm-approaching nowcast has no per-storm dedupe, so the 2-minute scanner can re-announce the same storm. Original: The 2-minute storm scanner (`App.tsx:339-351`) writes into the same slot as `scene.speech` (`:427`); whichever lands second overwrites the first before it is spoken, and an entire hourly forecast silently disappears. This is exactly the failure the `navigation` channel was created to prevent; the fix was applied to arrow keys but not to the background pollers.
- [x] ~~**"Esc always silences" is not implemented.**~~ — `cancel()` now clears the regions and the replacement is written on a later tick, so the empty is an observable DOM state. `cancel()` also EXEMPTS the alert channel: Escape reaching it a second after a Tornado Warning must not delete the warning. `README.md` softened to what the platform can actually promise. Original: Two separate defects: clearing a live region does not retract speech a screen reader has already queued, so `Escape` kills the narration clip and NVDA keeps talking; and the `cancel(); announce(...)` pattern at `App.tsx:610/633/749/1005` is inert, because both mutations land in one React batch and the intermediate empty never reaches the DOM. Either implement a real interrupt (clear, then write on a later frame) or soften the claim in `README.md:285`.

### The app is never actually focused

- [x] ~~**`role="application"` never activates, so NVDA stays in browse mode and eats the shortcuts.**~~ — moved to an inner `.ws-stage-app` wrapper with `tabIndex={-1}`, focused on startup and on user-initiated scene changes. NOT on every scene change: the frame is reconciled rather than remounted, so focus survives an auto-advance unaided, and re-focusing every 8-18s would add a spoken focus event over the narration — and `interrupt()` bumps the token from the alert watcher regardless of view mode, so it would have ripped the caret out of the ZIP field. Token changes now only RECOVER focus that was actually lost. Original: `WeatherscanFrame.tsx:115-119` sets it on `<main>`, and `README.md:146` claims focus mode is automatic. NVDA only switches when DOM focus is *inside* the application element. Outside `ModalDialog` and the `PlacesMode` ZIP input there is not one focusable element in `src/` — no `tabIndex`, no `<button>`, and nothing ever calls `.focus()` on the stage. Focus sits on `<body>` all session. So `n` does NVDA's skip-block, `1`/`2`/`3` do heading quick-nav, and arrows drive the virtual cursor rather than `useArrowList`/`useArrowGrid`. The app half-works, which is worse than failing outright because the cause is invisible. Give the stage `tabIndex={-1}` and focus it on mount and on each `sceneToken` change.
- [x] ~~**The same line destroys the only `main` landmark.**~~ — `<main>` carries no explicit role and no name; the 20-word instruction sentence is replaced by a constant two-word name on the application wrapper, which deliberately does not contain the scene title. Original: An explicit `role` overrides the implicit one, so the accessibility tree has `banner`, `complementary` and `contentinfo` but no `main` — NVDA's `D` cycling and main-landmark quick-nav have nowhere to land. Move `role="application"` to an inner wrapper and leave `<main>` as a plain landmark. Also shorten its 20-word instruction sentence of an accessible name; the Help dialog already covers it.
- [ ] **Four listboxes that can never receive focus.** `MapNavView.tsx:500,545` set `role="listbox"` + `role="option"` + `aria-selected` with no `tabIndex` and no `aria-activedescendant`; `PlacesMode.tsx:181-193` sets `aria-activedescendant` but on a `<ul>` that never takes focus, where the attribute is inert. Selection state is announced to nobody and the transient live-region string is the only channel — with no way to re-read it. Add `tabIndex={0}`, option ids, and `aria-activedescendant`, and focus the container on mode entry. This is also what would make the app's `:focus-visible` rule (`weatherscan.css:736-740`, correct and well-formed) actually apply to anything outside the modals.
- [ ] **Every shortcut is a bare single character with no way to disable or remap.** *(half done: `setEnabled()` is now correctly scoped to character shortcuts only — disabling everything would also have killed Tab, Shift+Tab and Escape, which are out of 2.1.4's scope and whose loss would fail 2.1.1. Still needs the Settings checkbox that calls it.)* `App.tsx:583-739` registers `Space`, `m`, `n`, `1`, `2`, `3`, `0`, `,`, `?` globally. `KeyboardRouter.setEnabled()` exists and is never called; Settings has no shortcuts section. WCAG 2.1.4 requires at least one of turn-off / remap / focus-scoped, and none is met. `n` and the digits also collide head-on with NVDA and JAWS browse-mode quick-nav.
- [ ] **No keyboard path to quit, and the native menu is deleted.** `electron/main.ts:377` calls `Menu.setApplicationMenu(null)` and close hides to tray. Alt+F4 makes the app vanish with no window and no tray announcement; the only way back or out is the tray context menu, documented nowhere. Register a quit accelerator and announce the hide-to-tray.
- [ ] **First-run dialog is a hard keyboard trap when the ZIP lookup cannot reach the network.** `FirstRunSetup.tsx:82-92` refuses Escape and backdrop dismissal; the only exit is a successful `fetch` to `api.zippopotam.us` (`zipLookup.ts:16`). Offline, behind a captive portal, or if that third-party host is down, the user is trapped with no skip, no manual-coordinate entry, and no quit. Intentional gating is not the same as no exit.
- [x] ~~**A live keyboard trap in Favorites** (found during this batch, not in the audit)~~ — `KeyboardRouter` called `preventDefault()` the moment a registered spec matched, and `Tab` is registered. The handler's own view-mode guard ran too late. `isEditable` exempted the ZIP input, so it stayed hidden until focus reached the Add button beside it — at which point Tab and Shift+Tab were both swallowed and Escape (which leaves the mode entirely) was the only way out. WCAG 2.1.2. Fixed with a `shouldHandle` predicate consulted before the default is cancelled; Tab means "next scene" only while the stage itself holds focus.
- [ ] **Map Navigation swallows Tab.** `MapNavView.tsx:251-263` preventDefaults Tab and Shift+Tab to cycle Storms/Alerts/Grid. Survivable — `Escape` and `n` exit and both are announced on entry — but per APG, Tab should leave a composite widget, not cycle inside it.

### Auto-advance vs. the reader

Pause and the off-switch are genuinely solved; **duration** is not. Hold times are compile-time constants on each scene class (8s traffic → 18s alerts/localforecast; 5s for a scene that failed to load), and the only user-facing knob is post-narration delay, 0–10s, default 3.

- [ ] **Arrowing through a scene's data does not stop or extend the auto-advance.** `useArrowList.ts`/`useArrowGrid.ts` attach bare `window` listeners and never touch the scheduler — `grep -rn "scheduler" src/ui/` returns one hit, in a comment. Walk to item 6 of 12 in Hourly, and at 14 seconds the scene changes underneath you and `index` resets to `-1`. Nothing the user pressed registered as "I am reading this". Reset the hold timer on scene-local navigation.
- [ ] **Scene length is not adjustable.** `defaultHoldMs` is `readonly` per class with no multiplier. The user's total reach is `holdMs + 10s`; WCAG 2.2.1's "Adjust" bullet asks for 10×. The app satisfies 2.2.1 only through the "turn off" bullet, and that bullet reads *before encountering it* — `autoCycle` defaults to true and first-run never mentions it. A global 0.5×–10× multiplier in `scheduleAdvance` is what closes this, not a bigger post-narration slider.
- [ ] **Turning off voice clips silently disables the only timing control and shortens every scene by 3 seconds.** `App.tsx:431` gates the narration block on `settings.useAjVoice`; with clips off, `SceneScheduler.ts:369-371` takes the `else` branch and the post-narration delay never applies. A screen-reader user who unchecks "use voice clips" — an entirely reasonable choice — gets strictly *less* time, and the slider they reach for does nothing.
- [ ] **Speech is written longer than the hold it has to fit in.** `ExtendedForecastScene.ts:111-118` narrates every NWS period (~14 entries, ~150 words, ~45s at 200 wpm) into a 16s hold, and the polite channel queues rather than cuts — so the user falls progressively further behind every scene until they press Escape. The same function is also inconsistent with the display, which caps at `dayLimit` 3/5/7.
- [ ] **A stalled narration clip freezes the loop forever, silently.** `SceneScheduler.ts:353-368` awaits `narrationPromise` with no timeout; `PhraseSequencer.playClip` resolves only on `ended`/`error`/rejected `play()`, so a media element that stalls mid-load fires none of them. The app already has this instinct — `App.tsx:368-375` has an 8-second backstop for the startup mnemonic. Add a `Promise.race`.
- [ ] **`setTimeout(…, 0)` decides whether narration is respected at all.** `SceneScheduler.ts:351` defers one macrotask to let React's passive effect call `setNarrationPromise`. React 18 flushes passive effects on its own scheduler task, so if the effect loses the race the scene advances on raw `holdMs` mid-sentence — intermittently, and near-impossible to report.
- [ ] **The failure state gets the shortest hold in the app.** `SceneScheduler.ts:329-335` gives a scene that threw 5,000 ms — less than any healthy scene, exactly when the user is trying to work out what went wrong. The wording is fine; the timing is backwards.
- [ ] **The rotation keeps running while the user is in Settings or Help.** `App.tsx:731-739` are bare `setSettingsOpen(true)`/`setHelpOpen(true)`; compare `toggle-favorites` and `toggle-mapnav`, which do call `scheduler.pause()`. Narration fragments play over the dialog, into a region `inert` has silenced.
- [ ] **No "say that again" key.** Nothing re-reads the current scene. A user who missed the announcement — restored from tray, was in Settings, got talked over — can only Shift+Tab then Tab, which *moves* them. Escape silences but does not repeat.
- [ ] **Storm nowcasts cannot be suppressed.** `App.tsx:343-347` announces radar-derived nowcasts assertively with no setting to disable. NWS alerts are legitimately exempt from WCAG 2.2.4; a radar-derived nowcast is a judgement call the user should own.
- [ ] **`Space` is absent from the startup announcement.** `App.tsx:385-390` names Tab, arrows, M, N, comma and `?` but not the pause key — the app's single most important accessibility affordance, discoverable only via a detour into `?`.

### Announcements that never reach the accessibility tree

`aria-label` is name-prohibited on `role=generic` and browsers silently discard it. This is applied to plain `<div>`/`<span>`/`<p>` wrappers in at least seven places, and in two of them it is the *only* carrier of the information.

- [ ] **Temperature trend direction is unreachable.** `TemperatureTrendView.tsx:52-55` renders `↑`/`↓`/`→` in a `<div>` whose `aria-label={r.speech}` is dropped, and the readouts are not in the arrow-grid. **A screen-reader user cannot learn whether the temperature is rising or falling on the Temperature Trend scene.** The correct pattern already exists two files away — `CurrentConditionsView.tsx:101-111` hides the pressure glyph and speaks the word, with the reasoning written down.
- [ ] **The PRECIP legend is completely invisible to assistive tech.** `PrecipLegend.tsx:44-59` marks every child `aria-hidden` and puts the label on a `role=generic` wrapper, so net exposure is nothing at all — including "Incomplete Data", the distinction between *no radar return* and *a return of zero*, which is conveyed by a pink swatch and nothing else. The file's own comment believes the Light/Heavy sense is exposed. Use `role="img"` on the wrapper, or add an `sr-only` sentence.
- [ ] **Five more silent drops:** `CurrentConditionsView.tsx:56`, `LocalForecastView.tsx:33-35`, `CityTicker.tsx:81`, `Lot8sFrame.tsx:121` (the "Coming up" rundown reads as bare product names with no context), and `PrecipLegend.tsx:46`. Promote to `role="group"`/`role="img"`/`<section aria-label>`, or use the `aria-hidden` + `sr-only` pair.

### Scene markup: doubled, orphaned, and lossy

- [ ] **Seven scenes read every value twice.** `CurrentConditionsView`, `HourlyForecastView`, `ExtendedForecastView`, `WeekendForecastView`, `AlmanacView`, `TemperatureTrendView`, `FeelsLikeView` each put a full-sentence `aria-label` on a `role="listitem"` **and** leave the visual children fully exposed. `listitem` does not name from contents, so browse mode reads the container name and then the descendant text: *"3PM, Partly Sunny, 78 degrees, 20 percent precipitation … 3PM … Partly Sunny … 78 degrees … 20 percent"* — 16 readings to get through 8 hours. Either `aria-hidden` the visual children and carry the sentence in an `sr-only` span, or drop the label and write the visible text to read correctly alone. **This is the "visual and semantic are siblings" rule from `README.md:280` — it is documented as load-bearing and it is not implemented in any scene.** `src/ui/semantic/` contains only six chrome components; there are zero scene siblings.
- [ ] **`role="listitem"` with no list parent** — `FeelsLikeView.tsx:40-54`. Orphan listitems get no item count and no position, and browsers may drop the role. The wind-chill-vs-heat-index driver is also conveyed only as `data-driver` feeding a CSS tint.
- [ ] **`role="list"` on a `<dl>` destroys the definition-list semantics** — `OvernightForecastView.tsx:59-71`. `<dt>`/`<dd>` inside a `role="listitem"` lose their term/definition association; "Low 42" reads as two loose words. Delete both roles — a `<dl>` with `<div>` wrappers is valid and already conveys the pairing. `WeatherscanLBar.tsx:175` does this correctly.
- [ ] **Travel Cities is a `<div role="table">` with `display: contents` rows** — `TravelCitiesView.tsx:48-94` + `weatherscan.css:1531,1543`. Chromium historically dropped such elements from the accessibility tree entirely; Electron 33 is new enough to be fine today, but it is one regression away from an unstructured pile of city names and numbers, and three sibling scenes already use a native `<table>`.
- [ ] **MapNav mode tabs are `aria-hidden`; the active mode is a CSS class only** — `MapNavView.tsx:464-472`. Three modes switched with Tab, and which one is active exists nowhere in the accessibility tree. The single announcement fires once on activation and cannot be re-read.
- [ ] **Grid Explorer's readout panel is unassociated label/value spans** — `MapNavView.tsx:588-668`. Seven rows that are visually a two-column readout and structurally an undifferentiated run of text. The spoken announcements are excellent but transient. A `<dl>` fixes it; the L-bar already does exactly that.
- [ ] **Section names never match the scene heading.** Every scene is `<section aria-label="Current conditions for Denver">` while the heading is `<h2>Current Conditions</h2>` and `<main>`'s label is a third variant — the user hears the scene name three times on entry. Point `aria-labelledby` at the frame's `<h2>` and delete the per-scene labels.
- [ ] **Visual headings that are not headings** — `ProductUnavailable.tsx:54-64`, `OvernightForecastView.tsx:48`, `LocalForecastView.tsx:30-32`, `CurrentConditionsView.tsx:63`. No in-scene structure to navigate with `H`. Also: `SceneUnavailable.tsx:25` emits a second `<h2>` duplicating the frame's.
- [ ] **A stray uncontrolled live region** — `FeelsLikeView.tsx:56-60` has its own `aria-live="polite"` outside the announcer's discipline, firing simultaneously with the scene narration that already contains the same advisory. `WeatherscanLBar.tsx:46-49` documents why this is forbidden elsewhere.
- [ ] **On hardware that never had a product, the user hears both the scene and its own denial.** `App.tsx:427` announces `scene.speech` for every scene with no availability check; `SceneStage` then renders `ProductUnavailable`, which announces assertively. On the WeatherStar 3000, Local Radar narrates three storms and is then interrupted by "Local Radar is not available on the WeatherStar 3000", with nothing on screen.

### Data reachability

- [ ] **Hourly Forecast has no summary sentence** — the only one of the three time-series views without one (`HourlyForecastData` has no `summary` field). A user must walk 8 items to learn what a sighted user sees instantly. Temperature Trend's summary states direction and extremes but **not when the peak occurs**, which is the single most useful fact; Precip Outlook names onset and max but not the window.
- [ ] **Hourly renders only 8 of the 12 hours it fetches — and narrates one that isn't there.** `HourlyForecastView.tsx:18-19` caps at `MAX_COLS = 8` and the arrow-grid walks only those, while `HourlyForecastScene.ts:32` samples hours `[0, 3, 6, 9]`. The user hears "At 11 PM, 54 degrees" and cannot arrow to it.
- [ ] **`StormTracker` already computes `isNew` and `intensifiedBands` and no view surfaces them** (`StormTracker.ts:26-31`). This is the cheapest available progress on "time as derived statements, not frames" in the radar section below — the data exists, the presentation does not. Surface as "new since last scan" / "intensifying" in the row readout, then add a frame-to-frame delta sentence to `LocalRadarScene`'s summary.
- [ ] **Missing values render as an em-dash that reads as silence.** Worst in the storm table, where the cell is the only representation: `LocalRadarView.tsx:182,190` return `"—"` for null movement and ETA, and `describeStormRow` omits them entirely rather than saying so. The user hears "Heavy rain, 12, NE" then two beats of nothing and cannot tell stationary from untracked from broken. Also at `CurrentConditionsView.tsx:89,102,130`, `DetailedConditionsView.tsx:15-18,67`, `TravelCitiesView.tsx:80,89`, `AirportDelaysView.tsx:64`, `MapNavView.tsx:604`.
- [ ] **The degree glyph is not spoken, and the cell labels use it.** The arrow-key readouts correctly say "degrees"; the `aria-label`s that browse mode reads use `°` — `HourlyForecastView.tsx:60`, `ExtendedForecastView.tsx:70-71`, `WeekendForecastView.tsx:77-78`, and `TravelCitiesView.tsx:80` has no label at all. Same class: `"12 mi"`, `"NE"`, `"29.92 inHg"`, `"4.2 mm/hr"`, `"45 min"`, `T-Storms`, `w/`. One formatter module producing a display string and a speech string per value would stop the two paths drifting.
- [ ] **Announcement text gaps:** `"Feels like 95."` with no unit (`CurrentConditionsScene.ts:36`); `"a high of 88 and a low of 61"` with no unit (`TemperatureTrendScene.ts:41`); `%` instead of "percent" in `AlmanacScene.ts:53` and `PrecipOutlookScene.ts:73` while every other scene spells it out; unconditional singular `"45 minute delay"` (`AirportDelaysScene.ts:75`); raw NWS enums front-loaded before the headline in `AlertsScene.ts:48`, where `"severity Unknown, urgency Unknown"` is a common real value.
- [ ] **Radar scale is pixels only.** Range rings, compass rose, "HOME" marker and the legend are drawn into the canvas with no text equivalent anywhere. One `sr-only` sentence — "Radar covers 150 miles around X; intensity runs drizzle, light, moderate, heavy, very heavy, extreme" — closes the interpretive gap. The CARTO/OpenStreetMap attribution is also inside the `aria-hidden` wrapper, which is a licence condition hidden from a whole class of users.
- [ ] **Storm shape and coverage are not described.** A storm is a centroid plus a radius, so a 200-mile squall line and a 12-mile cell both become "a storm at a distance and bearing". No "a line of storms extending north-south", no "precipitation covers roughly a third of the area to your west".
- [ ] **`PrecipOutlookView.tsx:31` has no `<caption>`**, unlike its two sibling tables which both carry an `sr-only` one with navigation guidance. Conversely `LocalRadarView.tsx:83-87` and `DetailedConditionsView.tsx:34-37` carry both `aria-label` and `<caption>`, and the label wins — so the caption's guidance is never announced as the table name.

### Dialogs and forms

- [ ] **The rotating scene loop rips focus out of the Settings panel every 10-30 seconds.** `ModalDialog.tsx:108` deps are `[open, onClose]` and `App.tsx:1040` passes a fresh inline arrow every render, so any App re-render — every scene advance, every 60-second refresh — re-runs the whole effect and re-focuses the first control. The user types `KE` into "Call sign" and mid-word focus jumps to the Map grid step combo; continuing to arrow **changes their map grid step**. Settings is effectively uncompletable eyes-free. `useCallback` at the call sites, and narrow the effect to `[open]` with `onClose` in a ref.
- [ ] **Submitting a ZIP destroys keyboard focus.** `FirstRunSetup.tsx:111,127` and `PlacesMode.tsx:168,174` set `disabled` on both the input and the button, so the browser drops focus to `<body>`. In `PlacesMode` the window arrow handler then stops bailing on `INPUT` targets and the user's arrows silently start walking the favorites list. Use `aria-disabled` plus a guard, or re-focus after the async settles.
- [ ] **The NWR station picker is a bare `<datalist>`, not a combobox.** `SettingsPanel.tsx:224-241` — no `role="combobox"`, no `aria-expanded`, no result count. NVDA's datalist support in Chromium is inconsistent; the user types `KE` and has no reliable way to learn suggestions appeared. Each option's `value` is the call sign while its *text* is the city, so the useful disambiguator is the part least likely to be spoken.
- [ ] **Sliders announce bare numbers.** Three `<input type="range">` with no `aria-valuetext` — music volume says "50", post-narration delay says "3" on a 0–10 scale where seconds and abstract units are indistinguishable. The map-grid-step select is the model to copy: its options read "10 miles per arrow press".
- [ ] **Scene-toggle sub-groups are styled `<div>`s.** `SettingsPanel.tsx:297,314,333,349` — "Core Loop", "Value-Add Scenes", "Alerts", "Not available on this unit". Sighted users see four groups; a screen-reader user hears one flat run of ~17 checkboxes and cannot tell a core-loop scene from a value-add one, which is the entire editorial point of the device model.
- [ ] **Errors that reach nobody:** the station-list fetch failure (`SettingsPanel.tsx:242-246`) is 11px dim text with no `role="alert"` and no `aria-describedby`, so the user never learns they are choosing from the stale bundled fallback; `PlacesMode.tsx:133-136` announces add-ZIP failures and renders nothing; `FirstRunSetup.tsx:103-138` announces the error but never sets `aria-invalid` on the field. `SettingsStore.update()` blind-merges any patch with no validation.
- [ ] **Escape resolves the wrong way while a dialog is open.** `KeyboardRouter.ts:49` returns early and `ModalDialog.tsx:88` calls `stopImmediatePropagation`, so the silence handler never runs — the user hears a full scene narration start over the top of them and the one key that silences speech instead closes the dialog they were working in. In Favorites and Map Nav, Escape *also* ejects them from the mode rather than only silencing (`App.tsx:740-761`).

### Desktop shell

- [ ] **No `app.setAppUserModelId()`.** Windows requires it plus a Start Menu shortcut before toasts display; `appId` in `electron-builder.yml:17` stamps the NSIS shortcut, not the running process, and the **portable** target installs no shortcut at all. `Notification.isSupported()` returns true regardless, so nothing anywhere reports the failure. Combined with the hidden-window item above, a minimized portable install can be completely silent during a severe weather event.
- [ ] **Alert toasts have no throttle, and every one is `urgency: "critical"`.** Freshness is dedupe-by-`id`, but NWS issues a **new id for every update** of a warning, so a warning updated every few minutes produces a new toast each poll with no cap. On Linux `critical` never auto-expires — an outbreak leaves a stack of undismissable toasts, each re-announced by Orca over the app's own speech. Advisories and Special Weather Statements get critical urgency too.
- [ ] **Toast text omits the two things that matter.** `App.tsx:514` composes `headline + areaDesc`; `headline` falls back to `event`, so a toast can read "Tornado Warning" / "Tornado Warning" plus a blank line. Neither the **expiry time** nor the **instruction** ("Take shelter now…") is included, and both are already on the alert object.
- [x] ~~**`backgroundThrottling` is left enabled on a window designed to run hidden for days.**~~ — set to `false`. Prerequisite for the announcer rework, whose drain is timer-driven, as well as for AlertWatcher's poll. Original: `main.ts:200-205`. Chromium intensively throttles hidden pages after 5 minutes to a one-per-minute budget, and `AlertWatcher` polls on a renderer `setInterval` at exactly 60s — any jitter plus the async fetch pushes to the next minute-aligned wake, invisibly. Set `backgroundThrottling: false`, or move the poll into the main process.
- [ ] **The `notify` IPC swallows failure.** `main.ts:348-364` returns `undefined` in both branches and `App.tsx:513` discards it, so on a Linux session with no notification daemon the user believes tray alerting works and it does not. `nwr:fetchActiveStations` already returns `{ok,error}` and the UI surfaces it — apply that pattern.
- [ ] **`Menu.setApplicationMenu(null)` removes every zoom accelerator.** Ctrl/Cmd +/−/0 exist only as default-menu roles, and nothing in the renderer replaces them. The app ships a high-contrast setting and a full visual display, so partially-sighted users are a real audience — and they cannot make any of it bigger. On macOS the same line also removes Cmd+Q, Cmd+W and the Edit-role clipboard commands VoiceOver users need in the settings fields.
- [ ] **No `requestSingleInstanceLock()`, and launch gives no feedback until `ready-to-show`.** A blind user who double-clicks the shortcut — likely, since nothing indicates the first click worked — gets two tray icons with identical tooltips, two `AlertWatcher` pollers, duplicate toasts, and two audio engines playing narration over each other.
- [ ] **Tray restore uses `isVisible()`.** On Windows a minimized window still reports visible, so clicking the tray icon calls `hide()` and the app disappears further. Neither the tray menu, the tray click, nor the notification-click handler calls `restore()`. One `revealWindow()` helper keyed on `isMinimized() || !isVisible()` fixes all three.
- [ ] **Tray menu carries no state, no mnemonics, and a static tooltip.** "Show" and "Hide" are both always present with no indication which applies, so a Windows+B user cannot tell the current state. The tooltip — the only information reachable without opening a menu — never says whether a warning is in effect.
- [ ] **Nothing forces renderer accessibility on Linux.** Chromium's auto-detection is reliable on Windows/macOS but depends on AT-SPI bus detection on Linux, particularly for AppImage/portable launches and sessions where Orca started after the app. When it misses, the renderer exposes no accessibility tree at all and it looks like the app is broken. `app.commandLine.appendSwitch("force-renderer-accessibility")` on `platform === "linux"`. (`setAccessibilitySupportEnabled` is Windows/macOS only and will not help.)
- [ ] **The OS high-contrast setting is ignored.** `nativeTheme.shouldUseHighContrastColors` is never read, so a Windows user who has already told the OS they need contrast launches into the navy palette until they find the in-app checkbox.
- [ ] **`app.getName()` resolves to the slug.** `productName` lives only in `electron-builder.yml`, so at runtime the name is `accessible-weather-center` — which is what Electron hands libnotify as the notification app-name, so Orca announces "accessible dash weather dash center" as the source of every weather toast.
- [ ] **`minWidth: 800` / `minHeight: 600` can exceed the usable desktop under display scaling.** A 1366×768 laptop at the 150% scaling a low-vision user would choose has a ~910×512 logical workspace; the window cannot shrink to fit and its bottom is off-screen, with no zoom-out to compensate.
- [ ] **`minimizeToTray` is exposed on the preload bridge and never called** — dead surface, and its absence means the only route to the tray is closing the window.

### Visual layer

The visual layer is the least-tested part of the app and has real defects. Ratios below are computed; the percentages are measured by sampling the actual background assets on disk.

- [ ] **Four themes paint scene text directly onto an undarkened photograph.** `weatherscan.css:250`'s `background-image` longhand discards the gradient on line 249, and only `weatherstarxl`, `intellistar2` and `ws4000-v2` re-add a darkening wash. Measured: **intellistar1 61.6%** of the frame below 4.5:1 for primary text (83.3% for dim, 90.5% for accent, worst pixel 1.00:1) across 254 city gradients; **weatherscan-local 27.8%** across 6 neighborhood photos; weatherscan-v1/v2 10.0% for white and 61.5% for dim. IntelliStar 2, which *has* the scrim, measures **0.0%** — the mechanism works, it is just missing on four themes. Move the overlay into the base `.ws-frame` rule so a future theme cannot opt out by accident.
- [ ] **High contrast is out-specificity'd on IntelliStar 2 during a severe alert.** `weatherscan.css:231-234` is `(0,2,1)`; `:430-433` is `(0,3,1)` and wins despite both carrying `!important`. The moment a severe alert fires the frame reverts to a photo under `#ffff00` text — the accessibility mode silently switches off in exactly the scenario it exists for. The comment at `:229` claims it "outranks every theme frame rule"; it does not.
- [ ] **High contrast rewrites 6 of 10 palette variables and reaches zero hard-coded colors.** ~60 declarations stay exactly as-is with the mode on: the WS4000-v2 header bands, the whole severe-alert chrome, all five ticker variants, the LDL strip, the entire LOT8s frame, the city ticker, the precip ramp swatches, the map attribution, and the radar canvas (which CSS cannot reach at all). `--ws-accent-warm`, `--ws-led`, `--ws-alert` and `--ws-shadow` are not overridden — they survive on black today, so this is latent rather than live, but nothing guards a future theme. The README's "one CSS attribute swap" is accurate about the mechanism and inaccurate about the coverage, and no test asserts it.
- [ ] **WS4000-v2 header text is 1.48:1–2.84:1, and high contrast makes it worse.** The orange/pink bands are on `.ws-header::before`, a different element from `.ws-frame`, so the HC reset never reaches them. `.ws-title` white on orange **2.60:1**, on radar pink **2.13:1**; `.ws-clock` `#ffd24d` on pink **1.48:1**; with HC on, `#ffff00` on pink **1.98:1**. The clock's own text-shadow is a *yellow* glow, which actively reduces edge definition.
- [ ] **On WS4000-v2's radar the precipitation is nearly invisible.** `sceneRegistry.tsx:103` passes `baseMap="light"` (CARTO positron, near-white) and radar composites at 0.75 opacity: 15 dBZ **1.32:1**, 35 dBZ yellow **1.12:1**, and the heaviest returns are *white* at **1.04:1**. Same tiles over `dark_all` give 3.94:1–10.19:1 — the ramp is fine, the pairing is not. Home marker 1.78:1, storm stroke 1.06:1, county lines 1.13:1, and the licence-required attribution drops to **3.18:1**.
- [ ] **Nothing responds to text scaling.** `.ws-frame` is `height: 100vh` with `overflow: hidden` and `.ws-stage` has no overflow handling outside the L-bar variant, so at 175% OS scaling the bottom of every scene is clipped with no scrollbar and no indication anything is missing. Compounding: the WS4000-v2 footer and the entire IntelliStar 2 LOT8s frame size their text in `vh`, so OS font scaling is literally a no-op there; `.ws-ldl` is a fixed 40px holding 14px text; and the only media query in 2515 lines is one `max-width: 900px` rule for the L-bar, so no grid ever collapses to one column.
- [ ] **No OS preference is honored except `prefers-reduced-motion`.** Zero hits for `prefers-contrast`, `forced-colors` or `prefers-reduced-transparency`. A user who has already told Windows or macOS they need contrast gets the period-accurate garish rendering by default. Given the audience this is the highest-leverage small change in the report: one `@media (prefers-contrast: more)` block reusing the existing declarations.
- [ ] **Alert severity is a colored dot alone, and the four severities collapse under CVD.** `MapNavView.tsx:907-915` — severity appears nowhere in the visual layer except a 10px dot. Under deuteranopia Extreme↔Severe separate by **1.27:1** and all four read as the same olive-yellow; under protanopia the brightness ordering **inverts**, so a user reading urgency from brightness gets it exactly backwards. The storm list directly above already renders `intensityLabel()` as text next to its dot — apply that pattern, and vary shape as well as hue.
- [ ] **Radar band is color-only on the canvas.** All markers are the same triangle. Very-heavy `#e60000` and Extreme `#c700c7` differ in hue only — **1.03:1 in normal vision**, 1.07:1 under deuteranopia. Mitigated by the adjacent storm list carrying text, but unreadable on the map itself.
- [ ] **IntelliStar 2's LOT8s window is a 10% wash over a blurred photo.** `rgb(235,235,235)` text composites to **1.36:1** over a bright region. Blur reduces local variance, not mean luminance — a blurred bright sky is still a bright sky. Normal-mode only; high contrast removes the photo and fixes it.
- [ ] **WeatherStar XL dim text over cloud wallpaper** falls below 4.5:1 across **69.5%** of the frame (worst 2.13:1). Most XL rules carry a hard `2px 2px 0 #000` shadow which is a genuine scrim; the elements lacking it — notably `.ws-status-bar` — are the ones to fix.
- [ ] **The focused-state border change is dead on 7 of 10 themes.** `weatherscan.css:899-903` is `(0,2,0)`; every per-theme cell rule is `(0,2,1)` and uses the `border` shorthand, so it wins. The `outline` on the same rule still fires, so the intended two-signal focus design has silently degraded to one. Inset indicators (`outline-offset: -2px`) also want >2px under WCAG 2.4.13.
- [ ] **The "Incomplete Data" legend swatch is invisible against the band it sits on** — `#ffaaee` on the radar variant's pink header, **1.24:1**. Its black border shows, but the swatch's own colour, which is the entire point of a legend key, does not.

### Motion

- [ ] **Radar animation ignores `prefers-reduced-motion` on the two surfaces where it actually runs.** `RadarMapCanvas.tsx:83` defaults `animate = true`, and `LocalRadarView.tsx:53-58` and `MapNavView.tsx:453` both mount it with no prop — so the Local Radar scene and the map navigation panel loop indefinitely at 600ms/frame for a user who asked the OS to stop. The component's own doc comment states the problem correctly and `WeatherscanLBar.tsx:198` does pass the preference; the small thumbnail is the one place it is honored.
- [ ] **`ws-severe-pulse` has no reduced-motion guard** (`weatherscan.css:445-451`) — the alert banner pulses on a 2s loop for the duration of a severe alert, on the screen a user is least able to look away from. Below the 2.3.1 flash threshold at 0.5 Hz, but it is indefinite blinking with no stop mechanism.
- [ ] **Seven animated GIF conditions have no still fallback.** `WeatherIcon.tsx` does the right thing architecturally — a `STILLS_MAP` consulted first under reduced motion — but `GIF_MAP` has 36 keys and `STILLS_MAP` has 29. Missing: `freezing-rain`, `freezing-rain-sleet`, `freezing-rain-snow`, `rain-sleet`, `sleet`, `snow-sleet`, `wintry-mix`.
- [ ] **Four unguarded transitions** — `weatherscan.css:665`, `:896`, `:1477`, `:1920`.
- [ ] **No in-app motion toggle.** The `prefers-reduced-motion` coverage of the three crawls is real and verified, but WCAG 2.2.2 asks for a mechanism *in the content*, and Settings' Display fieldset holds only High contrast. A `reduceMotion` setting OR'd into every existing guard.

### Corrections to items already in this file

- [x] ~~**`AnnouncementQueue` is checked off in "Known bugs / cleanup" as rebuilt in v0.11.0**~~ — genuinely rebuilt now, and `tests/AnnouncementRegion.test.tsx` closes the hole that let the old tests pass over the bug: it renders the region and asserts on the mutation sequence, never on final DOM state (final state is exactly what a latest-wins bug leaves looking healthy). Original: — "independent channels, repeat-breaking, working cancel". The independent channels are real. **Repeat-breaking and cancel are both still broken**, for the reasons above. `tests/AnnouncementQueue.test.ts` passes over the bug because it exercises the queue's in-memory state and never renders `AnnouncementRegion` — the state model is correct; the DOM projection is where announcements die. Un-check it or re-scope it to the channel split.
- [ ] **The `WEBP_MAP` item in the asset audit ("covers 29 of 47 conditions") overstates the problem.** `WeatherIcon.tsx:171-183` falls through an ordered candidate chain to a real GIF, an unknown key gets `No-Data.gif`, and if every candidate 404s the component returns `null` rather than leaving a broken image. A screen-reader user gets silence in every failure path and never a filename. The real gap is the seven missing *reduced-motion stills* listed under Motion, not the WebP coverage.
- [x] ~~**`README.md:146` and `:285` both describe behaviour the code does not implement**~~ — the focus-mode claim is now accurate about what the app does and names the browse-mode key; the Escape claim says what clearing a live region can and cannot do, and that alerts are exempt. Original: — "NVDA stays in focus mode automatically" and "Esc always silences". Both should be corrected or the code changed to match; a documented guarantee that silently does not hold is worse than an absent one.
- [ ] **CARTO is retiring its raster PNG basemaps.** From `docs/AWC-ISSUES-2026-08-31.md` and never captured here: CARTO is "considering stopping data updates" on raster and moving the key requirement to vector. The proxy softens this — swapping providers is one `proxy_pass` line with no app rebuild — but it is not permanent. Esri Canvas is keyless and verified working (`services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}` — note **row before column**), at the cost of the positron styling `src/devices/profiles/ws4000-v2.ts:80` documents as a deliberate match.

## Device profiles (emulator architecture)

Each machine now declares itself in `src/devices/profiles/<id>.ts`: era, voice, music, extended day count, capabilities, base rundown, per-product naming and availability, and outstanding art/audio gaps. The kernel reads from there and never branches on a theme id of its own accord. `npm run device:report` regenerates `docs/clip-wishlist.md` and `docs/asset-gaps.md` from the profiles.

- [x] ~~Device type + all ten profiles~~ — replaces `THEME_CORE_SCENES`, `THEME_EXCLUDED_SCENES`, `VALUE_ADD_SCENES` and the hand-maintained era table.
- [x] ~~`absent` products~~ — a WeatherStar 3000 no longer offers a radar checkbox; Settings lists what the unit could not do and why.
- [x] ~~Move per-device visuals into the profile~~ — palette, typefaces, icon set, branding and background pools now live on the device. `themes.ts` is a derivation (457 → 165 lines); `backgroundCatalog.ts` has no `themeId ===` branches left. Only `sceneRegistry.tsx` THEME_VIEWS remains outside, deliberately: it maps to React components, which belong in the presentation layer.
- [x] ~~Move the clip table out of the JS bundle~~ — fetched as a compact index; bundle 1,769 → 525 KB.
- [ ] **Code-split by device.** Now unblocked: lazy-load per-device renderers and background catalogs. Estimated another 30-40% off the initial load.
- [ ] **Optional-package scenes still need building:** Air Quality (IS1), School Day Weather and Outdoor Activity Forecast (Sept 2004+), and the Weatherscan Plus activity packs (golf, ski, beach, garden, health). Declared as optional where the hardware had them; no renderers yet.
- [ ] **Loading / "not available" screens in period fonts.** Settings lists absent products, but a scene-level notice in each unit's own typography is not built.
- [ ] **Local sponsor slot.** `sponsorSlot` capability is declared for the Weatherscan and IntelliStar profiles; nothing consumes it yet. See the discussion note in the commit for options.

## Test harness

- [x] **The suite could silently shrink.** `npm test` ran all 29 bundles in one `node --test` invocation with `--test-force-exit`. That flag exits "once all *known* tests have finished", and with files running in parallel that set drains while the slowest file is still going, killing it mid-execution. Measured over eight runs of an unchanged tree: four reported 244 tests, four reported 234, and **every one of them exited 0** with `fail 0`. The missing ten were always the last ten declared in `devices.test.ts`.

  The flag was the mechanism, not the cause. The cause was one file: `audioNodeReuse.test.ts` stubs the audio element to fire `ended` on the next tick, and `MusicPlayer`'s `ended` handler advances to the next track — which plays, ends and advances again, forever. Three tests started a player and never stopped it (17 timers still pending five seconds after the last assertion, all `FakeAudio.play → playTrack → advance`). A real element makes the same loop harmless by taking three minutes per track.

  Fixed by disposing the players. Every file now terminates on its own — verified individually with no flag and a 15s timeout — so `--test-force-exit` is gone, parallelism is back, and the run is 3s. A junit-reporter backstop stays: the runner fails if any file reports fewer tests than it declares, because there is no failing test to catch a test that never ran.

## Narration period accuracy

Source for the dates below: the IntelliStar timeline in `docs/reference/is1/handwiki/page.html`, September 2004 — *"36 Hour Forecast" is renamed "Local Forecast"… The hour-by-hour forecast, referred to as "Daily Planner" is now renamed the "Daypart Forecast"*.

- [x] ~~"36 Hour Forecast" and "Daily Planner" clips were unreachable~~ — both are pre-Sept-2004 product names, for the Local Forecast and Hourly scenes respectively. Now selected per theme by `src/audio/manifests/sceneSegments.ts`; `npm run clips:explain` shows the chain.
- [ ] **Chandler's clips are pre-rename but he narrates IntelliStar 2 (2013+).** His whole hour-by-hour pool says "the 36-hour forecast", which suggests the recordings date from the 2003–2004 IS1 window. Either re-source post-rename audio, reassign him to an earlier theme, or accept the anachronism. Enforcing the era rule on him today would leave IS2 with no hourly/local-forecast narration.
- [ ] **Amy Bargeron has only `Local-DaypartForecast`** (the post-2004 name) but also narrates Weatherscan Local (1999–2003). Same class of problem, opposite direction.
- [ ] **Verify `weatherscan-v1` (2003–2005) product era.** Currently assigned post-2004 because it runs on the IntelliStar platform the rename applied to and most of its life is after it — but it launched Feb 2003, before. Needs an aircheck to confirm which naming Weatherscan itself used.
- [ ] **`weatherstarxl` has no dated label** in `themes.ts`, so its pre-2004 assignment is inferred from the XL predating the IntelliStar rollout rather than confirmed.

### Whose voice was on Weatherscan? (raised 2026-08-30)

The IntelliStar article states it directly
(`docs/reference/is1/fandom/page.html`, corroborated in `is1/handwiki`):

> Vocal Local "uses TWC voiceover artist Allen Jackson's narration on TWC,
> Jim Cantore's narration on the HD cable version of TWC, and **more
> simplified female narration on Weatherscan**".

Allan Jackson was the *flagship channel's* voice — Local on the 8s — not
Weatherscan's. Our `weatherscan-local` profile currently declares
`voice: "allan-jackson"`, which this source contradicts for the IntelliStar
era. The complication is that Weatherscan Local (1999-2003) predates the
IntelliStar and ran on WeatherStar XL hardware, and the same passage confirms
the XL did have Vocal Local ("The Weather Star XL just cut into the music to
play Vocal Local files"). Whose voice it used on the XL-era Weatherscan is not
answered by any source we hold.

- [ ] **Re-decide `weatherscan-local`'s narrator.** Not changed on this finding alone: flipping it would move narration across three themes, and the source describes the IntelliStar era rather than the XL era it is assigned to. Needs an XL-era Weatherscan aircheck. `weatherscan-v1` and `weatherscan-v2` already declare Amy Bargeron, which matches "simplified female narration on Weatherscan".
- [ ] **"More simplified" is a content claim, not just a casting one.** If Weatherscan narration was deliberately simpler than the flagship's, matching the flagship's phrasing on a Weatherscan theme is wrong even with the right voice. Worth an ear on the airchecks before widening those pools.

### What was actually narrated, and how it was paginated

From the IntelliStar timeline, same source:

- **The 7-day was narrated**, with several intros: "The Week Ahead", "Here's your 7-day outlook", "Your 7-day outlook", "Your Week Ahead" (March 2004). So a narrated extended forecast is authentic for the IntelliStar era.
- **The 3-day extended narration was removed as of March 20, 2008**, and the machine gained narration for the 36-hour forecast and Weather Bulletins instead.
- Dec 2005 - Jan 2006 the 3-day carried a known bug where "the narration reads only the temperatures on the first day and not the rest of the forecast", and from Dec 29 2005 to Jan 19 2006 it was reduced to simply "Our extended forecast".
- **The multi-page product was the Local Forecast, not the Extended.** "December 2004 — the 'Local Forecast' segment sometimes is reduced to three pages, because the Vocal Local outlasts the available time for the screen", and later "the text-based forecast to sometimes show only two pages instead of three or four". `TextForecast` is 36 seconds in the rundown, the longest single product, because it paginates. Narration ran continuously across the pages rather than restarting per page.

So Cody's recollection is right about the shape but attached to the wrong
product: one-period-per-screen was the **Local Forecast**, three to four
pages; the Extended was a single screen with one intro.

- [ ] **Paginate the Local Forecast.** Currently `LocalForecastScene` takes `periods.slice(0, 3)` and speaks all of them in one block. The authentic form is one period per page across three to four pages. This is also better for a screen-reader user — three short screens each with its own narration beat, rather than one wall of speech.
- [ ] **Decide the extended-forecast narration era per device.** A narrated 7-day is right for IntelliStar 1 from 2004; a narrated 3-day is wrong after March 20 2008.

## Narration coverage

Full audit of all four narrators against all seventeen scenes is complete and pinned by `tests/sceneNarrationMatrix.test.ts`. Run `npm run clips:explain` for the live matrix. Remaining gaps are missing *recordings*, not missing wiring:

| Scene | Narrators that can announce it | Missing because |
|---|---|---|
| almanac | none | no narrator has sunrise/sunset/moon phrasing |
| precip | none | the Wx_Phrases_Precip pool is probability phrases, not an intro |
| airport | Amy only | only she recorded "local airport delays" |
| travel | Chandler only | only he recorded "forecast cities nationwide" |
| traffic | Allan Jackson, Amy | Jim Cantore and Chandler have no traffic clips |
| weekend | Allan Jackson, Jim Cantore | Amy and Chandler have no weekend phrasing |
| radar, stormtracker | all but Jim Cantore | he has no `Default_Phrases_Local_Radar` directory at all |
| extended | all but Amy | she has no extended phrasing; Jim Cantore's is 7-day only, by design — IntelliStar never ran a 5-day |

- [ ] **Source almanac and precipitation-outlook intros.** The only two scenes silent for every narrator.
- [ ] **Source a Jim Cantore radar intro.** He is the IntelliStar 1 default, so Local Radar and Storm Tracker are silent on that theme.
- [ ] **Regional Forecast scene.** Chandler has 32 `rf/` clips and Amy has `Local-RegionalForecastConditions`; both are unreachable until the scene exists.
- [ ] **Allergy/pollen scene.** Amy's `Local-AllergyReport` is her one genuinely unused clip.
- [ ] **Chandler has 104 of 202 clips unused** — extra variants inside categories that are already wired. Widening the pools would add variety; not a correctness issue.


- [x] ~~Scenes with no narrator audio~~ — was 7 (travel, almanac, detailed, feelslike, stormtracker, precip, temptrend); now 2. Fixed by case-insensitive scene-id lookup, a documented alias map for scenes that legitimately share an intro, and reconnecting Chandler's travel/regional clips which were wired under key names no scene id matched.
- [ ] **Almanac narration.** No narrator has a phrase covering sunrise/sunset/moon phase. Needs real clips; pinned as KNOWN_SILENT in tests/narratorCoverage.test.ts.
- [ ] **Precipitation Outlook narration.** Same — the Wx_Phrases_Precip pool is probability phrases ("a 40 percent chance"), not a scene intro.
- [ ] **Airport Delays narration for Allan Jackson / Jim Cantore / Chandler.** Only Amy Bargeron has an airport clip, so the scene is silent on the WeatherStar and IntelliStar themes.
- [ ] **Unused Allan Jackson intro keys** — `dailyPlanner` and `thirtySixHour` are defined but no scene id maps to them. Either wire a scene or drop them.

## Phase 5 — web + distribution (in progress)

- [x] ~~First-run ZIP flow~~ — see Usability gaps.
- [x] ~~Asset transcode~~ — 5244 MB → 1338 MB (74%), verified file-by-file. `scripts/build-web-assets.mjs` (+ `--verify`), `scripts/check-asset-refs.mjs`, `docs/asset-pipeline.md`.
- [x] ~~NWR browser support~~ — `src/audio/nwrEndpoints.ts` picks upstream vs. same-origin proxy; Vite dev proxy + nginx `/nwr/` block. The Icecast host sends no CORS headers, so a browser cannot otherwise list stations or feed the stream to WebAudio.
- [x] ~~Electron production asset protocol~~ — see Usability gaps.
- [x] ~~Deployment tooling~~ — `deploy/nginx/weather.codyhurst.com.conf`, `deploy/server-setup.sh`, `deploy/publish.sh`, `docs/web-deployment.md`.
- [x] ~~Binary build pipeline~~ — `electron-builder.yml` + `.github/workflows/build.yml`; Windows/macOS/Linux on tag push. Unsigned.
- [x] ~~Media library distribution~~ — `scripts/package-assets.mjs` (per-category tarballs + checksums for a GitHub Release), `scripts/fetch-assets.mjs` (verify + unpack, resumable).
- [ ] **Deploy to the OVH box.** The nginx config has never been syntax-checked — there is no nginx on the dev machine. Run `nginx -t` before the first reload.
- [ ] **Landing page.** Cody is writing this to match his other sites; `server-setup.sh` drops a placeholder and never overwrites it.
- [ ] **Cut the first release.** Tag `v0.13.0` to trigger the build workflow, then decide what (if anything) of the media library gets published — see the redistribution note in the README. The blockers that made a release not worth cutting are cleared as of v0.13.0: the installers have a real icon, the tray icon renders, the main process no longer dies silently, and `npm run lint` runs in CI. Linux artifacts have been built and smoke-tested locally; Windows and macOS have only ever been built by CI.
- [ ] **Move persistence to Electron userData.** localStorage is origin-scoped; dev (localhost:5173) and packaged (`awc-asset://app`) builds do not share settings. Note the scheme change means existing packaged-build users start fresh.
- [ ] **Test the packaged build end to end.** Partly done as of v0.13.0: a packaged Linux build launches, registers the scheme, serves its own renderer over `awc-asset://app`, correctly reports no media library and runs degraded, and exits without writing a crash log. What has *not* been exercised is the interesting half — the protocol handler against a real 1.3 GB library, `<audio>` Range requests and seeking through it, and any of it on Windows or macOS.
- [ ] **Fix or drop the dead Jim Cantore radar clips.** `narration/Jim Cantore/Vocal Local/Default_Phrases_Local_Radar/RADAR_DEFAULT{1,2}` — referenced since the initial commit, directory never existed.
- [ ] **The Alerts scene is never skipped when there are no alerts.** Its docstring claimed for a long time that skipping was "enforced upstream by checking `data.alerts.length`"; nothing in `SceneScheduler` or anywhere else does that. The comment was corrected in v0.13.0, the behaviour was not — the scene stays in the rotation and renders its benign "no active alerts" state, so the cost is a quiet stop in the cycle rather than anything harmful. Needs a real eligibility predicate on `Scene`, which is the general fix (Airport Delays and Traffic want the same thing when their upstreams have nothing).

## Toward 1.0

v0.13.0 is the first release worth handing to someone. It is deliberately not 1.0, and this is the list of why. A 1.0 should mean a stranger can install this and depend on it for severe weather; each item below is somewhere that promise currently has a hole.

**Distribution trust**
- [ ] **Windows code-signing certificate.** SmartScreen flags every unsigned installer, and telling a blind user to click through a malware warning to install a safety application is a bad instruction to have to write.
- [ ] **Apple Developer certificate + notarization.** Same problem, plus Gatekeeper outright refuses first launch; the README's `xattr -dr com.apple.quarantine` workaround is not something to ship at 1.0.
- [ ] **Auto-update.** Unsigned builds cannot use electron-updater's signature checks, so this is blocked behind the two certificates. Until then a fix reaches users only if they notice a release and re-download.

**Functional completeness**
- [ ] **Almanac and Precip Outlook have no narrator at all.** Not a wiring gap — no narrator recorded sunrise/sunset/moon phrasing, and the `Wx_Phrases_Precip` pool is probability phrases with no intro. Two of seventeen products are silent for every voice, which is hard to square with "every visual is mirrored by narration".
- [ ] **Optional-package scenes are declared but not built** — Air Quality (IS1), School Day Weather, Outdoor Activity Forecast, and the Weatherscan Plus activity packs. Settings advertises the capability.
- [ ] **The era-accuracy questions in "Narration period accuracy"** are open judgement calls, not bugs, but 1.0 is the point to decide them rather than leave them noted.

**Confidence**
- [ ] **A packaged build has never run against a real media library.** See "Test the packaged build end to end."
- [ ] **No end-to-end test with an actual screen reader** on any platform. Every accessibility claim in this repo is verified by unit tests asserting DOM structure and live-region behaviour, which is not the same as NVDA reading it correctly.

## v0.8 — Theme consolidation + authentic layouts + logos — DONE

- [x] ~~Retire `classic90s` theme~~ — was a soft duplicate of WS4000. Users migrate to `ws4000` on load.
- [x] ~~Retire `intellistar2jr` as a distinct theme~~ — merged into `intellistar2` ("IntelliStar 2 / 2 Jr HD"). IS2Jr blur backgrounds folded into the combined pool.
- [x] ~~Retire `highcontrast` as a theme~~ — no TWC unit was high-contrast. The `highContrast` boolean setting stays as an overlay on any theme.
- [x] ~~WS4000 palette correction~~ — warm accent bumped to saturated `#ff9933` per the iconic 1990s TWC orange.
- [x] ~~WS3000 palette correction~~ — cooled toward period-correct blue/purple + near-white text.
- [x] ~~Authentic TWC logo~~ — placed top-left on Weatherscan / WSXL / IS1 / IS2 headers.
- [x] ~~IntelliStar wordmark bug~~ — replaces the "AWC · LIVE" corner on IS1 / IS2.
- [x] ~~NOAA attribution on Alerts scene~~ — authentic to the data source.
- [x] ~~LDL (Lower Display Line) crawl~~ — persistent bottom crawl on Weatherscan / WSXL / IS1 / IS2 with airport delays + closures. Accessible (sr-only list, prefers-reduced-motion).
- [x] ~~Authentic LDL strip template~~ — `LDL.png` from OpenStar (MIT).
- [x] ~~WSXL cloud wallpaper~~ — authentic blue-sky photography rotation.
- [x] ~~FAA parser bug fix~~ — `<Name>` vs old `<Delay_type_name>`. Closures now handled.
- [x] ~~Severe ticker accessibility~~ — sr-only list + prefers-reduced-motion.
- [x] ~~Per-theme severe EAS crawl styling~~.
- [x] ~~Authentic `#ae1d0b` alert-bar red~~.
- [x] ~~Tab / Shift+Tab scene switching~~ — arrows freed for per-scene grid/list nav.
- [x] ~~`useArrowGrid` hook~~ — 2-D grid navigation primitive.
- [x] ~~Extended Forecast columnar layout~~ — day / icon / conditions / hi-lo per column, era-specific styling.
- [x] ~~Hourly Forecast columnar layout~~ — same pattern.
- [x] ~~Weekend Forecast~~ — reuses Extended grid.
- [x] ~~Current Conditions hero layout~~ — big icon + 120-px temp + readout grid.
- [x] ~~Overnight Forecast hero card~~ — period + low temp + stat strip + narrative.
- [x] ~~Feels Like split panels~~ — wind-chill tints blue, heat-index tints red.
- [x] ~~Temperature Trend~~ — LED readouts + hourly bar chart with grid nav.
- [x] ~~Almanac sun/moon 2-column grid~~.
- [x] ~~Travel Cities 3-column table~~ with icons.
- [x] ~~Local Forecast narrative panel~~ — big-text per-period walking.

## v0.8.1 — Asset cleanup + mnemonic fix + per-scene backgrounds + HD icons — DONE

- [x] ~~Mnemonic cutoff regression~~ — synchronous `audioStartedRef` in `App.tsx` audio-unlock; eliminates the resume/gesture race that double-called `clips.play("mnemonic")`.
- [x] ~~Per-scene WS4000 / WSJr backgrounds~~ — `getSceneBackground()` in `backgroundCatalog.ts`; scene-change effect updates `--ws-bg-image`.
- [x] ~~HD WEBP icon pools~~ — `iconResolution: 28|42|68` on `ThemeDef`; WSXL→42, IS2→68; unmapped fall back to GIF.
- [x] ~~Prefers-reduced-motion stills~~ — `useReducedMotion()` + `STILLS_MAP` for ~22 conditions; GIF fallback otherwise.
- [x] ~~LDL section weather icon~~ — `leadIconName` on `LdlCrawl`; tracks current observation via `chooseIcon()`.
- [x] ~~Orphan font wiring~~ — Star4000 Extended into ws4000/wsjr; akkopro-light into IS1 small font.
- [x] ~~Asset archive~~ — moved 14 GB of duplicates and source dumps out of repo (icons/avi/, icons/avi-webp/, icons/apng/, themes/intellistar1/, themes/intellistar2/, themes/ws4kp/) → `D:\AWC-asset-archive\`. Repo `assets/` now 5.1 GB.

## v0.9.1 — NOAA Weather Radio + mnemonic fix — DONE

- [x] ~~NWR live stream~~ — `NwrPlayer` service streaming `radio.weatherusa.net/NWR/{callSign}.mp3` on dedicated radio bus.
- [x] ~~Three-bus AudioMixer~~ — music, voice, radio with independent volumes.
- [x] ~~Settings: nwrEnabled, nwrCallSign, nwrVolume, musicVolume~~ + UI sliders + station autocomplete.
- [x] ~~Fuzzy call-sign default~~ — falls back to favorite-location match if user hasn't picked one.
- [x] ~~Mnemonic cutoff fix~~ — await `ctx.resume()` before play to ensure AudioContext is running.

## v0.9 — Era-authentic theme splits + broadcast research — DONE

- [x] ~~Weatherscan split~~ — `weatherscan-local` / `weatherscan-v1` / `weatherscan-v2`.
- [x] ~~WS4000 split~~ — `ws4000-v1` (2001-2004) / `ws4000-v2` (2005-2009). Extended changed to `"3-day"`.
- [x] ~~WSJr reclassified~~ — confirmed as WS3000 layout with WS4000 font. Radar removed from scene loop.
- [x] ~~IS1 typography fix~~ — Akzidenz-Grotesk → Interstate.
- [x] ~~Assets gitignored~~ — `assets/*` excluded, `assets/.gitkeep` committed.
- [x] ~~Broadcast capture pipeline~~ — `scripts/scrape_page_images.py` + `scrape_batch.sh`.
- [x] ~~Legacy era research docs~~ — `docs/legacy-eras.md`, `docs/reference/`, `docs/reference-capture-plan.md`.

## v0.12.0 — audit Phase 4 (structure) — DONE

- [x] ~~buildServices → src/bootstrap.ts~~ — App.tsx is wiring/UI only.
- [x] ~~Alert polling → core/alerts/AlertWatcher.ts~~ — service with events, fresh-dedupe, setPlace seam, generation guard. Unit-tested.
- [x] ~~(themeId, sceneId) → view registry~~ — `src/ui/scenes/sceneRegistry.tsx`; THEME_VIEWS override table is where the v1.0 era renderers plug in.
- [x] ~~Dead code~~ — TravelCities.ts deleted; musicCue/jacksonCue fields removed from RenderedScene.
- [x] ~~Electron hardening~~ — CSP meta in index.html; setWindowOpenHandler deny + will-navigate guard.
- [x] ~~SceneScheduler + AlertWatcher unit tests~~ — 57 tests total.
- Still open from the Phase-4 wishlist: keyboard-shortcut registration extraction from App.tsx (200-line effect, entangled with app state — low payoff), narration dispatch moving into scenes (the per-scene-id chain in App's scene-change effect), per-theme *frame* variants (WeatherscanFrame is still a single component; needed alongside the view registry for LOT8s/L-bar).

## v0.11.0 — audit Phases 2 + 3 — DONE

- [x] ~~No-built-in-TTS policy~~ — WebSpeechTts/TtsService, announcerMode, ttsVoice/ttsRate all removed. Screen reader (aria-live) + narrator clips are the only speech paths, by design.
- [x] ~~AnnouncementQueue rebuild~~ — independent polite/assertive slots, repeat-breaking zero-width-space alternation, cancel() that actually clears the regions. Unit-tested.
- [x] ~~Modality gate~~ — `src/a11y/modality.ts`; ModalDialog push/pop; KeyboardRouter + useArrowGrid/useArrowList + MapNav + PlacesMode all stand down under modals.
- [x] ~~MapNavView reactivity~~ — subscribes to scanner updates, clamps selection on shrink.
- [x] ~~Star4000 font paths + InterstateMono face~~; dead akkopro-light face removed.
- [x] ~~IS1 icons (42px WEBP) + WeatherIcon runtime fallback chain~~ (still → WEBP → GIF → hidden, no more broken-image placeholders); ws3000/wsjr hero icons hidden; LDL stem guard.
- [x] ~~Severe takeover specificity~~ — wins on all themes; IS2 uses the LOT8 severe background pool (pickBackground severe param finally wired).
- [x] ~~High-contrast background neutralization~~; ~~stale per-scene background reset~~ (`--ws-theme-bg-image`).
- [x] ~~Intensity table unification~~ — `IntensityLegend.BAND_INFO` is now the single source for band labels/phrases/colors across all five former tables; sampler color names from `classifyMmPerHour`.
- [x] ~~7 unpooled Weatherscan city backgrounds added~~; ~~status-bar hotkey hints corrected~~.

## v0.10.0 — reliability release (audit Phase 1) — DONE

All ten confirmed silent-failure bugs from `docs/code-audit-2026-08.md` fixed, plus the first unit-test suite and a map-nav feature. Details in CHANGELOG 0.10.0.

- [x] ~~Alert poller pinned to boot-time home~~ — `homePlace` React state; polling restarts and re-announces on home change.
- [x] ~~False "Stationary" storms~~ — StormScanner gates on RainViewer frame time; unchanged frames aren't re-tracked.
- [x] ~~Suppressed new-storm announcements~~ — StormTracker mints stable `track_N` ids that follow storms across frames.
- [x] ~~Grid-lookup rejection cached forever~~ — evicts on failure; TTL caches serve stale-while-error with honest `lastFetchedAt()`.
- [x] ~~Scene crash = silent white screen~~ — ErrorBoundary with role="alert" fallback + SceneUnavailable for the scheduler's error data shape.
- [x] ~~`?` Help shortcut unmatchable~~ — shifted punctuation no longer gets a `shift+` prefix in KeyboardRouter.
- [x] ~~NWR sticky-failed~~ — settings changes retry a failed stream.
- [x] ~~NWR wrong-state station autopick~~ — city+state matching before city-only.
- [x] ~~PhraseSequencer stale-handler race~~ — identity guards in onended/onerror.
- [x] ~~Music surging over narration~~ — AudioMixer duck-state flag; anchored gain ramps.
- [x] ~~Wrong wintry CCEF clips~~ — specific regex patterns reordered above general ones.
- [x] ~~Configurable Map Nav grid step~~ — 1/3/5/10/25 mi, `[`/`]` live cycling, persisted, Settings UI, Help section.
- [x] ~~Unit tests~~ — `npm test`: esbuild + node:test, zero new deps; 39 tests over StormTracker, WeatherService, KeyboardRouter, PhraseComposer guesses, nwrStations, TileMath.
- [x] ~~User manual~~ — `docs/user-manual.md`.
- [x] ~~tsconfig noEmit~~ — tsc no longer sprays compiled .js into src/.
- [x] ~~README back at repo root~~; versions unified at 0.10.0; real NWS User-Agent contact.

## v0.9.6 — NVDA modal focus, Escape, volume flash, NWR stations — DONE

- [x] ~~Volume key screen flash~~ — `applyTheme()` now diffs `prevThemeId` / `prevContrast` and skips CSS work on volume changes.
- [x] ~~Escape didn't exit M/N modes~~ — stop-speech handler checks viewMode first; Favorites and Map Nav now exit on Escape.
- [x] ~~Modal focus trap under NVDA~~ — new shared `ModalDialog` component owns portal, inert, explicit focus movement, Tab wrap trap, and Escape dispatch. `SettingsPanel` and `HelpDialog` refactored onto it.
- [x] ~~NWR every-station-fails bug~~ — bundled list was 90% dead mounts (fabricated NWS call signs vs. weatherUSA's actually-active Icecast mounts). New `fetchActiveNwrStations()` pulls live list from `status-json.xsl` via Electron main-process IPC (CORS bypass), merges with 35-entry curated bundled snapshot.

## v0.9.5 — accessibility-mode fix + startup resilience — DONE

- [x] ~~Double-speech with NVDA~~ — added `announcerMode` setting (default `"live-region"`); `AnnouncementQueue` no longer hardcoded to `"both"`. Accessibility fieldset added to the Settings panel with four options.
- [x] ~~Mnemonic startup could stall~~ — 6s `Promise.race` timeout + `console.warn` diagnostics around the clip play in `App.tsx` audio-unlock.
- [x] ~~NWR silent failure~~ — status subscription + 5-attempt cap + 10s connect timeout + aria-live announcements on `streaming` / `failed` transitions.
- [x] ~~NWS User-Agent version bump~~ — `0.4` → `0.9.5`.

## NWR follow-ups (post v0.9.4)

- [x] ~~NWR keyboard shortcut~~ — `0` toggles stream; `1`/`Shift+1` music volume; `2`/`Shift+2` NWR volume. NVDA-friendly (no Ctrl+Alt+arrow conflicts).
- [x] ~~Tab lag/catch-up~~ — fixed via generation guard in `SceneScheduler`.
- [x] ~~Settings-change scene-respawn~~ — settings subscriber now diffs home+theme before calling setContext.
- [x] ~~Scene jumps on 1-5 removed~~ — digits reserved for audio/alerts. Tab walks all scenes.
- [x] ~~`3` reads active alerts on demand~~ — assertive readback sorted by severity.
- [ ] **Visual NWR indicator** — show "NWR: KEC49 — Buffalo NY" somewhere in the chrome (LDL? corner bug? settings status?) so the user can confirm what's playing.
- [ ] **Cycle to next call sign** — single key (e.g. `Shift+0`) walks the station directory while NWR is enabled.
- [ ] **RTL-SDR backend** (power user) — optional `rtl_fm` spawn in Electron main for users with an SDR dongle. Internet-independent; works during outages when you need NWR most.
- [x] ~~Stream availability check~~ — `NwrPlayer` now has a 10s connect-timeout guard + 5-attempt failure cap + status subscription; `App.tsx` announces `streaming` / `failed` transitions. Shipped in v0.9.5.
- [ ] **Expand station directory** — current 60 metros; full NWS list at weather.gov/nwr/station_search has ~1000 transmitters.

## v1.0 (next) — Per-theme scene renderers + era sub-splits

### Unblocked (captures exist)
- [ ] **WS4000 v1 Current Conditions layout** — icon-left / fields-right per broadcast stills.
- [ ] **WS4000 v2 footer bar component** — always-on bar with per-scene contextual data.
- [ ] **WS4000 3-day Extended panel redesign** — 3 vertical panels with louvered blue gradient.
- [ ] **WS4000 v2 Radar chrome** — pink/purple header with PRECIP legend.
- [ ] **IS1 pre-2007 layout implementation** — IS1 scene captures from TWC Classics cover ~20 scenes. Build component variants for CC hero, Week Ahead 7-column, Daypart 4-column, Almanac 2-column.

### Blocked on captures
- [ ] **WS3000 text-page renderer stack** — need LF (grey bg), Extended (3-column), Almanac, Regional, Travel stills.
- [ ] **WSJr scene renderer** — reuse WS3000 stack once built; need one CC still to confirm.
- [ ] **IS1 2007 facelift theme** (`intellistar1-2007`) — need post-Oct 2007 "Now" stills (dark-blue text on light-blue-sky bg).
- [ ] **IS1 2013 rebrand theme** (`intellistar1-2013`) — optional, brief ~1 year era.
- [x] **IS2 HD LOT8s frame component** — built (`src/ui/weatherscan/Lot8sFrame.tsx`). The still was never needed: `products/pm/Local/incl/_LOT8Setup.rs` in `twc_domestic_dynamic-2.10` states the whole geometry. Window pos(50,117) size(620,263), bar at (50,401), LDL 720x16 at y=22, all on a 720x480 raster with **bottom-up y** — read top-down and the window falls off the bottom of the screen. One number is inferred: the bar height is `logo.size()[1]` from a TIFF that ships on the machine, bounded at 79px by the raster.
- [ ] **IS2 Jr LDL branching** — need national-programming still to confirm "LDL off during national" delta.
- [ ] **LOT8s bar logo art** — the bar renders the TWC and Local-on-the-8s wordmarks as text. The real ones are `/logos/TWC-Logo{Black,Red}` and `/logos/LOT8-LOGO-SD`, not in the repo; Red is the tornado-emergency treatment.
- [ ] **Alert chrome per era** — brown/red (WS3000/WSJr), brown advisory / red warning (IS1), red/yellow/orange left-box (IS2).
- [x] **Weatherscan V2 L-bar layout** — persistent left column (logo/obs/radar) + bottom horizontal strip. Built in `src/ui/weatherscan/WeatherscanLBar.tsx`, gated on `capabilities.lbar`. The 224/496 split is measured from `CityTicker.rs` and `LocalDoppler.prod` (they sum to the 720px raster); row heights are ours, because `setupLayers.rs` reads them from headend config that never shipped. Remaining: the bottom strip runs the alert crawl / LDL rather than the real city ticker, which needs regional observations the app does not fetch.

### Cross-cutting
- [ ] **Era-tuned CSS for `.ws-hero` / `.ws-feels` / `.ws-trend` / `.ws-almanac` / `.ws-travel` / `.ws-narrative`.**
- [ ] **Per-scene backgrounds for non-WS4000 themes.** IS1 / IS2 / WSXL each used distinct scene-specific backdrops.
- [ ] **Time-of-day scheduler.** Weight scene order by time of day per `docs/weatherscan-flavors.md`.
- [ ] **Regional Forecast scene.** Amy's `Local-RegionalForecastConditions.mp3` is waiting.
- [ ] **Full reduced-motion still coverage** via `stills/mv/` and `stills/wxl/`.
- [ ] **Per-condition LDL icon refresh** — should also refresh on periodic poll.

## Clip verifier (still open from v0.4)

- [ ] **Clip verifier UI.** Modal that walks every `clipSchema.ts` entry plus every raw `CC*`/`CCSH*`/`CCEF*` file, plays on demand, lets the user mark confirmed/wrong with one keystroke. Writes a sidecar JSON the schema imports.

## v0.6 — Theme packs — DONE (see v0.8 consolidation)

- [x] ~~Theme system architecture, core theme set~~.
- [ ] **WeatherStar I / II** (pre-1990). No assets in repo; would need hand-drawn CSS for blocky color-block screens.
- [ ] **Future asset expansion.** Additional community-sourced backgrounds for existing themes.

## v0.5 — New flavors + smart scheduling (mostly done)

- [x] All scenes listed previously — Almanac, Local Forecast, Travel Cities, Storm Tracker, Detailed Conditions, Feels Like, Precipitation Outlook, Weekend, Overnight, Temperature Trend.
- [ ] **Time-of-day rotation** (moved to v0.9 above).

## Usability gaps

- [x] ~~Place picker persistence~~ — STALE ENTRY: `PlacesStore` already persists (localStorage `awc.places.v1`). Still open: move both stores to `app.getPath("userData")` so dev and packaged builds share state (localStorage is origin-scoped).
- [x] ~~First-run setup flow~~ — SHIPPED (Phase 5). `FirstRunSetup.tsx`: required, non-dismissable ZIP prompt; `defaultPlaces()` now returns a neutral placeholder; the seed is not persisted so quitting mid-setup re-prompts; scene loop, scanner, alert watcher and NWR autopick all held until setup completes.
- [ ] **Settings panel polish.** Scene-duration overrides per flavor. (TTS voice/rate items dropped — no-TTS policy as of v0.11.0.)
- [ ] **Error/empty states for every scene.** v0.10.0 added the ErrorBoundary + SceneUnavailable safety net; per-scene visual empty states still worth fleshing out.
- [x] ~~NWS retry/backoff~~ — STALE ENTRY: shipped long ago. `NwsClient.get` has 10s timeout, 3 retries, exponential backoff, and Retry-After handling.
- [x] ~~Production asset serving~~ — SHIPPED (Phase 5). Packaged builds load from an `awc-asset://app` scheme registered in `electron/main.ts`, so root-relative `/assets/...` URLs work identically in Electron and the browser. Media resolves from `AWC_ASSETS_DIR`, then userData, then resources, then the repo; path-traversal guarded; served via `net.fetch` so Range requests work for audio seeking.

## Radar — modular engine, layers and lenses

Approved 2026-08-30. The decision is that the app **consumes real radar data
and never emulates a radar device** — the same rule the WeatherStar and
IntelliStar emulations already follow, where the machine is a skin over live
NWS data rather than a simulation of hardware. Fabricated returns would break
the premise that a blind user gets the same information at the same fidelity,
because there would be no information to get.

### The model: layer x lens x preset

Three orthogonal axes, currently conflated into one "radar scene":

| Axis | What it is | Examples |
|---|---|---|
| **Layer** | Which data is being read | reflectivity, velocity, satellite IR, satellite visible, hail, rotation, precip type |
| **Lens** | How the user traverses it | Storms, Alerts, Grid Explorer, Sweep (azimuth), Range walk |
| **Preset** | A named (layer, zoom, extent) triple owned by the device profile | "Local Doppler Radar", "Regional Doppler", "Satellite", "Radar/Satellite Composite" |

Cloud cover and precipitation are **layers, not lenses** — they come off
different instruments (see below). Every lens should work over every layer it
can meaningfully answer a question about, declared as a compatibility matrix
rather than assumed: Grid Explorer over satellite is cloud cover by cell and
is useful; the Storms lens over satellite is meaningless and should be absent,
not empty.

Presets are what reconciles the modular engine with period accuracy. The
device profile names the preset; the engine never learns a theme id. Same
pattern as the visuals move in v0.12.

- [x] Animated radar overlay, Alert Polygons, Radial (storms by distance/bearing), Raw radar Grid Explorer.
- [ ] **Extract `src/core/radar` as a module with a provider interface.** No theme knowledge, no React. Buys skinnability, testability, and keeps a standalone product possible later. Explicitly *not* a second shipped binary before 1.0 — signing, notarization and auto-update are unsolved once already and doubling the distribution surface before solving them is a bad trade.
- [ ] **Announce the preset name on scene entry.** The scene currently enters as generic "radar". The hardware named its products and switched between them (`MetroDopplerRadar` and `RegionalDopplerRadar` both ran in ~11k markets); the user should hear "Local Doppler Radar" or "Regional Satellite" and know which instrument and which zoom they are looking at.
- [ ] **Metro and Regional zoom tiers.** Two products in the rundown, one scene in the app. Declared per device.
- [ ] **Precipitation type in the legend — rain / mix / snow.** See "Radar legend period accuracy" below. This is both an accuracy fix and a real information gain: the app cannot currently say "snow" on the radar.
- [ ] **Beam geometry honesty.** A radar beam rises with range — at ~100 mi it is roughly 10,000 ft up, so "no echo" at distance does not mean "no precipitation". There is also the cone of silence overhead and range folding. A sighted user learns to distrust the edges of the map; a blind user reading a probe result gets a bare "no precipitation" with no such cue. Radar site, range and beam height belong in every probe result. **Treat as correctness, not polish** — this is a place the accessible readout can be more truthful than the picture.
- [ ] **Grid Explorer becomes a first-class radar lens** rather than a Map Nav mode, so it works over any layer.
- [ ] **Sweep lens (clock face).** Walk azimuth in 30-degree steps: "one o'clock, 15 miles, heavy". Maps onto how the instrument actually scans.
- [ ] **Range-walk lens.** Pick a bearing, step outward in fixed increments — answers "what is coming at me from the west" in arrival order.
- [ ] **Time as derived statements, not frames.** Do not make the user diff two radar images in their head. "The line has closed 8 miles in 30 minutes; at this rate it reaches you around 4:15."
- [ ] **Storm cells mode.** Once MRMS is on the table (post v1.0), traverse identified cells as discrete objects.
- [ ] **Spatial index.** Wrap polygons + places in an R-tree (`rbush`) for O(log n) radial queries.
- [ ] **Sonification — UNDECIDED, deferred.** Pitch for intensity, stereo pan for bearing, time for range along a 360-degree sweep; Doppler velocity as pitch bend. Would give an instant gestalt of where the weather is that sequential speech cannot. Cody has not decided whether he wants it. If built: strictly optional, always with a text equivalent, never the only channel for anything.
- [ ] **Scenario generator — the honest "emulator".** Scripted synthetic storm fields (supercell tracking NE, squall line, hurricane bands), clearly labelled as simulation. Three uses: training (the worst time to learn the radar interface is during a tornado warning), demos in a dry month, and deterministic tests — the radar pipeline currently cannot be tested against a known storm field. This is the *only* place simulated radar is legitimate, precisely because it never claims to be real.

### Data tiers — what Level I, II and III actually are

| Tier | What it is | Practical status |
|---|---|---|
| **Level I** | Raw I/Q time-series off the receiver, before signal processing. Exists inside the radar's signal processor. | Not archived operationally, not distributed. Research instrumentation only. Irrelevant to this app. |
| **Level II** | The base moments in full polar volumetric form — reflectivity, mean radial velocity, spectrum width, plus the dual-pol moments (ZDR, correlation coefficient, differential phase). Every tilt, every ray, full resolution, every 4-6 minutes per site. | Available (NOAA/Unidata, NCEI archive, AWS Open Data). Tens of MB per volume scan; needs real decoding. Too heavy for this app. |
| **Level III** | Products derived from Level II by the radar product generator: reduced-resolution base products *plus* the algorithm output — storm cell attributes, mesocyclone, TVS, hail index, VIL, echo tops, storm total precipitation, hydrometeor classification. | Free, small, US-only. **This is the tier we want.** |

The reason Level III is the right target is not just size. It already
publishes the object-level products that `StormClusterer` and `StormTracker`
currently reconstruct by clustering pixels out of a RainViewer PNG. The radar
site computed the storm cells, their tracks and their hail probability; the
tile pipeline threw that away to make a picture, and we cluster the picture to
get the objects back. Reading Level III is less code, more accurate, and more
faithful to what the emulated unit actually received.

- [ ] **Provider interface with graceful degradation.** RainViewer stays the always-available baseline (global, no key, composite reflectivity only). NWS Level III is the US enhancement. Both normalize into one object model. Outside the US, or when Level III is unreachable, fall back to reflectivity-only *and say so* rather than silently narrowing.
- [ ] **Level III products worth surfacing, ranked.** Base velocity (rotation couplets — the tornado precursor); correlation coefficient (low CC inside a couplet is a debris signature, i.e. something is on the ground); hydrometeor classification (the honest source for rain/mix/snow); hail index (probability of severe hail and max size — one line of speech, enormous information); storm cell attributes (replaces our clustering); echo tops and VIL (severity proxies). Spectrum width and VAD wind profile are low value here.

### Radar legend period accuracy

Sourced from `docs/reference/layouts/twc_wxscan_dynamic-2.13_p1.md:436`
(`LocalDoppler`), which lists its legend elements explicitly:
`legendRainCr`, `legendRain1..4`, `legendMixed`, `legendSnow`. Four rain
intensity steps plus separate **mixed** and **snow** swatches — precipitation
*type*, where `IntensityLegend.ts` currently ships a seven-band rain-only
ladder borrowed from the modern RainViewer/NWS convention.

The IntelliStar timeline dates the change precisely
(`docs/reference/is1/fandom/page.html`):

> **January 23, 2007** — "The radar now includes indicators for wintry
> precipitation. The former 'light/heavy' precipitation key is changed to
> 'rain.'"
>
> **May 22, 2007** — "The radar legend becomes interactive with the
> precipitation. The snow and mix indicators now only display if frozen
> precipitation is detected."

- [ ] **Add snow and mixed bands to the intensity model.** Keep the internal ladder; the era mapping is a *presentation* concern owned by the device.
- [ ] **Pre-2007 devices get a light/heavy key, not rain/mix/snow.** The wintry indicators did not exist before Jan 23 2007, so any unit rendering them earlier is wrong.
- [ ] **Dynamic legend from May 2007.** Mix and snow swatches appear only when frozen precipitation is actually detected. Worth building rather than faking: the legend then carries information, and the spoken form ("the legend shows rain and snow") tells the user something true about conditions.

### Satellite is a separate instrument, not a radar mode

There was never a "cloud cover radar". Radar is reflectivity — energy bounced
off precipitation. Satellite is infrared or visible imagery of cloud-top
brightness and temperature. A thick white cloud with nothing falling out of it
is invisible to radar. The IntelliStar rundown treats them as distinct
products at distinct priorities (`docs/reference/rundowns.md`):

| Product | Markets | Duration | Our scene |
|---|---|---|---|
| `RegionalDopplerRadar` | 11,035 | 8s | radar |
| `MetroDopplerRadar` | 11,032 | 12-16s | radar |
| `RadarSatelliteComposite` | 11,032 | 8s | none |
| `Satellite` | 11,031 | 8s | none |
| `RadarSatellite` | 944 | 8s | none |

- [ ] **Build Satellite as its own product.** Four satellite variants ran in ~11k markets and we render none of them. Layout for `RadarSatelliteComposite` is captured at `twc_wxscan_dynamic-2.13_p1.md:599`. Weatherscan Local already has a `regional-satellite-skeleton.png` and a `Satellite` transition slide in the asset tree, so the art partly exists.
- [ ] **Decide the satellite data source.** GOES imagery is the authentic answer; it is also a substantially heavier pipeline than RainViewer tiles. Not blocking the layer/lens refactor.

## Text products reader (`T`) — outside the emulation

Approved 2026-08-30. **AFDs are not period-accurate for any emulated unit.**
There is no AFD in any layout package, in the IS1 rundown, or in any device
profile. The hardware's text product was `TextForecast` — the NWS zone
forecast — at 16,269 markets, priority 1, 36 seconds, the longest single
product in the rundown. So the discussion and the other wire products live in
a companion surface outside the broadcast fiction, exactly as Favorites (`M`)
and Map Navigation (`N`) already do.

- [ ] **`T` opens a reader mode, not a modal.** `T` is unbound (checked against every `keys:` registration in `App.tsx`). A modal implies "dismiss me and get back to what you were doing"; a reading surface is somewhere you stay. Map Nav's model, Escape to exit.
- [ ] **Parse AFD sections and expose them as navigable structure.** AFDs have a rigid grammar — `.SHORT TERM...`, `.LONG TERM...`, `.AVIATION...`, `.MARINE...`, `.FIRE WEATHER...`, `&&`, `$$`, plus the WMO header and forecaster preamble. Up/down moves by section, left/right by paragraph. **The structure is the feature**: a sighted reader skims by eye and jumps straight to `.AVIATION`; parsing gives our user that skim for free. Note that heading quick-nav will not work here anyway — the stage is `role="application"`.
- [ ] **"What changed" diff.** AFDs are issued about twice daily plus updates. Cache the previous issuance, diff the sections, and open with "Updated 40 minutes ago; the short-term and aviation sections changed." Sighted forecast-watchers re-skim to find the new thinking; we can just say it. Highest value-per-effort item in this section.
- [ ] **Glossary on demand — never auto-paraphrase.** AFDs are jargon-dense (h5 heights, PWAT, CAPE, bulk shear, HRRR/NAM/ECMWF). Look up the term under the cursor. Do **not** rewrite the prose into plain English: that puts words in a forecaster's mouth on a life-safety product, and a drifting paraphrase is undetectable to the reader.
- [ ] **Wire-terminal presentation.** Monospace, 69-column, WMO header shown (`FXUS64 KOUN 301733`). Authentic to *the data* rather than faked onto hardware that never showed it — these are teletype-lineage documents and the TWC units received the same wire. Two constraints: do not force all-caps (NWS went mixed-case around 2016), and any amber-on-black treatment must still honour the `highContrast` overlay.
- [ ] **Products to carry**, all via the `/products` endpoint `NwsClient` already calls for CLI:

  | Code | Product | Why |
  |---|---|---|
  | AFD | Area Forecast Discussion | The forecaster's reasoning |
  | HWO | Hazardous Weather Outlook | Day 1-7 threat summary; the most underrated |
  | ZFP | Zone Forecast Product | The authentic `TextForecast` |
  | SPS | Special Weather Statement | Sub-warning material |
  | RWR | Regional Weather Roundup | Observations across the region |
  | CLI | Climate Report | Already parsed for month-to-date precip |
  | SWODY1/2 | SPC Convective Outlook | Severe risk categories |
  | CWF/NSH | Coastal / Nearshore Marine | Coastal users |

- [ ] **Two safety requirements.** Always show issuing office and issuance time — a fourteen-hour-old AFD during a severe event is actively misleading. State once in the UI that discussions are non-operational commentary and the warnings are the authority.
- [ ] **Cross-link into the storm engine.** "The discussion mentions the line arriving late afternoon; the radar has it 40 miles west closing at 30 mph." This is the synthesis a plain text reader cannot do, and the reason to build it here rather than point people at AccessiWeather. Do not build a generic text browser — that would be a worse AccessiWeather inside a weather emulator.
- [ ] **Consider switching `LocalForecastScene` to real ZFP text.** It currently builds prose from the gridded `/forecast` periods' `detailedForecast`. The authentic `TextForecast` was the ZFP wire product. Close but not identical; open decision, not a bug.

## Scene rundown correctness per device

Approved 2026-08-30. `docs/reference/rundowns.md` is derived from 3,839 real
per-headend config files — **for the IntelliStar 1 only**. The other nine
profiles carry hand-authored `rundown` arrays with no equivalent source. That
is the single largest unverified surface in the emulation.

- [ ] **Source a rundown per device.** WS3000, WS4000 v1/v2, WSJr, WeatherStar XL, Weatherscan Local / V1 / V2, IntelliStar 2. Where no config dump exists, an aircheck is the fallback; where neither exists, say so in `gaps` rather than presenting a guess as sourced.
- [ ] **Flavors.** A unit did not have one rundown — it had several, selected by slot length and time of day. The sources reference WeatherStar 4000 "E & K flavors" and the IntelliStar "two minute :08 and :38 flavor", and note products moving between flavors independently. The `Device` type models a single `rundown` array and cannot express this.
- [ ] **Eligibility predicates.** Related and already open elsewhere: Alerts stays in rotation with nothing to say, and Airport Delays and Traffic want the same treatment. A rundown is not a fixed list — the real units dropped products with no data.
- [ ] **Per-product durations.** Our scenes hold for `holdMs` *after* narration completes, deliberately, because a screen-reader user needs the words before the dwell. The broadcast durations are reference for *ordering*, not timing. Keep that distinction documented wherever the sourced tables get used.

## Unused authentic assets (audit 2026-08-30)

`npm run assets:check` verifies the forward direction — every referenced asset
exists, 0 missing. This is the **reverse** audit: assets that exist in the
1.4 GB library (13,996 files) and are never referenced by any code path.
Method in `scripts/` terms: walk `assets/`, match every path and basename
against the full `src` + `electron` + `scripts` + `tests` + `public` corpus,
then hand-verify each hit, because pools built by string interpolation
(`jazz${i}.mp3`, `generic_generic_${num}.webp`) and icons resolved at runtime
by condition name look unreferenced but are not.

- [ ] **Turn this audit into a script.** It was done by hand and will rot. `check-asset-refs.mjs` already walks the corpus; it needs a `--unused` mode with an allowlist for interpolated pools, so era-authenticity regressions surface in CI the way missing refs already do.

### Tier 1 — authentic, unused, and directly unblocks work already on this list

- [ ] **Weatherscan Local transition slides** (6 files, 228 KB) — `devices/weatherscan-local/backgrounds/slides/`: `Slide_Now`, `Slide_Extended`, `Slide_Almanac`, `Slide_Near_36`, `Slide_Radar`, `Slide_Satellite`. Full-screen product title cards. See "Scene transitions"; this is the cheapest authentic win in the repo and it also satisfies "announce which product is on screen" for that device, because the hardware announced it visually.
- [ ] **The Weatherscan V2 radar legend art already exists and is unused** — `devices/weatherscan-v2/chrome/precip-legend.png`, `precip-legend-mix.png`, `precip-legend-snow.png`. Three files, exactly matching the `legendRain*` / `legendMixed` / `legendSnow` elements in the `LocalDoppler` layout. The rain/mix/snow legend work under "Radar legend period accuracy" does not need art sourced — it needs wiring.
- [ ] **Satellite product art exists** — `devices/weatherscan-local/backgrounds/regional-satellite-skeleton.webp` and `regional-doppler-skeleton.webp`, plus `Slide_Satellite` above. Partially unblocks "Build Satellite as its own product".
- [ ] **WeatherStar 4000 radar base maps** — `shared/backgrounds/4000RadarMap*.{jpg,webp,gif}`, plus `AlaskaRadarMap*` and `HawaiiRadarMap*` series. Unused. Relevant to per-device radar chrome and to the open "WS4000 v2 Radar chrome" item.
- [ ] **Segment intro backgrounds for Weatherscan V1/V2** — every activity segment ships a `*_intro_bg.webp` alongside its `*_bg.webp` (`airport_intro_bg`, `golf_intro_bg`, `travel_intro_bg`, `garden_intro_bg`, `ski_intro_bg`, `health_intro_bg`, `boatbeach_intro_bg`, `international_intro_bg`, `traffic_intro_bg`), plus `Golfintro.png` and `airportintroslide.png` in `weatherscan-v2/chrome/`. The V1/V2 equivalent of Weatherscan Local's transition slides — an intro card per segment. Confirms the pattern held across all three Weatherscan eras.
- [ ] **Frost-pane overlays** — `frostpane.svg`, `bulletinfrostpane.svg`, `severefrostpane.svg` in `weatherscan-v2/backgrounds/`. Unused. The leading candidate for the remembered "light blue flash" transition; a translucent pane wipe.

### Tier 2 — era accuracy gaps the assets are already sitting there to fix

- [ ] **Weatherscan Local is using the wrong icon set.** Its profile declares `iconSet: "/assets/shared/icons"` (the shared GIF pool), while 48 period-correct pre-2003 WeatherStar XL icons sit unused at `devices/weatherscan-local/backgrounds/xl-icons/` (`0.webp`-`47.webp`). A 1999-2003 unit is currently rendering the wrong era's icons.
- [ ] **The 48-icon Weatherscan set is entirely unused** — `shared/icons/weatherscan/WI00.png`-`WI47.png` (1 MB). Same numbering scheme as the XL set. Needs a mapping decision: which Weatherscan era each set belongs to, and whether `WI##` supersedes `xl-icons` for V1/V2.
- [ ] **Alert iconography does not exist in the app.** 21 alert icons at `shared/icons/42x42sa/` and 22 more at `devices/intellistar2/icons/lot8-sa/` (12 MB) — `alerttornado`, `alertflood`, `alertfire`, `alerthurricane`, `alertheat`, `alertwindy`, `alertash`, `alertavalanche`, `alertearthquake` and the rest. Nothing references them. The Alerts scene is the one screen where an at-a-glance visual matters most for sighted viewers, and it currently has no icon. (Accessibility note: these must be decorative — `aria-hidden` — because the alert text already carries the event name; a second announcement of "tornado" from an image alt would double-speak it.)
- [ ] **The Almanac shows moon phase as text with no icon**, while four complete moon-phase sets sit unused: `devices/weatherscan-local/backgrounds/moon/` (First/Full/Last/New), `devices/weatherscan-v2/chrome/moonphases/` (FIRST/FULL/LAST/NEW), `shared/icons/legacy/moon-phases/`, `shared/icons/legacy/ws4000-moon/`, plus loose `Full-Moon.gif` / `New-Moon.gif` in `shared/icons/`. Note all four sets carry only the four *primary* phases — a real almanac needs the four intermediate ones (waxing/waning crescent and gibbous), so this needs either art or a documented decision to round to the nearest primary.
- [ ] **`WEBP_MAP` covers 29 of 47 conditions.** `WeatherIcon.tsx` maps 29 condition names to the HD WebP pools; the other 18 per resolution (`clearwindynight`, `sunshowerday`, `moontstormnight`, `fogdrizzle`, `hailrain`, `heavyrain`, `tropicalstorm`, `windyfast/med/slow`, `na`, and others, x 28/42/68) silently fall back to the low-res GIF pool. So the HD themes are mixed-resolution today and nothing says so. **This is a visual-fidelity item only** — the 2026-09-02 accessibility audit verified the fallback chain is sound (`WeatherIcon.tsx:171-183`, unknown keys get `No-Data.gif`, total failure returns `null`), so no user ever gets a broken image or a filename read aloud.
- [ ] **Traffic iconography unused** — `shared/icons/traffic/`: `trafficflow-{green,yellow,red}.webp`, `trafficsolid-*`, `interstate.png`, `statehighway.png`, `nationalhighway.png`. The Traffic scene exists. The colour trio matches the documented IntelliStar Traffic Overview coding (clear / moderate / heavy), and the highway shields are what the real product drew routes with.
- [ ] **`shared/icons/dashboard/` is unused** (13 files): `05day`, `07day`, `10day`, `metromap`, `metroradar`, `regionalmap`, `regionalradar`, `tempnow`, `dashboardsummary`. These are product thumbnails — the art for an "Up Next" / rundown preview screen, which pairs with `Plus_UpNext.webp` and `upnext.webp` below.
- [ ] **`upnext.webp` is the one neighborhood background not in the pool** — `devices/weatherscan-local/backgrounds/neighborhood/` has six plates and `WS_LOCAL_BACKGROUNDS` lists five. There is no "up next" scene to hang it on. Together with the dashboard thumbnails and `Plus_UpNext`, that is three independent pieces of art for a coming-up-next screen the app does not have.
- [ ] **IntelliStar 1 blurred background pool unused** — `devices/intellistar1/backgrounds/blur/` (254 files, 7.3 MB) alongside the 254 `clean/` plates that *are* wired. `devices/types.ts:73` describes a mode where content floats in a window over a blurred background rather than full-bleed; `Lot8sFrame.tsx` implements that idea for IS2. Either IS1 wants the same treatment and this is its art, or the pool is redundant — worth deciding rather than leaving 254 files ambiguous.
- [ ] **Spanish icon set unused** (27 files, 3.1 MB) — `shared/icons/spanish/`. The layout packages carry a `*Spanish` variant of nearly every product (`LocalDopplerSpanish`, `RadarSatelliteCompositeSpanish`, `TextForecastSpanish`), so a Spanish mode is authentic to the hardware. Out of scope for 1.0; record it rather than lose it.
- [ ] **Weatherscan Plus screens unused** (9 files) — `devices/weatherscan-local/backgrounds/plus/`: `Plus_Splash`, `Plus_Product`, `Plus_UpNext`, `Plus_Upgrade`, `Plus_Affiliate`, `Plus_AffiliateLogo`, `Plus_Bulletin_{A,W,Y}`. Weatherscan Plus was a real April 2003 premium tier and the activity packs are already declared `optional` on the profiles. The three `Bulletin_{A,W,Y}` plates look like advisory / watch / warning severity variants — worth confirming, because that mapping would be reusable across the alert UI.
- [ ] **Font weights: mostly fine, three worth checking.** Large unused counts in `frutiger`, `weatherscan-original` and `helvetica` are normal — a family ships every weight and a design uses a few. But `star4000/Star 4 Radar.ttf` is a *radar-specific* face and nothing loads it; `shared/fonts/intellistar/akkopro-thin.otf` is unused while `akkopro-light` is wired, and the IS2 layouts call for `AkkoPro-Thin` at 51pt and 80pt explicitly; and nine `star3000` variants (Extended, Heavy, Outline, Extra Large) are unloaded on a device whose whole visual identity is that bitmap type.

### Tier 3 — deliberately do not use

- [ ] **The IntelliStar 2 sponsor and promo background packs.** `jr/bgs adsys tags` (235 files), `jr/i2_promo_bgs` (40), `jr/Branded` (2). These are real advertiser creatives — Duracell, Lexus, Walmart, Disney, Farmers, Robitussin, GM, the US Army — and TWC show promos. Rendering them would put live third-party brands and dated ad campaigns into the app, which is a different thing from emulating a weather machine. Same reasoning already recorded for the Weatherscan V2 cable-provider logo slot: the app has no advertiser concept and inventing one puts a fictitious or borrowed brand on screen. **This is the honest answer to the open `sponsorSlot` capability — it should stay unconsumed.**
  - *Exception worth keeping:* `WinterStorms_{AJAX,BELLA,CARA,DELPHI,ECHO,GENERIC}_LOT8_SD` are TWC named-winter-storm plates, not advertising, and `Joaquin_LOT8_SD_SEVERE` / `SevereStorm_LOT8_SD` are storm art. Those are usable if a named-storm treatment ever exists.
- [ ] **`jr/FullTest/`** (5 files) — QA plates from the original package, not broadcast art.
- [ ] **IntelliStar 2 holiday backgrounds — decide, do not drift.** `backgrounds/Holidays/` is 345 files and **109 MB**, with a matching 345-file / 23 MB `jr/holidays/`. That is 132 MB, roughly 10% of the entire media library, sitting unreferenced. The real unit did rotate seasonal art, so this is authentic — but it is also the single largest thing the library carries for a feature that does not exist. Either build a date-driven seasonal pool or drop it from the packaged tarballs; leaving 132 MB of unreachable art in a 1.3 GB download that users are asked to fetch is the worst of both.

### False positives worth recording so the next audit does not re-flag them

- Music disks 2 and 3 (147 MB) look unreferenced because `musicCatalog.ts` builds paths as `Weatherscan Music Collection Disk ${r.disk}/jazz${i}.mp3`. Verified present and correct: disk 1 holds jazz1-10, disk 2 jazz11-20, disk 3 jazz21-30, disk 4 jazz31-41.
- The numbered background pools (`generic_generic_NNN.webp`, `generic_generic-blur_NNN.webp`) are generated by `buildNumbered()` / `buildI2JrNumbered()`.
- Icon pools resolve at runtime by condition name through `chooseIcon()` and `WEBP_MAP`, so a basename absent from source is not necessarily unused — though in this case 18 of 47 genuinely are, which is the `WEBP_MAP` item above.

## Scene transitions

Cody recalls "a light blue lightning type flash transition". **Nothing in the
sources supports a lightning flash**, and it should not be built until an
aircheck confirms it. What the sources *do* establish:

- **IntelliStar 1** used a **sliding** transition, replaced by a **fading** transition at the October 23 2007 graphics facelift (`docs/reference/is1/fandom/page.html`, `is1/handwiki/page.html`). The layout package corroborates: `_Transitions` in `twc_domestic_dynamic-2.10_p1.md:627` carries a single element, `smoothTransLeft`, and the source bundle ships `twc_imagesmooth-1.10.tgz`.
- **WeatherStar 4000** had per-product fades: "Summer 1992 — the fade effect transitioning to & from the Regional Forecast product is removed" (`ws4000/fandom/page.html`). So fades existed and were selectively withdrawn.
- **Weatherscan Local** used full-screen **transition slides** — six of them in the asset tree (`local-era/slides/`): Almanac, Extended, Near_36, Now, Radar, Satellite. These are title cards naming the product you are about to see, which is the hardware doing exactly what the "announce the preset name" item asks for.
- **`SqueezebackFade`** is a squeezeback for promos (100s, 1,563 markets), not a scene transition.

Most likely candidates for the remembered flash, none confirmed: the severe
weather bulletin takeover (`weather_bulletin_bg.png`, `Plus_Bulletin_{A,W,Y}`)
or the frost-pane overlays already in the asset tree
(`frostpane.svg`, `bulletinfrostpane.svg`, `severefrostpane.svg`) — a
translucent pane wipe could plausibly read as a flash in memory.

- [ ] **Model transitions per device** — slide, fade, slide-then-fade by date, or slide card. Currently there are none at all.
- [ ] **Weatherscan Local transition slides.** The art exists and is unused; this is the cheapest authentic win in the list.
- [ ] **Date-aware transition style for IntelliStar 1** — sliding before Oct 23 2007, fading after. Only worth doing if the profile ever gains a simulated date; otherwise pick the era the profile claims and record the choice.
- [ ] **Settle the lightning flash.** Needs an aircheck. Do not build it on memory alone.
- [ ] **Accessibility rule for whatever ships.** Transitions must respect `prefers-reduced-motion`, must not fire an announcement of their own, and must not delay the scene's narration — the transition is decoration over an already-spoken scene change.

## Alerts and notifications

- [ ] **AlertEngine.** User-defined triggers ("precip > 0.5 in/hr within 20 mi", "any tornado warning in my favorite places") emit notification events.
- [ ] **Wire renderer → main IPC** so AlertEngine calls `window.awc.notify(...)` for OS toasts.
- [ ] **Persistent alert log.** Last 24 hours of alerts in a "Recent Alerts" view, navigable with arrows.

## Audio polish

- [x] Real music + clip manifests, clip sequencing, warning/advisory chimes.
- [ ] **Gapless clip playback.** Current 80 ms gap. If seams bother you, decode each clip into an `AudioBuffer` once and schedule via `start(when)`.
- [ ] **Crossfade between music tracks** on scene change.
- [ ] **Per-scene voice clip selection weighted by recency** so the same clip doesn't repeat back-to-back.
- [ ] **Verify CC* code mappings.** ~70% of `clipSchema.ts` entries are tagged `guess`. Clip verifier makes this tractable.
- [ ] **Wind / humidity / pressure clips** if found in sister libraries.

## Architecture

- [ ] **Move `buildServices()` out of `App.tsx`** into `src/bootstrap.ts`.
- [ ] **Service locator or React context** for the service bag instead of prop-drilling.
- [ ] **Unit tests.** Vitest. Start with `IntensityLegend`, `SceneScheduler`, `KeyboardRouter`, `useArrowGrid`, NWS normalizers.
- [ ] **Integration test for the loop.** Mock `WeatherService`, run the scheduler, assert speech and event sequences.
- [ ] **Type the IPC bridge end-to-end.** Shared `types.ts` between `electron/preload.ts` and the renderer.

## Background / lifecycle

- [ ] **Background fetch.** Slimmed-down poll loop in the main process when the window is hidden.
- [ ] **Auto-launch on login** via Electron's `app.setLoginItemSettings`.
- [ ] **macOS support.** The tray icon renders now (v0.13.0), but macOS wants a *template* image — a monochrome mask it recolours for light/dark menu bars. The AWC mark is colour, so it needs a purpose-drawn one-colour variant; passing the colour art to `setTemplateImage(true)` would flatten it to a silhouette.
- [ ] **Linux support.** AppIndicator vs StatusNotifier.

## Mobile (post v1)

- [ ] **Capacitor wrap** of the same renderer bundle.
- [ ] **Capacitor Local Notifications + Background Fetch.**
- [ ] **Touch gesture equivalents** for arrow-key / tab navigation.
- [ ] **Native TTS plugin** for iOS/Android.

## Documentation

- [x] ~~README refreshed for v0.8~~.
- [x] ~~`USER_GUIDE.md` drafted~~.
- [x] ~~`docs/architecture.md` expanded~~.
- [ ] **`docs/accessibility-rules.md`** — pull design rules from README into a standalone, reviewable document.
- [ ] **`docs/data-sources.md`** — NWS vs RainViewer vs FAA vs what's missing for v2.
- [ ] **`docs/themes.md`** — canonical per-theme reference (visual language, narrator, scene order, backgrounds).

## Known bugs / cleanup

- [x] ~~`WebSpeechTts.setVoice` persistence~~ — moot: built-in TTS removed entirely in v0.11.0 (no-TTS policy).
- [ ] **`AnnouncementQueue` overwrite/silent-repeat/cancel bugs — only partly fixed.** Was checked off as rebuilt in v0.11.0. The independent channels are real and correct; **repeat-breaking and cancel are still broken** (parity guard keyed on a counter shared across channels, and `cancel()` in the same React batch as the following `announce()` never reaches the DOM), and the queue is latest-wins slots rather than a FIFO, so simultaneous alerts collapse. `tests/AnnouncementQueue.test.ts` passes over all of it because it exercises in-memory state and never renders `AnnouncementRegion`. See the 2026-09-02 accessibility audit at the top of this file.
- [x] ~~`KeyboardRouter` shortcut tests~~ — covered in `tests/KeyboardRouter.test.ts` (shifted symbols, digits, letters, editable-field guard, conflicts).
- [x] ~~Tray icon still empty on Windows packs~~ — SHIPPED (v0.13.0). Two causes, both fixed: the path was off by a directory (`logos/` vs `shared/logos/`), and it pointed into the gitignored media library, so it could never have resolved in a packaged build regardless. The icon now ships as `public/tray-icon.png`, which Vite copies into `dist/`; `nativeImage.createFromPath` returning an empty image rather than throwing is handled with an explicit `isEmpty()` check instead of a `catch` that could never fire.

## Repo setup

- [x] ~~Assets gitignored~~ — `assets/*` in `.gitignore`, `assets/.gitkeep` committed. Assets are ~5 GB and managed separately.
- [x] ~~Fresh initial commit~~ — code-only, no binary assets in git history.
- [ ] **Decide on LICENSE.** Code is MIT-compatible; the fan-sourced assets carry their own MIT notices.
- [ ] **CI** — GitHub Actions running `npm run typecheck` on push.
