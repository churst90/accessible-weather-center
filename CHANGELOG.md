# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- **Names of your own for your places.** `N` in Favorites names the highlighted place, home included: *"Norman, OK is now called Mom's house."* The scenes, alerts, notifications, radar news and maps then say the name in place of the town; the Favorites list says both. An empty name goes back to the town's. (`src/core/places/placeName.ts`)
- **The storm and fire outlooks, to read when you like.** `O` from the scenes, or `Ctrl+5` from anywhere in the desktop app, opens the Storm Prediction Center's outlooks now in effect: each day's storm and fire weather risk at home and at every favorite, then the forecasters' own summaries and discussions. Before, a risk was told once, when it was new, and couldn't be heard again. A day that can't be read says so rather than passing for no risk. (`src/core/spc/OutlookReport.ts`)
- **Weather Radio from the keyboard.** `9` goes to the next station, farther from home, and `Shift+9` back to a nearer one, saying the town and the distance; `Shift+0` says which station is playing. The station also shows at the top of the window. (`src/audio/WeatherRadio.ts`)
- **Every Weather Radio station weatherUSA relays**, 118 now, where the app came with 34. Each has its town and state from the Weather Service's own transmitter list, as the relay's names are often missing or wrong.

### Fixed

- **Radar, lightning and storm report news covers your favorites, as the manual said.** Since the radars' detections were added, only home was ever watched: the code looked for a mark on each favorite that nothing set. Rotation, hail, lightning, NOAA's storm model and storm reports near a favorite are now told, the radars that see it are followed, and tonight's sky can be read for it with Page Down.
- **Weather Radio picks the nearest station by distance**, not by matching the town's name, which could choose the wrong state's; and it follows home when you change it.
- The number keys work on French keyboards, where the number row types symbols.
- Adding a ZIP you already have no longer resets that place: home stayed listed but was no longer home, and a favorite lost its switches.
- **The tray icon is named after the app.** MATE's tray read it as *"chrome_status_icon_1"*; with the newer Electron its id is *"Accessible Weather Center_status_icon_1"*. Since the id has the name, the tooltip on Linux no longer repeats it: *"No alerts"*, *"Tornado Warning in effect"*.

### Changed

- **The desktop app runs on Electron 45**, up from 33, which no longer gets security fixes (Chromium 156, Node 24). Checked on Linux under X11: the window, tray, notifications, a second launch and what Orca is told behave as before, and settings carry over. The Windows and macOS apps haven't been used by anyone yet.
- **macOS 13 or later is now needed** (before: macOS 11). Windows still needs 10 or later.
- **The Mac app is signed, without an Apple certificate** (`scripts/sign-mac.mjs`). With the newer Electron, macOS refuses notifications from an app that isn't signed. In a test on macOS 26, it accepted them from the signed app and refused them from the unsigned one. macOS asks for permission the first time. The quarantine step on first launch is still needed.
- In a Wayland session the app now runs as a native Wayland app, not through X11. Untested.

## [0.21.1] — 2026-12-26

When an alert really ends, and Orca staying out of the closed window.

### Fixed

- **Alerts say when the hazard ends, not when the message about it lapses.** The Active Alerts screen, its narration and Map Navigation's alert list and details gave the time NWS's message expires, which is often hours or days before the hazard is over, and gave it with no day. They now use the hazard's own end, with the day when it isn't today and the time zone, as notifications already did (`untilText` in `core/alerts/alertToast.ts`). On 26 December, 385 of 577 alerts nationwide ended more than an hour later than the app said.
- **An alert with no set end says "until further notice".** A river flood warning often has none, and the app, its notifications included, gave the message's expiry as if it were the end. It goes by the end time in the alert's VTEC code.
- Map Navigation's alert list says when each alert ends as you arrow through it; before, that was only on screen.
- **Orca no longer lands in the window while it's closed to the tray.** On Linux the hidden window still told the accessibility tree it was the active one, so Orca could move into it when switching windows or restarting, and read weather updates from a window that wasn't open. It now gives up focus before it hides (`hideWindow` in `electron/main.ts`).

## [0.21.0] — 2026-12-24

Where the storm is, in words you'd use: storm notifications name the town, and lines of storms say which way they run and move. A narrator without gaps, music that fades between tracks, more of Dan Chandler, text that follows the default font size, and a notice when a media pack has an update.

### Added

- A media pack you have with a newer copy on the website is now told once at start, about a minute in, politely and in a silent notification, naming the pack and where to get it. Nothing downloads by itself; packs never installed aren't mentioned; it follows Check for updates (`core/media/mediaNotice.ts`).
- **Which way a line of storms runs and how fast it moves.** A line is told on its second scan, with its direction and the line's own motion, from how far its leading edge moved across it since the scan before: *"Part of a line of storms about 170 miles long, running northeast to southwest, moving east-southeast at 50 miles an hour."* (radar terms: *"oriented northeast to southwest, motion toward 120 degrees at 44 knots"*). Storms on the Iowa derecho slid along the line at 20 miles an hour while its edge moved 50, so their own motion isn't used. Storms mode's `S` says it too.
- **Rotation on a line of storms now says so.** Rotation, a tornado signature or debris on a storm in a line adds *"on a line of storms"* (radar terms: *"line-embedded"*) after the storm's name, as rotation in a line can form and reach the ground quickly. Not when the same notice tells of the line or its bow, as that says it already.
- **Narration without pauses between clips.** The narrator's clips are decoded ahead and played on the audio clock, each one the same 80 milliseconds after the last, where before each clip loaded as the one before it ended, so a slow disk or a busy machine stretched the gaps. Clips used again, as intros and numbers are, are kept decoded.
- **Music tracks fade into each other.** The last three seconds of a track cross with the first three of the next, where before one stopped and the next started. Skipping a track still changes it at once.
- **The narrator doesn't open a screen the same way twice running.** Where he has several ways to introduce a screen, one he's just used waits until half the others have had a turn.
- **More of Dan Chandler's recordings are used:** 153 of his 202, up from 98, chosen by what each one says. The radar screen now has his longer lines about the color code.
- **Text follows your default font size**, not only zoom. A larger font set in the system or browser makes the app's text larger in every theme; checked at a 24-pixel default at full and phone widths. The IntelliStar 2's "Coming up" row wraps when it doesn't fit, and scrolls past half its window so the screen below keeps the rest.
- **Dan Chandler tells you the radar is coming.** On the current conditions or the 36-hour forecast he sometimes opens with *"Coming up, a look at your local radar, but first…"*, once a pass, and only when the radar really is coming later in it: not when it's switched off, came up empty last time, or you're stepping through screens yourself.
- **Storm notifications name the town.** A notification about a storm now says the town it's near, as *"The storm is near Brent, Alabama."*, or, more than 10 miles from any town, its county: *"The storm is in Bibb County, Alabama."* (a parish in Louisiana). It says what it's about, *"The hail is near…"*, *"The rotation passed near…"*, so it isn't taken for where you are. For the radars' detections, hail and rotation tracks from the mosaic, lightning jumps, NOAA's storm model and storms the radar scanner sees approaching, last in the notification; and for the Weather Service's warnings and their storm updates, after where the storm is and which way it's moving. Looked up from the Weather Service at the storm's position, never yours, as the notification goes out; one waits at most 2 seconds for it and goes without. In the notification only: the narration and the recorded clips are as they were (`core/alerts/stormTown.ts`).
- **The website's weather panel can play the narrator.** A "Hear it" button by the temperature plays Allan Jackson's current conditions, built from the app's own narration code (`scripts/build-site-hear.mjs`). It plays only when pressed.

### Fixed

- **Rotation's recorded line says the same strength as its notification.** Moderate and very strong rotation both played *"Strong rotation detected."*; they now have lines of their own, *"Moderate rotation detected."* and *"Very strong rotation detected."*, and a very strong rotation track from NOAA's mosaic says *"NOAA tracked very strong rotation nearby."* The line follows the same strength the words do: the radar's strength rank, or the speed of rotation the app measures.

## [0.20.0] — 2026-12-10

The radar release: what the Weather Service's radars detect inside storms, read and measured by the app, with NOAA's mosaic and storm model, lightning from the satellite, storm reports, and simpler radar sounds. More from the tester using NVDA.

### Added

- **What the radars detect.** The app follows the Weather Service's own radars near home and the favorites and tells you what their detection products find in each storm: rotation and how strong and low it is, a tornado vortex signature, and large hail. Plain words, radar terms or both, as Settings says; a radar's first scan is summed up in one line; a storm two radars see is told once. A tornado signature plays three buzzing beeps and a tick, and has an urgent notification, so it reaches you in the tray. Still the radar's reading, not a warning, and never brings the window forward.
- **A switch of its own for what the radars detect**, in Settings → What to tell me: *Announce what the radars detect in storms*, with *Radar words* and *How much to tell* under it. The old *Announce storms found on radar* becomes *Announce rain and snow found on the radar map*, for the app's own reading of the radar picture alone. One storm can be told by both, as rain heading for home and for its rotation, so either can be turned off without the other. Anyone who had turned the old switch off finds both off.
- **Storm reports near your places.** What spotters, emergency managers, police and the public report to the Weather Service, from every office's local storm reports via the Iowa Environmental Mesonet, checked about once a minute. A tornado, funnel cloud or waterspout within 50 miles of home or a favorite is told, as are hail a penny or larger, a thunderstorm gust of 50 miles an hour or more, thunderstorm wind damage and flash flooding within 30. Event first, then where from you, the town, when and who, then the office's remark with its shorthand in words: *"Tornado reported 8 miles west of you, near Trio, Alabama, 3 minutes ago, by the Weather Service. The report says: Tornado debris signature observed at County Road 29 and Highway 82."* Each report once, though offices resend them; only reports from the last hour; every tornado report and up to three others in a check, the rest counted. Two new sounds, two quick knocks and, for a tornado report, two pairs; a notification each, urgent for a tornado. Polite, never an alert, never brings the window forward. Its own switch in Settings → What to tell me, on by default.
- **Storm reports tied to the radar's storms.** A report the radar had a storm within 8 miles of, from a scan within 10 minutes of the report's time, is followed by that storm, how near it was, and where it is now and when it reaches you, in the radar narration's words, before the office's remark; in the announcement and in Storm reports mode's `Enter`. Never flash flooding, never a guess without a scan near the time, and nothing when the newest scan is over 15 minutes old. In Storms mode, a tornado reported in the last half hour makes its storm most urgent, a tornado, funnel cloud or waterspout from then ends its brief, and `Enter` lists the storm reports near its track, newest first, three and the rest counted.
- **A watch's chances.** For a new tornado or severe thunderstorm watch over home or a switched-on favorite, the Storm Prediction Center's probabilities (its WWP table, from api.weather.gov, matched to the watch by the number in its VTEC) follow the watch once, politely, with a quiet notification, by number and place: *"Tornado Watch 724, over home: the Storm Prediction Center gives a 30 percent chance of 2 or more tornadoes, and a 20 percent chance of a strong tornado."* A severe thunderstorm watch gives 10 or more damaging wind and severe hail reports instead; *"particularly dangerous situation"* comes first when it is one. Map Navigation's Alerts `Enter` gives the watch's number after its name, and the whole table after the headline: a sentence each for tornadoes, wind and hail, then the largest hail and gusts, storm tops and motion. A table not out yet is looked for with the alert checks, at most every two minutes, for an hour, and not once the watch ends or is cancelled. Also, Alerts `Enter` now ends the headline with a full stop, so it no longer runs into the next sentence.
- **When a radar stops sending, or its office says it's down.** A watched radar with no new scan for 25 minutes, while another's newest is under 15 minutes old, is told once, politely, with a quiet notification: *"No new scan from the Paducah radar in 30 minutes. It may be down. Until it's back, home is seen by the Fort Campbell radar, 75 miles away, that radar's lowest beam roughly 6,500 feet up there."* (or the favorite nearest that radar, when home isn't); its first fresh scan after that is *"sending scans again."* After 25 minutes when nothing landed at all, as after sleep, the radars get 25 more before any is called quiet. Storms mode says a quiet radar on entering, in the panel, and on `V` and `Enter`, the selected storm's own radar first. And the Weather Service's own notices about its radars (FTM products, from api.weather.gov, listed every five minutes, each read once): for a radar just watched, its latest from the last 12 hours if it says down; after that, each new one saying down or back, sent within two hours, in the office's words with the radar's code as *"the radar"*, shorthand spelled out, UTC times on home's clock in the order written (a range said with "to", not a hyphen a screen reader drops; midnight starting tomorrow as "midnight tonight"), words cut at the 80th column joined again, and all-capitals in sentence case. Notes and tests, and the airports' Terminal Doppler radars, aren't told. Both go with the radar detections switch. A radar stopping plays two soft hollow beeps, and its return one; the office's notices have no sound.
- **Map Navigation's Storm reports mode**, before Replay and Grid Explorer, lists the storm reports of the past 12 hours near home and the favorites, newest first: the ones announced, each once, and those older than the hour as well. Arrows say each briefly; `Enter` adds the county, the clock time and what the report says. Fetched from the Iowa Environmental Mesonet on each switch to the mode, starting at the newest; a report arrowed to while it fetches stays selected. When the Mesonet can't be reached it says so, never that there are none, and a list already shown stays with its age. Announcements that count the rest of a busy round now point here.
- **Where the warned storm is.** A warning's position and motion, its `TIME...MOT...LOC` line, is said after the headline: how far and which way from home, its heading and speed, and when it reaches home or how close it passes, and when. A favorite's warning is told at the favorite the storm is nearest, by name. An update that changes nothing else says the new position once, and when the storm is heading for home (reaching it, or passing within 10 miles) shows a quiet *storm update* notification, at most one every five minutes for each kind of warning. A position more than 30 minutes old gives its age and no time. Also in the alert's notification after what to do, Map Navigation's Alerts `Enter`, and the Alerts scene. Never on a cancellation.
- **Grid Explorer reads the radar's own pictures.** `L` and `Shift+L` step the layer the cursor reads: rain and snow as before, or the nearest Weather Service radar's reflectivity, velocity, storm-relative velocity or correlation coefficient, from its lowest sweep. Each arrow press says the value there in place of the rain, with the number in every wording: *"48 knots toward the radar"*, or in radar terms *"Inbound 48 knots"*. Choosing a layer says which of the five, the radar and scan time, and the value under the cursor; storm-relative velocity says the storms' motion taken off. The radar changes when another is 10 miles nearer, said once on the press. A scan 15 minutes old says so. `Enter` adds miles per hour, the radar, the distance and direction from it, its beam height and the scan's age. A scan still being fetched is said when it comes, unless another key was pressed. An old scan's age, here and in Storms mode, is said in hours from two hours and days from two days, not thousands of minutes. The web version needs the server's go-ahead for these products first.
- **The radar's layers on the map.** The layer the Grid Explorer reads, reflectivity, velocity, storm-relative velocity or correlation coefficient, is drawn on Map Navigation's map in its place, from the same scan, in every mode, with a key at the bottom whose every colour has a word, and the radar and scan time in the corner (its age, in yellow, from 15 minutes). Velocity is green toward the radar and red away, toward always the lighter, with a dark line where they meet and range folding striped; *Velocity colours* in Settings → General → Display makes it blue and orange. High contrast draws it solid and outlines each step. The map's description says the layer, radar, scan, colours and reach; leaving the Grid Explorer says once *"The map is showing velocity."*, and the other modes note it under their list. One scan, refreshed each minute, unless you step back or loop it.
- **The radar's past scans.** With a radar layer in the Grid Explorer, `,` and `.` step back and forward through the radar's last 12 scans (no more than two hours), `<` and `>` to the oldest and newest. Each step says the scan's place and time, the value under the cursor, and what it was on the scan before or that it's the same: *"Scan 11 of 12, 9:23 PM. Here: 38 knots toward the radar. At 9:29 PM: 7 knots away from the radar."* While stepped back, the arrows, `Enter`, the map and every radar layer read that scan, from the same radar; the map's corner says *"scan 4 of 12"*. `Space` loops them on the map and says so; `Space`, `Escape` or a grid key stops it, comma or period on the scan showing; with Reduce motion on, there's no loop and `Space` says to step instead. In the Grid Explorer, comma no longer opens Settings; `Ctrl+,` does.
- **Replay a past storm.** Map Navigation's Replay mode, before Grid Explorer, plays a storm back from the Weather Service's radar archive, scan by scan, in the radar narration's words: Mayfield, Kentucky, in 2021 from the Paducah radar, and Rolling Fork, Mississippi, in 2023 from the Jackson radar (rotation and tracking only, as the archive keeps no tornado signatures or hail estimates from 2022; it says so, and that NOAA's mosaic still tells hail and rotation there). `Enter` starts one; it plays at once, each scan said with its time, *"Replay, 9:29 PM."*, the next once the last has had time to be said. `Space` pauses, `,` and `.` step and pause (back reads what was there, not what changed), `<` starts again, `>` goes to the furthest heard, `[` and `]` choose slow, normal or fast, `W` says where it is, and the storm keys read the replay's storms at its time. `Escape` cancels a load or ends the replay and drops what it hadn't said. Never an alert: no sound, no notification, ordinary speech that live alerts go ahead of. Another mode or a hidden window pauses it; closing Map Navigation ends it. While one is loaded, the map and the Grid Explorer are the replay's: the map centered on its town with its scan and a *Replay* stamp, nothing of today's drawn over it, and the Grid reading the replay's radar at the paused scan, every read starting *"Replay"*, until it ends and all of it is back as it was. Joplin, Missouri, in 2011 and Moore, Oklahoma, in 2013 are from before the archive starts in 2020, so they play from the radar's full-detail data (Level II): the app finds and follows the storms itself, names one once it's seen twice, and measures its rotation, and Moore's debris, from the radar's lowest tilts; broad rotation is told for those storms too. The list says *"Radar data only; the app finds the storms itself. About 120 megabytes."*, and the start says what that means; the next scan is fetched while one is said.
- **Hail and rotation from NOAA's mosaic of all radars combined (MRMS).** Read around home and the favorites every two minutes from NOAA's public bucket: hail estimated three quarters of an inch or more within 3 miles is told when it starts, again at a larger named size, and once ended after 10 minutes under; rotation of moderate or stronger on the last hour's low-level track within 3 miles is told when it passes, again only a band stronger: *"Very strong rotation passed 2 miles southwest of you in the last hour, near the ground, strength 38. The radar sees spin, not a tornado. From all radars combined, NOAA's mosaic at 9:30 PM."* Hail of 2 inches and strong rotation are urgent, with NOAA's estimate sound and a notification; the rest have the radar's routine sound, one smooth beep and a tick, the hail ending quiet. With the radar detections switch and words. The Grid Explorer gains two layers after the radar's own, *Hail size* and *Rotation track*, read as the largest in a box that grows with the step, and both draw on the map with a key in words, the largest within 150 miles said in the map's description. Replays tell what the mosaic showed near the town with each new scan, and Storms mode's `H` adds the mosaic's hail estimate within 10 miles when it differs from the radar's by a quarter inch or more and either is penny size or larger. Kept from October 2020; a replay before that says so. Also, `H` in radar terms no longer says *"Max expected hail size under 0 inches"* for a storm with no hail.
- **Lightning near your places, from the GOES weather satellite.** A new switch, Settings → What to tell me → *Announce lightning near your places*, off at first: the satellite's lightning mapper (GLM), read every minute from NOAA's public buckets, tells lightning within 10 miles of home or a favorite, nearest first, with a quiet notification: *"Lightning within 10 miles of you, the nearest about 6 miles northwest: 4 flashes in the last 5 minutes. Seen by a weather satellite."*; within 3 miles once more, with NOAA's estimate sound; and *"No lightning within 10 miles of you seen by the weather satellite for 30 minutes. The most was 24 flashes a minute, at 9:20 PM."*, quiet, said only when the satellite's files covered the whole 30 minutes. The first one after starting adds that flashes include in-cloud lightning. In the radar words chosen. Its files are about 80 megabytes an hour, so they're read only while the radars track a storm within 50 miles of a place, or lightning told hasn't ended. Replays tell it near the town while it's on.
- **Lightning jumps, and `L` in Storms mode.** With lightning near your places on, each storm the radars track within 50 miles of a place has its flashes a minute within 6 miles of its centre counted; a sudden rise, more than twice the spread of the rate's change over the ten minutes before and at 10 flashes a minute or more (the "2σ" test), is told once a storm in 15 minutes, quietly, as storm news held to *How much to tell*: *"Lightning jumped in storm W0 on the Paducah radar: 24 flashes a minute, up from 6 four minutes ago. It is 12 miles west of you, …"* Replays tell jumps too. Storms mode's new `L` says the selected storm's flashes a minute and how they've changed in ten minutes.
- **Rotation and debris the app measures itself.** While a storm the radars track is within 50 miles of a place, the app reads the radar's lowest scan of velocity, correlation coefficient and reflectivity and measures each storm's rotation: how strong (the fastest winds toward and away), how tight, and how high. Where it rotates, debris, things in the beam as unlike as broken trees and roofing, is looked for, and when found, the next three scans up say how high it goes: *"The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet."*, urgent with the three-beep sound; less certain, *"may be seeing"*, with the same sound; *"The radar no longer sees debris, though a tornado can go on without it"* after two scans without. Tight rotation reaching strong or very strong is said once in 12 minutes: *"rotation measured very strong, tight, about 1,500 feet up"*, joined to the radar's own rotation news when both come in one scan, or in radar terms *"inbound 117, outbound 97, Vrot 107 knots, 1.2 miles across, at 1,500 feet"*. Storms mode's `R` adds the measurement and any debris. Replays measure their storms too, so Rolling Fork, whose archive has no tornado signatures, now tells its debris as it struck. When the rotation is 2 miles or more from the storm's centre, it's placed on its own: *"The strongest rotation is 3 miles west of Moore, away from the storm's centre."* Rotation is measured only where the storm's echo is, so the radar's folded winds in clear air aren't told as a tornado. A radar's first-scan summary counts storms with debris. About a megabyte a scan for each radar, only while a storm is near. The web version needs the server's go-ahead for the higher scans first.
- **Lines of storms and bow echoes**, from the same scans. A line of strong echo 60 miles long or more is told once, by the storm nearest its middle: *"part of a line of storms about 180 miles long"*. Where its leading edge bows out with 50 knots or more of wind behind it, the storm leading the bow says so, urgently: *"the leading edge of a bow in the line of storms, 8 miles ahead of the line on either side, with winds of at least 130 miles an hour behind it, about 5,500 feet up"*, or *"bow echo, apex 8 miles ahead, rear inflow 112 knots at 5,500 feet"*. The first-scan summary counts them, and Storms mode's `S` adds them. Tuned on the Iowa derecho of 10 August 2020.
- **Fewer notifications on an outbreak day.** A tornado signature or debris still has a notification of its own; past three others from the radar in ten minutes, the rest of each round become one, *"4 radar notices"*, naming each and pointing to Storms mode. Speech is unchanged.
- **The Local Radar scene says what the radars detect.** After the picture's count and change, while radar detections are announced: *"The radars detect 6 storms within 50 miles. Among them: 1 with very tight rotation that could be a tornado, 1 with strong rotation, 1 with hail an inch or larger."*, in your radar words. A dry picture with storms on the radars no longer says all clear.
- **NOAA's storm chances (ProbSevere).** A new switch, Settings → What to tell me → *Announce NOAA's storm chances (ProbSevere)*, on at first: NOAA's storm model, read from NCEP every two minutes while the radars track a storm within 50 miles of a place, gives each storm's chance of a tornado, hail an inch or larger, or wind of 58 miles an hour or more in the next hour, matched to the radars' storms by where they were at the model's time. A chance is said when it first reaches 30, 50 or 70 percent, once on the way up, and again only after 10 minutes under half the level; hazards crossing together are one message, tornado first: *"NOAA's storm model, an estimate and not a warning, gives storm W0 on the Paducah radar a 52 percent chance of a tornado in the next hour, up from 18 percent eight minutes ago. …"* The caveat leads every tornado chance, and the first hail or wind one. Storm news held to *How much to tell*: a tornado chance of 50 percent or more is urgent, with NOAA's estimate sound; the rest quiet. Never the warning sound, never brought forward. Storms mode's new `C` says the selected storm's chances and how they've changed; replays say NOAA keeps the model a day. Under 1 megabyte an hour. *How much to tell* now stays available while this is on, as its news is held to it. The web version needs the server's go-ahead first.
- **Map Navigation's Storms mode lists those storms**, most urgent first or, with `O`, nearest first. Arrows walk them; `R`, `H`, `S`, `T`, `P` and `V` say a storm's rotation, hail, structure, trend, past scans and which radar sees it, and `Enter` says it all. The order holds while you're in the list: new scans update storms where they are, and one no longer tracked stays, marked, until the list is sorted again. Opening Map Navigation starts watching the radars when the announcements are off. The list of rain and snow on the map that was Storms mode is now *Rain and snow*, the second mode.
- **A short recorded line after the alert sounds**, saying what the sound is for: *"Tornado warning."*, *"TVS, tornado signature detected. Near home."*, *"Hail reported nearby."*, *"Has ended."* A second or two long, it plays straight after the sound, at the alert sounds' volume, only when you've closed the window (to the tray, or to the taskbar where there's no tray), where the narration has stopped and the sound and notification are all you get. With the window open you hear the sound alone, and the scenes' narration and your screen reader say the rest. The lines are recorded in an AI-generated voice, not anyone in particular. An alert's line is its name, for 59 kinds of alert, with an emergency, a destructive thunderstorm or a particularly dangerous situation said first; one with no line of its own says its level. An all-clear or extension says which alert, then what changed. The radar's urgent news, NOAA's estimates, storm reports, hurricanes, river floods, earthquakes, outlooks, discussions, the northern lights and an app update each have theirs. Routine radar news, forecast discussions and the Settings play buttons have the sound alone. The lines are in the media library's Sounds pack; without it, the sound plays alone. A desktop feature.

### Changed

- **The radar's sounds are one simple pattern.** Even beeps on one note: how many says how urgent, the kind of beep whose news it is. One smooth beep and a tick for routine radar news; three buzzing beeps and a tick for signs of a tornado (debris, a tornado signature, or rotation down to the lowest scan); two buzzing beeps and a tick for strong or strengthening rotation, a tornado signature high in a storm, a bow, or large hail; two buzzing beeps with no tick for NOAA's estimates and lightning within 3 miles; one soft hollow beep when a tornado signature or debris is no longer seen, a radar is back, or a busy day's notices are gathered into one; two when a radar stops. The tick means one radar's own reading. They replace the ping and its quieter repeat.
- **A Special Marine Warning is an act-now warning**, with four high-low beeps, as a severe thunderstorm warning is. It warns of a thunderstorm's gusts, hail or waterspouts over water, for up to two hours; it had the prepare sound, two steady low beeps.
- **The app checks for updates every 10 minutes**, not every six hours. *How often to check*, in Settings → Updates and media, makes it every hour, every 6 hours or once a day. A new choice counts from the last check, so a shorter one can check straight away. A new version is still told once a run.

### Fixed

- **Going back to the scenes with Escape read out the stage's keys**: NVDA said *"Weather display Page Down Page Up Control+ArrowRight…"* each time the stage took focus, from its `aria-keyshortcuts`. It now says only *"Weather display"*. The keys are in `Shift+F1`.
- **An arrow at the end of a list, or in a list of one, said nothing in Favorites**, so a key press sounded dropped. It says the first or last place again, with its position; with no places, that there are none and `Z` adds one. A scene with nothing to step through says the scene again, as `R` does. Scene lists already repeated at their ends.
- **NVDA said each Settings tab twice when changing tab**: the tab took focus before it was marked selected, so NVDA said it once for the focus and again for the change. A tab is now marked selected first.

## [0.19.1] — 2026-11-29

Keys that make sense wherever you are, from a tester using NVDA: the grid explorer no longer repeats itself, `Shift+F1` says the keys for where you are, and `Ctrl+1` to `Ctrl+4` go between the views.

### Added

- **`Ctrl+1` to `Ctrl+4` go between the views from anywhere**, in the desktop app: Map Navigation, Favorites, tonight's sky, the forecast discussion. From one view they go straight to another; the one you're in goes back to the scenes. They work with single-key shortcuts off. Not in the web app, where a browser takes Ctrl and a number for its tabs. `Ctrl+0` stays the zoom reset.

- **`Shift+F1` says the keys for where you are**, each with what it does: the scenes, Favorites, each mode of Map Navigation, the forecast discussion, tonight's sky. `F1` opens Help, and `F2` What's new. They work from a text field and with single-key shortcuts off. The Help dialog's tables come from the same lists, so Favorites' `O`, `H`, `R` and `E` are in it now.

### Fixed

- **In Map Navigation's Grid Explorer, NVDA said the keys and the whole readout on every arrow press**, often twice as the place name came in. A focused element's description is said again whenever it changes, and the grid's held the readout and the step. It now holds only the keys, said once on focus; a move says where you are and what's there. The storm and earthquake lists' counts are out of their descriptions for the same reason, and Enter in the grid now ends with the step.
- **Entering Favorites and Map Navigation, and starting the app, no longer read out every key.** They say where you are and that `Shift+F1` has the keys.

### Changed

- **`N`, `M`, `S` and `T` belong to the main screen.** Inside a view the letters are that view's own: `T` in Favorites, or `S` in Map Navigation, used to jump to another view. Each still takes you back from its own view.

## [0.19.0] — 2026-11-29

The updates release: the app tells you when there's a new version and updates itself from Settings, Settings is in tabs, and fixes from a tester using NVDA.

### Added

- **Updates.** The desktop app checks weather.codyhurst.com for a new version about a minute after it starts and every six hours. A new one is told once a run: spoken politely, kept for after any dialog, a desktop notification, and a new sound, two soft chimes, the second an octave higher. *"Accessible Weather Center version 0.19.0 is available. You have 0.18.0. To update, open Settings with comma and go to the Updates and media tab."* Settings → Updates and media says which version you have, has **Check for updates now**, and **Update to version …**, which downloads the installer, checks it against the published checksum, then closes the app, installs quietly over it and opens it again. The screen reader hears the download at each quarter, and **Stop download** stops it. The Windows portable saves the new one beside the old; the Linux AppImage replaces itself; the .deb, the tar.gz and macOS get a button for the downloads page. *Check for updates automatically* turns the checks off. The app never raises its window for one.
- **What's new.** The first time a new version starts, a short dialog says what changed in it, read from the top. Escape or Close returns to the display, and the app then says it's ready. Settings → Updates and media opens it again any time.
- **Settings has tabs.** Its 70-odd settings are in five tabs: General, Sound, What to tell me, Scenes, and Updates and media (in the desktop app). It opens on the tab used last, with focus on the tab, so the screen reader says which one and how many. The arrows move between tabs, `Tab` goes into one, and `Ctrl+Tab` or `Ctrl+Page Down` (with Shift, or `Ctrl+Page Up`, back) changes tab from anywhere in Settings.
- **Choose all not installed** and **Choose none** in Settings → Updates and media. The download button now says how many packs are chosen as well as their size, or *"nothing chosen"*.

### Fixed

- **NVDA could lose the display, so Page Up, Page Down and the arrows did nothing** while single-letter keys still worked. The display is now a `Tab` stop: `Tab` from anywhere outside it goes back to it, and NVDA hears it again. The app also hands focus back to the display when its window comes to the front, so NVDA hears where it is, and it no longer takes the keyboard while its window is in the background.
- **Settings read its heading and first control twice** on opening with NVDA. A dialog now moves focus in before hiding what's behind it.
- **Map Navigation's empty pages** said only *"property page"* or *"grouping"*. A page with nothing to list, or still loading, now says so, and Grid Explorer's group reads what's under the cursor.
- **The media library's download was silent while Settings was open.** Its progress waited for Settings to close and then came all at once. It's heard as it happens now, and so are the update's.
- **The media library's checkboxes** kept their place in `Tab` order while downloading, and say why they can't change.

## [0.18.0] — 2026-11-29

The storms, floods and fire release: the Storm Prediction Center's storm and fire outlooks, hurricanes, river and coastal floods, and a Marine Forecast with tides, all told for home and, when you ask, favorites. And the media library downloads from Settings.

### Added

- **The media library downloads from Settings,** in the installed desktop app. Settings → Media library lists every pack, the music, the narrators' voices, the weather icons, the fonts and each theme's own pictures and sounds, with its size and whether it's installed or has an update: *"Music, 504 MB, not installed"*. Ticked to begin with are what's missing for every theme and the theme you're using. **Download and install** fetches them from weather.codyhurst.com, checks each against its published checksum, and unpacks it; the screen reader hears each pack start and each quarter of the way, Settings open or closed. **Stop download** stops, and the next try carries on where it stopped. **Restart now** puts the packs in place, since a running app can't swap files it's using. If the theme you've chosen has a pack that isn't installed, the theme menu says so. Unpacking by hand still works, as before.

- **Fire weather outlooks.** The Storm Prediction Center's fire weather risk for home, today and tomorrow, Elevated, level 1 of 3, to Extremely Critical, level 3, and where dry thunderstorms may start fires: told when a day first has one, and again only when it changes. *"Fire weather outlook for Amarillo, TX. Tomorrow: Critical fire weather, level 2 of 3."* Spoken politely with the storm outlook's soft chord and a desktop notification. Settings → Storm and fire outlooks turns home's off; a favorite gets them with its storm outlooks, `O` in Favorites.

- **Start when I log in,** in Settings → Startup, for the installed desktop app. Off by default. At login the app starts in the background, alerts only, with no window and no music, and never takes focus; open it from the tray (or the taskbar, on a desktop with no tray) when you want it. On Linux it's a file in `~/.config/autostart`, which turning it off removes.

- **Storms on radar are told like the app's other notices.** A storm heading for home, a new one, or one grown stronger is said politely and kept for after any dialog, and when one is heading for home or within 30 miles, a desktop notification, so it reaches you with the window closed to the tray, and a new sound: a soft ping, then a quieter repeat. Farther ones are only spoken, so a busy storm day isn't a ping every two minutes. A storm that is new and already heading your way is one notice, *"New storm approaching"*, not two, and three or more in one check are one summary led by the nearest storm heading for home. Still the app's own reading of the radar, never worded or sounded as a warning; Settings → *Announce storms found on radar* turns them off. A storm's arrival is said as *"about 40 minutes away"*, not *"ETA 40 minutes"*, which some screen readers say as a word.

- **The radar says what changed.** On arrival, after the count of storms, one sentence says what changed since the radar picture before it: *"In the last 10 minutes of radar: 2 new, 1 stronger, and 1 gone."* The map shows one moment; this is the part you would otherwise get by watching it loop.
- **The radar goes by its own name.** On the machines that called it *Local Doppler Radar* (or *Local Doppler*, on the IntelliStar), the heading says so and so does the scene as it opens, instead of a generic *Local radar*.

- **Map Navigation says how high the radar can see.** Far from a radar its lowest beam is a mile or two up, and low rain or snow passes beneath it. `Enter` on a clear spot now says *"Nothing on radar at this location"*, not *"No precipitation"*, and where the beam is 6,000 feet up or more, names the nearest radar site and how high the beam passes, so light rain or snow below it would not show. The radar sites come from the Weather Service, once a session.

- **Storm outlooks.** The Storm Prediction Center's severe storm risk for home, from Marginal, level 1 of 5, to High, level 5, for today and the next two days: told when a day first has one, and again only when it's raised, lowered or gone, with the chance of each hazard within 25 miles. *"Severe storm outlook for Huntsville, AL. Today: Slight Risk, level 2 of 5. Chance within 25 miles: tornado 2 percent, damaging wind 15 percent."* Spoken politely, with a desktop notification, so it reaches you with the window closed to the tray, and a new sound, a soft open chord. Settings → Storm and fire outlooks turns home's off; favorites are off until `O` in Favorites switches them on.
- **Hurricanes.** Hurricanes, tropical storms and depressions the National Hurricane Center forecasts to come within 500 miles of home: told when one first does, again when it's forecast within 250 and then 100 miles, when it strengthens or weakens, and when it no longer comes near or the Hurricane Center stops advising on it, with where its center is, how it's moving, its top winds, and when and how near it passes. *"Hurricane Melissa, category 4, is forecast to come within 100 miles of Hamilton, Bermuda. … Forecast to pass nearest early Friday morning, about 70 miles northwest of Hamilton, Bermuda, as a hurricane."* Spoken politely, with a desktop notification, and a new sound, a soft swirl of four notes. Settings → Hurricanes turns home's off; favorites are off until `H` in Favorites switches them on. The watches and warnings themselves still come as alerts.
- **River and coastal floods.** Flooding at river and tide gauges within 15 miles of home, from the National Water Prediction Service: told when a gauge floods or is forecast to, with the level, the crest and when, and the flood stage; again when the forecast is raised, the flood arrives or worsens; and once when it's over. *"Flooding now for St. Johns River near Sanford: major, at 9.1 feet. Flood stage is 5.5 feet. Forecast to crest at 9.2 feet after midnight tonight."* Spoken politely, with a desktop notification, and a new sound, three soft notes stepping up. Settings → River and coastal floods turns home's off; favorites are off until `R` in Favorites switches them on. Flood warnings still come as alerts.
- **Marine Forecast** (*Boat & Beach* on the Weatherscan machines), a new scene for homes within 15 miles of the coast: the Weather Service's forecast for the nearest coastal waters, what's in effect there, and the next four tides at the nearest NOAA tide station. *"Marine forecast for Tampa Bay waters. … Tides at Saint Petersburg: Low at 12:25 PM, minus 0.2 feet; high at 8:28 PM, 1.4 feet; …"* The forecast's teletype abbreviations are said in words, *"W winds 5 to 10 kt"* as *"West winds 5 to 10 knots"*. On by default on every theme; inland, and on the Great Lakes, Alaska and Marianas waters, whose forecasts the Weather Service doesn't publish this way, the loop passes over it. The coast is found once per place and remembered for a month.

### Changed

- **The user manual reads for everyone, not developers.** Plain install steps for Windows, Mac and Linux, including the unsigned-app warnings; step-by-step unpacking of the media library, with the commands to type; the screen reader notes in plain words, with the technical version moved to `docs/architecture.md`. Every key and setting checked against the app: added `Home` and `End` in Favorites and Map Navigation's lists and tabs, the Discussions settings, and Scene Cycle as the section that holds scene length and auto-advance.

### Fixed

- **Settings no longer says the app falls back to text-to-speech.** It has none: without a clip, your screen reader says it. *Use voice clips for narration* now says so, and the strictest clip confidence reads *fewest clips*.
- **Text stays whole with wider spacing** (WCAG 1.4.12): with line, letter and word spacing raised, as some readers set them, no scene's text is cut off in any of the ten themes, from a phone-width window to a wide one. The crawl at the bottom grows a line instead of losing one, the Local on the 8s bar keeps the city and the clock apart, and the narrow Weatherscan sidebar puts two readings to a row instead of four.
- **The IntelliStar 2's window sits below the app's header and alert banner.** It had been placed against the whole screen, so the "Local on the 8s" bar covered the banner and the IntelliStar logo covered the clock. The scene's name is shown once, in the window's Coming up list; screen readers still hear it as the scene's heading.
- **Shift+Down and Shift+Up scroll the IntelliStar 2's window** when its text runs past the bottom. They scrolled only the area around it, so text below the window's edge could not be brought into view by keyboard.

## [0.17.0] — 2026-11-28

The earthquakes and night sky release: two overlays of their own, outside the weather machines. Earthquakes near your places, and tonight's sky with the northern lights at home.

### Added

- **Earthquakes.** The US Geological Survey's earthquakes near home are told a few minutes after they happen, politely, once: *"An earthquake, magnitude 4.5, 19 miles southwest of home, 37 minutes ago, near Manhattan Beach, California."* A soft falling chime plays, after any warning sound, and a desktop notification shows it. By default magnitude 3.5 and up within 100 miles; Settings → Earthquakes sets both and turns home's off. Favorites are off until `E` in Favorites switches them on. Only a quake's first hour is told, so one the USGS finishes locating later isn't told late. Three or more in one check are one summary: how many, and the largest. It is never worded or sounded as a warning, and the manual says why the app can't warn before shaking, and what can: Wireless Emergency Alerts, Android's own earthquake alerts and MyShake.
- **Map Navigation's Earthquakes mode,** the fifth: the past week's earthquakes of magnitude 2 and up near your places, newest first. `Enter` adds the strongest shaking people reported, the USGS's impact estimate for a large one, whether the tsunami centers looked at it, and whether a seismologist has reviewed it. When the USGS can't be reached it says so, naming any place it couldn't check, and never that there were none.
- **Tonight's sky, `S`.** Read with the forecast discussion's keys, for home and then each favorite: when it gets dark, the moon and the forecast cloud cover; the planets you can see without a telescope, where and when; the next phases of the moon, meteor showers, eclipses you can see from there, and the next solstice or equinox; the aurora forecast from NOAA's Space Weather Prediction Center and what it takes at that latitude; and the space station's visible passes over the next five days. The sun, moon and planets are worked out in the app; a feed that can't be reached leaves its section saying so.
- **The northern lights at home.** Once a night, when the geomagnetic activity reaches what usually brings the aurora to home's latitude, the sun is well down and home's sky is forecast clear or mostly clear: *"The northern lights may be visible from home now: …"*, with a soft rising chime and a desktop notification. On by default; Settings → Night sky turns it off.
- **Help and Settings → Alert sounds list the earthquake and northern lights chimes,** and Help lists `S` and `E` in Favorites.

## [0.16.0] — 2026-11-28

The broadcast-look release: the radar in Weatherscan's colours with its key, the Almanac's moon phases, the IntelliStar 2's alert icons and Akko Pro, and Up Next on the Weatherscan Local. Reduce motion becomes a setting of its own, and the forecast discussion says what changed since the previous issue.

### Added

- **What changed in the forecast discussion.** `T` now opens with what changed since the office's previous discussion, worked out from the two texts: *"Changed since the 11:37 AM CST issue: aviation."*, *"Every section has changed since…"*, or *"Nothing has changed since…"*, plus any section that's new or no longer included. Each section's heading leads with *Changed* or *New*. When the previous issue was yesterday or earlier, the day is said too. If the previous issue can't be fetched within a couple of seconds, the reader opens as before, with the office's own update note.
- **Alert icons on the IntelliStar 2.** The Alerts scene on the IntelliStar 2 theme shows the unit's own animated glyph before each event name: a tornado, a flood, a snowflake. Only the IntelliStar 2 drew them, so the other units still show none. The icon is decorative, and screen readers aren't told it's there. Under reduced motion it's a still.
- **Akko Pro on the IntelliStar 2's Local on the 8s bar,** the face the real layouts ask for. The bar had been falling back to Interstate. High contrast keeps Interstate, whose strokes are heavier.
- **Reduce motion, in Settings → Display.** Stops the animated weather and alert icons, the radar loop, the crawls and the WeatherStar 4000's rotating conditions bar, which shows every reading at once instead, as the system's reduce-motion preference already did, for anyone who hasn't set that or can't. Either one is enough.
- **The next four phases of the moon on the Almanac,** as the WS4000 showed them: each with its day and date where the place is, and on the WS4000s and the three Weatherscans, that unit's own moon pictures. The arrows walk the row; each phase is read as *"Full Moon, Wednesday, December 23."* The times are the true phases, to within a minute or two.
- **Up Next on the Weatherscan Local.** An optional scene, off until switched on in Settings, listing the next three products the loop will show: *"Up next: Local Forecast, Local Radar, and Extended Forecast."* Products switched off, and ones with nothing to show, such as Alerts with none in effect, are left out.
- **The radar in TWC's colours, with a key.** The map used to show RainViewer's own blue scheme, which no TWC unit ever showed. Each pixel is now read back to its strength and type and painted again: rain light green through dark green to yellow, orange and red, and snow grey turning white, the colours of Weatherscan's own key. That key is drawn under the map: *Light* to *Heavy*, or *Rain* and *Snow* each with its own bar when the loop holds snow. The faint wash below the lightest drizzle is no longer drawn, so the edge of the rain on the map is where the storm list starts counting it, and anything the storm list calls heavy rain is yellow or redder. The WeatherStar 4000 v2 paints in the eight steps of its own PRECIP key. The radar's description for screen readers now names the colours.
- **`npm run assets:unused`** lists media on disk that nothing in the app can reach.
- **Licensed under the GPL, version 3 or later.** The media library and the reference captures aren't covered; see the README.

### Fixed

- **The IntelliStar 2's rundown dropped the product on air** when it was switched off in Settings while showing. It now lists it until it ends.
- **Arrowing through a grid or list could run the value into its position.** *"Wind NW 10 4 of 9"* is now *"Wind NW 10. 4 of 9."*
- **New-discussion notices counted sections that hadn't changed.** Honolulu's updates move the old discussion under "Prev Discussion", which was counted as a changed section, and Anchorage rewords a section's name from issue to issue. Both now count as unchanged.

## [0.15.0] — 2026-11-28

The notifications release: the app now tells you about more than home's warnings, and reads the forecasters' own reasoning. Warnings at the favorites you choose, SPC and WPC mesoscale discussions, the local office's Area Forecast Discussion with `T`, and a short notice when a new one comes out. None is treated as a warning, everything beyond home is off until switched on, and nothing pops up the app. Each part has table tests on real NWS and SPC text and a mutation run. The plain-language version is [WHATS-NEW.md](WHATS-NEW.md).

### Added

- **Warnings at your favorites.** Press `A` in Favorites to turn warnings on for a place; it's off for every favorite until you do. A new, upgraded or replacing warning there is said with the place's name ("Tornado Warning for Moore, OK."), with one sound and a desktop notification; a cancelled or ended one is said politely. Watches, advisories and extensions stay with home, and a warning covering home is told once, at home. No takeover, and nothing takes focus.
- **Mesoscale discussions.** SPC's and WPC's discussions are told when their outline covers home, or a favorite switched on with `D` in Favorites: the chance of a watch, until when, and the forecasters' summary, said politely with a soft chime of its own and a desktop notification. Once per discussion, naming every place it covers, and not again when it's re-sent with a correction. Settings → Discussions turns home's off, or severe, winter or heavy-rain discussions off everywhere.
- **Map Navigation's Discussions mode.** The third mode lists the discussions in effect over your places, newest first, each read as it was announced. `Enter` reads the areas and the forecasters' whole discussion. It's the way to hear one again after a key press cut it off.
- **The forecast discussion, `T`.** Your office's Area Forecast Discussion, read a section and a paragraph at a time: `↑` `↓` for sections, `←` `→` for paragraphs, `Enter` for a whole section, `Page Down` / `Page Up` for the offices of your favorites. It says when it was issued, which sections the update changed, and which were carried over from an earlier issue; one over twelve hours old says so first. The point-temperature table is read a row at a time as a sentence. On screen it's headings, paragraphs, lists and a table, for browse mode and for reading by eye.
- **New forecast discussions.** Press `F` in Favorites to hear when a place's office issues a new discussion, home included; it's off until you do. One polite line per office naming the sections that changed (*"Changed: aviation."*, *"Every section changed."*), and a desktop notification with no sound. Changed means the text changed, not what the update note claims: offices leave a note from an earlier issue, and redo the point table without one.
- **Help lists `A`, `D` and `F` in Favorites, and `T`.**

### Fixed

- **News said politely could be lost.** A warning ended at a favorite, or a discussion, said while you were busy could age out of the speech queue or be pushed off it by narration, and was dropped if a dialog was open. These are now kept until said, and wait for the dialog to close.
- **Held keys in Favorites repeated.** A held `Delete` removed place after place. `Delete`, `Z` and the new `A` now ignore Ctrl, Alt and Command, and `Delete` and `A` ignore key repeat.
- **Favorites read the selected place over its own confirmation.** Adding a ZIP or changing a place re-read the highlighted place when focus was off the list, cutting off "Added …".

## [0.14.0] — 2026-11-27

The accessibility audit's release. It covers the two issues from the 2026-08-31 live-site investigation (`docs/archive/AWC-ISSUES-2026-08-31.md`), every Small and Medium batch off the audit in `docs/TODO.md`, and the first two Large ones (notifications and the tray, text scaling). Mutation testing turned up a set of narration bugs where the app said weather the forecast didn't. The plain-language version is [WHATS-NEW.md](WHATS-NEW.md).

### Fixed — narration that said the wrong weather

- **Watches and advisories were announced as warnings.** The alert intros picked their recordings by substring, so a Tornado Watch played "A tornado warning has been issued for your area", and any flood event down to a Coastal Flood Advisory played the flash flood warning. A watch listed ahead of a warning also took the warning's announcement. Announcement clips now play only for the exact event they were recorded for.
- **Longform clips added weather the forecast didn't have.** They were chosen on word overlap alone, so "Sunny, southwest wind 5 to 10 mph" played "A mix of clouds and sun with gusty winds", and "Clear, calm wind" played "Clear and windy". A longform clip now has to cover the period without saying anything it doesn't.
- **Tonight got the afternoon's clips.** "Rain developing during the afternoon" was played for the night. Each such clip's late-night twin is used instead, and the wind is read after a longform sentence.
- **Wind changes and speeds were misread.** "Becoming northwest" matched nothing, so the commonest wind change was never spoken. Speeds were bucketed by midpoint, so "15 to 25 mph" played "10 to 20". Both narrators recorded every range NWS uses, and those are now what plays.
- **Five forecast-to-clip mappings played the wrong weather**, each hidden under a broader pattern that always matched first. Mutation testing found the branches no test could reach.
- **Every forecast period is named**, including holidays NWS names instead of the weekday ("Thanksgiving Day"). Before, a period without a clip never said which day it was. Feels-like is no longer played as a bare number.
- **132 clip transcriptions had a weather word misheard** by the speech-to-text pass ("sleep" for sleet, "wins" for winds, "when you'll watch" for wind chill), so those clips never matched. All corrected.

### Changed — each machine's own voice and icons

- **The narrators are on the machines they spoke on.** Dan Chandler's clips are the WeatherStar 4000's 1990–95 narration, and the WeatherStar 4000 v1 is now that 1992–95 machine. Allan Jackson's Vocal Local was only on the IntelliStar and WeatherSTAR XL, so the later 4000 and the Jr are silent by default. A voice can still be chosen in Settings, where it is marked as not historically accurate.
- **The IntelliStar 1 narrates the way the unit did.** Across 2,710 real configurations, each product either read its data or only its title, and the app now follows that. Jackson says "our", as he did from November 2004.
- **Each machine shows its own era's weather icons.** The XL, Weatherscan Local and V1 use the 1998 set, the IntelliStar 1 and Weatherscan V2 the 2006 set. They had shown the 4000's 1992 icons or the 2013 flat ones.
- **Reduced motion shows still icons**, and is read before the first paint, so the radar no longer loops for one frame first.

### Changed — six alert sounds, by what to do

- Every alert now gets one of six synthesized sounds, chosen by what to do rather than NWS's severity field: Emergency, Act now, Prepare, Watch, Advisory and All clear. A Tornado Emergency, which NWS sends as an ordinary Tornado Warning, is found from its impact tags or its text and gets the Emergency sound. Help and the user manual list the sounds, and Settings has a button to hear each one.
- The sounds play on their own channel with their own volume, "Alert sound volume". Music, voice and Weather Radio dip under them. With voice clips off there used to be no tone at all.
- A sound is no longer cut off a few hundred milliseconds in when the Alerts scene starts. The scene now waits for it.
- Warnings, and particularly dangerous watches, take over the scene loop. Watches and advisories no longer do. An extension or a cancellation never does.
- The assertive announcement is just the alert's name, with the headline after it politely, and the sound starts 250 ms later so it does not cover the name.
- An alert that runs out is said: "Tornado Warning has ended." A warning that ends also plays All clear and shows a notification. A cancelled one plays All clear once, for the cancellation.
- New setting, "Use the weather machine's own alert beeps", off by default: plays the theme's recorded beep instead. It replaces "Use bundled severe weather alert tone", and an existing choice carries over.
- New setting, "Spoken narrator alert clips": the narrator's "A tornado warning has been issued" after an Act now or Emergency sound. The Alerts scene no longer opens with a beep of its own.

### Changed — reading time and the scene loop

- **Scene length**, a new setting from half as long to ten times as long, stretches or shortens every scene. Whatever it says, a scene stays up long enough for its text to be read at 180 words a minute.
- Using a scene, by arrowing through it, any other key, or a click, starts its time over.
- **R** says the current scene again and starts its time over. **Ctrl+Space** pauses as well as Space, so the loop can still be paused with single-key shortcuts off.
- The Extended Forecast says one sentence per day on screen, not every NWS period for a week.
- The loop now waits to hear whether narrator clips are playing before it starts a scene's time. It used to decide in a race it could lose.
- Alerts with nothing active, and Airport Delays and Traffic with their feed down, are passed over by the loop. Page Down still reaches them.
- New setting, "Announce storms found on radar", on by default. Weather Service alerts are always announced.

### Changed — zoom and text size

- **The desktop app zooms.** Ctrl+Plus, Ctrl+Minus and Ctrl+0 (Cmd on a Mac) zoom in, out and back, in a browser's steps, and the zoom is kept between runs. The app has no menu, and Electron keeps those keys in the menu, so they did nothing.
- Zoomed in, or in a small window, a scene that no longer fits scrolls, between the header and the bottom bar. At 175% and 200% the bottom of every scene used to be cut off with no way to reach it. In a very short window (400% on a 720-tall screen) the whole page scrolls instead.
- The arrow-key item scrolls into view as you move to it. Shift+Down and Shift+Up scroll the scene by most of a screen, for the text between items.
- In a narrow window, the Hourly, Extended and Weekend columns wrap into rows, in the same order the arrows walk them.
- The WeatherStar 4000 bottom bar and the IntelliStar 2 top bars sized their text by the window's height alone, which zoom doesn't change. Their text now has a minimum that zoom does enlarge.
- The "AWC · LIVE" corner badge moved to the top right, beside the scene title. In the bottom corner it covered the last column's rain chance on Hourly and Temperature Trend.

### Changed — forms and errors

- **First run works offline.** Choose "Enter coordinates instead" to type a latitude, longitude, city and state; nothing is looked up. The desktop app also has a Quit button. Escape says both ways out.
- A form error is shown under its field, marks the field invalid, and is said once. First run used to say each error twice. Favorites said its ZIP error and showed nothing.
- Pressing Enter on a short ZIP code now says what's wrong. The browser's own check used to stop the form first and show a tooltip.
- **The Weather Radio station picker** is a list you can arrow through without leaving the field. Type a call sign, city or state; after a pause the number of matches is said. Escape closes the list before it closes Settings. A word that isn't a call sign isn't saved, and you are told so.
- If the live station check fails, the note under the call-sign field says so in readable text and is read with the field. It used to be small dim text nothing pointed to.
- Settings are checked one at a time when saved and when loaded. A bad value, from a hand-edited or old settings file, falls back to its default instead of freezing the scene loop or clipping the sound.
- The Extended Forecast says it isn't available when it has no days, instead of showing an empty grid.

### Changed — each value read once, in words

- Every scene's values are now read once, as words, and the painted form ("78°", "SW 12 mph", "29.92 inHg", "T-Storms") is hidden from screen readers. Browse mode used to read a forecast column's sentence and then its glyphs.
- A value that never arrived says why, instead of a dash read as silence: "unavailable" for a feed that failed, "not yet known" for a storm seen only once, and "not reported" for a delay with no length. A storm moving elsewhere is "not heading toward you".
- Each scene's region is named by its heading, so the name is said once and in one form. The heading also says the place to a screen reader ("Hourly Forecast for Denver"), so with several favorites you can tell which one you are reading.
- **Overnight Forecast**, **Precipitation Outlook**, **Airport Delays** and the Map Navigation grid's nearest storm read their values in words too. The Local Radar and Airport Delays arrow readouts use the same words as their rows. An empty scene no longer reads its title three times.
- **Hourly Forecast** opens with a summary: the high and the low and when they come, and when rain is likeliest. It speaks only the eight hours on screen.
- **Temperature Trend** says when the high and the low come.
- On the WeatherStar 4000, 3000 and Jr, the dash for a missing value and the Temperature Trend arrow now show. Those fonts drew them as nothing.
- "T-Storms" no longer breaks across two lines at its hyphen.

### Changed — the accessibility audit's keyboard, markup and visual batches

- **Map Navigation** no longer takes Tab. Page Down and Page Up (or Ctrl+Right and Ctrl+Left) change mode and move focus into it. The modes are a tablist; the Storms, Alerts and Favorites lists take focus and report their selection with `aria-activedescendant`; Grid Explorer's readout is a description list. Alerts show their level as a word and a shape, not only a colour.
- **Single-key shortcuts** can be turned off in Settings (WCAG 2.1.4), for speech recognition users and for anyone who presses keys by accident. Ctrl+comma and Ctrl+slash open Settings and Help either way, so the setting can always be turned back on. Escape in a dialog silences speech as well as closing it.
- **Markup:** tables are named by their captions; values with units read once, as words; Settings' sliders have `aria-valuetext` and its scene toggles are fieldsets; stray roles and live regions are gone; Travel Cities is a native table with each city as its row header.
- **Spoken text** says degrees, percent and minutes, and alerts lead with their level, with NWS's own ratings last.
- **The radar** marks every storm with its band's letters, gives very heavy and extreme storms their own shapes, draws warnings solid, watches dashed and advisories dotted, adds a text key, and stops looping under reduced motion.
- **High contrast** now follows the system: it is on whenever Windows High Contrast or a "more contrast" preference is, and changes with it. It also reaches the fixed colours the skins paint (header bands, tickers, the LDL, LOT8s chips, cells and tabs), stays on during a severe alert on IntelliStar 2, and a test fails if a new rule escapes it.
- **Everyday themes:** a background photo always gets a dark scrim under the text; the focused cell's outline shows on every theme; the "Incomplete Data" swatch is ringed so it shows on the pink header; and under reduced motion the severe banner stops pulsing and the trend bars and cells stop animating.

### Changed — Page Down and Page Up change scenes, not Tab

- Page Down and Page Up move to the next and previous scene. Ctrl+Right Arrow and Ctrl+Left Arrow do the same, for keyboards without Page keys. Alt+arrows are left alone, since a browser takes them for Back and Forward. All four work only while the weather display has focus, so Page Down still scrolls a dialog and Ctrl+arrows still move by word in a field.
- Tab no longer changes scenes. In the desktop app's scene loop the display is the only thing Tab could reach, so Tab stays there and says "Page Down for the next scene, Page Up for the previous." It used to be possible for focus to drop to the page itself, which takes a screen reader out of the app without a word.
- Skip music track moved from Ctrl+Right Arrow to Ctrl+Shift+Right Arrow.
- Escape in the scene loop also brings focus back to the weather display.
- On grid scenes, Page Up and Page Down no longer jump a row. Up and Down Arrow always did the same. A Ctrl+arrow no longer moves the grid cursor as well as changing scene.
- The display reports its scene keys through `aria-keyshortcuts`, and the Help dialog names keys as they are printed: "Page Down", "Right Arrow".

### Changed — desktop notifications and the tray

A hidden window has no accessibility tree, so for a user with the app in the tray, the notification and the app's tone are the whole warning.

- NWS issues a new message for every update. Each one used to be a new toast saying only the event twice ("Tornado Warning / Tornado Warning"). Updates are now compared with the message they replace. A different event, or any rise in severity, certainty, urgency or an NWS impact tag (a radar-indicated tornado becoming an observed, catastrophic one), is said as an upgrade: "Tornado Warning, upgraded". A later end is "extended", and a cancellation is "cancelled", with no tone, no interruption and no severe state. Only an update that changes none of that is quiet: one polite line, "Tornado Warning continues until 4:00 PM CDT.", with no toast and no tone. When the earlier message was never seen here, the update counts as new.
- The toast says until when, in the place's own time zone; the instruction's first sentence, when it is short enough to give whole; and the home place. It has no ellipses, and every line ends in punctuation. It is silent, because the app plays its own tone. Warnings are critical urgency, which on Linux keeps them on screen until dismissed.
- The app reports whether the system showed each notification. A refusal goes in the tray menu and is said the next time the window is open. Settings has a "Send test notification" button that reports what happened.
- The tray menu's first item says which alerts are in effect. It is enabled, so a GTK menu does not skip it, and choosing it opens the window. A Show/Hide window toggle and Quit follow, with mnemonics.
- The app now runs as "Accessible Weather Center" rather than its package name, so a screen reader no longer reads "accessible dash weather dash center" as the source of each toast. Its settings directory is unchanged.
- A second launch brings back the running window instead of starting a second app that polls and sounds twice. The tray, a toast click and a second launch all restore a minimized window; the tray used to hide it instead.
- On Linux, Chromium's accessibility tree is always on, rather than only when a screen reader is detected.
- On stock GNOME, which has no tray, closing the window minimizes it instead of hiding it beyond reach.
- The minimum window size no longer exceeds a small screen's work area.
- Windows gets an AppUserModelID so its toasts are shown. Untested on Windows; the portable build may still lose them.

### Fixed — keyboard, focus and the scene loop

- **Space couldn't press a button anywhere in the app**, and in the scene loop Space on a button paused instead. The pause key now gives way to a focused button or link.
- **Ctrl+Q (Command+Q on a Mac) quits.** The app menu is null, so the tray menu had been the only way out. The first time the window hides to the tray each session, a notification says where it went: a screen reader user heard the app simply vanish.
- **Settings and Help pause the scene loop**, as Favorites and Map Navigation already did, so nothing talks over the dialog. Closing resumes, unless you had paused with Space.
- **The loop no longer stalls or rushes a scene.** With voice clips off every scene was 3 s short; a scene whose data failed held for 5 s; a clip that never finished left the loop stuck until a key was pressed. The wait is now capped at 90 s.
- **Focus stays where you put it.** Typing in a dialog no longer throws focus back to its first control, and the ZIP field keeps focus while the ZIP is looked up instead of dropping it to the page.

### Added — tests

- Mutation testing with Stryker (`npm run test:mutation`, on demand, not in CI), starting with the radar modules and the forecast phrases. It is what found the narration bugs above.
- New suites for the scene loop, the alert poller, the announcement queue's pacing, the NWS client end to end, the saved-places list, storm speed and ETA, and the timezone formatter. Over 740 tests in all, up from 336.

### Fixed — the radar called snow "rain"

Reported during a snowstorm: the radar said "light rain" and "heavy rain". The tiles the app decodes were fetched with RainViewer's snow colouring off, because the snow and rain colour ramps share 49 colours at different strengths, and every label was hard-coded as rain. The map sighted users see already had snow colouring on, so only the spoken and text readouts were wrong.

- Each radar tile is now fetched twice, with snow off and with snow on. The snow-off tile still gives an unambiguous strength; a pixel that differs between the two is snow. If the snow-on fetch fails, the readout says "precipitation" rather than guessing rain.
- Snow is banded on reflectivity rather than through the rain rate formula, which overstated it. Labels now read "Light snow", "Flurries", "Heavy snow", and "Moderate rain and snow" for a storm that crosses the rain/snow line.
- Snow readouts no longer quote a millimetres-per-hour rate, since a liquid-equivalent snow rate is not what a listener expects.
- A storm's peak is now its strongest band rather than its highest rate, so a heavy snow core is not outranked by moderate rain at its edge.
- The map legend now keys intensity ("Light", "Heavy") rather than "Light rain", because the marker colours mean the same for rain and snow.
- The radar scene icon was chosen from the bare band name, which always gave a rain or showers icon; it now uses the full label, so snow gets a snow icon.

Removed the unused `buildRadarFrame`, `describeCell`, `mmPerHourToInPerHour` and the never-read `RadarCell.colorName`.

### Fixed — the announcer, and the fact that the app was never focused

The audit's shape, in one line: the audio channel is carefully engineered and the DOM channel is a step behind it. These are the three findings that were safety-relevant.

- **A warning could be lost.** `AnnouncementQueue` was three latest-wins slots, and React 18 batches synchronous writes into one commit. NWS routinely issues a Tornado Warning and a Severe Thunderstorm Warning in the same poll; the alert loop announced both, React committed once, and the user heard whichever came last in NWS response order. The OS toasts still fired for all of them, so a sighted person saw three and a screen-reader user heard one. Rebuilt as four channels with four different policies, because the obvious fix is wrong twice: `alert` **coalesces** a batch into one atomic utterance (a FIFO drained into an assertive region makes item 2 interrupt item 1 — three warnings become three fragments, which is not an improvement), `polite` is a real FIFO drained one item per commit, and `ui` and `navigation` stay latest-wins because a queue there means a user holding Down through a list listens to items they passed seconds ago.
- **A warning could be silenced.** 31 writers shared the assertive channel and two of them were emergencies — volume nudges, "Paused.", "Music muted.", every map-nav mode label. Split into `alert` (NWS products only, `role="alert"`) and `ui` (chrome, assertive, no role). The alert prefix JAWS and NVDA add is a free earcon for "this is weather"; it was worth nothing while a volume key could fire it thirty times an hour. Separately, `cancel()` cleared every channel, and Escape reaches it from bare scene mode — pressing it to stop a narration clip a second after a warning landed deleted the warning. `alert` is now exempt.
- **A warning could never be built.** Live regions rendered inside `#root`, which every modal marks `inert`, so all channels went dark for the lifetime of any dialog — including alerts, since the rotation and AlertWatcher keep running behind it, and including the entire first-run flow, whose only feedback channel is the announcer. On a fresh install "enter your five digit ZIP code" was never spoken. They now portal to a static `#awc-live` host outside `#root`. The portal alone was not sufficient: Blink implements `aria-modal="true"` by pruning the accessibility tree outside the dialog, which would have pruned the regions in their new home too, so `ModalDialog` drops `aria-modal` and relies on `inert` — which is scoped to a subtree we choose.
- **The repeat-breaker failed whenever channels interleaved.** A zero-width space appended on alternating ids, with one id counter shared across all three channels, so two consecutive same-channel announcements could land on the same parity and render byte-identical — no mutation, no announcement. Replaced by a keyed child element: changing the React `key` replaces the node inside the atomic region, so identical repeats announce, and no U+200B reaches braille displays.
- **`role="application"` never activated, so NVDA stayed in browse mode and ate the shortcuts.** It was on `<main>`, and the README claimed focus mode engaged automatically. NVDA only switches when DOM focus is *inside* the application element, and outside the dialogs and the ZIP input there was not one focusable element in `src/` — no `tabIndex`, no `<button>`, nothing calling `.focus()`. Focus sat on `<body>` all session, so `n` ran NVDA's skip-block, the digits ran heading quick-nav, and the arrows drove the virtual cursor instead of `useArrowList`/`useArrowGrid`. The app half-worked, which is worse than failing outright because the cause is invisible. The role moves to an inner focusable wrapper — which also restores the `main` landmark the explicit role had deleted — and the app focuses it on startup and on user-initiated scene changes. Deliberately *not* on every scene change: the frame is reconciled rather than remounted, so focus survives an auto-advance unaided, and re-focusing every 8-18 seconds would add a spoken focus event over the narration. Scene-token changes only *recover* focus that was actually lost.
- **A keyboard trap in Favorites** (found while implementing the above, not in the audit). `KeyboardRouter` called `preventDefault()` the moment a registered spec matched, and `Tab` is registered, so the handler's own view-mode guard ran too late. `isEditable` exempted the ZIP input, which hid it until focus reached the Add button beside it — at which point Tab and Shift+Tab were both swallowed and Escape, which leaves the mode entirely, was the only way out. WCAG 2.1.2. Fixed with a `shouldHandle` predicate consulted before the default is cancelled.
- **`setEnabled()` would have been a broken off-switch.** It short-circuited every shortcut including `Tab`, `Shift+Tab` and `Escape` — none of which are in WCAG 2.1.4's scope, and Escape is the app's only "stop talking" key. Now scoped to single printable characters. The Settings checkbox that calls it is still to come.
- **`backgroundThrottling` left enabled on a window designed to run hidden for days.** Chromium throttles timers in a hidden page to 1Hz and then to a one-per-minute budget. Both the announcer drain and AlertWatcher's 60-second poll are timer-driven.
- **README corrections.** "NVDA stays in focus mode automatically" and "Esc always silences" both described behaviour the code did not implement. A documented accessibility guarantee that silently does not hold is worse than an absent one — clearing a live region cannot retract speech already queued, and that is now what it says.

Added `tests/AnnouncementRegion.test.tsx` and `tests/stageFocus.test.tsx` (22 tests). The existing `AnnouncementQueue.test.ts` passed cleanly over the alert bug for a structural reason worth recording: it asserted the queue's in-memory state, and the state model was never wrong. The projection to the DOM was. The new region tests mount the component and assert on the *sequence* of mutations rather than final state — final state is exactly what a latest-wins bug leaves looking healthy.

**Not yet verified against a real screen reader.** Four claims here rest on reasoning: that `role="alert"` plus `aria-live="assertive"` speaks once rather than twice, that keyed-child replacement announces identical repeats, that the regions are audible with a dialog open now `aria-modal` is gone, and that NVDA genuinely enters focus mode. `docs/TODO.md` opens with the verification script. Also still open, and the largest remaining hole: a hidden `BrowserWindow` is dropped from the platform accessibility tree entirely, so none of this reaches a user minimised to the tray.

### Fixed

- **Radar basemap tiles were watermarked "API KEY REQUIRED".** CARTO ended anonymous access to its raster CDN — and did it with HTTP 200 `image/png`, the watermark rendered into the pixels, so no error path in the app ever fired. `MapTileCache.baseUrl` now points at the caching proxy on `weather.codyhurst.com/tiles` (the API key stays server-side, in nginx, never in this bundle), overridable via `VITE_TILE_BASE`. The a–d subdomain sharding is gone with it: that existed for HTTP/1.1 connection parallelism, the proxy origin is HTTP/2, and four hostnames would only have fragmented the shared cache. The URL is absolute on purpose — the Electron build's page is not served from that origin, so a root-relative path would resolve nowhere.
- **Every weather time was formatted in the *viewer's* timezone, not the *location's*.** Systemic: ~20 `toLocale*String` calls with no `timeZone` option, across sunrise/sunset, the hourly forecast, precip outlook, radar timestamps, alert expiry — and the narrated audio, so a screen reader user heard the wrong time too. Correct only when the viewer and the location share a zone, which Favorites exists specifically to break; "expires 8:00 PM" on a warning is the case where it matters. The zone now comes from the NWS `/points` response (`properties.timeZone`, which both gridpoint resolution and reverse geocoding were already fetching and throwing away), travels on `Place` (persisted with favorites, backfilled once for places saved before the field existed), and every formatter goes through a new `formatLocalTime`/`hourInZone` helper (`src/core/time.ts`) so the visual and spoken paths cannot drift apart. Day/night icon selection had the same viewer-clock assumption and got the same fix. Missing zone falls back to the viewer's — exactly the old behaviour, never worse. The wall clocks in the Weatherscan/WeatherStar chrome deliberately keep the viewer's time: they simulate a TV set in the room with you.

### Added

- **A tripwire for tiles that load but aren't maps.** The watermark went unnoticed precisely because a wrong-but-valid PNG trips nothing. The first basemap tile drawn per cache is now luminance-checked against its requested style (a "dark" tile that comes back bright, or a flat single-color fill, logs a loud console warning naming the tile base). Heuristic, best-effort, one line — the line that would have saved the whole investigation.
- **Basemap attribution.** The map surfaces now visibly credit OpenStreetMap and CARTO — a licence condition of the tiles, and previously absent everywhere. Plain text in the map corner (no links: the map chrome must contribute no tab stops, and the L-bar tests pin that).


## [0.13.0] — 2026-08-11

Phase 5 — web prep, plus the release hardening that makes the binaries worth shipping.

Groundwork for `weather.codyhurst.com`: the app becomes location-agnostic, the asset library shrinks by 74%, and the two things a browser can't do that Electron could now route through a same-origin proxy. On top of that, the first pass over the packaging itself — the installers had no icon, the tray icon had never once rendered, and an uncaught exception in the main process killed the app in silence.

**This is 0.13.0, not 1.0.** The engineering is in good shape — 336 tests, a clean typecheck, no production dependency vulnerabilities, and every Tier-1 finding from the August audit verified fixed in code. What's missing is not correctness but commitment: the Windows and macOS builds are unsigned and unnotarized, there is no auto-updater, two products (Almanac, Precip Outlook) still have no narrator who can announce them, and several declared-optional scenes have no renderer. 1.0 should mean a stranger can depend on this. Not yet.

### Added

#### Identity and packaging
- **The app has a logo.** `build/icon.svg` — deep navy gradient, radar sweep and range rings, "AWC" set in Interstate Bold (the typeface Weatherscan and the IntelliStar actually used), over the six-step radar intensity ramp from `Palette.ts`. `build/icon-tray.svg` is the small-size variant with the rings, sweep and ramp stripped out, because below about 24 px all three collapse into noise around the letters. `npm run icons` rasterizes both via `scripts/build-icons.mjs`; outputs are committed so a fresh clone builds installers without librsvg.
- **`icon: build/icon.png` in `electron-builder.yml`.** Named explicitly rather than relying on the `buildResources` convention, so a rename fails the build instead of silently reverting to the stock Electron icon. Until now `directories.buildResources` pointed at a `build/` directory that did not exist, and **every installer ever produced carried the default Electron icon** — on an unsigned download, that reads as malware.
- **Main-process crash handlers.** `uncaughtException` writes a timestamped stack to `<userData>/logs/main-crash.log`, raises a critical notification naming that file, and exits. `unhandledRejection` logs without exiting, because in practice those are aborted fetches during shutdown. A tray app meant to run for days previously died with no window, no dialog and no sound — for a user relying on it for severe-weather alerts, it simply stopped existing.
- **`npm run lint` runs, and CI enforces it.** `eslint`, `typescript-eslint` and `eslint-plugin-react-hooks` were never in `devDependencies`, so the script had been failing with `command not found` and `eslint.config.js` had gone unenforced since the day it was written. Now installed, pinned, wired into the `test` job, and green.

### Fixed

#### Packaging and process
- **The tray icon had never rendered, in any build.** `electron/main.ts` looked for `<assets>/logos/app-icon-180.png`; the file is under `shared/logos/`. Worse, `nativeImage.createFromPath` returns an *empty image* for a missing path rather than throwing, so the `try`/`catch` around it never fired and the failure was completely silent. Worse still, even with the correct path it pointed into `assets/` — the 1.3 GB media library that installers deliberately do not bundle — so it could never have worked in a packaged build. The icon now ships in `public/`, which Vite copies into `dist/` and electron-builder packages, and the emptiness check is the `isEmpty()` the old catch block was reaching for.
- **The version string was three releases stale.** `electron/main.ts` identified itself to weatherUSA's Icecast host as `AccessibleWeatherCenter/0.9.6`, and `src/bootstrap.ts` hardcoded its own copy for the NWS User-Agent — which NWS's terms ask to carry a real version. Both now derive from `package.json`: `app.getVersion()` in main, and an `__APP_VERSION__` define in `vite.config.ts` mirrored in `scripts/run-tests.mjs`.
- **`package-lock.json` had been out of sync with `package.json` since happy-dom was added.** The DOM test harness landed in `devDependencies` without its 95 lines of lockfile entries, so `npm ci` refused to install at all — the DOM tests were unrunnable in any clean checkout or CI context — and every `npm install` regenerated the same diff for someone to discard by hand. The lockfile's own `version` field had also drifted to `0.1.0`. Both fixed; `npm install --package-lock-only` is now a no-op.
- **Malformed percent-encoding in an asset URL rejected the protocol handler's promise** instead of returning a response, because `decodeURIComponent` sat outside the `try`. Returns 400 now.
- **A symlink inside the media library could escape the containment check.** `path.resolve` collapses `..` lexically but does not follow links, and the library is user-installed content unpacked from a tarball. Both the target and the root are now `realpath`'d — the root too, because a 1.3 GB library is a very plausible thing to symlink onto a second drive, and resolving only the target would have 403'd that entire install.

- **The test-count backstop failed every CI run, on a green suite.** It matched junit's `file="…"` attribute against absolute bundle paths; that attribute is not stable across Node versions, so on CI's Node 20 every file scored zero — indistinguishable, to the check, from a run where nothing executed. All 336 tests passed and the build failed claiming none had run. Matched on basename now, with a total-count fallback if a future Node drops the attribute entirely, because failing open would defeat the point of the check. This had never surfaced before for the reason above: `npm ci` was broken, so CI had never once reached `npm test`.

#### Housekeeping
- `.asset-migration.json` (2.2 MB) and `.inbox-triage.json` were tracked in git. They are undo manifests for moves inside the gitignored media library — machine-local operational state, not source. Untracked and gitignored; kept on disk so `reorganize-assets.mjs --undo` still works.
- `SettingsStore`'s header had claimed disk persistence via userData was still to do. It isn't: Chromium backs localStorage with a LevelDB store under userData in packaged builds, so settings already survive restarts on every platform.
- The `electron-builder.yml` and CI comments explaining that `npm install -D` deadlocks on an ntfs3 mount are no longer true — the repo is on btrfs now, and this release added three devDependencies to prove it. Rewritten with the reason that still holds: electron-builder's ~200 release-only transitive packages don't belong in a contributor's test install.
- `eslint.config.js` → `eslint.config.mjs`, silencing a `MODULE_TYPELESS_PACKAGE_JSON` warning on every lint run.
- One real lint finding fixed (`prefer-const` on the NWR station list, where rebinding would have silently orphaned the `Proxy` that closes over it) and three warnings cleared.

### Added

#### First-run location setup
- **`src/ui/semantic/FirstRunSetup.tsx`** — on a fresh install (or a browser profile that has never run the app), a required modal asks for a US ZIP code before anything else happens. Announced on the assertive channel, focus moved to the field, and the resolved city/state spoken back so a mistyped-but-valid ZIP is caught by ear. Unlike every other modal in the app it is not dismissable: Escape and backdrop clicks re-state the requirement, because there is no meaningful app state behind it.
- **`PlacesStore.isFirstRun()` / `completeFirstRun()`** — first run is "nothing in storage". The seed list is deliberately *not* persisted at construction, so quitting mid-setup still presents the prompt next launch. `upsert()` during first run completes setup rather than appending, so the placeholder can't survive as a second, unusable "location".
- App holds the scene cycle, the storm scanner, the alert watcher and the NWR call-sign autopick until setup completes — no weather is fetched or announced for a location the user never chose.
- 8 unit tests (65 total).

#### Asset transcoding pipeline
- **`scripts/build-web-assets.mjs`** — builds a smaller, web-servable copy of `assets/`. Narration/SFX PCM → MP3 (LAME, 128 kbps mono / 192 kbps stereo, sample rate preserved); backgrounds → WebP, encoded both lossy and lossless with the smaller kept per file. Already-MP3 files are copied, never re-encoded. Resumable, idempotent, atomic writes, and a `--verify` mode that re-probes every output against its source.
- **`scripts/check-asset-refs.mjs`** — resolves every `/assets/...` reference in `src/` (including `${CONST}` interpolation) and checks it exists. Nothing else in the build catches a bad asset path; a missing narration clip just silently never speaks.
- **`docs/asset-pipeline.md`** — what was encoded, why those bitrates, and how to redo it.

#### Binaries and distribution
- **`electron-builder.yml` + `.github/workflows/build.yml`** — Windows (NSIS installer + portable), macOS (dmg + zip, x64 and arm64) and Linux (AppImage, deb, tar.gz) built in CI. Push a `v*` tag to build all three and draft a release. Builds are **unsigned** — no Apple Developer or Windows code-signing certificate — so Gatekeeper and SmartScreen will warn; the README documents what users need to do. electron-builder is fetched by `npx` rather than added to `devDependencies` — originally because installing new packages deadlocked on the ntfs3 mount the repo then lived on, and since then because its ~200 release-only transitive packages don't belong in a contributor's test install.
- **Packaged Electron finally serves its own assets.** `electron/main.ts` registers an `awc-asset://app` scheme and loads the app from it instead of `file://`. Every media URL the renderer builds is root-relative (`/assets/...`) because that is what the web deployment needs; over `file://` those resolved against the filesystem root and 404'd everything. A scheme with a host gives `/` a meaning we control, so the same URLs work in Electron and the browser with no branching in the renderer. Requests are served through `net.fetch` so Range requests — and therefore audio seeking — work; path traversal is blocked; the media directory resolves from `AWC_ASSETS_DIR`, then userData, then resources, then the repo.
- **`scripts/package-assets.mjs`** — packs the library into per-category tarballs with SHA-256 checksums and a manifest, sized for GitHub Releases (2 GB per file, unlimited files, no bandwidth charge). Splitting by category means someone who wants fonts and icons doesn't download 500 MB of music.
- **`scripts/fetch-assets.mjs`** — downloads, verifies and unpacks the library into the app's data directory. Checksummed and resumable, so an interrupted 1.3 GB fetch picks up where it left off. `--list`, `--only`, `--app-data`, `--dest`.
- The installers deliberately do **not** bundle the media library. It is ~1.3 GB, and the app is designed to run without it.

#### Deployment
- **`deploy/nginx/weather.codyhurst.com.conf`** — vhost for landing page at `/`, app at `/app/`, media at `/assets/` (immutable caching, byte ranges), and the NWR proxy at `/nwr/`. Uses `root` rather than `alias` throughout, avoiding the `alias` + `try_files` trap.
- **`deploy/server-setup.sh`** — idempotent one-time Debian setup: package install, web root, webroot-mode certbot (so the version-controlled vhost stays authoritative rather than being rewritten by certbot's nginx plugin), vhost install, renewal dry-run. Checks DNS before it starts and warns rather than failing obscurely.
- **`deploy/publish.sh`** — build, rsync app and media, then four live HTTP checks including "a missing media file must 404, not serve the SPA shell". Never writes the landing page. Forces sane file modes on upload, since the source lives on an NTFS mount where permissions are meaningless.
- **`docs/web-deployment.md`** — full runbook: prerequisites, first deploy, updating, hand verification, troubleshooting, capacity notes.
- **`src/audio/nwrEndpoints.ts`** — chooses upstream vs. proxy per deployment target. `radio.weatherusa.net` sends no `Access-Control-Allow-Origin` on either the status document or the MP3 mounts (verified 2026-08-06), so a browser can neither list stations nor feed the stream into WebAudio. Packaged Electron (`file://`) keeps talking to the host directly; everything else goes through the same-origin proxy.
- `fetchActiveNwrStations()` gained a browser route via that proxy, mirroring the Electron IPC handler including its malformed-JSON workaround. A matching `server.proxy` block in `vite.config.ts` makes `npm run dev` and dev-mode Electron behave like production.

### Changed
- **`docs/user-manual.md` substantially expanded** — now covers why the project exists (the overlap between blind users and TWC hardware enthusiasts, and what was lost when Weatherscan shut down in December 2022), what the interface actually looks like for anyone who can't see it, all seventeen scenes individually, all ten themes with honest per-theme completeness status, the narrators and clip-confidence system, the three-bus audio mixer, the complete settings reference, accessibility implementation notes, and a privacy section.
- **Vite bundle output moved from `dist/assets/` to `dist/static/`.** With the app mounted at `/app/` and the media library at `/assets/`, the default would have produced two unrelated directories both called "assets" in the same nginx config. Worth knowing: Vite fingerprints CSS-referenced files (fonts, `LDL.png`) *into* the bundle, while the `/assets/...` strings built at runtime in TypeScript pass through untouched.
- **Assets are now the transcoded set.** 5244 MB → 1338 MB (74% smaller) across 13,650 files, zero encode failures, verified by duration/dimension/byte comparison against the originals. Originals moved untouched to `AWC-asset-archive/assets-original-2026-08-06/`. Source references updated to match: `.wav`/`.flac` → `.mp3` under `src/audio/` (260 refs), `.png` → `.webp` in `backgroundCatalog.ts` (82) and on `themes.ts` `backgroundImage` lines (5). Icons, logos and fonts were intentionally left in their original formats and are untouched.

### Added
- **Device profiles — one declaration per emulated machine** (`src/devices/profiles/<id>.ts`). Years, product era, voice, music, extended day count, capabilities, base rundown, per-product naming and availability, visuals (palette, typefaces, icon set, branding, background pools) and outstanding gaps. The kernel reads from these and no longer branches on a theme id anywhere. Replaces `THEME_CORE_SCENES`, `THEME_EXCLUDED_SCENES`, `VALUE_ADD_SCENES` and the hand-maintained era table; `themes.ts` drops 457 → 165 lines and `backgroundCatalog.ts` loses all three of its `themeId ===` chains.
- **`absent` products.** A machine that never had a product no longer offers it: excluded from the rotation, listed in Settings with the reason, and `ProductUnavailable` renders in that unit's own typeface if reached. WeatherStar 3000 and Jr drop radar, hourly, weekend and storm tracker; WeatherStar 4000 drops airport delays.
- **`npm run device:report`** — generates `docs/clip-wishlist.md` (26 narrator/product gaps, each with the phrase wanted and which machines would use it) and `docs/asset-gaps.md` (per-machine art, layout and audio work).

### Changed
- **Clip metadata is fetched, not bundled.** `scripts/build-clip-index.mjs` emits `public/clip-index.json` — paths plus a verified bit, 1,366 KB → 378 KB raw / 32 KB gzipped. **JS bundle 1,769 KB → 525 KB** (gzip 244 → 138 KB). A missing or slow index degrades to `"likely"`, never `"guess"`: metadata is not permission, and treating it as such would let a 404 silence the entire narration.
- Four extended-forecast day counts reconciled against sources. `ws3000` and `wsjr` corrected 5-day → 3-day (docs/legacy-eras.md: *"WS3000 never had a 5-day Extended"*); `ws4000-v2` and `weatherscan-local` restored to their previous values after I had set them wrong.

### Added
- **`npm run clips:sweep`** — the narration audit, now wired into `package.json` and CI. `clips:sweep:ci` runs a `--table-only` mode that validates against the committed reference table instead of the filesystem, so it works in CI where the media library doesn't exist. The sweep now also covers the paths it originally missed: scene intros (the *only* content Amy Bargeron and Chandler have — 8 and 98 clips, previously untested by anything), the clipSchema named singletons, and the longform pool.
- **27 new unit tests (68 → 95).** Night-condition selection and `observationTimeHint` (11), audio-node reuse (7), and all-narrator clip coverage (9). The audio-node tests were verified to fail against the pre-fix code, and the reference-table tests against the pre-fix table — they catch the real regressions, not just the current state.

### Fixed
- **21 clips resolved to files that don't exist.** All now return null so the composer falls back to spoken text instead of treating a 404 as a usable clip and losing that part of the sentence. Nine were `H0S`/`L0S`/`M0S` temperature ranges — there is no "0s" decade in the library, since 0-9 is spoken as `SINGLE`, so `"0"` was removed from the `TempRangeCode` type and those are now compile errors. The other twelve are genuine gaps in the recordings (nobody recorded "winds increasing to below 5 mph" or "winds over 100 diminishing"; Jim Cantore has no zero-degree clip), handled by a documented per-narrator availability set.
- **Jim Cantore's radar scene played silence.** `Default_Phrases_Local_Radar/RADAR_DEFAULT{1,2}` had been listed as his radar intros since the initial commit, but that directory has never existed. Removed rather than faked.
- **The longform N→H mapping returned clips Jim Cantore never recorded.** The shared pool maps Allan Jackson's `N`-series filenames onto Jim Cantore's `H`-series by string substitution, assuming a parity that doesn't hold. Matches are now verified against his reference table (which mirrors his library exactly — 2,798 keys, 2,798 files, no drift) before being returned.
- **Stale `.wav`/`.flac`/`FLAC` references** in comments and docs corrected to reflect that all served audio is MP3, with a note in `narratorSchema.ts` explaining why paths and reference-table keys must agree on the extension.

### Fixed
- **Most narration went silent after the MP3 re-encode.** The codemod that rewrote clip paths `.wav` → `.mp3` covered `src/audio/**/*.ts` but not `src/audio/data/clipReferenceTable.json`, where 8,037 of 9,399 keys still ended in `.wav`/`.flac`. Nothing threw and no asset check failed — the resolver still returned a path to a real file. What broke was invisible: `getClipText()` stopped matching, every affected clip fell back to `confidence: "guess"`, and the default `"likely"` threshold filtered it out. Symptom was an app that played the ~1,362 already-MP3-keyed clips and went quiet for everything else: the extended forecast lost "on Friday" / "and on Sunday", and current conditions said "Currently in your area" and then nothing, because the temperature clip was dropped. All keys remapped; `tests/clipReferenceTable.test.ts` now asserts every key is `.mp3` and that resolved paths hit the table above `"guess"` confidence.
- **Music never started in the browser.** `music.start()` ran synchronously before the awaited `ctx.resume()` settled, so playback landed on a suspended AudioContext and produced nothing. Invisible on Electron, where autoplay is permitted and the context is already running. The tell was that `Ctrl+M` twice fixed it — by then a gesture had been processed. Moved after the resume.
- **The scene loop could hang on "Loading" forever.** Starting the loop was gated on `mnemonicDone`, which only the audio-unlock path sets. If audio never unlocked, the visual loop never started and only pressing Tab recovered it. Audio now gets an 8-second bounded wait before the loop starts regardless, and the first-run form submit — the most reliable gesture available — triggers the unlock directly instead of relying on window listeners that a modal may have shadowed.
- **No more hard-coded home location.** `defaultPlaces()` seeded Greeneville TN plus six East Tennessee favorites, so every new install — and every future web visitor — started in the author's hometown. It now returns a single neutral placeholder that the first-run flow replaces.
- **Half the IntelliStar 2 Jr background pool 404'd.** `backgroundCatalog.ts` generated 56 numbered `-blur` paths from a folder that holds 28 of them (plus 28 non-blur files it never referenced). Found by the new asset-reference checker.

### Fixed
- **The display was never live.** Scene data is a snapshot taken when the scene is entered, so the temperature on screen was frozen from that moment until the cycle brought that scene around again — and on a paused loop, or with the user parked on one screen, frozen indefinitely. The five-minute background refresh added earlier only refilled the caches; nothing asked the scene to re-read them, so it changed not one number on screen. `SceneScheduler.refreshCurrent()` now re-prepares the on-screen scene in place, and App calls it every 60 seconds after the poll settles, on every completed radar scan while radar or storm tracker is up, and on every alert update while the Alerts scene is up. It is deliberately silent — new `sceneToken` on `SchedulerEvent` distinguishes "the user moved to a new screen" from "this screen got newer numbers", because narrating the latter would have restarted the clips once a minute forever.
- **The observation TTL was longer than the interval that refreshed it.** Both were five minutes, so the poll kept landing a hair inside its own window and being answered from memory: a reading could sit on screen for the better part of ten minutes looking current. Poll is now 60 s and the observation TTL 45 s, so every poll is a real fetch. Forecast 30 → 10 min, hourly 15 → 5 min, alerts 60 → 45 s. Concurrent misses collapse onto one upstream request, so the faster cadence costs no extra traffic. Cache entries are stamped at completion rather than at request time, so a slow response no longer looks older than it is.
- **Four scene views called hooks after an early return.** `AirportDelaysView`, `DetailedConditionsView`, `FeelsLikeView` and `StormTrackerView` returned their "not available" markup *before* calling `useAnnouncer`/`useArrowList`/`useArrowGrid`. A scene view is reconciled in place when the same scene is re-entered, so the moment the underlying data flipped — first storm appearing on the storm tracker, an observation arriving — React threw on the changed hook count. Latent before; live refresh would have hit it constantly. All hooks now run unconditionally with an `enabled` flag.
- **Arrow-key readouts shared the polite live region with scene narration.** A screen reader queues polite updates, so walking a list faster than it could speak meant the middle items were replaced in the DOM before they were ever read — the user heard the first item, then the last one they landed on, with everything between silently dropped. Navigation readouts now have their own interrupting `aria-live="assertive"` region (a third channel on `AnnouncementQueue`), separate from both scene narration and alerts. `role="alert"` was deliberately not used: this is keypress feedback, and some readers prefix alert regions with the word "alert".
- **Map navigation announced its storm and alert readouts from inside a `setState` updater.** React may invoke an updater more than once per call — StrictMode does so on every render in development — so one arrow press queued the same sentence twice and the second copy replaced the first before a reader had finished the first word. Moved out; selection indices now live in refs, so the readout also fires when a press clamps at either end of the list instead of answering with silence.
- **Storms and alerts in map navigation had no accessible name.** The visible text is telegraphic ("Heavy Rain — 12 mi NE"), which is all a sighted user needs beside the map but leaves a screen reader reading the listbox itself with nothing but the position — "1 of 4" and no storm. Every option now carries the full sentence as `aria-label`, and position moved to the *end* of the spoken readout so walking the list doesn't lead with the one thing the user already knows.
- **The grid explorer said everything twice.** Each arrow press spoke a brief readout immediately and then, 400 ms later when the reverse geocode landed, a full one that repeated the position, the precipitation and the alerts before adding the town name. The geocode follow-up now announces only the town, and only when it changed.
- **The grid cursor was read from a stale render closure.** The key handler both read and wrote `gridCursor` as React state, so successive presses — a held arrow key, or anything faster than React commits — all stepped off the same origin: the cursor crawled while the readouts repeated a position it had already left. Moved to a ref that updates synchronously with the keystroke. Compounding it, "At home" covered everything within two miles, so on the 1-mile step the first several presses off home all insisted the cursor hadn't moved; that threshold is now 0.3 miles and sub-10-mile distances read to a tenth.
- **Pressing N announced the same instructions twice** — App spoke a generic "Tab to switch modes, arrows to navigate, N or Escape to exit" and `MapNavView` immediately spoke its own fuller version over the top. App's is gone; the view owns its entry announcement.
- **Walking Favorites was answered by silence** until `getObservation()` resolved, and on a cold list by several places' readouts arriving at once in whatever order the requests finished. The place name is spoken immediately from cache; the conditions follow only if they weren't already known and the user is still on that place.
- `useArrowGrid` gained the PageUp/PageDown row jumps its own documentation had promised since it was written.
- The Help dialog claimed "the application stays in screen-reader focus mode automatically", which nothing in the code does. It now tells the user how to leave browse mode, and documents the in-scene, Favorites and map-navigation keys — none of which go through `KeyboardRouter`, so none of which the dialog had been listing.
- 11 unit tests (147 → 158) covering the silent-refresh token, stale-refresh rejection, refresh-failure fallback, in-flight collapsing, the observation TTL/poll-interval relationship, and the navigation channel's independence.

### Known issues
- `narration/Jim Cantore/Vocal Local/Default_Phrases_Local_Radar/RADAR_DEFAULT{1,2}` are referenced by `narratorSchema.ts` but that directory has never existed in the asset tree — those two clips have been silently dead since the initial commit. Needs either the source audio or removal of the entries.
- Radar frames come from RainViewer, which publishes a new past frame roughly every 10 minutes. Storm positions now reach the screen as soon as a frame lands, but they cannot be fresher than that upstream cadence.

## [0.12.0] — 2026-08-05

Audit Phase 4: structural. No user-visible behavior changes intended — this release reshapes the code so the next round of features (era-authentic renderers, web deployment) has clean seams to build on.

### Changed

#### App.tsx is now wiring/UI only (~250 lines lighter)
- **`src/bootstrap.ts`** — `buildServices()` and the flavor list moved out of the component file. Pure construction: no DOM, no timers; services start when App's effects call `start()`.
- **`src/core/alerts/AlertWatcher.ts`** — the NWS alert polling engine extracted from a component effect into a real service mirroring StormScanner's shape: it owns the polling loop, the fresh-alert dedupe, and home-change re-pointing (`setPlace()` clears the seen-set so alerts active at a new home announce fresh, with a generation guard against stale in-flight polls). App now just subscribes and does presentation: announce, tone, OS notification, ticker, severe interrupt. The alert engine is unit-testable for the first time — and tested.
- The alert watcher re-points from the same places-store subscription that re-points the scheduler and storm scanner, so there is exactly one "home changed" seam.

#### Scene views resolve through a (theme, scene) registry
- **`src/ui/scenes/sceneRegistry.tsx`** replaces the 17-case switch in `SceneStage`. `resolveSceneView(themeId, sceneId)` checks a per-theme override table before the default views. The override table is the extension point the v1.0 era renderers (WS3000/WSJr text-page stack, IntelliStar 2 LOT8s windowed layout, Weatherscan V2 L-bar) plug into without touching the stage or the default views — the previous flat switch had no seam for structural per-theme variants.

#### Electron hardening
- **CSP** added to `index.html`: scripts locked to `'self'`; data/tile/stream hosts allowed for fetch/img/media; `object-src 'none'`. The renderer displays remote-derived text (NWS alerts, FAA XML, Icecast metadata), so script injection is the scenario to shut off.
- **Navigation guards** in `electron/main.ts`: `setWindowOpenHandler` denies all popups; `will-navigate` only permits the dev server (dev) or `file://` (prod).

### Removed (dead code)
- `src/core/places/TravelCities.ts` — 25-city table + converters with zero importers (TravelCitiesScene uses PlacesStore favorites).
- `musicCue` / `jacksonCue` fields on `RenderedScene` — produced by every scene, consumed by nothing (App composes narration by scene id).

### Added
- **13 new unit tests** (57 total): `SceneScheduler` (first-scene entry, the error-fallback shape SceneStage depends on, disabled-flavor skipping, wrap-around, the stale-prepare generation guard, interrupt/resume, order-change current-scene preservation) and `AlertWatcher` (fresh-alert dedup across polls, severity tracking, seen-set reset on home change, same-place no-op, outage resilience).

## [0.11.0] — 2026-08-05

Audit Phases 2 and 3: the accessibility core rebuilt around a clarified speech policy, plus the visual quick-win batch.

### Speech policy clarified: no built-in TTS, ever

The app now has exactly two speech paths by design: the user's screen reader (NVDA, JAWS, Narrator, Orca, VoiceOver) reading the aria-live regions, and the recorded narrator clips. The Web Speech API integration is gone.

- **Removed:** `TtsService`/`WebSpeechTts`, the `announcerMode` setting ("tts" / "both" / "off" modes), and the never-wired `ttsVoice`/`ttsRate` settings. The Settings → Accessibility fieldset now simply states the policy.
- This also retires two audit findings outright: "double speech when TTS mode is on alongside a screen reader" and "ttsVoice/ttsRate settings exist but nothing reads them."

### Fixed — announcement core (audit Phase 2)

#### AnnouncementQueue is no longer a single overwrite slot
- **Was:** one `latest` announcement; an assertive alert erased the polite scene text from the DOM (and vice versa), repeating an identical announcement was silent (aria-live only fires on DOM mutation), and `cancel()` only affected the removed TTS path — a no-op for screen-reader users.
- **Now:** polite and assertive are independent slots; repeats get a zero-width-space alternation so the DOM always mutates and NVDA speaks the second "Paused." too; `cancel()` empties both regions (the strongest interruption the platform offers — the screen reader's own silence key handles mid-utterance audio). Covered by unit tests.

#### Window-level key handlers no longer fight open modals
- **Was:** `inert` blocks focus but not window keydown listeners, so arrows inside a Settings dropdown were preventDefault-ed by the scene's arrow-grid hook and announced scene cells from behind the dialog; bare-letter shortcuts fired while focus sat on modal buttons.
- **Now:** a shared modality gate (`src/a11y/modality.ts`): `ModalDialog` pushes on open / pops on close, and the KeyboardRouter, both arrow-nav hooks, Map Navigation, and Favorites mode all stand down while a modal is open. Escape is unaffected (the modal consumes it in capture phase). Covered by unit tests.

#### Map Navigation now tracks the live radar
- **Was:** the storm list was read once when the mode opened — the list, canvas markers, and announcements silently froze at entry-time state, and the selection index could point past the end when the list shrank.
- **Now:** the view subscribes to the storm scanner's updates and clamps the selection when the list changes.

### Fixed — visual layer (audit Phase 3)

- **Star4000 fonts actually load.** The `@font-face` rules pointed at `/assets/fonts/star4000.ttf` but the files live in the `star4000/` subdirectory — every WS4000-family theme has been silently rendering in Lato. Also added the missing `InterstateMono` face (LED/clock readouts fell back to Courier New) and dropped the dead `akkopro-light` face.
- **IntelliStar 1 icons render.** IS1 had no `iconResolution`, so every icon resolved to a GIF filename in a directory that contains only `.apng` files — 100% broken images. IS1 now uses the 42 px WEBP set, and `WeatherIcon` gained a runtime fallback chain (still → WEBP → GIF → nothing): an icon that 404s tries the next source and finally hides rather than showing a broken-image placeholder.
- **WS3000 / WSJr no longer show icons** on Current Conditions / Overnight heroes — those text-page units never had them.
- **LDL tiny icon** no longer guesses unmapped condition names as filename stems (broken img in the crawl label).
- **Severe takeover works on every theme.** The orange emergency background lost the CSS specificity fight against the XL / WS4000-v2 / IS2 theme frame rules and silently never showed there. It now wins everywhere — except IntelliStar 2, which authentically swaps to the dedicated LOT8 severe background pool instead (previously dead code — `pickBackground(themeId, severe)` finally has a caller).
- **High-contrast mode now actually clears the frame** — photo wallpapers and hardcoded theme gradients are stripped to solid black under the yellow-on-black palette; variables alone left photos behind the text.
- **Stale per-scene backgrounds fixed.** Moving from a scene with mapped art to one without kept the previous scene's image; the frame now falls back to the theme-level background (`--ws-theme-bg-image`).
- **One radar intensity table.** The five hand-rolled band→label/color tables (map-nav panel, radar table view, storm-tracker view, scanner speech, canvas markers + legend) had drifted — the canvas legend labeled the moderate color "Heavy". All of them now read from `IntensityLegend.BAND_INFO`, restoring the architecture doc's "one source of truth" invariant; the sampler's spoken radar-color names come from the same table.
- **Weatherscan V1/V2 city pool grew by seven** authentic skylines that were on disk but never pooled (Los Angeles, Miami, Minneapolis, Nashville, New Haven, New York, North Carolina).
- **Status bar hints corrected** — still advertised the removed "1–5 jump" scene keys and mislabeled M; now shows M favorites / N map nav.

## [0.10.0] — 2026-08-05

Reliability release. A four-subsystem audit of the whole codebase (see `docs/archive/code-audit-2026-08.md`) confirmed ten bugs that silently broke core promises of the app; all ten are fixed here, alongside the first unit-test suite and a new map-navigation feature.

### Fixed

#### Severe-alert polling was pinned to the boot-time home location
- **Root cause:** the alert-polling effect read `services.places.home()` once when it mounted and its dependency array never changed — so after changing home via Favorites, alert announcements, the severe ticker, scene interrupts, and OS notifications kept watching the *old* city until app restart.
- **Fix:** the active home is now React state (`homePlace`) fed by the places-store subscription; the polling effect restarts whenever it changes and re-announces alerts already active at the new location (`App.tsx`).

#### Storms were announced as "Stationary" on roughly 4 of every 5 scans
- **Root cause:** the scanner polls every 2 minutes but RainViewer publishes a new radar frame roughly every 10. Nothing checked whether the frame had changed, so most scans re-tracked identical data — every storm's centroid compared against itself, movement zeroed, and views read "Stationary" for storms genuinely moving 40 mph.
- **Fix:** `StormScanner` records the last sampled frame's timestamp and skips re-sampling/re-tracking (while still heartbeating subscribers) until RainViewer actually advances.

#### New-storm announcements could be silently swallowed
- **Root cause:** storm ids were positional (`storm_1` = nearest to home). When a new storm appeared closer than existing ones, every id shifted; the genuinely-new storm inherited an id the announcement dedup had already seen, so exactly the announcement that matters most — a new storm close to you — was suppressed.
- **Fix:** `StormTracker` now mints persistent ids (`track_N`) that follow each storm across frames via the matcher, with a claimed-set so two current cells can never share one previous storm's id. The dedup layer keys on these stable ids.

#### One failed launch bricked all weather scenes until restart
- **Root cause:** `WeatherService.ensureGrid` cached the in-flight gridpoint promise and never evicted it on rejection — an offline start or NWS blip outlasting the client's retries meant every subsequent request replayed the same cached error forever.
- **Fix:** rejected grid promises evict themselves. Additionally, all TTL caches now serve **stale-while-error**: if a refresh fails but an expired entry exists, the old data is served (its original timestamp preserved — new `lastFetchedAt()` keeps the age honest) instead of degrading the scene to "unavailable".

#### A scene render crash white-screened the app in silence
- **Root cause:** `SceneScheduler`'s prepare-failure fallback substitutes `{ error }` for scene data while keeping the scene id; the per-id views cast and dereference immediately → TypeError. With no ErrorBoundary anywhere, the whole tree — including the aria-live region — unmounted. For a screen-reader user the app simply went quiet.
- **Fix:** `SceneStage` detects the error shape and renders `SceneUnavailable` with a retry note; a new `ErrorBoundary` (`src/ui/semantic/ErrorBoundary.tsx`) wraps the stage with a `role="alert"` fallback that announces itself and resets on scene change.

#### The `?` Help shortcut could never fire
- **Root cause:** pressing Shift+/ produces `key: "?"` with `shiftKey: true`; the router built the spec `shift+?` which never matched the registered `?`. Opening Help by keyboard was impossible — and it is Help's only trigger.
- **Fix:** shifted punctuation no longer gets a `shift+` prefix (the character itself encodes the shift); letters and digits keep modifier semantics (`shift+m`, `shift+1` still distinct). Covered by unit tests.

#### Weather Radio's "failed" state was a dead end
- **Root cause:** after five consecutive stream failures the player gives up and the announcement says "choose another station" — but the App-side guard only reconnected when the call sign *changed*, so re-picking the same station (or the network recovering) did nothing until NWR was toggled off and on.
- **Fix:** any settings change while the player reports "failed" now retries the connection.

#### NWR station auto-pick could choose the wrong state
- **Root cause:** `suggestCallSignForPlace` matched by city substring in list order — "Columbus, OH" matched the Columbus **GA** transmitter first. A blind user has no easy way to notice they're hearing another state's weather radio.
- **Fix:** matching is now city+state first, then a same-state guard on city-only hits, then state-only fallback. Covered by unit tests.

#### Rapid scene changes could produce overlapping, unstoppable narration
- **Root cause:** `PhraseSequencer`'s `onended`/`onerror` handlers unconditionally nulled the shared `currentAudio`/`abortResolve` fields. `stop()` resets the old clip with `load()`, which fires its error event on a later task — by then a new clip owns those fields, and the stale event cleared them, leaving the new clip unstoppable (it played to completion over the next scene's narration).
- **Fix:** handlers now use identity guards — they only release the fields if they still refer to their own clip.

#### Volume keys surged music back over active narration
- **Root cause:** `AudioMixer.setMusicLevel` ramped the music gain straight to the user level with no awareness of ducking; App calls it on every settings change, so pressing `1`/`Shift+1` mid-narration undid the duck.
- **Fix:** the mixer tracks duck state; while ducked, level changes apply to the duck target (never louder than the user's chosen level) and the full level takes effect at the next unduck. Ramps are now anchored with `cancelScheduledValues` + `setValueAtTime` so rapid sequences transition smoothly.

#### Wintry forecasts narrated with the wrong clips
- **Root cause:** in `guessCcefForecastCode`'s morning and evening blocks, general patterns preceded specific ones — `/shower/` swallowed "snow showers", `/rain/` swallowed "rain and snow" and shadowed "wintry mix". "Snow showers ending early" narrated as plain showers.
- **Fix:** specific compounds reordered above their general fallbacks in both blocks, mirroring the (already-correct) CCSH ordering. Covered by unit tests against representative NWS phrasing.

### Added

#### Configurable Map Navigation grid step
- The grid explorer's cursor step is now adjustable: **1, 3, 5, 10, or 25 miles** per arrow press. Press `[` for a smaller step and `]` for a larger one inside grid mode — the change is announced ("Grid step: 5 miles per press.") and persisted. A default lives in Settings → Accessibility → "Map grid step". Entering grid mode announces the current step and the bracket keys.
- Steps are now true miles in both axes: the east–west step converts miles to degrees at the cursor's latitude instead of using a fixed degree offset (which stretched with latitude).
- The Help dialog gained an "Inside Map Navigation" section documenting the mode's keys.

#### Unit-test suite with zero new dependencies
- `npm test` bundles `tests/*.test.ts` with the already-installed esbuild and runs them under Node's built-in `node --test` runner (`scripts/run-tests.mjs`) — chosen because npm package installation is unreliable on this project's drive. 39 tests cover `StormTracker` (stable ids, movement vectors, split-cell claiming), `WeatherService` (rejection eviction, stale-while-error, TTL), `KeyboardRouter` (shifted symbols, digit normalization, editable-field guard), the PhraseComposer guess functions (CCEF ordering regression), `nwrStations` matching, and `TileMath` (haversine, bearings, round-trips, point-in-polygon).
- The narration guess functions (`guessConditionCode`, `guessCcshForecastCode`, `guessCcefForecastCode`, `periodTimeHint`) are now exported for testability.

#### User manual
- New `docs/user-manual.md` — a complete guide written for screen-reader users: first launch, every mode and shortcut, Weather Radio setup, themes and narrators, settings reference, asset setup, and troubleshooting.

### Changed
- `README.md` returned to the repository root (GitHub renders it there); `docs/` keeps the specialized documentation. Version numbers unified at 0.10.0 (package.json had said 0.1.0 since the initial commit).
- NWS `User-Agent` now ships a real contact address instead of the `configure-me@example.com` placeholder.
- `tsconfig.json` gained `noEmit` — `tsc -b` was emitting ~92 compiled `.js` files alongside their sources in `src/` on every build (Vite does the real compiling; tsc only typechecks).
- Icecast status parsing in the Electron main process now tolerates the single-mount case where `icestats.source` is a bare object rather than an array.

## [0.9.6] — 2026-04-16

Four accessibility / UX fixes reported after a real NVDA test run.

### Fixed

#### Volume keys (1 / Shift+1 / 2 / Shift+2) caused the screen to flash dark/light
- **Root cause:** the theme effect at `App.tsx:173-199` subscribed to the settings store and called `applyTheme()`, `setIconBase()`, `setIconResolution()`, `setMusicTags()`, plus three `document.body.dataset` writes on **every** settings change — including volume nudges. That touched theme CSS variables and triggered the theme's own CSS transitions, producing a visible flash. "Sometimes stays dark" was the transition being interrupted mid-step by the next keypress.
- **Fix:** the effect now tracks `prevThemeId` and `prevContrast` and skips the DOM/CSS work when neither has actually changed. Volume changes (and music-enable, NWR, etc.) fire through the other subscribers that don't touch theme state, leaving the scene untouched.

#### Escape didn't exit Favorites (M) or Map Nav (N) modes
- **Root cause:** the Escape shortcut at `App.tsx:598-604` only cancelled speech. Both M and N announce *"press N or Escape to exit"* but there was no Escape handler wired for those modes.
- **Fix:** the stop-speech handler now checks `viewModeRef.current` first — if `"places"` or `"mapnav"`, it clears the view mode, resumes the scheduler, and announces "Returning to scenes." Otherwise it falls back to the original cancel-speech behavior.

#### Escape inside Settings / Help could bleed through to the scene
- `SettingsPanel` and `HelpDialog` Escape listeners used capture phase + `preventDefault()` — but `preventDefault()` does not stop event propagation. The global KeyboardRouter's Escape handler would ALSO fire, silencing a scene narration (or, after the above fix, exiting a places/mapnav view mode) in addition to closing the modal.
- **Fix:** both modal Escape listeners now call `stopPropagation()` + `stopImmediatePropagation()`. (Moot now that the logic lives in `ModalDialog` — see next entry.)

#### Settings / Help modals didn't properly trap focus under NVDA
- **Root cause:** both modals rendered inside the React tree as children of the app root. There was no explicit focus movement on open — React's `autoFocus` was on the Close button at the bottom of the card, and even when it worked NVDA stayed on the scene stage because focus never actually moved into the dialog. No `aria-hidden` / `inert` on the background. No Tab trap. Result: NVDA thought focus was still on the scene, so Tab walked scene shortcuts and Enter required two presses on comboboxes (first to leave browse mode on the scene, then to open the combobox).
- **Fix:** new shared `ModalDialog` component (`src/ui/semantic/ModalDialog.tsx`) owns modal concerns: renders via `createPortal` to `document.body` (so the dialog is a sibling of `#root`, not a descendant of `role="application"`); sets `inert` on `#root` while open; moves focus explicitly to the first interactive control on open; restores focus to the previously-focused element on close; traps Tab / Shift+Tab within the dialog with wrap-around; consumes Escape with `stopImmediatePropagation`; closes on backdrop click. Both `SettingsPanel` and `HelpDialog` are now just content, wrapped in `<ModalDialog>`.

#### NWR Weather Radio — every stream was failing
- **Root cause (the big one):** the bundled 60-station list in `src/audio/nwrStations.ts` was built from public NWS transmitter call signs (e.g. `KEC49` Buffalo, `WXL58` Nashville). But weatherUSA doesn't relay the full NWS catalog — it runs an Icecast server where community contributors post SDR receiver feeds. The mount points that actually serve audio are a different set of call signs (often with `_2` / `_3` suffixes, and often from different metros). `KEC49` returned 404; the actually-live Buffalo mount is `KEB98`. Of the 60 bundled stations, roughly 90% were dead mounts.
- **Fix:**
  - `nwrStations.ts` rewritten around an "active mount" model. `BUNDLED_STATIONS` is now a curated 35-entry snapshot of known-live weatherUSA mounts as of April 2026, with cities parsed from Icecast metadata (not fabricated).
  - New `fetchActiveNwrStations()` pulls the live mount list from `https://radio.weatherusa.net/status-json.xsl` at runtime. weatherUSA doesn't send CORS headers, so the fetch happens in the Electron main process via a new `nwr:fetchActiveStations` IPC channel (see `electron/main.ts`) exposed through the preload bridge.
  - weatherUSA's status JSON sometimes embeds malformed entries like `"title": - ,` — the main-process fetcher tolerates that by patching the text before `JSON.parse`.
  - `SettingsPanel` runs the live fetch when the modal opens, merges results with `BUNDLED_STATIONS`, and renders the combined list in the call-sign datalist. A small hint under the field shows either the station count or the fetch-failure reason.
  - `suggestCallSignForPlace()` and `findStation()` now walk the active list, so the app never auto-connects the user to a dead mount.

### Changed

#### `SettingsPanel` high-contrast handler simplified
- The checkbox used to set `document.body.dataset.contrast` manually AND write to the settings store. The theme effect in `App.tsx` (now properly guarded) handles the DOM write, so the handler just updates the store.

#### Escape shortcut description updated in Help
- Was "Silence current speech." Now "Exit Favorites / Map Nav, otherwise silence current speech."

## [0.9.5] — 2026-04-15

Accessibility-mode fix (double-speech eliminated), mnemonic startup resilience, NWR stream status announcements.

### Fixed

#### Double speech — built-in TTS fired alongside NVDA / JAWS / VoiceOver
- **Root cause:** `AnnouncementQueue` was hardcoded to mode `"both"` in `App.tsx:831`, so every announcement pushed to the aria-live region *and* invoked `WebSpeechTts.speak()`. A friend running the app with NVDA heard every announcement twice (NVDA reading the aria-live region, Windows SAPI via Web Speech reading the utterance).
- **Fix:** added `announcerMode` to `SettingsStore` with default `"live-region"`. The `AnnouncementQueue` is constructed with that mode and a settings subscriber calls `announcer.setMode()` on change. Existing users without the key in localStorage inherit the default via the spread in `SettingsStore.load()` — so the double speech goes away without any action.
- **Surfaced in UI:** new "Accessibility" fieldset at the top of the Settings panel with four options: Screen reader only (default), Built-in speech, Both (with warning), Silent.
- **Docs:** README status blurb, accessibility paragraph, and Tech stack line all clarified that built-in TTS is opt-in.

#### Mnemonic startup could stall the scene loop indefinitely
- **Root cause:** if `clips.play("mnemonic")` rejected (bad path, media error, stream stall), the `finally` block in `App.tsx:~630` would still set `mnemonicDone`, but there was no ceiling — a hung audio element awaiting a never-arriving `onended` would leave the `await` pending forever, and the `finally` would never run. A silent rejection in the `ctx.resume().then(start).catch(...)` chain also suppressed diagnostics.
- **Fix:** wrapped the clip play in `Promise.race([play, timeout])` with a 6-second ceiling, so `setMnemonicDone(true)` always fires within a bounded window. Added `console.warn` at three sites (clip rejection, outer sequence failure, initial `ctx.resume()` rejection) so remote diagnosis is possible if startup audio misbehaves again.

#### NOAA Weather Radio stream failures were silent
- **Root cause:** `NwrPlayer.scheduleReconnect()` retried forever on `onerror`/`onstalled`/`onended` without capping attempts or telling the user. A 404, a blocked feed, or a server that accepts the TCP connection but never sends audio produced no feedback — the stream just never started.
- **Fix:** `NwrPlayer` now tracks a five-state status (`idle`/`connecting`/`streaming`/`reconnecting`/`failed`) and exposes `subscribeStatus()`. After `MAX_RECONNECT_ATTEMPTS = 5` consecutive failures without any successful playback, the player gives up and emits `"failed"` with the last error code. A `CONNECT_TIMEOUT_MS = 10000` guard catches servers that never send data (where neither `error` nor `stalled` fires reliably). Successful `onplaying` resets the attempt counter so brief later hiccups don't exhaust the budget. `App.tsx` subscribes and announces transitions to `"streaming"` (polite) and `"failed"` (assertive) — reconnect attempts are intentionally silent to avoid chatter.

### Changed

#### `ttsVoice` / `ttsRate` settings are now purposeful
- They were persisted but never read before. Now they're the voice + rate used when `announcerMode` is `"tts"` or `"both"`. A future Settings control can wire them up via `tts.setVoice()` / `tts.setRate()`; for this release the infrastructure is in place but no UI surface is added.

#### NWS User-Agent bumped from `0.4` to `0.9.5`
- Cosmetic; NWS doesn't validate the version, but the stale value was misleading.

## [0.9.4] — 2026-04-15

Settings-update scene-respawn fix, scene jumps removed, on-demand alert readback.

### Fixed

#### Pressing `1` (or any settings change) re-prepared the current scene
- **Root cause:** the settings subscriber at `App.tsx:137` called `scheduler.setContext()` on every settings change. `setContext()` re-enters the current scene, which re-prepares it (network fetch) and restarts narration. So bumping music volume → settings change → re-enter → user sees the scene "change" because the screen re-renders and the narrator starts over from the top.
- **Fix:** the settings subscriber now diffs `home.id` and `theme` against last-applied values. `setContext()` only fires when one of those actually changed. Volume nudges, NWR toggle, music enable, etc. no longer disturb the current scene.

### Changed

#### Scene-jump shortcuts on `1`–`5` removed
- All five digit-key scene jumps retired. Tab / Shift+Tab walks every scene; the digit row is now reserved for instant audio + alert controls.

#### New `3` shortcut: read active weather alerts on demand
- Pressing `3` triggers an assertive announcement of every active alert, sorted by severity (Extreme → Severe → Moderate → Minor → Unknown). Each entry: event name + affected area description. Empty state: "No active weather alerts." Reads from the live polled `alertsList` ref so it always reflects current state.

## [0.9.3] — 2026-04-15

Keyboard remap for NVDA compatibility, scene-tab lag fix, KeyboardRouter shift+digit normalization.

### Fixed

#### Tab "lag then catch up" through scenes
- **Root cause:** `SceneScheduler.enter()` only emitted after the async `scene.prepare()` (NWS forecast fetch) resolved. Pressing Tab three times rapidly queued three preparations; as each resolved, the UI flashed through the transitional scenes one at a time.
- **Fix:** added a monotonic `generation` counter in `SceneScheduler`. Each `enter()` bumps the counter; on resolution, stale results are dropped. Only the latest-requested scene commits to `this.current` and emits.

#### Ctrl+R reloaded the renderer
- **Root cause:** Electron's renderer responds to Ctrl+R as a built-in reload accelerator even with `Menu.setApplicationMenu(null)`. The KeyboardRouter handler ran but the page also reloaded.
- **Fix:** moved NWR toggle off Ctrl+R. Now bound to `0` (adjacent to the volume digits 1 and 2).

#### Shift+digit shortcuts didn't fire
- **Root cause:** `KeyboardRouter.specFromEvent` used `e.key` directly; on US layouts, Shift+1 produces `e.key = "!"`, so `register("shift+1")` would never match the actual event spec `"shift+!"`.
- **Fix:** added `eventKeyName()` helper that detects `Digit0–Digit9` / `Numpad0–Numpad9` via `e.code` when Shift is held and normalizes back to the base digit. Registrations like `"shift+1"` now match predictably across keyboard layouts.

### Changed

#### Keyboard remap (NVDA-friendly)
- **Removed** `Ctrl+R` (NWR toggle, page-reload conflict), `Ctrl+Alt+←/→` (volume target cycle, NVDA table-nav conflict), `Ctrl+↑/↓` (volume nudge), `1` and `2` scene-jumps (current / local radar — repurposed for volume).
- **Added** `0` toggle NWR, `1`/`Shift+1` music volume up/down, `2`/`Shift+2` Weather Radio volume up/down.
- **Retained** `3`/`4`/`5` scene jumps for hourly/extended/alerts. Tab/Shift+Tab still cycles through every scene including current and radar.

## [0.9.2] — 2026-04-15

NOAA Weather Radio keyboard shortcuts.

### Added

- **`Ctrl+R`** toggles NOAA Weather Radio on/off. When turning on, announces the active call sign and station ("Weather Radio on. KEC49, Buffalo NY."). If no station is configured, prompts the user to open Settings.
- **`Ctrl+Alt+←` / `Ctrl+Alt+→`** cycle the selected volume bus between Music and Weather Radio. Each press announces "{label} volume selected, currently NN percent."
- **`Ctrl+↑` / `Ctrl+↓`** raise/lower the selected volume bus by 5%. Each press announces the new percentage. Clamps at 0% / 100%.
- **README** keyboard table + new "How to use it" section under NOAA Weather Radio with full keyboard reference.

## [0.9.1] — 2026-04-15

NOAA Weather Radio live streaming + mnemonic startup fix.

### Added

#### NOAA Weather Radio (NWR) live stream
- **`NwrPlayer` service** (`src/audio/NwrPlayer.ts`) — streams the weatherUSA Icecast feed (`https://radio.weatherusa.net/NWR/{callSign}.mp3`) for any NWR transmitter call sign. Plays in the background regardless of which scene is active. MP3 32 kbps mono, public-domain US government audio.
- **Dedicated `radio` bus** in `AudioMixer` alongside music + voice. Independent volume control via `setRadioLevel()`. NWR is intentionally NOT ducked by voice narration — real-time weather information should remain audible alongside the narrator.
- **Reconnection logic** — exponential backoff (2s → 4s → 8s → 16s, cap 30s) on stream error/stall/end. Generation counter prevents stale timer callbacks after switching call signs.
- **Station directory** (`src/audio/nwrStations.ts`) — 60 major-metro NWR stations with city, state, frequency. Powers the autocomplete in Settings; user can type any call sign manually. `suggestCallSignForPlace()` fuzzy-matches the user's home favorite location.
- **Settings additions:** `nwrEnabled`, `nwrCallSign`, `nwrVolume`, plus a new `musicVolume` slider so music level is finally user-adjustable. Defaults: NWR off, volume 0.5; music volume 0.6 (matches old hardcoded default).
- **Settings UI:** new "NOAA Weather Radio" fieldset with enable toggle, call-sign input with `<datalist>` autocomplete, volume slider. Music volume slider added to the Audio fieldset.

### Fixed

#### Mnemonic startup cutoff
- **Root cause:** `App.tsx` audio-unlock fired `clips.play("mnemonic")` while the AudioContext was still transitioning from `suspended` to `running`. `MediaElementAudioSourceNode` produced silence until the context became live, truncating the perceived clip. Fix: wrap the mnemonic play in an async block that awaits `ctx.resume()` first.

### Notes

- **Legal:** NWR audio is US government public domain; FCC permits rebroadcast within 1 hour of receipt (47 CFR 73.1207). EAS Attention Signals embedded in the stream are passed through as-is — this app is a pass-through, not an EAS originator. We do NOT synthesize EAS tones (existing `AlertTones.ts` uses non-EAS chimes). 47 CFR Part 11 prohibits EAS tone simulation outside genuine alerts.
- **Stream provider terms:** weatherUSA streams are intended for direct end-user listening. Pass-through player connecting user to stream = fine. Recording/redistribution = not fine.
- **CORS:** The weatherUSA Icecast server returns `Access-Control-Allow-Origin: *`. If a future provider blocks CORS, Electron's `webRequest.onHeadersReceived` can inject the header for `radio.weatherusa.net`.

## [0.9.0] — 2026-04-15

Era-authentic theme splits, broadcast-referenced layouts, legacy era research.

### Added

#### Weatherscan three-era split
- **`weatherscan-local`** (1999–2003), **`weatherscan-v1`** (2003–2005), **`weatherscan-v2`** (2005–2022) replace the single `weatherscan` theme. Each has era-scoped backgrounds, typography, and music pool. Migration in SettingsStore: `weatherscan` → `weatherscan-v1`.

#### WeatherStar 4000 two-era split
- **`ws4000-v1`** (2001–2004) and **`ws4000-v2`** (2005–2009) replace the single `ws4000` theme. Verified against user-supplied broadcast stills (`docs/reference/ws4000/`). Migration: `ws4000` → `ws4000-v2`.
- **`extendedStyle: "3-day"`** new union value. WS4000's Extended Forecast confirmed as 3-day graphical (Feb 1991 redesign), not 5-day. Narration clips reuse the "5-day" phrasing bucket via coercion in `App.tsx`.
- **v2 frame CSS** — orange-to-purple gradient background, floating cyan-glow content pane with drop shadow under `body[data-theme="ws4000-v2"]`.

#### Legacy era research documentation
- **`docs/legacy-eras.md`** — comprehensive per-era layout reference for WS3000, WS4000, WSJr, IS1, IS2 (HD + Jr). Scene-by-scene layouts, chrome descriptions, asset inventories, confirmed vs unverified facts with source citations.
- **`docs/reference/`** — scraped broadcast stills from Wikipedia, TWC Classics, HandWiki, EverybodyWiki (~20 IS1 scenes, 1 WS3000 CC, 12 WS4000 stills). Plus `README.md` index.
- **`docs/reference-capture-plan.md`** — URL list and scene checklist for manual browser capture of remaining gaps.
- **`scripts/scrape_page_images.py`** + **`scripts/scrape_batch.sh`** — automated broadcast-stills scraper (handles srcset, skips Cloudflare challenges, writes manifest per source).

### Changed

- **WSJr reclassified** — research confirmed WSJr is a WS3000 layout with WS4000 fonts, not a WS4000 variant. `THEME_CORE_SCENES["wsjr"]` no longer includes `radar`. Theme comments updated. Narrator default flagged as unverified.
- **IS1 typography corrected** — `intellistar1` display/LED/small font stacks changed from Akzidenz-Grotesk to Interstate (IS1 launched with Interstate in Feb 2003 per Wikipedia/HandWiki).
- **Assets gitignored** — `assets/*` added to `.gitignore` with `!assets/.gitkeep` to preserve the directory. `src/audio/data/` remains tracked (manifests are code). Previous comment about assets being committed intentionally has been replaced.
- **Default theme** changed from `ws4000` to `ws4000-v2` in `DEFAULT_SETTINGS`.

### Documentation
- **README** updated: ten themes (from seven), 3/5/7-day Extended note, assets-gitignored note.
- **TODO** refreshed with v0.9 items and legacy era research tasks.
- **`docs/weatherscan-eras.md`** updated with implementation checklist status.

## [0.8.1] — 2026-04-14

Asset cleanup, mnemonic cutoff fix, per-scene backgrounds, HD WEBP icon pools, prefers-reduced-motion fallback, and small typography wiring.

### Fixed

- **Mnemonic cutoff regression.** `App.tsx` audio-unlock could call its `start()` handler twice when `ctx.resume().then(start)` raced with the keydown / click listener — both calls passed the `if (!audioStarted)` guard because React state is async, and the second `services.clips.play("mnemonic")` routed through `PhraseSequencer.playOne()` which stops the in-flight playback. Replaced the state guard with a synchronous `audioStartedRef` so the first call wins idempotently.

### Added

#### Reduced-motion icon fallback
- **`useReducedMotion()` hook** in `WeatherIcon.tsx` watches `prefers-reduced-motion: reduce` and switches mapped conditions to static PNGs from `/assets/icons/stills/`. ~22 conditions covered; unmapped conditions transparently fall back to the GIF pool. Fuller coverage available in `/assets/icons/stills/{mv,wxl}/` (TWC code naming) — wiring those is a follow-up.

#### Per-scene WeatherStar 4000 / WS Jr backgrounds
- **`getSceneBackground(themeId, sceneId)`** in `backgroundCatalog.ts` returns a per-scene `BackGround*.png` template. WS4000 maps 17 scenes (current → `BackGround1`, extended → `BackGround2`, temptrend → `BackGround1_1_Chart`, radar → `BackGround5`, etc.); WSJr maps 7 core scenes.
- **Scene-change effect in `App.tsx`** updates `--ws-bg-image` whenever a per-scene mapping exists. Other themes (IS1/IS2/WSXL/Weatherscan) continue to use rotating pools or fixed frame backgrounds.

#### HD WEBP icon pools
- **`iconResolution: 28 | 42 | 68`** optional field on `ThemeDef`. When set, `WeatherIcon` routes through `/assets/icons/{NN}x{NN}/` for conditions in the new `WEBP_MAP` (28 conditions, includes tornado / tropicalstorm / hail not present in the GIF pool).
- **WeatherStar XL → 42×42**, **IntelliStar 2 / 2 Jr HD → 68×68**. Other themes unchanged. Unmapped conditions fall back to the existing GIF pool at `theme.iconSet`.

#### LDL section icon
- **`leadIconName` prop** on `LdlCrawl`; new `TINY_MAP` (15 condition keys → TWC code stems). When supplied, renders the `_Xsm.png` from `/assets/icons/tiny/` next to the "NATIONAL" label.
- **`App.tsx` derives the LDL icon** from the latest current-conditions observation via `chooseIcon()`, threading it through `WeatherscanFrame` → `LdlCrawl`.
- New **`.ws-ldl-icon`** CSS rule (18×18, contained, flex-aligned).

#### Orphan font wiring
- **Star4000 Extended** added as a fallback in the `--ws-font-display` stack on `ws4000` and `wsjr` — was declared in `weatherscan.css` but no theme referenced it.
- **akkopro-light** promoted to primary in `intellistar1.--ws-font-small` (with AkzidenzGroteskBE as fallback) — period-correct IS1 secondary text font.

### Asset cleanup

- **Archived `assets/icons/avi/`** (8.6 GB, 146 raw `.avi` source videos — browsers can't play them) → `D:\AWC-asset-archive\icons\avi\`.
- **Archived `assets/icons/avi-webp/`** (1.9 GB, 146 WebP intermediates of the same set) → archive.
- **Archived `assets/icons/apng/`** (43 MB, 179 APNG duplicates of the active GIF set) → archive.
- **Archived three `assets/themes/` subfolders** (`intellistar1/` 2.4 GB, `intellistar2/` 630 MB, `ws4kp/` 4.9 MB) — third-party source dumps from fan projects (OpenStar / FUN-WeatherStar-4000 / ws4kp) we'd already mined for live assets. Not referenced by code.
- **Restored `assets/themes/weatherscan/` and `assets/themes/intellistar/`** after initial archive accidentally moved live-referenced font and background files (`Frutiger.woff`, `Interstate-*.woff`, `akkopro-light.ttf`, `core_bg.png`).
- **Repo `assets/` reduced from ~19 GB to 5.1 GB.** Total archived: 14 GB. Nothing deleted.

### Documentation

- **`.gitignore` expanded** — covers Python cache, tsbuildinfo, local Claude settings (`.claude/settings.local.json`), and Windows artifacts (`Thumbs.db`, `desktop.ini`). Explicitly preserves `assets/` and `src/audio/data/`.
- **README status bumped to v0.8.1.**
- **TODO refreshed** — six v0.9 prep items checked off; stale "assets should NOT be committed" note removed.

### Known follow-ups

- **Per-theme polish on `.ws-hero` / `.ws-feels` / `.ws-trend` / `.ws-almanac` / `.ws-travel` / `.ws-narrative`** still pending (v0.9 main item).
- **Regional Forecast scene** still pending (v0.9 main item) — Amy's held `Local-RegionalForecastConditions.wav` waiting; Chandler has 32 `rf/*` clips ready; `regional-i1/` icon pool waiting.
- **Time-of-day weighted scheduler** still pending (v0.9 main item).
- **Full reduced-motion still coverage** via `stills/{mv,wxl}/` (TWC code naming → condition-key map).
- **Per-scene backgrounds for non-WS themes** (IS1 / IS2 / WSXL each used scene-specific backdrops too).
- **WeatherIcon "no-data" fallback** when neither GIF nor WEBP exists for a condition (currently always serves `No-Data.gif`).

## [0.8.0] — 2026-04-14

Theme consolidation, authentic era layouts, grid navigation, era-correct logos, fan-sourced assets, and a complete documentation refresh.

### Added

#### Authentic era logos
- **TWC logo** (post-2005 square mark) rendered top-left of the header on Weatherscan, WSXL, IntelliStar 1, and IntelliStar 2 HD themes — era-authentic placement. WS3000 / WS4000 / WSJr intentionally do not show the TWC mark (local Star units never rendered it on-air; the network overlay did).
- **IntelliStar wordmark** replaces the "AWC · LIVE" corner bug on IS1 / IS2 themes.
- **NOAA seal** appears as a data-source attribution strip on the Alerts scene (not broadcast-authentic, but authentic to the data source).
- Assets sourced from the MIT-licensed `mewtek/OpenStar` fan project, placed under `assets/logos/{twc,noaa,intellistar,ldl}/`.

#### Lower Display Line (LDL) crawl
- **`LdlCrawl` component** (`src/ui/weatherscan/LdlCrawl.tsx`) renders a persistent bottom crawl on eras that historically ran one: Weatherscan, WSXL (post-2005), IntelliStar 1, IntelliStar 2 HD / Jr HD. WS4000-family themes keep the hotkey status bar.
- Cycles airport delays + closures (pulled live from the FAA NAS Status feed), scrolling seamlessly with an `aria-hidden` animated strip. AT users get a `sr-only` static `<ul>` of the same items — no chasing motion.
- **Authentic LDL strip template** (`assets/logos/ldl/LDL.png`) — black gradient bar with rounded logo-nub cutout on the right, sized to fit the viewport.
- **Per-theme LDL label color + typography:** cyan for IS1/IS2, gold for WSXL, warm yellow for Weatherscan.
- Respects `prefers-reduced-motion: reduce` — marquee freezes and the strip wraps as plain text.

#### WSXL cloud wallpaper
- **Authentic blue-sky cloud photography** (`assets/backgrounds/weatherstarxl-clouds/`) — two images rotated randomly on theme apply. Replaces the previous IS1 city-gradient reuse that was a mismatch for WSXL's post-2005 graphics package.
- Frame overlay softened from 95% dark crush to 55% so the sky actually shows through.

#### Grid navigation
- **`useArrowGrid` hook** (`src/a11y/useArrowGrid.ts`) — 2-D arrow navigation for scenes laid out as columns × rows. Left/right walks columns, up/down walks rows, Home/End jump to row ends.
- **`useArrowList` kept** for linear scenes (Alerts, Airport Delays, Local Forecast narrative).

#### Era-authentic columnar Extended Forecast
- **`ExtendedForecastView` rewritten** as a CSS Grid (5 or 7 columns depending on era). Each column stacks day label / weather icon / short conditions / hi or lo temp — the authentic TWC Local on the 8s layout every Star unit used.
- **Per-theme grid styling** in `weatherscan.css`:
  - WS3000: text-only cells, no icons, cool blue/white
  - WS4000 / WSJr: orange-framed blue gradient panels, LED temp values
  - WSXL: translucent dark panels over the cloud wallpaper, gold Akzidenz headers with 2px drop shadow
  - Weatherscan: deep-navy rounded panels with cyan accent, Frutiger throughout
  - IntelliStar 1: blurred glass panels over city gradients, amber highs / pale-blue lows
  - IntelliStar 2 HD: larger HD glass panels with shadow, Frutiger Light, thinner weights

#### Era-authentic columnar Hourly Forecast
- **`HourlyForecastView` rewritten** in the same columnar pattern. Up to 8 hours shown; time + icon + temp + precip chance per column. Inherits the same per-theme styling as Extended.

#### New scene layouts
- **Current Conditions hero** — large icon + 120-px temp + 3×2 readout grid (feels like, humidity, wind, pressure, visibility, dewpoint). Per-era temp rendering: WS4000 yellow-on-blue drop-shadow, Weatherscan thin Frutiger, IS2 HD Frutiger 200-weight.
- **Overnight Forecast hero card** — period header + 100-px low temp + stat strip + narrative panel.
- **Feels Like split panels** — side-by-side Actual vs Feels Like. Feels-Like panel tints blue under wind chill, red under heat index.
- **Temperature Trend** — 4-tile LED readout (Current / High / Low / Trend arrow) + hourly vertical bar chart, each bar walkable via arrow grid.
- **Almanac sun/moon 2-column grid** — Sun cells (sunrise/sunset/day length) left, Moon cells (phase/illumination) right. Grid-nav walks L/R between panels and U/D between rows.
- **Travel Cities 3-column table** — name | temp+icon | conditions. L/R walks columns, U/D walks between cities.
- **Weekend Forecast** reuses the Extended columnar grid (same CSS, same pattern).
- **Local Forecast** rebuilt as a large-text narrative panel — period title + big temp + detailed NWS text, walked via up/down through periods.

#### Era-correct severe ticker accessibility
- **`sr-only` static `<ul>`** of headlines inside the severe-interrupt ticker — AT users who enter mid-alert can walk the list instead of chasing the marquee.
- **`prefers-reduced-motion: reduce`** freezes the ticker and wraps text normally.
- **Per-theme EAS styling:** WS4000-family orange/Star4000, WSXL gold-bordered maroon, Weatherscan brick-red with white top border, IS1/IS2 subtle red vertical gradient with gold border.

#### FAA parser fix
- **`FaaClient` tag-name bug fixed.** Feed uses `<Name>` inside `<Delay_type>`; old parser looked for `<Delay_type_name>` and classified every row as "other" with no delay minutes.
- **Closure rows now handled.** New `closureStart` / `closureReopen` fields populated for `Airport Closures` entries (which have `<Start>` / `<Reopen>` but no `<Min>/<Max>/<Avg>`).
- **`AirportDelaysScene` sorts closures to the top** via synthetic weight; view and speech both render "XXX closed, reopens …" instead of "— min".

### Changed

#### Theme consolidation (7 themes, down from 10)
- **Retired `classic90s`** — was a soft duplicate of WS4000 (same fonts, same scene order, only different accent color). Users on this theme auto-migrate to `ws4000` via `SettingsStore.load()`.
- **Retired `intellistar2jr` as a distinct theme.** Consolidated into `intellistar2` labeled "IntelliStar 2 / 2 Jr HD" — same fonts (Frutiger), same scene order, same narrator. IS2Jr's 56 AMHQ blur backgrounds are folded into the IS2 rotation pool (310 images total). Users migrated to `intellistar2`.
- **Retired `highcontrast` as a theme.** It was never a TWC hardware unit. The `highContrast` boolean setting remains as an accessibility CSS overlay that can layer on top of any theme. Users on the retired theme migrate to `weatherscan`.
- `THEME_EXCLUDED_SCENES` introduced: IS2 excludes the standalone Airport Delays scene because IS2 HD never ran one (airport data lived in the LDL).

#### Keyboard remap
- **Scene switch moved from `←` / `→` to `Tab` / `Shift+Tab`.** Arrow keys now freed for per-scene grid/list navigation. Existing scene-jump (`1`–`5`), pause (`Space`), modals (`,` / `?`), favorites (`M`), map (`N`), and silence (`Esc`) unchanged.
- Startup announcement, `aria-label` on the stage, and the status-bar hints all updated to the new model.

#### Palette corrections against reference
- **WS4000:** `--ws-accent-warm` `#ffd24d` → `#ff9933` (the iconic saturated 1990-era TWC orange, confirmed via fandom.com/wiki/WeatherStar_4000).
- **WS3000:** cooled toward period-correct blue/purple with blue-white text (per TWC Archive). Cream text → near-white; amber primary accent → cool-white; LED amber kept for legibility.

#### TWC alert-bar red
- Authentic `#ae1d0b` brick-red extracted from the MIT-licensed IS1-era fan emulator replaces the earlier `#cc2200` default for the severe ticker background. Per-theme overrides tint further.

### Fixed

- **Airport Delays scene showed empty/mis-categorized data** — tag-name mismatch in XML parser, now fixed (see `FaaClient` above).
- **AWC logos folder had an orphaned `noaa.gif`** — unused in source. Superseded by the transparent NOAA PNG on the Alerts scene.
- **Severe ticker had no static AT equivalent** — now carries both a decorative animated strip and a `sr-only` list.

### Removed

- `classic90s` theme (migrated to `ws4000`).
- `intellistar2jr` theme (merged into `intellistar2`).
- `highcontrast` theme (kept as boolean overlay only).
- Per-theme gradient backgrounds on `.ws-ldl` that were clobbering the authentic LDL strip image.

### Documentation

- **README rewritten** for v0.8: new keyboard model, consolidated theme roster, scene layout list, fan-asset attribution, IP notice, link to user guide.
- **New `USER_GUIDE.md`** — first-run setup, keyboard primer, theme + scene walkthrough, settings tour, assets setup, troubleshooting.
- **`docs/architecture.md` expanded** with LDL crawl pipeline, grid navigation hook, theme consolidation rationale, scene layout patterns, fan-asset sourcing.
- **`TODO.md` refreshed** — completed items marked, per-theme CSS polish on remaining scene classes queued.

## [0.7.0] — 2026-04-14

Era alignment, narrator polish, severe-tone wiring, three new themes, and two new scenes.

### Added

#### Era-aware Extended Forecast
- **`ThemeDef.extendedStyle`** (`"5-day" | "7-day"`) and **`ThemeDef.extendedTitle`** on every theme. WeatherStar 4000 / WeatherStar Jr / 1990s Classic / WeatherStar 3000 use `5-day` with title "Extended Forecast"; Weatherscan, IntelliStar 1/2/2Jr, WeatherStar XL, and High Contrast use `7-day` with authentic titles ("7-Day Outlook", "Week Ahead").
- **`NarratorClipDef.eras`** — each scene-intro clip can declare which era(s) it fits. `pickSceneIntro(narrator, sceneId, era)` filters the pool accordingly. AJ's `extended` pool split: "Your/Our extended forecast" tagged `5-day`, all "7-Day Outlook" / "Week Ahead" variants tagged `7-day`. JC's 3 extended intros all tagged `7-day`.
- **`SceneContext.themeId`** — scenes now see the active theme and adjust accordingly. `ExtendedForecastScene` slices NWS periods to 10 (5-day) or 14 (7-day) and sets its own title from the theme. `composeExtendedForecast` takes `era` + `title` params and threads them through.

#### Three new themes
- **WeatherStar 3000** (`ws3000`) — pre-WS4000, late-80s. Star3000 fonts, orange-on-blue palette, 5-day Extended Forecast, no radar/hourly scenes (authentic to the hardware). Defaults to the new `silent` narrator (no local voiceover existed for the 3000).
- **WeatherStar Jr** (`wsjr`) — 1997-2003 lightweight WS for smaller cable systems. StarJR fonts, WS4000-style scene loop, AJ narration (era-correct).
- **IntelliStar 2 Jr** (`intellistar2jr`) — 2013+ scaled-down IS2. Helvetica, Chandler narrator, modern TWC palette. Pulls backgrounds from the 56-image `intellistar2jr/AMHQ` library (new `I2JR_BACKGROUNDS` set in `backgroundCatalog.ts`).
- `@font-face` registrations for `StarJR` / `StarJR Large` / `StarJR Small` and `Star3000` / `Star3000 Large` / `Star3000 Small` added to `weatherscan.css`.

#### Two new scenes
- **Traffic scene** (`TrafficScene` + `TrafficView`) — always renders the unavailable placeholder (no free public traffic API fits the Weatherscan "local trip times" granularity). Narrator intros for AJ/Amy continue to play if the user enables the scene.
- **Airport Delays scene** (`AirportDelaysScene` + `AirportDelaysView`) — fetches the FAA's public NAS Status XML feed (`https://nasstatus.faa.gov/api/airport-status-information`), parses `Delay_type` groups into a flat `AirportDelay[]` (ground delays, ground stops, arrival/departure, closures), sorts worst-delay first, renders in the standard list view. 5-minute cache. Fetch failures fall through to the unavailable placeholder.
- **Shared `SceneUnavailable` component** (`src/ui/scenes/SceneUnavailable.tsx`) + new `.ws-unavailable*` CSS — consistent placeholder UI across themes. Used by Traffic and Airport Delays; existing Overnight/Weekend views continue to use inline styling.

#### Silent narrator
- New `silent` narrator id for eras that predate voice overlay (WS3000). Empty `sceneIntros`, all `hasX=false` — every scene falls through to TTS/NVDA. Selectable from the narrator dropdown for any theme.

#### Severe-alert audio wiring
- **NWS 4-beep warning tone** wired. `assets/sounds/severe_weather_tone.wav` (previously mapped to the dead `alert_tone` intent) is now mapped to `warning_beep` and plays via `services.clips.play("warning_beep")` on alert detection.
- **`getSevereAlertIntroClips`** helper in `PhraseComposer` — routes severe-alert opening sequences per narrator. AJ: `[4-beep tone, spoken warning]`. JC: tier-based `[N_Beep.wav, N_EVENT.wav]` from `assets/narration/Jim Cantore/Crawl audio/` (tier 4 for tornado/severe thunderstorm/flash flood/flood/extreme wind; tier 2 for hurricane/blizzard/ice storm/tsunami/earthquake; tier 1 fallback).
- **`pickSevereAnnouncementClip` refactored** to route through the semantic registry via `Sem.named("alert_tornado")` etc., eliminating duplicate hard-coded severe clip paths.
- AJ `AJ_NAMED_MAP` severe entries switched from the unverified `severe/*` folder to the verified `VocalLocal/Default_Phrases_Severe/TOR001 / SVR001 / FFW001.wav` set (single canonical source per intent).

#### JC period coverage
- **`JC_PERIOD_MAP` gained** `MON_NIGHT`..`SUN_NIGHT` (pointing to `Vocal Local/Periods2/Monday_Night.wav` etc.) plus `TODAY` and `TONIGHT`. JC now speaks the day-name-night label on extended/weekend night periods and announces "today"/"tonight" on screens where he previously stayed silent.
- **`AJ_PERIOD_MAP` gained** `MON_NIGHT`..`SUN_NIGHT` using the existing `MON7.wav` ("on Monday night.") family — AJ was silent on weekday-night periods before.
- **`AFTERNOON` PeriodKey** added for both narrators (`AFTERNOON1.wav` = "this afternoon.") — closes the known TTS-fallback gap for NWS's "This Afternoon" period name.

#### "And on …" closing period clips
- Final-period swap in `getPeriodClip` — when `isLast=true` the clip for AJ or JC is switched to the `*4.wav` ("and on Monday.") or `*5.wav` ("and Monday night.") variant so the extended/weekend forecast closes naturally instead of trailing off on a bare day name.

### Changed

#### Weekend Forecast intro
- New `weekend` sceneIntros slot for AJ + JC so the scene no longer falls back to the 7-day outlook intro. AJ: `VocalLocal/Periods2/WEEK3.wav` = "heading into the weekend." JC: `Vocal Local/Periods2/WEEKEND2.wav` = "This weekend."
- `composeWeekendForecast` prefers the `weekend` intro and falls straight to TTS if missing (no more shared-with-extended intro pool).

#### Extended Forecast narration
- Group-phrase summary clip **removed** from `composeExtendedForecast`. The old "On Wednesday, we'll see rain" intro played before the per-period rundown, which announced a future day before "Today" — sounded like the days were swapped. Per-period narration now plays cleanly without the pre-amble.

#### Mnemonic startup
- Scheduler now waits for the three-bell TWC mnemonic to finish before starting the scene loop. New `mnemonicDone` state in `App.tsx`; `services.clips.play("mnemonic").finally(() => setMnemonicDone(true))` gates the scheduler-start effect. Previously the first scene-change effect called `sequencer.stop()` mid-jingle and cut the mnemonic.

#### Polling tone
- Alert-polling code in `App.tsx` simplified: instead of playing one of four narrator-specific spoken clips on alert detection, it plays a single `warning_beep` attention tone. The full per-narrator announcement sequence is handled by the scene-change `composeAlerts` path.

#### Amy Bargeron audit
- Her 9 preserved Weatherscan clips re-verified against the scenes she actually narrated. `Local-RegionalForecastConditions.wav` was previously mapped to `extended` — it's actually for the Weatherscan Regional Forecast scene (nearby-cities map), not the 7-Day Outlook. **Removed** that mapping; Extended now falls to TTS for Amy. Clip preserved in the library for when a dedicated Regional scene is added. All other mappings (current, radar, hourly, localForecast, traffic, airport, allergy) verified correct.

### Fixed

- **Airport Delays endpoint.** Initial wiring used `soa.smext.faa.gov/asws/api/airport/delays` which has been retired (DNS no longer resolves). Rewrote `FaaClient` to use the live `https://nasstatus.faa.gov/api/airport-status-information` XML feed with a browser-native `DOMParser`. Every fetch was silently failing → scene always showed the unavailable placeholder; now it shows real delay data when the FAA reports any.

### Removed
- `alert_tone` NamedIntent (never returned by `pickAlertTone`, replaced by `warning_beep`).
- `AJ_VOCALLOCAL_BASE` import in `PhraseComposer.ts` (no longer needed after the severe-clip registry refactor).
- Orphaned hardcoded severe clip paths in `pickSevereAnnouncementClip`.

### Migration notes
- **Asset files left in place but now unreferenced:**
  - `assets/narration/Alan Jackson/severe/*.wav` (3 files, unverified duplicates of `Default_Phrases_Severe/*001.wav`).
  - `assets/narration/Alan Jackson/VocalLocal/Default_Phrases_Severe/TORNADO_DEFAULT.wav` / `THUNDERSTORM_DEFAULT.wav` / `FFLOOD_DEFAULT.wav` (the "our area" variants; we use the "your area" TOR001/SVR001/FFW001 set).
  - `assets/narration/Jim Cantore/Weatherscan severe/*.wav` (3 files, duplicates of `Default phrases severe/*001.wav`).
  - Safe to delete when cleaning up.

## [0.5.0] — 2026-04-11

Authentic WeatherStar 4000 visual assets and theme groundwork.

### Added

#### Authentic WeatherStar assets (MIT, from wesellis/FUN-WeatherStar-4000)
- **Star4000 fonts** — 4 TTF + 8 WOFF font files in `assets/fonts/`. `@font-face` declarations in `weatherscan.css` replace Google Fonts as the primary display font. `--ws-font-display` is now `Star4000` (Lato fallback), `--ws-font-led` is `Star4000 Large`, new `--ws-font-small` variable for small labels.
- **41 animated weather GIF icons** in `assets/icons/`. `WeatherIcon.tsx` rewritten to use `<img>` tags with GIF sources instead of inline SVGs. `chooseIcon()` expanded with full coverage: thundersnow, scattered variants, freezing rain + sleet combos, wintry mix, smoke, all moon phases, blowing snow, snow-to-rain transitions.
- **66 background images** in `assets/backgrounds/`. Classic blue gradient with orange header bar (`BackGround1.png`) set as default frame background via `background-image: cover`. Multi-panel layouts (3-column forecast, full-width radar) available for future scene-specific backgrounds.
- **Logos** in `assets/logos/` — WeatherStar corner badge, NOAA logo, app icons.
- **Travel city data** — `assets/data/travelcities.js` (25 cities), `regionalcities.js` (170+ cities), `stations.js`. New `src/core/places/TravelCities.ts` exports typed travel city data with `travelCityToPlace()` converter for the future Travel Cities scene.

### Changed
- **WeatherIcon** is now GIF-based (was inline SVG). The `IconName` type is now a plain string keyed to GIF filenames. All scene views that use `chooseIcon()` get animated icons automatically.
- **Font loading** — dropped the VT323 Google Font import. Star4000 fonts load locally, Lato still loads from Google Fonts as a fallback.

### Removed
- Tested and discarded 75 smooth jazz MP3s from the WeatherStar repo (quality was poor).

## [0.4.0] — 2026-04-11

The severe weather experience — bringing the classic Weatherscan alert behavior to life.

### Added

#### Severe weather interrupt system
- **Alert interrupt with orange visual takeover.** When an Extreme or Severe NWS alert arrives, the app now preempts the normal scene cycle: auto-jumps to the Alerts scene, turns the entire background orange (deep burnt orange gradient with pulsing red alert banner), and plays the alert tone. The `SceneScheduler` gains `interrupt(sceneId)` and `clearInterrupt()` methods that suspend/resume the normal cycle, remembering where it left off. The interrupt clears automatically when no severe-level alerts remain active.
- **Scrolling severe weather ticker.** During a severe interrupt, the bottom status bar is replaced by a scrolling text crawl (CSS animation, `aria-hidden`) showing alert headlines and affected areas separated by `///`. Mimics the classic Weatherscan orange ticker bar. When the interrupt clears, the normal hotkey hint bar returns.
- **Bundled alert tone option.** New setting: "Use bundled severe weather alert tone" — when enabled, plays `Severe Weather Alert tone.mp3` from the Alan Jackson clip library via `ClipLibrary.playSrc()` instead of the synthesized `AlertTones.playWarning()` chime. Default remains synthesized (legal safety around FCC-regulated EAS signal). The setting appears in the Audio fieldset of the Settings panel.

#### Visual changes during severe interrupt
- Frame background switches to `#8b3000 → #cc4400 → #993300` gradient (Weatherscan orange)
- Alert banner text changes to "SEVERE WEATHER ALERT" in white on pulsing red
- Stage area gains orange side borders
- All accent colors shift to orange family (`#ff6600`)
- Bug corner text shifts to orange

### Changed
- **Alert polling** now builds ticker text from severe alerts, tracks severe vs non-severe separately, and triggers/clears scheduler interrupts based on alert severity.
- **`SceneScheduler`** extended with `interrupt()`, `clearInterrupt()`, `isInterrupted()`. The `SchedulerEvent` type now includes an `interrupted: boolean` field.
- **`Settings` type** gains `useBundledAlertTone: boolean` (default `false`).
- **`WeatherscanFrame`** accepts new `severeInterrupt` and `tickerText` props. When `severeInterrupt` is true, applies the `ws-severe` CSS class for the orange takeover and renders the ticker instead of the status bar.
- NWS User-Agent bumped to `AccessibleWeatherCenter/0.4`.

### Fixed
- **CCSH1801.mp3 transcription.** Whisper had transcribed this as "light sleep" — corrected to "light sleet" in `clip_manifest.raw.json`, `clip_manifest.categorized.json`, and `clip_manifest.review.txt`.

### Documentation
- **`TODO.md`** reorganized: completed items marked, new v0.4/v0.5 sections, severe weather features added to backlog.
- **`docs/architecture.md`** expanded with Storm detection & tracking, Dual-tier alert system, and Audio pipeline sections.
- **`docs/weatherscan-flavors.md`** updated: Local Radar marked as v0.3, Severe Weather Alert marked as v0.4 (partial), implementation status list updated.
- **`docs/clip-schema.md`** alert tones section remains accurate (documents the synthesized-vs-bundled tradeoff).

## [0.3.0] — 2026-04-11

User-reported bugs and UX gaps from first hands-on testing with NVDA.

### Fixed
- **Music restarted on every scene change.** `MusicPlayer` rewritten as a continuous shuffle queue: one persistent shuffled track list, advance to next on track-end (or skip), reshuffle when the queue empties. App.tsx no longer calls `playMood` on scene change — music is now fully independent of the scene loop, exactly like the original Weatherscan. Mood-based selection is gone; if the user wants per-scene mood later it can come back as a *next-track-after-current* preference rather than as an interrupting switch.
- **Up/down arrows did nothing in scene mode.** New `useArrowList` hook in `src/a11y/useArrowList.ts`. Each scene view exposes its content as a flat array of items (forecast periods, hours, conditions cells, alerts, precip windows) and the hook installs Up/Down/Home/End handlers that walk the list and announce the focused item. Resets to "no item focused" on scene change so the scene's own narration runs first.
- **Up/down did nothing in Places mode with one place.** Now the user has multiple default places — Greeneville (home), Knoxville, Asheville, Johnson City, Bristol, Kingsport, Pigeon Forge — so there's content to walk. Place picker UI for adding more is still on the v0.4 backlog.

### Added
- **`role="application"` on the stage.** `WeatherscanFrame` marks the stage with `role="application"` and an explicit `aria-label` so NVDA stays in screen-reader focus mode automatically. Users no longer need to manually toggle browse vs focus mode each session.
- **Visible help dialog.** `src/ui/semantic/HelpDialog.tsx` is a real modal listing every shortcut from the `KeyboardRouter`, grouped by category, with `aria-modal="true"` and Esc-to-close. Opened by `?` (replaces the previous read-aloud-only behavior).
- **Status hint bar.** `WeatherscanFrame` now renders a bottom strip with hotkey hints (`← → scenes`, `↑ ↓ items`, `1–5 jump`, `M map`, `Space pause`, `, settings`, `? help`, `Esc silence`). Decorative — `aria-hidden="true"` — but immediately discoverable for sighted users.
- **AnnouncerContext.** `src/a11y/AnnouncerContext.ts` provides the announcement queue to deeply-nested scene views without prop-drilling. `App.tsx` wraps the tree.
- **Local Radar scene** (`src/core/scenes/scenes/LocalRadarScene.ts` + `src/ui/scenes/LocalRadarView.tsx`). First-pass text-based radar that uses the NWS hourly forecast to group upcoming hours into precipitation windows and produce a plain-language summary like *"Heavy rain expected in about 2 hours, 65 percent chance."* Each window is walkable with up/down. When the RainViewer pixel sampler lands in v0.4, the scene's data shape stays the same — only the prepare step changes. Wired into the scheduler as the second scene (after Current Conditions) and added to the Settings flavor toggles.
- **Per-flavor jump shortcuts re-numbered.** `1` Current, `2` Radar, `3` Hourly, `4` Extended, `5` Alerts.
- **`Ctrl+→` skips to the next music track.** With announcement.
- **Better startup announcement.** Now explicitly tells the user about left/right (scenes), up/down (items), M (map), comma (settings), question mark (help). No more guessing what does what.
- **Better Places mode entry announcement.** Explains place count, what arrows do, how to exit.

### Changed
- **Decorative bits hidden from screen readers.** The clock, the bug, the alert banner emoji, and the bottom hint bar are all `aria-hidden="true"`. The aria-live announcer remains the single source of truth for what assistive tech reads.
- **`PlacesStore.defaultPlaces()`** now seeds 7 cities instead of 1.
- **Scene jump shortcuts** moved from `1`–`4` to `1`–`5` to make room for the new Local Radar scene at position 2.

## [0.2.0] — 2026-04-11

### Added

#### Asset pipeline
- `vite.config.ts` — new `serveAssetsPlugin` middleware so the project-root `assets/` directory (which is too large to copy under `public/`) is served at `/assets/*` in dev. Production prod-time serving via Electron protocol is still on the TODO list.

#### Music
- `src/audio/manifests/musicCatalog.ts` — full hand-curated catalog of all 80 bundled music tracks (41 Weatherscan in-house jazz instrumentals + 39 named Trammell Starks "Music for Local Forecast" tracks across 3 disks). Each Trammell Starks track is mood-tagged from its title; the unnamed jazz tracks share a generic `ambient`/`weatherscan`/`any` mood pool.
- `src/audio/MusicPlayer.ts` — rewritten to load from the catalog, support master enable/disable, and auto-advance to a fresh same-mood track when one finishes (instead of looping the same song forever).

#### Voice clips (Alan Jackson library, 682 files)
- `src/audio/manifests/clipSchema.ts` — schema-aware resolver that maps the WeatherStar/Weatherscan voice library filenames to semantic intents *without renaming files*. Handles:
  - Numeric files `1.mp3`..`139.mp3` (positive temperature readings)
  - `M1.mp3`..`M99.mp3` (negative temperature readings)
  - `Zero.mp3` / `Zeros.mp3` / `1s.mp3` (special number cases)
  - `CC_INTRO1.mp3` (current-conditions intro)
  - `CC###.mp3` base condition codes with a confidence-tagged lookup table (`CC400`/`CC402` confirmed by user, others marked `guess`)
  - `CC####.mp3` / `CCEF####.mp3` / `CCSH####.mp3` (raw filename access for the verifier and the composer)
  - Named conditions: `CCDUST`, `CCSAND`, `CCSNOW`, `CCTHUNDER`, `CCSHOWERS`, etc.
  - Special files: `Mnemonic.mp3`, `Severe Weather Alert tone.mp3`, `National weather service tone test.mp3`
  - Every entry carries a `confidence` flag (`confirmed` | `likely` | `guess`) so the composer can decide whether to use a clip or fall back to TTS.
- `src/audio/PhraseComposer.ts` — composes ordered narration scripts from structured scene data. v0.2 ships `composeCurrentConditions(observation, placeName)` which produces:
  ```
  CC_INTRO1 → numbered temp clip → matched CC condition clip → TTS tail (wind/humidity/pressure)
  ```
  with a `guessConditionCode()` helper that maps NWS free-text condition strings to the CC code family.
- `src/audio/PhraseSequencer.ts` — plays a `PhraseScript` end-to-end through the mixer's voice bus, ducking music for the duration. Honors a confidence threshold; segments below the threshold (or with no clip at all) fall through to TTS for that segment only.
- `src/audio/ClipLibrary.ts` — rewritten to be a thin wrapper around `clipSchema.getNamedClip()`. Old hardcoded manifest is gone.

#### Alert tones
- `src/audio/AlertTones.ts` — synthesizes alert chimes via Web Audio oscillators so we never bundle the FCC-regulated EAS Attention Signal:
  - `playNwr1050()` — public-domain NOAA Weather Radio 1050 Hz tone with envelope
  - `playAdvisory()` — three-note rising chime for Minor / Moderate alerts
  - `playWarning()` — four-note urgent chime for Severe / Extreme alerts

#### Settings + per-flavor toggles
- `src/core/settings/SettingsStore.ts` — reactive settings store backed by `localStorage`. State includes per-flavor enable map, music master enable, AJ voice enable, clip confidence threshold, TTS voice/rate, high contrast.
- `src/core/scenes/SceneScheduler.ts` — extended with an `isEnabled` predicate so disabled flavors are skipped during normal next/prev cycling. The predicate can be replaced at runtime via `setEnabledPredicate()`, which `App.tsx` wires to the settings store so toggling a flavor in the panel takes effect immediately.
- `src/ui/settings/SettingsPanel.tsx` — modal settings dialog (opened with `,`) covering:
  - Music master enable
  - AJ voice clips enable + confidence threshold
  - Per-flavor checkboxes for every scene in the cycle
  - High-contrast theme toggle (writes `body[data-contrast="high"]`)
  - Esc to close, focus trap, real ARIA dialog markup

#### Visual upgrades
- `src/ui/weatherscan/weatherscan.css` — switched display font to Lato (SIL OFL) and LED font to VT323 (SIL OFL), loaded via Google Fonts `@import`. Fallbacks preserved.
- `src/ui/weatherscan/WeatherIcon.tsx` — original inline SVG weather icon set (sun, moon, partly-cloudy day/night, cloudy, rain, thunderstorm, snow, fog, wind, unknown). Decorative; semantic labels live in scene views. Includes `chooseIcon(text, isDay)` helper that maps NWS condition strings to icon names.
- `src/ui/scenes/CurrentConditionsView.tsx` — now displays the icon next to the condition text.

#### App wiring
- `src/App.tsx` — major rewrite:
  - Builds the `SettingsStore` and threads it through music, scheduler, and panel
  - Subscribes to settings changes for the music master enable and the flavor predicate
  - On Current Conditions entry, runs `composeCurrentConditions()` and plays the resulting script through `PhraseSequencer`; falls through to plain announcer for other scenes
  - Polls active alerts every 60 s; on a *new* high-severity alert, plays the warning chime; on a new minor/moderate alert, plays the advisory chime; either way the headline is announced assertively
  - New shortcuts: `,` (settings), `Ctrl+M` (mute music), and the existing list still works
  - `Esc` now also aborts the phrase sequencer, not just the announcer

#### Documentation
- `docs/clip-schema.md` — full explanation of the WeatherStar/Weatherscan voice library schema, what's confirmed vs guessed, and how the user can verify entries one at a time.
- `docs/weatherscan-flavors.md` — research notes on the canonical Weatherscan flavor lineup, which ones are implemented in v0.2, which are in the backlog, time-of-day rotation patterns, and music-mood pairings.

### Changed
- `MusicPlayer.defaultMusicManifest` — removed (catalog is the source of truth now).
- `ClipLibrary.defaultClipManifest` — removed.

### Notes
- Music files include spaces and parentheses in their paths. They're URL-encoded via `encodeURIComponent` where needed and the dev middleware decodes them on the way back.
- The `clipSchema.ts` confidence flags are conservative on purpose. If you set the threshold to "Guess" in Settings, every CC*-family file the composer asks for will be played even though many mappings are best-guesses — this is the right setting for verifying clips by ear.
- `App.tsx` no longer hardcodes a User-Agent placeholder; bump the `0.2` string in `buildServices()` if you change the contact info.

## [0.1.0] — 2026-04-11

Initial scaffold. The application boots, fetches live data from the National Weather Service, cycles through scenes, narrates each one, and offers a Places-mode map navigation.

### Added

#### Tooling and shell
- `package.json`, `tsconfig.json`, `tsconfig.electron.json`, `vite.config.ts`, `index.html`, `.gitignore`.
- Electron main process (`electron/main.ts`) with hidden-on-close window, system tray, and `notify` / `minimize-to-tray` IPC handlers.
- Electron preload (`electron/preload.ts`) exposing a context-bridged `window.awc` API.

#### Core (pure TS, no DOM)
- `src/core/types.ts` — domain vocabulary: `Place`, `Observation`, `ForecastPeriod`, `HourlyForecastPoint`, `WeatherAlert`, `RadarFrame`, `RadarCell`, `StormCell`, `PrecipBand`, etc.
- `src/core/weather/NwsClient.ts` — `api.weather.gov` client. Resolves gridpoints, fetches forecasts/hourly/observations/active alerts, normalizes to domain types. Required NWS `User-Agent` header is constructor-injected.
- `src/core/weather/RainViewerClient.ts` — RainViewer manifest fetch, tile URL templating, `buildRadarFrame` helper for sparse cell models.
- `src/core/weather/WeatherService.ts` — facade with simple in-memory TTL caching for observations, forecasts, hourly, and alerts.
- `src/core/radar/IntensityLegend.ts` — single source of truth mapping mm/h → `PrecipBand` → color name → speech. Includes Marshall-Palmer-ish dBZ-to-rate conversion.
- `src/core/places/PlacesStore.ts` — in-memory home/favorites store with subscribe; default home seeded.
- `src/core/scenes/Scene.ts` — `Scene` interface and `RenderedScene` shape (data + speech + cues).
- `src/core/scenes/SceneScheduler.ts` — cycles scenes, holds for `holdMs`, supports pause/resume/next/prev/jump/jumpToId, emits events on every transition.
- Concrete scenes: `CurrentConditionsScene`, `HourlyForecastScene`, `ExtendedForecastScene`, `AlertsScene`. Each produces both visual data and a TTS script.

#### Accessibility
- `src/a11y/TtsService.ts` — `TtsService` interface with a `WebSpeechTts` default. Pluggable for native voices later.
- `src/a11y/AnnouncementQueue.ts` — bridge between intent ("say this") and both TTS + a DOM aria-live region. Modes: `tts`, `live-region`, `both`, `off`.
- `src/a11y/KeyboardRouter.ts` — central shortcut registry with conflict detection, sortable spec normalization, and a `attach()` lifecycle helper.

#### Audio
- `src/audio/AudioMixer.ts` — Web Audio mixer with music/voice buses and ducking ramps.
- `src/audio/MusicPlayer.ts` — track manifest, mood-based selection, music-bus routing. Includes `defaultMusicManifest()`.
- `src/audio/ClipLibrary.ts` — Alan Jackson clip catalog by intent id, voice-bus routing with auto-duck. Includes `defaultClipManifest()`.

#### UI
- `src/ui/weatherscan/weatherscan.css` — Weatherscan-inspired skin (deep blues, LED readouts, focus outlines, high-contrast mode toggle).
- `src/ui/weatherscan/WeatherscanFrame.tsx` — header, live clock, alert banner, stage, bug.
- `src/ui/semantic/AnnouncementRegion.tsx` — polite + assertive aria-live regions; the source of truth for screen readers.
- `src/ui/scenes/CurrentConditionsView.tsx`, `HourlyForecastView.tsx`, `ExtendedForecastView.tsx`, `AlertsView.tsx` — scene renderers.
- `src/ui/mapnav/PlacesMode.tsx` — first map nav lens; arrow up/down walks the place list, current observation announced on focus change.
- `src/App.tsx` — wires all services together, registers keyboard shortcuts (←/→, Space, 1–4, M, ?, Esc), starts the loop, polls active alerts every 60 s, handles audio context unlock on first gesture.
- `src/main.tsx` — React entry.

#### Documentation
- `README.md` — overview, quick start, architecture, design rules, tech stack.
- `docs/architecture.md` — deeper architectural rationale.
- `TODO.md` — prioritized backlog.
- `CHANGELOG.md` — this file.

#### Assets
- `assets/music/` and `assets/clips/` placeholders with notes on what to drop in.

### Notes
- Audio assets (Alan Jackson narration, Weatherscan music) are user-supplied and not bundled.
- The radar pixel-sampling step that turns RainViewer tiles into a `RadarFrame` is not yet implemented — the client and helper are in place, the canvas sampler is the next radar task.
- Future map nav modes (Alert polygons, Radial, Storm cells, Raw radar) are designed but not yet built; v1 ships Places mode only.
