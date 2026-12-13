# Accessible Radar: Design and Phases

Written 2026-12-06. The living copy is the Claude Doc at https://claude.ai/artifact/F1Jhgpds2rxWYv5QjayVG6; this file is the repo's copy.

## Goals and principles

The radar becomes a self-contained, fully accessible severe-weather radar: if a change can be seen on the radar, it can be heard, within about a minute of the radar seeing it.

- **Objective data.** The radar's narration reports what the radar data shows. NWS and SPC text (warnings, watches, mesoscale discussions, outlooks) is the forecasters' interpretation and travels in its own channel, with its own sounds and its own switch. NWS warnings themselves can never be switched off app-wide.
- **Two vocabularies.** Every finding can be said in radar terms ("Vrot 58 knots, couplet 0.6 miles across, TVS") or in plain language ("strong, tight rotation"), chosen in Settings.
- **Verbose when it matters.** On a severe day every meaningful change is spoken. Priority tiers decide the order, never whether it is said.
- **Always on.** Radar findings reach the user when the window is closed to the tray, as notifications with radar sounds, alongside the existing alert path.
- **Honest limits.** Every finding says which radar saw it, how old the scan is, and how high the beam was. A radar that is down is announced, so silence never passes for all clear.
- **The radar's judgement, never a warning.** Wording stays "the radar shows", and a label such as "debris signature" is spoken only with strong evidence, with its strength stated.
- **One module, two products.** The radar lives inside the Accessible Weather Center, behind a clean boundary, so it can also ship as a standalone app.

## Where the radar is today

Today's radar sees rain intensity only, about 10 minutes late, so it cannot detect rotation, hook echoes, debris or hail.

- **Source:** RainViewer map tiles, a colored mosaic of many radars at about 3 miles per pixel at zoom 7, new every 10 minutes (`RainViewerSampler.ts`).
- **Decoding:** every fourth pixel is read and its color turned back into one of six intensity bands (`Palette.ts`).
- **Storms:** heavy areas are grouped into blobs (`StormClusterer.ts`) and matched to the nearest blob in the previous picture (`StormTracker.ts`). Events: new, approaching with an arrival time, intensified.
- **Polling:** every 2 minutes (`StormScanner.ts`), though RainViewer only has a new picture every 10.
- **History:** none. Only the latest two pictures are compared, so there are no trends.
- **Screen:** the canvas loops about 2 hours of frames plus RainViewer's short forecast. The loop can't be stepped through by keyboard and isn't narrated.
- **Map navigation (N):** Page Up and Page Down switch the panel (storms, alerts, discussions, earthquakes, grid). The map drawn above it never changes.
- **Rotation knowledge:** only from NWS warning text (the HAZARD, SOURCE and IMPACT lines) and its threat tags (`tornadoDetection`, damage threats), which drive the Tornado Emergency and PDS levels.
- **Unused:** the storm position and motion inside every warning ("TIME...MOT...LOC").

## Architecture

The new radar is six layers, each feeding the next, running on the user's computer in the Electron main process and worker threads so the screen never stutters.

1. **Ingest.** Fetches raw data straight from NOAA and the other sources below, on each source's own schedule. Knows which radars are up, which are down, and how old each product is.
2. **Products.** Keeps each radar's fields as real numbers in the radar's own polar grid: reflectivity, velocity, storm-relative velocity, correlation coefficient, differential reflectivity, echo tops, VIL, hail size, rotation tracks. Nothing is stored as colors.
3. **Detection.** Finds things in the products: storm cells, mesocyclones, TVS, rotation strength and tightness, debris signatures, hail cores, bow echoes and squall lines, rapid growth, lightning jumps.
4. **Tracking with history.** Gives each storm a name that lasts its whole life and keeps every scan's record of it, so trends can be told: tightening, weakening, cycling, merging, splitting.
5. **Narration engine.** Compares each new picture with the last and turns meaningful changes into events. Each event has a priority tier, a radar-terms wording and a plain wording, a sound, and a dedupe key so the same fact is not repeated every scan.
6. **Interaction and sound.** Keyboard layers, the grid explorer, sound sweeps, stepping through time, picking a storm to question, and the radar's own sound set.

**Module boundary.** All six layers live in one module (`src/radar/`) with a small public interface: start and stop, the current snapshot, an event stream, and queries. The Weather Center uses that interface; a standalone app would be a second Electron entry built from the same module.

**Where processing runs.** On the user's computer, for the radars near their places only. A server option (weather.codyhurst.com doing the work once for everyone) stays open for later.

## Data sources and update rates

New radar data is available about every 1.5 to 2 minutes during severe weather and reaches AWS about 2 minutes after the scan, so checking every 15 to 30 seconds gets it as soon as it exists. On 2026-12-06 the St. Louis radar's newest Level III scan was 2 minutes old when listed.

The live detection products come from the NWS gateway (`tgftp.nws.noaa.gov`, each radar's newest file as `sn.last`), not AWS: since early 2022 the AWS Level III bucket no longer carries the TVS, hail index and storm structure products, though it still holds mesocyclones and storm tracking, and every product before 2022, for replays and tests. The gateway answers a 304 until the next scan, so a 30-second poll is nearly free. It sends no CORS headers, so the desktop app fetches it in the main process and the web build through a `/level3/` proxy on weather.codyhurst.com.

| Source | What it gives | How often | Access |
| --- | --- | --- | --- |
| NEXRAD Level III (NWS gateway `tgftp.nws.noaa.gov` live; AWS `unidata-nexrad-level3` archive) | The radar's own detections: mesocyclones (NMD), TVS (NTV), hail index (NHI), storm tracking (NST), storm structure (NSS); plus reflectivity (N0B), velocity (N0G), storm-relative velocity (N0S), correlation coefficient (N0C), echo tops (EET), VIL (DVL) | Each scan; lowest angle every 1.5 to 2 min in severe mode (SAILS), full scan 4 to 6 min, 7 to 10 min in clear air | Free, no key. Our own parser for the text the detections come as (the npm `nexrad-level-3-data` needs Node 24; Electron 33 is Node 20) |
| NEXRAD Level II (AWS `unidata-nexrad-level2-chunks`, archive `unidata-nexrad-level2`) | Full-detail reflectivity, velocity, spectrum width, dual-pol (CC, ZDR, KDP) for every angle | Chunks posted as each angle is scanned | Free, no key. Parser: `nexrad-level-2-data` (npm, MIT) |
| MRMS (AWS `noaa-mrms-pds`) | Multi-radar mosaic: reflectivity at lowest altitude, rotation tracks (low and mid level), MESH hail size and swaths, echo tops, VIL, rainfall rates and totals | 2 min | Free, GRIB2 |
| ProbSevere (CIMSS) | Per-storm chance of tornado, severe hail, severe wind in the next hour | About 2 min | Public, from NCEP's MRMS server; no CORS, so through main or our proxy; kept a day |
| GOES GLM lightning (AWS `noaa-goes19`) | Lightning flashes and flash rates | 20 s | Free, netCDF |
| Local storm reports (Iowa Environmental Mesonet) | Spotter, emergency manager and public reports of tornadoes, hail, wind, damage | As filed; poll each minute | Free |
| Spotter Network | Live spotter and chaser positions and reports | About 1 min | Free and keyless, but the terms (2017) allow only personal use and bar displaying it to others; an app needs the board's written approval (the developer contact on its feed pages) |
| mPING | Public weather reports (hail size, precipitation type) | As filed | API key |
| NWS radar status messages | Radar outages and maintenance | As issued | Free (api.weather.gov), product type FTM |
| NWS warnings | Storm position and motion (`eventMotionDescription`), threat tags | Already polled every 60 s | Free |

NEXRAD and MRMS data are public domain. RainViewer stays for the TV-style scenes.

## Detections and narration

Each storm is analyzed from the radar that sees it best, every finding names that radar and its scan time, and findings are spoken in priority order so the most dangerous comes first.

**What is detected**

| Detection | Source | Radar terms | Plain words |
| --- | --- | --- | --- |
| Storm cell, motion, arrival time | Level III NST, then our own tracker | "Cell Q4, 240 at 35 knots" | "Storm moving northeast at 40, reaches you about 7:12" |
| Mesocyclone and its trend | Level III NMD; later our own from velocity | "Meso, strength rank 6, base 3,000 feet, tightening" | "Strong rotation, low to the ground, getting stronger" |
| Tornado vortex signature | Level III NTV | "TVS" | "Very tight rotation" |
| Rotation strength and tightness | Level II velocity (our analysis) | "Inbound 55, outbound 62, Vrot 58 knots, 0.6 miles across" | "Strong, tight rotation" |
| Debris signature | Level II: CC drop on a strong couplet with high reflectivity | "TDS, CC 0.75, debris to 12,000 feet" | "The radar is seeing debris lofted by a likely tornado" |
| Hail | Level III NHI, MRMS MESH | "MESH 2.1 inches, POSH 80 percent" | "Hail up to about 2 inches likely" |
| Storm structure | Level III NSS, echo tops, VIL | "Tops 52,000 feet, VIL 70" | "Very tall storm with a heavy core" |
| Bow echo, squall line, QLCS rotation | Reflectivity shape and velocity | "Bowing segment, RIJ 60 knots, QLCS meso" | "Line bowing out, damaging wind likely, brief spin-ups possible" |
| Rapid growth or collapse | Tracker history | "VIL up 20 in 10 minutes" | "Storm strengthening fast" |
| Lightning jump | GLM | "Flash rate tripled in 4 minutes" | "Lightning suddenly much more frequent" |
| Flash-flood rainfall | MRMS rates and totals | "3 inches per hour" | "Very heavy rain" |
| Ground truth | Storm reports, spotters | "LSR: tornado, trained spotter" | "A spotter reported a tornado 8 miles west 3 minutes ago" |

**Best radar per storm.** The overview uses the MRMS mosaic around each place. Each storm is analyzed from the radar with the lowest, narrowest beam over it, normally the closest, skipping radars that are down. An option locks everything to one radar.

**Priority tiers**

1. Debris signature, TVS, or a reported tornado near a place.
2. Strong or tightening rotation, giant hail, destructive wind signatures, near or heading for a place.
3. New severe storm, rotation forming, rapid growth, lightning jump, within the watched area.
4. Storm motion, arrival times, weakening, and everything else meaningful.

Tiers set the order and the sound, never whether a change is said.

**Honest limits, spoken with the finding**

- Beam height: "Rotation seen at 7,000 feet; the radar can't see below that here."
- Age: every finding carries its scan time.
- Confidence: our own detections say how strong the evidence is, and label anything uncertain as possible.
- Outages: "The Paducah radar is down; storms west of you are seen from 110 miles away."

**Detections the app makes itself will have false alarms.** Ground clutter, velocity aliasing and radar artifacts near strong storms can all look like rotation or debris. Our own detections are checked against the radar's NMD and TVS, and against replayed past events, before their labels are trusted.

## Keyboard, layers, time and sound

Everything on the radar is reachable from the keyboard, and what is chosen by keyboard is also what the screen shows, so a sighted person beside the user sees what the user hears.

- **Layers.** Keys choose the layer: reflectivity, velocity, storm-relative velocity, correlation coefficient, differential reflectivity, echo tops, VIL, hail size, rotation tracks, lightning, storm reports, spotters, warnings. Choosing a layer redraws the map in that layer.
- **Grid explorer.** The existing cursor reads the chosen layer's value at the cursor: "velocity 48 knots inbound, 4,500 feet up, from St. Louis".
- **Sound sweep.** A key plays the row or column under the cursor as sound: value as pitch, position as left-to-right pan. A velocity couplet sounds like a sudden leap from low to high pitch.
- **Storms list.** Walk storms by priority or distance; on a storm, keys ask for its rotation, hail, structure, trend, history and the radar it is seen from.
- **Time.** Step back and forward one scan, jump to oldest and newest, and play the loop with a tick per scan. Each step says what changed: "Scan 4 of 12, 6:42. Storm Q4: rotation up from 38 to 51 knots."
- **Radar sounds.** A set separate from the NWS alert sounds: one sound per detection kind, pitch for strength, pan for the storm's direction from the place, and a soft tick for each new scan. Sounds play in the tray as well, with the notification.
- **Background.** In the tray, radar events arrive as notifications with their radar sound; no window is raised or focused.

Key assignments are chosen when each piece is built, and checked against the app's existing keys and screen readers' keys.

## Standalone product

A standalone radar is the same `src/radar/` module in its own Electron build, with everything in this document plus the few things the Weather Center provides today.

- **All the data and detections** above, with the two vocabularies and the priority tiers.
- **Places:** home, favorites, and live GPS location for travel.
- **Official channel:** NWS warnings, watches with their probabilities, SPC and WPC discussions and outlooks, with their own sounds and switch.
- **Archive replay:** load a past event from the public NEXRAD archive and hear it scan by scan. The Level III archive starts in 2020, so Mayfield 2021 and Rolling Fork 2023 replay from it, and Joplin 2011 and Moore 2013 replay from the Level II archive (phase 7b). Used for practice, for checking the narration against what happened, and for automated tests.
- **Settings:** radar choice or lock, vocabulary, which detections notify, sound set and volumes, tiers that play in the tray.
- **Tray mode:** notifications and radar sounds, no window raised.
- **Manual:** a user manual in the style of the Weather Center's, with every key.
- **Safety wording:** the radar's findings are described as what the radar shows, never as a warning, with a plain statement that official warnings come from the NWS.

## Phases

The build starts with the radar's own detections from Level III, because every later phase hangs off its storms and their history; warning motion runs alongside it.

1. **Warning motion** (official channel, done on 2026-12-06: said after the headline for home and the favorites, in updates once per position with a quiet notification when the storm heads for home, in the alert notification, Map Navigation's alert detail and the Alerts scene; no arrival time from a fix over 30 minutes old). Read the storm position and motion in every warning and say where the warned storm is, how fast it moves and when it reaches or passes each place.
2. **Level III foundation** (core done on 2026-12-06: reading, live fetching, radar choice, storm identity and history; running in the app since 2026-12-07). Radar site list; fetch storm tracking, mesocyclone, TVS, hail index and storm structure from the radars covering the user's places every 20 to 30 seconds; parse them; give each storm a lasting identity and a scan-by-scan history. Test fixtures recorded from real severe days in the Level III archive.
3. **Narration engine, first version** (done on 2026-12-06: events, wording, dedupe, best radar, beam height, speech, tray notifications, the tornado-signature sound, the wording and how-much settings under a switch of their own (separate from the rain and snow notices, since a storm can be told by both), and the map navigation storms list, with R, H, S, T, P, V and O, a held order, and watching while Map Navigation is open). Events with priority tiers, radar-terms and plain wording, dedupe, best-radar choice, beam height and age; spoken in the app and sent as notifications from the tray; placeholder radar sounds. The map navigation storms list reads these storms.
4. **Ground truth and official extras** (storm reports told on 2026-12-06: tornadoes and their kin within 50 miles, hail, wind and flash flooding within 30, each once though offices resend them, from the last hour, with the office's remark in words, two knock sounds and a switch of their own; listed for 12 hours in Map Navigation's Storm reports mode; tied to the radar storm within 8 miles at the time, which a tornado report makes most urgent; watch probabilities told after a new watch and read in its details; radar outages told from the scans that stop and from the offices' FTM notices, with the radar covering home instead). Storm reports from IEM, watch probabilities, radar outage notices; spotters once Spotter Network's terms allow.
5. **Layers, explorer and time** (done on 2026-12-07: the Grid Explorer reads reflectivity, velocity, storm-relative velocity and correlation coefficient with `L`; the chosen layer is drawn on Map Navigation's map with a worded key, high-contrast and colour-blind velocity colours; `,` `.` `<` `>` step the radar's last 12 scans and `Space` loops them, off under Reduce motion; Map Navigation's Replay mode plays Mayfield 2021 and Rolling Fork 2023 from the AWS archive, narrated as live at a pace set by the words' length, never as an alert, in a speech group the queue can drop, paused by another mode or a hidden window; on 2026-12-08, while a replay is loaded, the map and the Grid Explorer follow it: the map centered on its town with its scan and a drawn *Replay* stamp, nothing of now's over it, and the Grid reading the replay's radar at the paused scan, its back-steps never past it, every read starting "Replay", until it ends and the live layer, cursor and map come back). Draw Level III reflectivity, velocity, storm-relative velocity and correlation coefficient on the canvas; layer keys; the grid explorer reads the chosen layer; step and play scans; replay past events.
6. **Multi-radar and lightning** (MRMS done on 2026-12-08: hail size and the last hour's low-level rotation track read from NOAA's bucket every two minutes, told when hail starts, grows a named size or ends within 3 miles of a place and when moderate or stronger rotation passes within 3 miles; two Grid Explorer layers read as the largest in a box that grows with the step; both drawn on the map with a worded key and the largest within 150 miles in its description; replays tell the mosaic near their town at each new scan; Storms mode's H adds the mosaic's hail within 10 miles when it differs from the radar's by a quarter inch and either is a penny or larger. GLM done on 2026-12-08: lightning within 10 miles of a place, within 3 with the ping, and 30 minutes without, read every minute only while a storm is within 50 miles of a place, behind a switch that's off at first for its 80 megabytes an hour; each tracked storm's flashes a minute within 6 miles of its centre, a lightning jump by the 2σ test at 10 a minute or more told as storm news, and Storms mode's L; replays tell both. ProbSevere done on 2026-12-08: NCEP's file every two minutes while a storm is within 50 miles of a place, matched to the radars' storms; a chance told on reaching 30, 50 or 70 percent, re-armed after 10 minutes under half, the caveat before every tornado chance, a tornado at 50 percent tier 2 and the rest tier 3; Storms mode's C; its own switch, on at first; fetched in main for the desktop and through /probsevere/ for the web. The web build's CSP doesn't yet allow the NOAA buckets, and the /probsevere/ location isn't deployed). MRMS mosaic, rotation tracks and hail size; ProbSevere once its feed is confirmed; GLM lightning and lightning jumps.
7. **Our own Level II analysis** (7a done on 2026-12-08, from Level III's lowest tilts: while a storm is within 50 miles of a place, each scan's N0U velocity, N0C correlation coefficient and N0Q reflectivity are read and each storm's strongest couplet measured within 10 miles of its centre: Vrot as half the outbound less the inbound, storm-relative, each side 10 knots or more and backed by its neighbours, the sides within 1 km along the beam and 2.5 miles across; strong from 45 knots, very strong from 60, tight to a mile. Debris is CC 0.80 or less with 35 dBZ or more beside the couplet, "seen" at 6 boxes and Vrot 35, else "possible"; when it shows, N1 to N3 are read once for its height. Told as a debris event (tier 1 seen, 2 possible), held through one scan without it and ended after two, and as tight rotation first reaching strong or very strong in 12 minutes (tier 2), joined in plain words to the radar's own rotation news; Storms mode's R adds both. Replays measure from the archive, whose files carry the volume time, so Rolling Fork tells its debris at 01:06. The level3 gateway's regex allows the upper tilts, on the server too (checked 2026-12-12). 7b begun on 2026-12-08: src/radar/level2/archive2.ts reads the archive's Level II, gzip around the plain messages as Joplin's V03 and Moore's V06 are, or bzip2 records as newer files are, into the same fields per tilt, split cuts merged by angle; it finds Joplin's couplet in the city and Moore's debris at CC 0.21 to the fourth tilt. On 2026-12-09 and 10 the Joplin and Moore replays were finished: velocity unfolded past the Nyquist (65 knots at Joplin, 51 at Moore) region by region, as Py-ART's region-based dealiasing; our own cells from reflectivity, followed scan to scan and named once seen twice, a new one's motion half the steering flow of the tracks with three scans or more until its own path is that long; the volumes listed from `unidata-nexrad-level2` (CORS `*`; NOAA's copy refuses listing), the next fetched while one is told, the last six lowest tilts kept for the pictures. For our own storms broad rotation is told too (strong or very strong over 1.5 miles across, again as it tightens), as there are no radar mesocyclones to carry it; the scan summary counts strong measured rotation and debris. Everywhere, a couplet counts only with 30 dBZ within a mile of its centre: Moore's fold seams near the radar read as tight couplets in clear air. When the couplet is 2 miles or more from the storm's centre, its own place is said. Joplin tells strong broad rotation 6 miles west of the city at 5:29 PM and very strong tight 4 miles east-southeast at 5:48; Moore tells Newcastle's debris at 2:55 PM and follows the tornado across the city, though the cells merge and hand it between names. Known residuals: a 26-knot couplet 4 miles from KTLX at 2:51 PM is told as possible debris (ground clutter, low CC); far storms (70 to 100 miles) get rotation and debris calls, as Level III replays' do. On 2026-12-10 lines and bows (src/radar/level3/lines.ts): the lowest tilt's 40 dBZ laid on a 2 km grid out to 230 km, 4 km gaps bridged, 8-connected pieces measured along their principal axis; a line is 60 miles or more and 3 times as long as its area over its length. The leading edge, on the side the storms' mean motion points (60 degrees or less off the line's normal), sampled every 4 km; a point bowed when 8 km or more and 0.3 of the half-window ahead of the chord at 24, 36 or 48 km either side, a run of them one bow at its apex. A bow needs 50 knots or more along the beam within 30 km behind its apex (rear inflow); bows within 20 miles are one, the strongest. Without that wind, half the bulges on the Iowa derecho (Davenport, 10 August 2020) were storms ahead of the line bridged onto it, with 6 to 23 knots behind; the bows had 53 to 112. Each storm within 6 km of a line's echo is on it; the one nearest its middle tells "line" (tier 3) on the line's second scan in a row (counted from its storms' lines the scan before, so a one-scan line isn't told); a bow goes to the storm nearest its apex within 20 miles, or stays with the one that had it, and tells "bow" (tier 2), held through one scan as debris is. Words from the accessibility lead: "part of a line of storms about 180 miles long" (radar: "line of 40 dBZ echo", not QLCS, as Rolling Fork's chain of supercells has the same shape); "the leading edge of a bow in the line of storms, 8 miles ahead of the line on either side, with winds of at least 130 miles an hour behind it, about 5,500 feet up" (radar: "bow echo, apex 8 miles ahead, rear inflow 112 knots at 5,500 feet"), no "here", as a notification's "here" is the listener's place. The first-scan summary counts lines and bow echoes; Storms mode's S adds them, with "measured aloft". Mayfield's storm isn't on the line behind it. On 2026-12-12 the line's axis and motion: its axis to the nearest of four ("running northeast to southwest", radar "oriented northeast to southwest"); its motion the median of its leading edge at its middle, followed a scan apart (20 minutes at most, 90 knots at most), across its axis only. The storms' own mean motion was tried first and gave the derecho 20 miles an hour, as its cells slid along the line; the edge gives 50, as the derecho moved ("moving east-southeast at 50 miles an hour", radar "motion toward 120 degrees at 44 knots"), left out under 5. Rotation news (TVS, ETVS, rotation, measured rotation, debris) on a storm on a line says "on a line of storms" (radar "line-embedded") after the storm's name, not when a line or bow event is in the same notice; not "QLCS rotation", for the same reason as above.) Rotation strength and tightness, debris signatures, bow echoes and QLCS rotation, checked against phase 2's detections and replayed events before their labels are trusted.
8. **Sound and standalone** (done on 2026-12-10, released in 0.20.0: one beep pattern on one note, 1 to 3 beeps for how urgent, the waveform for whose news, a tick after them for the radar's own; a short recorded line after most alert sounds, only with the window closed. Sweeps were tried and dropped as too busy). The finished radar sound set and the standalone Electron build with its manual.

Each phase ships on its own and is usable before the next begins.

## Open questions and risks

- **False alarms from our own detections.** Mitigated by checking against the radar's NMD and TVS and replayed past events; uncertain findings are labelled possible.
- **Data terms.** mPING's key is unconfirmed; ProbSevere is NCEP's public feed. Spotter Network's terms, read on 2026-12-08, cost nothing but allow only personal, non-commercial use, kept no more than 48 hours, and bar publishing or displaying it to others; special use needs its board's written approval, so spotters wait on that. NEXRAD, MRMS and GLM are public domain; the MRMS and GOES buckets send CORS `*`.
- **CPU and bandwidth.** Level III products are small. Level II is about 10 to 20 MB per radar per full scan; phase 7 limits it to the two or three radars that matter and decodes in worker threads.
- **Radar outage source.** Settled in phase 4: the FTM product ("free text message") on api.weather.gov, about fifteen a day nationwide, AWIPS id `FTM` plus the radar's code without its first letter. Free text with no fixed form, so it's told as written rather than parsed for times to act on; the radar's own silence is the objective signal.
- **Notification volume in the tray.** Settled on 2026-12-10 (`notices.ts`): a critical notification (tornado signature, debris) always goes alone; past three others in ten minutes, the rest of each round are gathered into one, "N radar notices", naming each and pointing to Storms mode. Speech is untouched.
- **Server option.** Processing on weather.codyhurst.com for everyone is deferred; it would cost server time and need care at scale.
- **RainViewer scenes.** Settled on 2026-12-10: the TV-style scenes keep RainViewer's picture, the TV look, and the Local Radar scene then says what the radars detect within 50 miles (`detectionsSentence`), counted once across radars as the storm list does.
- **Key assignments.** To be settled per phase against existing app keys and screen reader keys.
- **What the archive holds.** Settled in phase 5: the `unidata-nexrad-level3` bucket is public, with CORS `*` and no key, so replays fetch it directly rather than through our server. It starts in 2020. From 2022 it keeps the super-resolution reflectivity and velocity (products 153 and 154, in place of N0B and N0G) and mesocyclones and tracking, but no TVS, hail index or storm structure, so a replay from then says it can't have tornado signatures or hail. Older events, and those detections after 2022, need Level II (phase 7).
- **Replay pacing.** The screen reader's speech can't be observed from the app, so a replay waits by the length of what it said (12, 18 or 30 characters a second, at least 15, 8 or 4 seconds) rather than for speech to end.
