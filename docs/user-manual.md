# Accessible Weather Center — User Manual

This manual is written for screen-reader users first. Everything in the application can be done from the keyboard, and everything the application shows on screen is also spoken or exposed to your screen reader. Sighted users are welcome too — the visuals recreate The Weather Channel's classic 24/7 local-forecast systems — but no part of this manual assumes you can see the screen.

Current as of version 0.18.0.

## Contents

1. [Why this application exists](#why-this-application-exists)
2. [What it looks like](#what-it-looks-like)
3. [How speech works here](#how-speech-works-here)
4. [Getting started](#getting-started)
5. [First-run setup](#first-run-setup)
6. [The scene loop](#the-scene-loop)
7. [Every scene, one by one](#every-scene-one-by-one)
8. [Navigating inside a scene](#navigating-inside-a-scene)
9. [Favorites: managing your locations](#favorites-managing-your-locations)
10. [Map Navigation: exploring radar as data](#map-navigation-exploring-radar-as-data)
11. [The forecast discussion](#the-forecast-discussion)
12. [Tonight's sky](#tonights-sky)
13. [Alerts and severe weather](#alerts-and-severe-weather)
14. [Storms on radar](#storms-on-radar)
15. [Storm and fire outlooks](#storm-and-fire-outlooks)
16. [Hurricanes](#hurricanes)
17. [River and coastal floods](#river-and-coastal-floods)
18. [Earthquakes](#earthquakes)
19. [NOAA Weather Radio](#noaa-weather-radio)
20. [Themes: seven generations of hardware](#themes-seven-generations-of-hardware)
21. [Narrators](#narrators)
22. [Music and the audio mixer](#music-and-the-audio-mixer)
23. [Settings reference](#settings-reference)
24. [Full keyboard reference](#full-keyboard-reference)
25. [Built for screen readers](#built-for-screen-readers)
26. [Your data and privacy](#your-data-and-privacy)
27. [The media library](#the-media-library)
28. [Updates](#updates)
29. [Troubleshooting](#troubleshooting)

---

## Why this application exists

This project sits at an intersection almost nobody builds for: **people who are blind, and people who love The Weather Channel's local forecast hardware.** It turns out those are not separate audiences.

From 1982 until 2020, if you had cable, you had a machine in your headend — a WeatherStar, later an IntelliStar — cutting into national programming every ten minutes with your local forecast. Lower-third crawl, jazz soundtrack, a narrator reading conditions over a rotating slideshow. For a lot of people it was ambient background comfort. For blind and low-vision people it was something more specific: **weather you could just listen to.** No app, no screen, no navigation. It talked, and you learned what the weather was doing.

Then it went away. Weatherscan shut down on December 15, 2022, and what replaced it was websites and phone apps — which are visual-first, chart-heavy, and often flatly inaccessible. Radar is the worst case: a wall of coloured pixels conveying position, intensity, size, and motion, with no text equivalent at all. A sighted user glances at a radar loop and knows a storm is 20 miles west and closing. A screen-reader user gets "image".

Accessible Weather Center is an attempt to bring that experience back and fix what it never had:

- **Recreate the thing faithfully.** Real era typography, real background art, real narrator clips, real music, real scene rundowns per hardware generation. Not a tribute — a reconstruction, sourced from broadcast stills and airchecks.
- **Make every part of it non-visual.** Not "screen-reader compatible" as a compliance checkbox. Designed so the audio and keyboard paths are the *primary* interface and the graphics are the skin on top.
- **Solve radar properly.** Radar here is not an image with alt text. It's parsed into storm objects — position, distance, bearing, intensity, movement vector, estimated arrival — that you walk with arrow keys. See [Map Navigation](#map-navigation-exploring-radar-as-data). This is the feature the whole project is really built around.

The design rule everything follows: **anything a sighted user can see, you can hear or navigate.** Where that was hard, the app does the analysis rather than handing you the raw pixels.

There is one deliberate, load-bearing decision that follows from all this, described in the next-but-one section: the app has **no built-in text-to-speech**, on purpose.

## What it looks like

Worth describing plainly, both because sighted users will read this and because knowing what's on screen helps when you're telling someone else about it.

**The frame.** The window is a 16:9 stage. Across the top runs a header bar with the scene title on the left and, depending on the era, a clock, a location, and a channel logo bug in the corner. Across the bottom runs the **LDL** — the Lower Display Line — a horizontal strip with a coloured label block ("AIRPORT DELAYS", "CLOSINGS") on the left and a continuously scrolling text crawl to its right, with a small weather icon tracking current conditions. Between them sits the content pane, which changes per scene.

**The content.** Different scenes use different layouts: a hero panel with an enormous temperature and a condition icon; a row of vertical day-panels for the Extended Forecast; multi-column tables for Hourly and Travel Cities; a bar chart for Temperature Trend; a radar map with a colour-graded intensity legend. Backgrounds are per-era photography or gradients — city skylines, blue-sky cumulus, soft-focus neighbourhood scenes at golden hour, or IntelliStar's 254-image pool of city gradients that rotate as scenes change.

With a screen reader, each value is read once, in words: "southwest at 12 miles per hour", not "SW 12 mph". A value that never arrived says why, such as "unavailable" or "not yet known", where the screen shows a dash. The scene heading says which place you are reading, such as "Hourly Forecast for Denver".

**Severe weather takeover.** When a Severe or Extreme alert is active the whole look changes: the theme switches to an emergency palette (the same alert red The Weather Channel used), a crawl runs the alert text across the screen, and the scene loop jumps to Alerts. It's visually loud on purpose, and it's matched by an assertive spoken announcement and an attention tone, so it reads the same whether you're watching or listening.

**Motion.** The LDL crawl scrolls, icons animate, the radar loops, scenes cross-fade. Turn on *Reduce motion* in Settings → General → Display, or your system's own reduce-motion setting, and it all stands still: animated icons swap to still frames, the radar shows its latest picture, the crawl stops scrolling (the text is still there as a list), and the WeatherStar 4000's conditions bar shows every reading at once instead of rotating. Either one is enough.

If you use a screen reader, none of this is required knowledge. It's the skin. The information is in the speech.

## How speech works here

The application speaks through exactly two channels, and understanding the split makes everything else make sense.

**1. Your screen reader.** Every announcement — scene content, what you hear as you move around, alerts, status messages — is handed to your screen reader, whether that's NVDA, JAWS, Narrator, Orca or VoiceOver, and read *in your voice, at your rate, with your punctuation and pronunciation settings*. This is where the facts come from.

**2. Recorded narrator clips.** The authentic TWC narrator voices play as audio through the app's mixer. This is the atmosphere — it's what makes it feel like the real thing. Anything a clip says, your screen reader says too, so you can turn the clips off and lose nothing.

**The app never reads to you in a voice of its own, on purpose.** This is a standing design rule, not an oversight or a missing feature. The one exception is small: when you've closed the window, an alert sound is followed by a short recorded line, such as *"Tornado warning."* (see [Alert sounds](#alert-sounds)). Those lines are recorded clips in an AI-generated voice, not anyone in particular, and they say only what the alert is; the notification and your screen reader still have the details.

The reasoning: an app with its own speaking voice is an app fighting your screen reader. You get double-speech, two different voices, two speech rates, an interruption model that doesn't match the one you've configured, and a pile of settings to reconcile. Screen-reader users already have a speech system, tuned exactly how they want it. The correct behaviour for an application is to *feed* that system, not to duplicate it.

NVDA and JAWS switch to focus mode on their own in the app, so a letter key reaches the app instead of jumping to the next heading or link. Every shortcut works from anywhere: you never have to find a button first.

Two kinds of announcement: **polite** ones wait for your screen reader to finish what it's saying, and **urgent** ones, such as a new warning, interrupt it. Most of the app is polite; only what you may need to act on right away interrupts.

## Getting started

**On the web:** open `https://weather.codyhurst.com/app/`. Nothing to install. Your location and settings are saved in that browser.

**On the desktop:** download the app from the [downloads page](https://weather.codyhurst.com/downloads), or from the project's [Releases](https://github.com/churst90/accessible-weather-center/releases) on GitHub, and install it:

- **Windows:** run the file ending `-setup.exe`. It asks a few questions: whether to install it only for you, which needs no administrator password, or for everyone on the computer; and where. It adds Start menu and desktop shortcuts, and starts the app when it's done. The app isn't signed with a paid certificate, so Windows may say *"Windows protected your PC"*: choose **More info**, then **Run anyway**. The file ending `-portable.exe` runs without installing, from anywhere, but Windows may not show its notifications, so the installer is the better choice.
- **Mac (macOS 13 or later):** open the `.dmg` (`arm64` for Apple silicon, `x64` for Intel) and drag the app to Applications. It has no Apple certificate, so the first time, macOS may refuse to open it: open System Settings, then Privacy & Security, and choose **Open Anyway** near the bottom.
- **Linux:** the `.deb` for Debian and Ubuntu, or the `.AppImage` for anything else: in a terminal, type `chmod +x`, a space and the file's name, press Enter, and then run it.

The app works straight away, but it looks and sounds plain until you add the media library: the music, the narrators' voices, the fonts and the pictures. In the desktop app, open Settings with `,` and use **Media library** to download and install them. See [The media library](#the-media-library).

To run it from the source code instead, see the README.

**Press any key to start audio.** Browsers, and the desktop app, won't play sound until you've pressed something. Until you press something, the status line reads "Press any key to start audio". Your first keypress unlocks the mixer, plays the TWC startup mnemonic, and starts the music.

Desktop and web are the same application. The differences are small: the desktop build can raise OS notifications for alerts and can minimise to the tray; the web build uses browser notifications. Weather Radio works in both, by different routes (see [NOAA Weather Radio](#noaa-weather-radio)).

In the desktop app, closing the window hides it to the system tray, where it keeps watching for alerts. The first time it hides each session, a notification says where it went. `Ctrl+Q` (`Command+Q` on a Mac) quits. To check that your system shows the app's notifications, use **Send test notification** in Settings; if the system refuses one, the tray menu says so and the app tells you the next time its window is open.

To have it running whenever you're logged in, turn on **Start when I log in** in Settings → General → Startup. It's off until you do. At login it starts in the background with no window and no music, only alerts: straight to the tray, or, on a desktop with no tray such as plain GNOME, minimized to the taskbar. Open it from there when you want it; it never takes focus at login. On Linux it adds a file to `~/.config/autostart`, which MATE, GNOME, KDE, Xfce and Cinnamon all read; turning it off removes the file. Only the installed app can do this, not a development build.

## First-run setup

The very first time you run the application — or the first time in a new browser — it asks for your location before anything else happens.

A dialog opens with the heading "Welcome to Accessible Weather Center". Focus is placed straight into the ZIP code field, and the prompt is announced assertively so you hear it immediately. Type your five-digit US ZIP code and press Enter.

The application looks up the ZIP, then **speaks the city and state back to you** — "Home set to Nashville, Tennessee. Loading your forecast." That readback is deliberate: a mistyped ZIP that still happens to be valid would otherwise silently give you someone else's weather, and there's no visual cue to catch it. Hearing the city name catches it.

If the ZIP isn't found or the network is down, the error is shown under the field and said once, and the field is marked invalid, so you can correct it and press Enter again.

**No internet, or no ZIP?** Choose **Enter coordinates instead**. Type the latitude and longitude in decimal degrees (all of the US has a negative longitude, such as -104.99), then the city and the two-letter state. Nothing is looked up, so this works offline. If a value is wrong, focus moves to that field and your screen reader reads it with what's wrong. **Use a ZIP code instead** goes back. In the desktop app, **Quit** closes the application without setting a location.

**This dialog cannot be dismissed.** Escape and clicking outside it both just restate the requirement and say how to get out. Every other modal in the app closes on Escape; this one doesn't, because there is no meaningful application behind it — with no location there is nothing to forecast. Until setup finishes, the scene loop, radar scanner, alert polling and Weather Radio all stay stopped, so the app never fetches or announces weather for somewhere you didn't choose.

You can change your home location at any time afterwards with `M` (see [Favorites](#favorites-managing-your-locations)).

## The scene loop

The application continuously cycles through weather scenes. Each is displayed and narrated, then advances once narration finishes plus a configurable delay.

- `Page Down` — next scene (or `Ctrl+→`, for keyboards without Page keys)
- `Page Up` — previous scene (or `Ctrl+←`)
- `Space` or `Ctrl+Space` — pause or resume automatic cycling. Paused, the current scene stays put until you press Page Down.
- `R` — say the current scene again. Its time on screen starts over.

**How long a scene stays up.** Each scene has its own length, and *Scene length* in Settings → Scenes stretches or shortens all of them. Whatever the setting, a scene stays at least long enough for its text to be read at a steady screen reader pace (180 words a minute). Using a scene, with an arrow key, any other key or a click, starts its time over, so it doesn't change under you halfway down the hours. Narrator clips are waited for, then *Post-narration delay*.

**Scenes with nothing to show are passed over.** Alerts with no active alerts, Marine Forecast away from the coast, and Airport Delays or Traffic when their feed is down, drop out of the rotation until they have something. Page Down and Page Up still reach them.

These work while the weather display has focus, which it does from startup. If focus has wandered, `Escape` brings it back. Tab does not change scenes: in the desktop app it stays on the display and tells you which keys do. `Alt+←` and `Alt+→` are not used, because a browser takes them for Back and Forward.
- `Escape` — silence the current narration

Which scenes appear, and in what order, depends on your **theme** — each generation of TWC hardware had its own rundown, and the app reproduces it — and on which scenes you've enabled in Settings. A core set is on by default; the rest are opt-in.

Each scene announces its content as structured speech in a fixed, predictable order, so you learn the shape and stop having to listen to all of it.

## Every scene, one by one

Eighteen scenes exist. Switch any of them on or off in Settings → Scenes.

**Current Conditions** — the anchor scene. Temperature, condition text, humidity, wind speed and direction, barometric pressure, visibility. Visually a hero layout: oversized temperature, large condition icon, supporting readouts in a grid.

**Local Forecast** — the narrative forecast in the National Weather Service's own words, walked period by period ("This Afternoon", "Tonight", "Wednesday"). Up/Down moves between periods.

**Local Radar** (*Local Doppler Radar* on most machines, the name it is shown and said with) — the radar map centred on your home, with the storms the scanner found listed beside it, nearest arrival first; the arrows step through them. On arrival it says how many storms there are and what changed since the radar picture before it, usually ten minutes earlier: *"In the last 10 minutes of radar: 2 new, 1 stronger, and 1 gone."*, or *"No change in the last 10 minutes of radar."* "Gone" means faded, or moved out of the 150 miles the scanner reads. Backed by the same storm scanner that powers Map Navigation, so what's announced here is analysed, not described from the picture. While *Announce what the radars detect in storms* is on, it then says what the Weather Service's own radars find within 50 miles, in your radar words: *"The radars detect 6 storms within 50 miles. Among them: 1 with very tight rotation that could be a tornado, 1 with strong rotation, 1 with hail an inch or larger."* A storm can be in more than one of those, so they needn't add up to the storms; one seen by two radars is counted once. Strong rotation is what Storms mode sorts as strong; weaker rotation is counted apart. When the picture is dry but the radars detect storms, it says so and doesn't call it all clear; the picture can be ten minutes behind. The map is painted in Weatherscan's colours: rain light green through dark green to yellow, orange and red, and snow grey turning white. A key under the map reads *Light* to *Heavy*, or *Rain* and *Snow* when the loop holds snow. Anything the storm list calls heavy rain is yellow or redder on the map. The WeatherStar 4000 v2 uses the eight steps of its own PRECIP key instead, except under high contrast.

**Extended Forecast** — the multi-day outlook. Day, icon, conditions, high and low per column. The number of days is era-accurate: 3-day on WeatherStar 4000, 5-day or 7-day on later hardware, with the title changing to match ("Extended Forecast", "7-Day Outlook", "Week Ahead").

**Hourly Forecast** — the next eight hours: temperature, condition and precipitation chance in a navigable grid. A summary above the grid gives the high and the low and when they come, and when rain is likeliest.

**Travel Cities** — conditions in your saved favourite locations, as a table with icons. This is the scene that consumes your Favorites list.

**Almanac** — sunrise, sunset, moon phase, and normal/record temperatures, in a two-column layout, with the next four phases of the moon below, as the WeatherStar 4000 showed them. The arrows walk the row; each is read with its day and date where the place is: *"Full Moon, Wednesday, December 23."*

**Detailed Conditions** — the fuller observation: dew point, ceiling, pressure trend, and the fields the main Current Conditions scene leaves out.

**Feels Like** — apparent temperature, split into wind chill and heat index panels (the panel tints blue for chill, red for heat).

**Overnight Forecast** — tonight's low and narrative, as a hero card with a stat strip.

**Weekend Forecast** — the upcoming weekend pulled out of the extended forecast.

**Precipitation Outlook** — precipitation chances and expected amounts.

**Temperature Trend** — the hourly temperature curve as a navigable bar chart with LED-style readouts. The summary says when the high and the low come.

**Traffic** — a placeholder scene. There is no free public source of traffic for the whole country, so this scene is honest about having no data rather than inventing it. Disabled by default.

**Airport Delays** — live delays and ground stops from the FAA's NAS Status feed. Also feeds the LDL crawl.

**Marine Forecast** (*Boat & Beach* on the Weatherscan machines) — for a home within 15 miles of the coast: the Weather Service's forecast for the nearest coastal waters, any small craft advisory or gale warning in effect there, and the next four tides at the nearest NOAA tide station within 10 miles. *"Marine forecast for Tampa Bay waters. Tonight: South winds 5 to 10 knots. Bay and inland waters light chop. … Tides at Saint Petersburg: Low at 12:25 PM, minus 0.2 feet; high at 8:28 PM, 1.4 feet; …"* Up/Down walks what's in effect, each forecast period, then the tides. The forecast's abbreviations are said in words: *knots*, *feet*, *southwest*, *nautical miles*. On by default, since inland it never comes up. The Weather Service doesn't publish Great Lakes, Alaska or Marianas waters forecasts in the form the app reads, so there it doesn't come up either. Tide heights are above mean lower low water, so a low tide can be minus a few tenths of a foot.

**Up Next** — the next three products the loop will show: *"Up next: Local Forecast, Local Radar, and Extended Forecast."* Products switched off, and ones with nothing to show, are left out. On the Weatherscan Local only, and off until you switch it on in Settings.

**Alerts** — active NWS alerts for your location. Conditional: with no active alerts it's skipped rather than showing an empty page. This is the scene the severe-weather interrupt jumps to.

## Navigating inside a scene

Scenes with tabular or list content support arrow navigation:

- `←` `→` — move between columns (days in the Extended Forecast, hours in Hourly)
- `↑` `↓` — move between rows or list items
- `Home` / `End` — first / last item in the current row or list

Every move announces the newly focused cell, and scrolls it into view if the scene is too big for the window. At either end an arrow says the first or last item again, so a key never goes silent; on a scene with one item, it says that one each time, and on a scene with nothing to step through, it says the scene again, as `R` does. Favorites does the same with your places. Narrative scenes (Local Forecast, Overnight) use Up/Down to walk forecast periods.

- `Shift+↓` / `Shift+↑` — scroll the scene by most of a screen, when it doesn't fit (zoomed in, or a small window)

**Zooming.** Ctrl+Plus, Ctrl+Minus and Ctrl+0 (Cmd on a Mac) zoom in, out and back to 100%, and the desktop app remembers the zoom. Zoomed in, a scene that doesn't fit scrolls between the header and the bottom bar; in a narrow window the forecast columns wrap into rows, in the order the arrows walk them.

Arrow keys are free for this because scene switching lives on Page Down and Page Up. That's a deliberate trade: it means in-scene navigation gets the keys that feel natural for it.

## Favorites: managing your locations

Press `M` to enter Favorites; `M` or `Escape` to leave. In the desktop app `Ctrl+2` does too, from anywhere. Entering pauses the scene loop. `Shift+F1` says these keys.

- `↑` `↓` — walk your saved places. Each announces its name, state, and current conditions.
- `Home` / `End` — the first / last place
- `Z` — jump to the ZIP entry field. Type a five-digit US ZIP and press Enter; the place is looked up, added and announced. If it can't be added, the reason is shown under the field as well as said. While the field has focus, ordinary keys type into it instead of firing shortcuts.
- `Enter` — make the selected place your **home**, and return to the scenes.
- `A` — turn warnings on or off for the selected place. Off for every favorite until you turn it on; the app says which way it went, and the place reads "warnings on" in the list. Home always gets warnings, so `A` on home just says so. See [Warnings at your favorites](#warnings-at-your-favorites).
- `D` — turn mesoscale discussions on or off for the selected place, the same way. The list then reads "mesoscale discussions on", or "warnings and mesoscale discussions on". Home's are a setting, so `D` on home says how it's set. See [Mesoscale discussions](#mesoscale-discussions).
- `F` — turn new forecast discussions on or off for the selected place. Unlike `A` and `D`, it works on home too, and home is off until you press it. The list reads "forecast discussions on". See [New discussions](#new-discussions).
- `O` — turn storm outlooks on or off for the selected place. Off for every favorite until you turn it on; home's are a setting, so `O` on home says how it's set. The list reads "storm outlooks on". Fire weather outlooks come with it. See [Storm and fire outlooks](#storm-and-fire-outlooks), and press `O` from the scenes to read them.
- `H` — turn hurricanes on or off for the selected place. Off for every favorite until you turn it on; home's are a setting, so `H` on home says how it's set. The list reads "hurricanes on". See [Hurricanes](#hurricanes).
- `R` — turn river floods on or off for the selected place. Off for every favorite until you turn it on; home's are a setting, so `R` on home says how it's set. The list reads "river floods on". See [River and coastal floods](#river-and-coastal-floods).
- `E` — turn earthquakes on or off for the selected place. Off for every favorite until you turn it on; home's are a setting, so `E` on home says how it's set. The list reads "earthquakes on". See [Earthquakes](#earthquakes).
- `N` — give the selected place a name of your own, such as "Mom's house", up to 40 characters. The list then reads *"Mom's house, Norman, OK"*, and the scenes, alerts, notifications and maps say *"Mom's house"* where they said the town. Home can have one too. Leave the field empty and save to go back to the town's name. Two places can't share a name.
- `Delete` or `Backspace` — remove the selected place.

Home drives everything: the scene loop, alert polling, the radar scanner, and Weather Radio, unless you chose its station yourself, all re-point the moment you change it. Nothing is left watching your old one.

Your favourites also populate the Travel Cities scene.

## Map Navigation: exploring radar as data

Press `N` to enter; `N` or `Escape` to leave. In the desktop app `Ctrl+1` does too, from anywhere. This is the deepest accessibility feature in the application, and the reason it was built.

Radar within a 150-mile radius of your home — refreshed every couple of minutes — is converted from pixels into objects you can navigate. Eight modes: Storms, Rain and snow, Alerts, Discussions, Earthquakes, Storm reports, Replay and Grid Explorer; `Page Down` and `Page Up` (or `Ctrl+→` and `Ctrl+←`) cycle between them, and each switch is announced and takes you into the new mode. The modes are also tabs above the list: `Tab` reaches them, `←` and `→` switch between them, and `Home` and `End` go to the first and last.

### Storms mode

Walks the storms the Weather Service's radars see near home and your favorites (see [What the radars detect](#what-the-radars-detect)), most urgent first: a tornado signature, then strong rotation or hail an inch and three-quarters or larger, then any rotation or hail, then the rest, each group nearest first. A storm seen by two radars is listed once.

- `↑` `↓` — previous / next storm. Each is said briefly: *"Storm W0: possible tornado, hail 2 inches, 5 miles north-northeast, moving east-northeast 59 miles an hour."* Distances are from home unless a favorite is nearer, which is then named.
- `Home` / `End` — first / last storm
- `Enter` — everything below, in one go, and the storm reports near its track, the newest three and how many more: *"Storm reports near its track: tornado at 9:26 PM near Mayfield, by an emergency manager."*
- `R` — rotation: how strong, how tight, and how near the ground. For a storm within 50 miles of home or a favorite, it then says what the app measured itself on the radar's lowest scan, and any debris: *"Measured on the lowest scan: very strong rotation, about 1,500 feet up. The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet."* In radar terms: *"Lowest tilt: inbound 117, outbound 97, Vrot 107 knots, 1.2 miles across, at 1,500 feet. TDS, CC 0.52, debris to at least 6,500 feet."* See [Rotation and debris the app measures](#rotation-and-debris-the-app-measures).
- `H` — hail: how big, and how likely. Where NOAA's mosaic of all radars combined (see [Hail and rotation near your places](#hail-and-rotation-near-your-places)) disagrees with the radar, `H` adds the mosaic's estimate after the radar's own: *"Hail up to 2 inches, hen egg size. A 100 percent chance of severe hail, 100 percent of any hail. NOAA's mosaic of all radars combined estimates hail up to 1 inch, quarter size, within 10 miles of the storm."* It's added only when the two differ by a quarter inch or more and either is penny size or larger, so you'll hear it for some storms and not others; neither estimate is the truth, so both are said. The radar's *"No large hail expected"* agrees with anything under three quarters of an inch. The mosaic's time is said only when it's more than two minutes from the scan's.
- `S` — structure: how tall the storm is, its core, and how much rain and hail it holds, then the line of storms it's part of and any bow it leads: *"Part of a line of storms about 170 miles long, running northeast to southwest, moving east-southeast at 50 miles an hour."* See [Lines of storms and bow echoes](#lines-of-storms-and-bow-echoes). (Elsewhere in the app `S` is tonight's sky; here it means structure.)
- `T` — trend: what changed over the last 20 minutes, such as tops falling or rotation strengthening
- `L` — lightning: the weather satellite's flashes a minute within 6 miles of the storm's centre, and how that's changed in ten minutes: *"Lightning: 18 flashes a minute, up from 6 ten minutes ago."*, or *"No lightning seen in the last 5 minutes."* Only while *Announce lightning near your places* is on, and only for storms within 50 miles of home or a favorite, as it says otherwise. (In the Grid Explorer, `L` chooses the layer.)
- `C` — chances: NOAA's storm model's chances of a tornado, hail and wind for the selected storm in the next hour: *"An estimate, not a warning. Chances in the next hour, from NOAA's storm model: tornado 52 percent, up from 18 eight minutes ago; hail an inch or larger 40 percent; wind of 58 miles an hour or more 35 percent; any severe weather 70 percent. Updated 2 minutes ago."* A change is said when it's 10 points or more. Only while *Announce NOAA's storm chances (ProbSevere)* is on, and only for storms within 50 miles of home or a favorite, as it says otherwise; a storm the model has no estimate for says so. See [NOAA's storm chances](#noaas-storm-chances).
- `P` — past scans, newest first, three at a time; press again for earlier ones
- `V` — view: which radar sees it, how old the scan is, and how high the radar's lowest beam is there
- `O` — order: switch between most urgent first and nearest first. The choice is kept until the app closes.

The words follow Settings → What to tell me → the radar wording: plain words, radar terms, or both.

The order holds while you're in the list, so a storm doesn't move under your arrow keys. New scans update each storm where it is; new storms go at the end; and a storm the radar no longer tracks stays, marked *"no longer tracked"*, until the list is sorted again, when you come back to the mode or press `O`. If the storm you're on stops being tracked, that is said once. The exception is a new tornado signature or a newly reported tornado in most-urgent order: it goes to the top, and your selection stays on the storm you were on.

A storm report from the last two hours is tied to a storm when the radar had the storm within 8 miles of it at the report's time, from a scan within 10 minutes of it; flash flooding isn't tied, since the water runs on after the storm. A tornado reported in the last half hour puts its storm with the tornado signatures, and a tornado, funnel cloud or waterspout reported in the last half hour ends the storm's brief: *"…, moving east 35 miles an hour, tornado reported 6 minutes ago."* These are reports from anywhere the radars see, not only near your places.

Opening Map Navigation starts watching the radars if *Announce what the radars detect in storms* is off, so the storms may take a minute to come in; the panel says so while they do, or if the radars can't be reached. When the newest scan is more than 15 minutes old, that's said on entering, in the panel, and on `V`. A radar that has stopped sending is said on entering and in the panel, and on `V` and `Enter`, the selected storm's own radar first. Nothing seen while the app was closed, or while the announcements were off, is announced afterwards.

### Rain and snow mode

Walks every area of rain or snow on the map, nearest first. This was Storms mode before the radars' own storms were added.

- `↑` `↓` — previous / next area. Each announces roughly like: *"Storm 2. Heavy rain, 23 miles to the northwest, moving east at 25 miles per hour, 40 minutes away."*
- `Home` / `End` — nearest / farthest
- `Enter` — full detail: peak intensity, storm radius, movement vector, estimated arrival

Each storm is named by type as well as intensity: rain, snow, or rain and snow when it straddles the freezing line. The lightest rain is called drizzle and the lightest snow flurries. A rainfall rate in millimetres per hour is given for rain only; a melted-snow rate is not what anyone means by how hard it is snowing.

The app follows each storm from one radar picture to the next, so a storm keeps its identity: a "new storm" really is new, not an old one counted again, and the movement it gives is how that storm has actually moved.

### Alerts mode

Walks every active NWS alert for your area.

- `↑` `↓` — previous / next alert, announcing event type and headline
- `Home` / `End` — first / last alert
- `Enter` — the full alert: where the warned storm is, when the warning says; for a tornado or severe thunderstorm watch, its number after its name, then the Storm Prediction Center's chances and what storms it expects; then severity, urgency, certainty, affected areas, and the complete instruction text

### Discussions mode

Walks every mesoscale discussion in effect over home, or over a favorite you've switched on with `D`, newest first. It's where to hear one again: the announcement is said politely, so a key press can cut it off.

- `↑` `↓` — previous / next discussion, each read as it was announced: *"Mesoscale discussion 423 for Norman, OK: Severe potential, Tornado Watch likely, 95 percent chance of a watch. Until 5:15 PM CDT."*
- `Home` / `End` — newest / oldest
- `Enter` — the areas affected, then the forecasters' whole discussion, without the routing lines and signatures

With none in effect, it says so, and how to turn them on. Entering Map Navigation counts them with the storms and alerts.

### Earthquakes mode

Walks the earthquakes of magnitude 2 and up in the past week near home, and near any favorite you've switched on with `E`, newest first. They come from the US Geological Survey when you switch to the mode, so it says *"Loading earthquakes from the US Geological Survey."* first. It lists smaller ones, and over a wider area, than the notices do: within 250 miles, or the distance in Settings if that's more.

- `↑` `↓` — previous / next earthquake: *"Magnitude 3.1, 185 miles south of home, 4 miles deep, yesterday at 9:04 AM, near Dyersburg, Tennessee. 75 people reported feeling it."*
- `Home` / `End` — newest / oldest
- `Enter` — the detail as well: the strongest shaking people reported, the USGS's impact estimate for a large one, whether the tsunami centers looked at it, and whether a seismologist has reviewed it yet

With none, it says so, and that `E` in Favorites adds a place. When the Geological Survey can't be reached, it says that instead, and names any place it couldn't check: it never says there were none where it couldn't look.

### Storm reports mode

Walks the storm reports of the past 12 hours near home and your favorites, newest first: the same reports that are announced (see [Storm reports](#storm-reports)), each once, with those of more than an hour ago as well. It's where to hear one again. They come from the Iowa Environmental Mesonet when you switch to the mode, so the first time it says *"Loading storm reports from the Iowa Environmental Mesonet."*

- `↑` `↓` — previous / next report: *"Tornado, 8 miles west of you, near Trio, Alabama, 3 minutes ago, by the Weather Service."*
- `Home` / `End` — newest / oldest
- `Enter` — the report in full: the county, the time on the clock, the radar's storm near it (as in the announcement), and what the report says

Coming back to the mode fetches the list again and starts at the newest. With none, it says so, and how near it looked. When the Mesonet can't be reached, it says that instead, never that there were none; a list already shown stays, with how long ago it was loaded. The list is here whether *Announce storm reports near your places* is on or not.

### Replay mode

Plays a past storm back from the Weather Service's radar archive, scan by scan, narrated as the radars are live: what the radar detected, how it changed, and where the storms were from the town it hit. It's for learning what a tornadic storm sounds like on the radar, or going over one again.

It starts with a list of past storms, each with its date and radar: *"Mayfield, Kentucky, December 10, 2021, from the Paducah radar."* `↑` and `↓` choose one and `Enter` starts it; nothing starts until you press `Enter`. From 2022 the archive keeps a radar's rotation and storm tracking but not its tornado signatures or hail estimates, and a storm from then says so in the list and when it starts: *"For this storm the archive has the radar's rotation and storm tracking, but not its tornado signatures or hail estimates. The app still measures rotation and debris from the radar's pictures, and NOAA's mosaic gives hail and rotation near Rolling Fork."*

The Level III archive begins in 2020, so Joplin, Missouri, in 2011 and Moore, Oklahoma, in 2013 play from the radar's full-detail data (Level II), which goes back to the 1990s, and their rows say so, with the download: *"Moore, Oklahoma, May 20, 2013, from the Oklahoma City radar. Radar data only; the app finds the storms itself. About 120 megabytes."* Starting one says more: *"This replay uses the radar's raw data, so the storm names, tracks and rotation come from the app, not from the radar's own detections. The app names a storm about five minutes after it first shows, so early scans can be quiet. The app also measures debris. NOAA's mosaic isn't archived this far back, so there is no hail or rotation track from it. It downloads about 120 megabytes as it plays."*

What these two tell is the app's own analysis of the radar's data, and can differ from what the radar's own products said on the day. A storm is named once it's been seen on two scans, so a shower that shows once isn't told; this is only for replays from raw data, as live storms come from the radar's own tracking. A new storm's motion leans on the storms around it until it has a path of its own. With no radar mesocyclones to tell rotation that's spread out, the measured rotation is told broad as well as tight: *"rotation measured very strong, broad"*, broad meaning more than a mile and a half across, too wide to be a tight couplet. It's told again when it tightens, but not when it broadens. Joplin's radar couldn't yet show debris, as it was before the radars were upgraded to dual polarization, so it tells rotation but not debris, and the correlation coefficient layer says *"the radar couldn't measure correlation coefficient yet."* The scan summary counts storms with rotation measured strong or more and those with debris: *"Oklahoma City radar, 3:12 PM scan: 1 storm; 1 with strong rotation; 1 with debris."* Each scan is three to eleven megabytes, and the next is fetched while one is said, so playing doesn't wait on it. The last six scans' pictures are kept; stepping back further downloads that scan again.

Starting it says *"Getting the archived scans for Mayfield, about 21 of them."*, and *"Still getting them."* if it takes a while; `Escape` cancels. Then it plays at once, from the first scan: *"Replay of Mayfield, December 10, 2021, from 9:23 PM, 21 scans from the Paducah radar. Space pauses. Replay, 9:23 PM. …"* Each scan after says its time first, *"Replay, 9:29 PM."*, then what's new, or *"nothing new"*. The next scan comes once the last has had time to be said: at least 8 seconds, longer when there's more to say. Focus goes to the replay's storms.

- `Space` — pause or play. At the end, plays it again from the start. Allowed with *Reduce motion* on, since it paces speech, not anything moving.
- `,` / `.` — back or forward one scan, and pause. Stepping back says what was there then, not what changed: *"Replay, scan 1 of 21. Paducah radar, 9:23 PM scan: …"*. Stepping forward over scans already heard does the same; a scan not yet heard is narrated.
- `<` — start again from the first scan and hear it all again
- `>` — go to the furthest scan heard
- `[` / `]` — slower or faster: the next scan after at least 15, 8 or 4 seconds. The speed is kept until the app closes.
- `W` — where the replay is: the storm, the scan, its time, whether it's playing, and the speed
- `↑` `↓`, `Home`, `End`, `Enter`, `R`, `H`, `S`, `T`, `L`, `C`, `P`, `V` and `O` — the replay's storms, as in [Storms mode](#storms-mode), at the replay's time. What they say starts *"Replay, 9:29 PM:"*. `C` says *"NOAA keeps the storm model's data only a day, so replays don't have it."*
- `Escape` — end the replay: *"Replay ended. Back to live."*, and back to the list of past storms. What it hadn't said yet is dropped.

While *Announce lightning near your places* is on, the replay starts by saying *"Lightning from the weather satellite is included."*, and each new scan tells lightning near the town up to then, as it would near your places live (see [Lightning near your places](#lightning-near-your-places)).

Each new scan also tells what NOAA's mosaic of all radars combined showed near the storm's town at that time, as it would near your places live (see [Hail and rotation near your places](#hail-and-rotation-near-your-places)), naming the town: *"Replay, 9:30 PM. … Very strong rotation passed 2 miles southwest of Mayfield in the last hour, near the ground, strength 38. The radar sees spin, not a tornado. From all radars combined, NOAA's mosaic."* The mosaic's time is left out when the scan's heading already said it. Stepping back and forward again doesn't tell it again. The mosaic is kept from October 2020, so the Rolling Fork replay has it and older storms won't.

At the end: *"End of the replay, 9:29 PM. Space or less than to run it again, Escape to go back to live."*

A replay is never an alert. It makes no sound, sends no notification, and goes in the ordinary speech queue, so live alerts go on as they would and come first. Switching to another mode, or the window being minimized or hidden, pauses it, and one that finishes loading while you're away waits, quiet: coming back says *"Replay of Mayfield, ready: 21 scans from the Paducah radar. Space plays it."* Closing Map Navigation ends it. Its files come straight from the archive's public bucket on Amazon, not through the app's server, and are kept only while it's open. If the archive can't be reached: *"The Mayfield replay couldn't be loaded: …"*, and you're back on the list.

While a replay is loaded, playing or paused, the map is the replay's. It is centered on the storm's town, it draws the replay's scan of the layer chosen in the Grid Explorer (reflectivity if that was Rain and snow), and its stamp reads *"Replay, Dec 10, 2021: Reflectivity, Paducah radar, 9:23 PM"*. Today's rain, storm markers and warning outlines aren't drawn over it. The note under the other modes' lists says so too: *"The map is showing the Mayfield replay's reflectivity from the Paducah radar, 9:23 PM."*

The Grid Explorer reads the replay at the scan it's paused on. Going there says *"Reading the Mayfield replay, paused at 9:23 PM. Home goes to Mayfield."*, and the first time in a replay, *"Rain and snow isn't archived, so L leaves it out. Live alerts still speak. Escape in Replay mode goes back to live."* Every arrow read starts with *"Replay:"*, and Enter's with *"Replay, 9:23 PM."* The cursor reads only the replay's radar, never today's rain or warnings, and a scan has no age. Comma and period step back through the replay's scans up to that one, never past it, and greater than comes back to it: *"Already the replay's latest scan."* Ending the replay puts it all back: *"Replay ended. Back to live. The map is back on Springfield, and the Grid Explorer on Rain and snow."*

### Grid Explorer mode

A virtual cursor you move across the map. Every keypress answers "what is the weather *there*?"

- `←` `→` `↑` `↓` — move the cursor west / east / north / south. Each press answers immediately with relative position, precipitation at that spot, and any alerts covering it — then follows up a moment later with the nearest city, county and state once the geocoder responds.
- `[` / `]` — decrease / increase the step size: 1, 3, 5, 10 or 25 miles per press. Announced and remembered. Use 1–3 miles to trace a storm's edge across your county; 10–25 to sweep a region.
- `Home` — jump the cursor back to your location
- `L` / `Shift+L` — the next / previous layer the cursor reads (see below)
- `,` / `.` — with a radar layer, step back / forward one scan (see *Past scans* below). Here comma doesn't open Settings; `Ctrl+,` still does.
- `<` / `>` — the oldest / newest scan held
- `Space` — loop the radar layer's last scans on the map; `Space` again stops it
- `Enter` — repeat the full description for the current position

Focus on the grid says its keys once. After that, an arrow press says only where the cursor is and what's there; the full readout is on screen, and in browse mode, as label and value pairs.

The radar's lowest beam leaves the ground at half a degree, and the earth curves away beneath it: about 3,500 feet up 50 miles from the radar, about 9,500 feet at 100. Rain or snow from low clouds can fall entirely below it. So the full description says *"Nothing on radar at this location"*, not that it's dry, and where the beam is 6,000 feet up or more it adds: *"The nearest radar is the Springfield site, 90 miles away. Its lowest beam passes roughly 8,000 feet up here, so light rain or snow below it would not show."* The height is above the radar itself, so in hills and mountains the beam over a point can be lower or higher. The short readout on each arrow press still says *Clear*.

#### Layers

The cursor reads *Rain and snow* to start with: the radar map the rest of Map Navigation reads. `L` steps through six more, `Shift+L` back. The first four are from one Weather Service radar's lowest sweep, as the radar measured it:

- *Reflectivity*: how much the radar's beam is sent back, in dBZ. *"42 dBZ, heavy precipitation."* Higher is heavier rain or hail; under about 5 is very faint.
- *Velocity*: how fast the air is moving toward or away from the radar, in knots. *"48 knots toward the radar."* Only the part of the wind along the beam shows, so a wind straight across it reads near nothing. Under 3 knots is *nearly still*. A rotating storm shows as fast toward and fast away close together.
- *Storm-relative velocity*: velocity less the storms' own motion, so the spin inside a storm stands out from its travel. The motion is the mean of the storms that radar is tracking, said when you choose the layer. With no storm moving on that radar, it is the velocity as measured, and says so.
- *Correlation coefficient*: how alike the things in the beam are, from 0 to 1. *"Correlation 0.97, uniform, like rain or snow."* 0.85 up to 0.95 is mixed sizes, such as hail or melting snow; under 0.85 is very mixed: insects, birds, clutter or debris. The radar can't tell which.

The last two are from NOAA's mosaic of all radars combined (MRMS), made every two minutes for the whole country. They aren't one radar's, so they have no radar, no beam height, and no past scans:

- *Hail size*: the largest hail the radars estimate there, to the quarter inch. *"Hail up to 0.75 inches, penny size."* Choosing it says once that it's estimated. In radar terms it's MESH, the maximum estimated size of hail.
- *Rotation track*: the strongest spin near the ground over the last hour, as a strength: weak from 10, moderate from 15, strong from 20, very strong from 30. *"Strong rotation in the last hour, strength 25."* The plain words say the radar sees spin, not a tornado.

These read the largest value in a box around the cursor that grows with the step, so a 10-mile step doesn't jump over the hail; `Enter` says where in the box the largest is. A file 10 minutes old or more says its age. When NOAA has no current file, that's said, never that there's no hail.

Choosing a layer says its name, where it is of the seven, which radar and which scan, and the value under the cursor: *"Velocity, 3 of 5, the Paducah radar's 9:42 PM scan. Here: 48 knots toward the radar."* A scan not yet fetched says *"getting the Paducah radar's scan"*, and the value once it comes, unless you've pressed another key; then the next press has it. The first move after a change names the layer once.

With a radar layer, each arrow press says the value in place of the rain. The radar is the nearest to the cursor, and stays that radar until another is 10 miles nearer, so crossing between two radars doesn't keep switching; when it does switch, the press starts with *"Now from the St. Louis radar."* A scan 15 minutes old or more says so: *"Scan 40 minutes old."*, and in hours, then days, for a radar that has been off a long while. A scan that couldn't be fetched says so once, and isn't asked for again for a minute; one that hasn't come yet says *"isn't ready yet; press again in a moment."* Past the radar's reach it says so, and *"Range folded"* is where the radar can't tell how far away what it sees is.

`Enter` with a radar layer says the value (velocity in miles per hour too), then the radar, how far and which way the cursor is from it, how high its lowest beam is there, and the scan's time and age.

*Radar words* in Settings → What to tell me chooses the words: plain (*"48 knots toward the radar"*), radar terms (*"Inbound 48 knots"*, *"No echo"*, *"CC 0.97"*) or both. Every one keeps the number.

The layer stays chosen while the app is open. The screen shows it in the readout, as *Layer* and *On the layer*.

#### Past scans

With a radar layer, `,` (comma) steps back one scan and `.` (period) forward, through the radar's last 12 scans, about an hour while there are storms; never more than two hours before the newest. `<` and `>` go to the oldest and the newest. Each step says which scan it is, its time, the value under the cursor, and what was there on the scan you came from, or that it was the same: *"Scan 11 of 12, 9:23 PM. Here: 38 knots toward the radar. At 9:29 PM: 7 knots away from the radar."* At the newest it starts *"The newest scan"*; trying to go past the oldest says *"No earlier scan is held."* The first step fetches them: *"Getting the Paducah radar's past scans."*, then the step once they've come, unless you've pressed another key.

While you're stepped back, everything reads that scan: the arrows, `Enter` (which adds *"1 of the 12 held"*), the map, and every radar layer `L` steps to, storm-relative velocity with the storms' motion now. The radar stays the same one, however far the cursor goes, so the scans you step through are all one radar's. A scan you've stepped back to isn't called old. Choosing *Rain and snow* goes back to the newest.

`Space` loops the scans on the map, oldest to newest, a little over half a second each and longer on the newest, and says what it's looping: *"Looping the last 12 velocity scans from the Paducah radar, 8:31 PM to 9:29 PM. Space stops."* The map's description says the same while it loops, and doesn't change with each scan. `Space` again stops it, as do the arrows, `Enter`, `Home`, `L`, `[` and `]`, `Escape`, leaving for another mode, or closing Map Navigation; the map goes back to the scan you were on. `,` or `.` stops it too, and steps from the scan it was showing, so you can pause on one. Shift and your screen reader's keys leave it running. With *Reduce motion* on, there's no loop: `Space` says so, and `,` and `.` step through the same scans.

#### The layer on the map

A radar layer is also drawn on Map Navigation's map, in place of the rain and snow, and stays there in every mode until you choose *Rain and snow* again. Leaving the Grid Explorer for another mode says it once: *"The map is showing velocity."*, and a note under that mode's list says the same, and that `L` in the Grid Explorer changes it. The map's description, for screen readers, says what's drawn: the layer, the radar, the scan's time and age, the colours, and how far the radar reaches. Nothing is drawn past that.

It's one scan, refreshed every minute or so while Map Navigation is open, unless you loop it with `Space` or step back with `,` (see *Past scans*). The time in the corner is the scan's, with its day once it's six hours old and its date once it's six days old; from 15 minutes old it says how old, in yellow. A scan stepped back to says which it is instead: *"Velocity, Paducah radar, 9:23 PM, scan 4 of 12"*.

The key, at the bottom left, has a word for every colour:

- *Reflectivity*: the Weather Service's colours, from cyan and blue for light, at 5 dBZ, through green from 20, yellow and orange from 35, red from 50 (heavy), to magenta from 65 (extreme), then purple, then white. Nothing under 5 is drawn.
- *Velocity* and *storm-relative velocity*: green toward the radar and red away, each lighter the faster, with 10, 30 and 50 knots marked. Toward is always the lighter of the two at the same speed, so the sides differ in lightness as well as colour, and a dark line is drawn where they meet. Grey is nearly still; range folded is purple and striped. *Velocity colours*, in Settings → General → Display, makes it blue toward and orange away instead, for colour-blind eyes.
- *Correlation coefficient*: pink for uniform, 0.95 and over; teal for mixed, 0.85 to 0.95; violet for very mixed, under 0.85.

- *Hail size*: from a quarter inch, green; from three quarters, yellow; from 1 inch, orange; from 1.75, red; from 2.5, magenta. Nothing under a quarter inch is drawn.
- *Rotation track*: weak, 10 to 15, yellow; moderate, 15 to 20, orange; strong, 20 to 30, red; very strong, 30 and over, magenta. Nothing under 10 is drawn.

The mosaic layers draw NOAA's file for 150 miles around home, always on the dark map. The corner says the layer, the file's time and the largest: *"Hail size, NOAA mosaic, 9:24 PM, largest 1 inch"*, and the description says where: *"The largest hail size estimated within 150 miles of Springfield is 1 inch, quarter size, 5 miles west of Springfield."* With no file to draw, the map is left bare and says why, never showing today's rain in its place. In a replay they draw the mosaic at the replay's time, or say it isn't kept that far back.

With *High contrast* on, the layer is drawn solid, every reflectivity step the key names is outlined in black, and the key and time sit on black with a white border.

Steps are true miles in both directions — the app compensates for the fact that a degree of longitude shrinks as you move north, so a "10 mile" step east really is ten miles whether you're in Texas or Minnesota.

## The forecast discussion

Press `T` (or `Ctrl+4` in the desktop app) for the Area Forecast Discussion from your forecast office: the forecaster's own reasoning behind the forecast, written a few times a day. It's where you hear *why* — how sure they are, what could go differently, what they're watching. It is not the warnings: those stay the authority, and keep coming while you read.

On entry it says the office, when the discussion was issued and how long ago, what changed since the office's previous discussion (*"Changed since the 11:37 AM CST issue: aviation."*, or that every section, or nothing, has changed), and how many sections there are. A section new since then is named too. Each section's heading leads with *Changed* or *New* where it is. Past twelve hours old, the age is said first. The first time in a session it also says the keys; after that it's short.

- `↑` `↓` — previous / next section. Each says its name and period (*"Changed. Near term, Today and tonight. 2 paragraphs."*). If the previous discussion couldn't be fetched, a section the office's own note says was updated leads with *Updated* instead. A section with a list, subheadings or a table counts parts instead, since each item and row is a press of its own. Up or Down from inside the table takes you back to the reading. A section kept unchanged from an earlier issue says when it was written: *"Written 2:05 AM CST, carried over from an earlier issue."*
- `→` `←` — next / previous paragraph in the section. Past the last, it names the next section; before the first, the heading again.
- `Home` / `End` — the first / last section
- `Enter` — read the whole section. Any arrow key stops it and moves on.
- `Page Down` / `Page Up`, or `]` / `[` — the next / previous office, when your favorites are covered by more than one. Home's office comes first.
- `T` or `Esc` — back to the scenes

Bullet lists are read an item at a time. The table of point temperatures and chances of precipitation is read a row at a time, as a sentence: *"Oklahoma City OK: low 39, high 62, low 40, high 52. Chance of precipitation 0, 0, 0 and 0 percent."*

Everything said is also on the screen as headings, paragraphs, lists and a table, with the place you're at marked. To read it as a page with your screen reader's own commands, switch it to browse mode (NVDA: `NVDA+Space`; JAWS: `Insert+Z`), and back when you're done.

### New discussions

Offices issue a new discussion every few hours. To hear when they do, press `F` on a place in Favorites; home is off too until you do. Each new one is said politely, once per office however many of your places it covers, with which sections changed:

*"New forecast discussion from Norman OK, for Norman, OK and Moore, OK. Changed: aviation."*

*"2 sections changed: aviation; watches, warnings and advisories."* Or, when the forecaster rewrote it, *"Every section changed."*

A short, soft tick plays, once however many arrive together, after any warning sound rather than over it, and a desktop notification shows it too. The one already out when you switch a place on, or start the app, isn't told: press `T` to read it. A new issue identical to the last, sent again, isn't told either. It's heard only while the app is running: one issued while it was closed becomes the starting point, and so does the latest when you switch a place off and on again.

A notice with more than three changed sections names the first three and says how many more (*"6 of 7 sections changed: synopsis; short term update; previous discussion; and 3 more."*). The notification lists them all.

## Tonight's sky

Press `S` (or `Ctrl+3` in the desktop app) for tonight's sky where you are: when it gets dark, the moon, the clouds, the planets, what's coming up, the northern lights and the space station. It uses the keys the forecast discussion does.

- **Tonight** — sunset, the hours of full dark, and sunrise; the moon's phase, how much of it is lit, and when it rises or sets; and the forecast cloud cover from the Weather Service, for the evening and after midnight: *"The forecast sky: mostly clear this evening, about 20 percent cloud cover, then mostly cloudy after midnight, about 70 percent."*
- **Planets** — each of the five you can see without a telescope that's up tonight, how bright, where and when: *"Jupiter, very bright, rises in the east at 10:43 PM, peaks nearly overhead in the south at 5:26 AM, and is still up at dawn."* Then the ones that aren't up.
- **Coming up** — the next two phases of the moon, meteor showers in the next month with whether the moon will wash them out, eclipses you can see from here in the next year, and the next solstice or equinox.
- **Northern lights** — tonight's geomagnetic activity from NOAA's Space Weather Prediction Center, what it usually takes to see the aurora from your latitude, and what that means tonight; then the next three days. South of about 40 degrees, it's usually only the rarest storms.
- **Space station** — the passes you can see in the next five days: *"Tomorrow at 5:53 PM: appears in the northwest, climbs to 40 degrees up in the northeast at 5:56 PM, and fades out in the east at 5:58 PM, going into Earth's shadow."* It looks like a bright, steady star moving across the sky.

Keys:

- `↑` `↓` — previous / next section
- `→` `←` — next / previous paragraph in the section
- `Home` / `End` — the first / last section
- `Enter` — read the whole section
- `Page Down` / `Page Up`, or `]` / `[` — the next / previous place: home first, then each favorite
- `S` or `Esc` — back to the scenes

The sun, moon and planets are worked out in the app for the place's latitude and longitude, to within a minute or two. If one of the feeds can't be reached, its section says so and the rest is read.

### The northern lights at home

When the geomagnetic activity reaches what usually brings the aurora to home's latitude, the sun is well down, and the forecast sky at home is clear or mostly clear, the app tells you, politely, once a night: *"The northern lights may be visible from home now: geomagnetic activity is at Kp 6.3, a moderate geomagnetic storm, G2, and the sky is mostly clear. Look low to the north from somewhere dark."* A soft chime that rises slowly plays, and a desktop notification shows it too. Turn it off in Settings → What to tell me → Night sky.

It's a rule of thumb: the aurora may not show, and city lights hide a faint one. A phone camera often shows more than the eye.

## Alerts and severe weather

The application polls NWS alerts for your home location every minute.

- **Any new alert** is announced assertively, interrupting other speech, with just its name: "Tornado Warning." The headline follows politely, so it does not cut the name off. A quarter second later the app plays an alert sound (below). On desktop it also shows a notification, so you get it while the window is in the tray. Nothing ever takes focus or raises the window.
- **Warnings** (and particularly dangerous watches) also take over the scene loop once the sound has finished: the app goes to the Alerts scene, the theme switches to the emergency takeover, and a crawl runs the alert text. For a Tornado, Severe Thunderstorm, Flash Flood or other short-notice warning, the narrator then says it, such as "A tornado warning has been issued for our area." The takeover ends when the warnings do.
- **Updates** say what changed: upgraded, extended, replaced or cancelled. An update that changes nothing is one polite line, with no sound.
- **Where the warned storm is.** Tornado and severe thunderstorm warnings, and some others, carry the storm's position and motion, and every update brings a new one. The app says it after the headline: *"The storm was 12 miles west-southwest of you at 9:23 PM, moving east-northeast at 45 miles an hour. At that pace it reaches you about 9:40 PM."* A storm that misses passes some miles to one side, around a time; one moving off is *"away from you"*. That's the warning's own fix carried forward at the speed NWS gave, so a storm that turns or slows won't keep to it. A position more than 30 minutes old says how old, and gives no time. An update that changes nothing else says the new position once, after *"continues until"*. When the storm is heading for home it also shows a quiet desktop notification, *"Tornado Warning, storm update"*, at most one every five minutes, so it reaches you in the tray. A favorite's warning names the place the storm is nearest: *"12 miles west of Paducah, KY"*. The alert's notification has the same line, after what to do.
- **A watch's chances.** For each tornado or severe thunderstorm watch, the Storm Prediction Center gives the chance of 2 or more tornadoes, of a strong one (EF2 or stronger), of 10 or more damaging wind reports, of 10 or more severe hail reports, and of the worst gusts and hail. When a new watch covers home or a switched-on favorite, the two chances that fit the kind of watch follow the watch, politely, once, with the watch's number and the place: *"Tornado Watch 724, over home: the Storm Prediction Center gives a 30 percent chance of 2 or more tornadoes, and a 20 percent chance of a strong tornado."* A severe thunderstorm watch gives damaging wind and severe hail instead. A particularly dangerous situation is said first. A quiet notification, *"Tornado Watch 724 chances"*, carries the same, for the tray. Map Navigation's Alerts mode says the watch's number and reads the whole table with `Enter`, a sentence each for tornadoes, wind and hail, then the largest hail and gusts expected, how high the storms reach and how they're moving. The table is usually out before the watch reaches the alerts; if it isn't, the app looks again with the alert checks, at most every two minutes, for an hour. A watch that ends or is cancelled before then is let go.
- **When an alert runs out**, the app says "Tornado Warning has ended." For a warning it also plays the All clear sound and shows a notification.

### Alert sounds

The level is what you should do, not NWS's severity field. The app plays one sound per poll, the most urgent of the batch. Settings → Sound → Alert sounds has a button to hear each one, and Help lists them too.

| Sound | Level | For |
| --- | --- | --- |
| A rising sweep, then eight fast high-low beeps | Emergency | A Tornado or Flash Flood Emergency, or a destructive or particularly dangerous warning |
| Four high-low beeps | Act now | Tornado, severe thunderstorm, flash flood and other short-notice warnings |
| Two steady low beeps | Prepare | Other warnings, such as winter storm or flood warnings, and particularly dangerous watches |
| Two rising notes | Watch | Watches: conditions favor the hazard |
| One soft high chime | Advisory | Advisories and statements, and a warning extended |
| One soft low chime | Mesoscale discussion | A mesoscale discussion covers one of your places: forecasters are watching it, and a watch may follow |
| One short, soft middle tick | Forecast discussion | Your forecast office has written a new forecast discussion for a place you switched on. Routine: a few times a day |
| Four quick soft notes that rise, then curl back down | Hurricane | A hurricane or tropical storm is forecast to come within 500 miles of one of your places, or nearer, or has strengthened or weakened. Its watches and warnings come as alerts |
| Three soft notes stepping up, like rising water | River flood | A river or tide gauge near one of your places is flooding or forecast to, is worse, or is over. Its flood warnings come as alerts |
| One soft, open two-note chord | Storm or fire outlook | The Storm Prediction Center's severe storm risk or fire weather risk for one of your places, today or in the next few days, is new or has changed. Planning, not a warning |
| One soft chime that falls | Earthquake | An earthquake has happened near one of your places. Told after it, so not a warning of shaking |
| One soft chime that rises slowly | Northern lights | The northern lights may be visible from home now: the sky is dark and mostly clear |
| One smooth beep, then a tick | Radar | The app's radar sees a storm heading for home, a new one, or one that has grown stronger. Its own reading of the radar, not a warning |
| Three buzzing beeps, then a tick | Radar: tornado signs | A radar sees debris, a tornado signature, or rotation down to its lowest scan: signs of a possible tornado. The radar's reading, not a warning: a tornado warning comes as an alert |
| Two buzzing beeps, then a tick | Radar: urgent | A radar sees strong rotation, rotation growing stronger, a tornado signature high in a storm, a bow echo with strong winds, or large hail |
| Two buzzing beeps, with no tick | NOAA estimate: urgent | NOAA's radar mosaic estimates giant hail or tracked strong rotation near one of your places, NOAA's storm model gives a storm a high chance of a tornado, or the weather satellite sees lightning within about 3 miles. Without the tick: NOAA's estimate, not one radar's reading |
| One soft hollow beep | Radar: update | A tornado signature or debris the radar told you about is no longer seen, a radar is sending again, or several of the radar's notices were gathered into one on a busy day |
| Two soft hollow beeps | Radar: stopped | One of the radars you rely on has stopped sending scans. Its silence doesn't mean the storms have gone |
| Two quick knocks | Storm report | Someone reported a funnel cloud, a waterspout, hail, damaging wind, flash flooding or a debris flow to the Weather Service near one of your places. It has already happened: a report, not a warning |
| Two quick knocks, twice, a little louder | Tornado report | Someone reported a tornado to the Weather Service near one of your places. A report of what was seen, not a warning: a tornado warning comes as an alert |
| Two soft chimes, the second an octave higher | Update | A new version of the app is ready to install, from Settings, on the Updates and media tab |
| Two falling chimes | All clear | A warning was cancelled or has ended |

The radar's sounds share one note and one pattern. The kind of beep says what sort of news it is: smooth, a clean steady tone, for routine radar news; buzzing, like a buzzer, for urgent news; hollow, soft and round like a muted flute, for the radar itself. For the smooth and buzzing ones, how many beeps says how urgent: one is routine, two urgent, three a sign of a tornado. The hollow ones are one when something the radar told you about has ended or a radar is back, two when a radar has stopped. After the beeps, a tick, a very short dry click like a clock's, marks the radar's news: urgent news with no tick is NOAA's estimate, not one radar's reading. The forecast discussion's tick is different: a single soft tick on its own, with no beeps before it.

When you've closed the window and the media library is installed, most sounds are followed by a short recorded line, a second or two long, saying what they're for: *"Tornado warning."*, *"TVS, tornado signature detected. Near home."*, *"Hail reported nearby."* A radar line has *"Near home."* or *"Near one of your places."* joined after it when the news is near one. With the window open you hear the sound alone, then the scenes' narration and your screen reader say what it was, so the line never talks over them, and one already playing stops when you open it. Closed, to the tray or to the taskbar where there's no tray, the narration has stopped, and the sound and its line are what you get, with the notification. The lines are recorded in an AI-generated voice, not anyone in particular. A warning's line is its name; a Tornado or Flash Flood Emergency, a destructive thunderstorm or a particularly dangerous situation says so first, and an all-clear or extension says which alert, then *"Has ended."*, *"Cancelled."* or *"Extended."* Routine radar news, forecast discussions and the Settings play buttons have the sound alone. Without the media library every sound plays alone. The line plays at the alert sounds' volume, so *Alert sound volume* at 0 silences it with them; it has no switch of its own, and *Use voice clips for narration* doesn't affect it. Minimizing the window isn't closing it, and the sound plays alone. A desktop feature: the web version plays the sound alone.

The sounds play on their own channel, at their own volume, whether or not voice clips are on. Music, voice and Weather Radio dip while one plays. None of them is the EAS Attention Signal or Weather Radio's 1050 Hz alarm, so the app's alerts can't be mistaken for a real broadcast.

- `3` — speak the currently active alerts on demand, at any time, sorted most severe first. Says "No active weather alerts" when there are none.

**Changing your home location resets alert tracking**, so alerts already in effect at the new location are announced as if fresh. You will never silently sit inside a warning you were never told about because it was already active when you arrived.

### Warnings at your favorites

Turn warnings on for a favorite with `A` in Favorites. They're off until you do: a sound for a town you only look in on soon teaches you to ignore the sound.

For a place with warnings on, the app checks right after each home check and tells you only what changes what someone there should do:

- **A new warning**, or one upgraded or replaced, is said assertively with the place: "Tornado Warning for Moore, OK." Several at once are one utterance: "2 warnings at your favorites. Tornado Warning for Moore, OK and Edmond, OK. Severe Thunderstorm Warning for Edmond, OK." The headline of each follows politely.
- **A warning cancelled or ended** is said politely: "Tornado Warning for Moore, OK has ended."
- One sound per check, the most urgent, played after any home sound rather than over it. On desktop, a notification for each, naming the places.

Warnings means the Prepare level and above, including particularly dangerous watches. Other watches, advisories and extensions are left out. A warning that covers home as well is told once, at home. Favorites don't take over the scene loop, and nothing takes focus or raises the window.

### Mesoscale discussions

A mesoscale discussion is forecasters saying they're watching an area for the next few hours: the Storm Prediction Center for severe storms and winter weather, the Weather Prediction Center for heavy rain. It often comes before any watch, with the chance of one, so it's the earliest official word that a watch may be coming.

You hear one when its area covers home, or a favorite you've switched on with `D` in Favorites. Covers means inside the outline the forecasters drew, not just the same state. It's said politely, once, naming every place it covers:

"Mesoscale discussion 423 for Norman, OK: Severe potential, Tornado Watch likely, 95 percent chance of a watch. Until 5:15 PM CDT." Then the forecasters' summary.

A soft, low chime plays, after any warning sound rather than over it, and on desktop a notification shows it too. A discussion re-sent with a correction isn't told again. When you start the app, discussions already in effect are told. If Settings or another dialog is open, the announcement waits until you close it.

To hear one again, or the forecasters' whole discussion, use [Discussions mode](#discussions-mode) in Map Navigation.

Settings → What to tell me → Discussions turns home's off, or a kind off for every place: severe storms and tornadoes, winter weather, heavy rain and flash flooding. All are on by default; favorites are off until you press `D`.

## Storms on radar

The app reads the radar around home every couple of minutes and tells you, politely, about storms it finds: one heading for home and due within the hour, a new one of moderate rain or heavier (or any size within 80 miles), and one that has grown stronger. Each storm is told once, with what it is, where it is, how it's moving and when it should arrive: *"Storm approaching. Heavy rain, 23 miles west of you, moving east at 30 miles per hour, about 46 minutes away."* The time is an estimate, a straight line drawn from the last two looks at the radar. A storm that is new and already heading your way is one notice: *"New storm approaching."* Three or more in one check, as when a line of storms comes onto the radar, are one summary: how many, and the nearest one heading for home.

When one of them is heading for home or within 30 miles, the radar's sound, one smooth beep and a tick, plays after any alert sound, and a desktop notification shows it too, so it reaches you with the window closed to the tray. Storms farther off are only spoken: on a busy day the radar finds new cells all over its 150 miles every couple of minutes, and a sound for each would soon be one you stopped hearing.

This is the app's own reading of the radar, not a warning, so it is never worded or sounded as one. It can tell you about rain and storms before any official alert exists; when there is one, the Weather Service alert is what counts. Turn these off in Settings → What to tell me → *Announce rain and snow found on the radar map*; Weather Service alerts are told whatever that says. The radar scene and Map Navigation's Rain and snow mode list every storm the scanner has found.

### What the radars detect

The app also follows the Weather Service's own radars near home and your favorites, up to three for each place and eight in all, and tells you what they detect inside the storms: rotation (a mesocyclone), very tight rotation that can mean a tornado (a tornado vortex signature, or TVS), and large hail. These come from the radars' own detection products, updated with every scan, about every five minutes, or faster in severe weather.

What was found comes first, then which radar's scan it is from, then where the storm is: *"Possible tornado, very tight rotation; very strong rotation has formed, reaching down below 2,000 feet; hail up to 2 inches, hen egg size. Storm W0, Paducah radar, 9:23 PM scan. It is 5 miles north-northeast of you, moving east-northeast at 58 miles an hour, away from you."* When the storm is far from the radar, the radar's lowest beam passes high over it, and the app says how high: rotation below that height can't be seen.

- **A radar's first scan** is summed up in one line: how many storms, how many rotating, any with very tight rotation, how many with hail an inch or larger, how many the app has measured debris in: *"2 with debris"*, or *"2 TDS"* in radar terms, and any lines of storms and bows it found. Only the urgent ones are then told one by one.
- **A storm seen by two radars** is told once, from the one that sees it best.
- **Routine news** about a storm, such as a storm growing fast, isn't repeated for 15 minutes. A tornado signature, strong rotation or large hail is told every time it is seen.
- **In a busy scan**, every urgent storm is told, and routine news for up to three; the rest are counted: *"8 more storms with news in this scan."*
- **A radar that stops sending.** When no new scan has come from one of the radars for 25 minutes while the others are sending, that's said once, with the radar that sees home instead (or the favorite, when home isn't near that radar) and how high its lowest beam is there, since storms low down may not be seen: *"No new scan from the Paducah radar in 30 minutes. It may be down. Until it's back, home is seen by the Fort Campbell radar, 75 miles away, that radar's lowest beam roughly 6,500 feet up there."* Its first scan after that is told too: *"The Paducah radar is sending scans again."* When nothing comes in at all, as when the connection drops or the computer sleeps, that isn't taken as the radars stopping.
- **The Weather Service's notices about its radars.** The office that looks after a radar sends a short notice when it goes down for repairs or maintenance and when it's back. For the radars the app follows, each new notice that a radar is down or back is told in the office's own words, with the radar's code as *"the radar"*, its shorthand spelled out and its times on home's clock: *"Weather Service notice for the Fort Smith radar: The radar will be down for maintenance through noon."* When the app starts following a radar, the latest notice from the last 12 hours is told only if it says the radar is down. Notices about a change of settings, or tests, aren't told. They're looked for every five minutes, and one sent over two hours before the app saw it isn't told.

Both have a quiet notification, the radar's name first. A radar that stops plays two soft hollow beeps, then *"Radar: one of your radars stopped sending."*; one sending again plays one, then *"Radar: one of your radars is sending again."* The office's notices have no sound. They go with *Announce what the radars detect in storms*. A radar gone quiet is also said in Map Navigation's Storms mode, on entering and in the panel, and on `V` and `Enter`. A time range in a notice is said with "to", and a midnight that starts tomorrow is *"midnight tonight"*.

A tornado signature, debris, or rotation down to the radar's lowest scan gets three buzzing beeps and a tick, and an urgent desktop notification. Moderate or stronger rotation, or rotation getting stronger, a tornado signature high in a storm, a bow and large hail get two buzzing beeps and a tick, and a notification. When you've closed the window, each is followed by a short recorded line saying which, and *"Near home."* or *"Near one of your places."* when it's near (see [Alert sounds](#alert-sounds)). Routine news gets the radar's plain sound, one smooth beep and a tick, with no line, and a notification, only for a storm within 30 miles of one of your places, or passing that close within the hour. Notifications are short and in plain words: *"Possible tornado, 5 miles north-northeast of you."* On a busy day they're kept to a few: a tornado signature or debris always has a notification of its own, but once three others have gone out in ten minutes, the rest of each round are gathered into one, *"4 radar notices"*, that names them in turn and ends *"Map Navigation's Storms mode has them all."* A single one left over still goes alone. Nothing is left out of the speech, and the gathered notification is as quiet as the rest.

These have their own switch, Settings → What to tell me → *Announce what the radars detect in storms*, so either kind can be heard without the other. Like the storms above, this is the radar's reading, not a warning. A tornado signature often comes before a tornado warning, and sometimes no tornado follows. It is told politely, never as an alert, and it never brings the window forward.

### Rotation and debris the app measures

The radars' detection products say where a mesocyclone is, but not how tight it is or whether it's lifting debris. So while a storm the radars track is within 50 miles of home or a favorite, the app also reads that radar's lowest scan of the winds toward and away from it (velocity), of how alike the things in the beam are (correlation coefficient) and of how much it reflects, and measures each storm's rotation itself: the fastest wind toward the radar beside the fastest away, how far apart they are, and how high the beam is there. Where the rotation is, it looks for debris: things in the beam as unlike as broken trees and roofing, with a strong echo. When it finds some, it reads the next three scans up to say how high the debris goes.

- **Debris** a likely tornado has lofted, with strong rotation beside it: *"The radar is seeing debris lofted by a likely tornado, up to at least 6,500 feet. Storm W0, Paducah radar, 9:29 PM scan. …"* It's urgent, with the three-beep sound and an urgent notification. Less of it, or beside weaker rotation, is *"the radar may be seeing debris lofted by a tornado"*, with the same sound and *"Possible tornado debris detected."*; becoming certain is said again. In radar terms: *"TDS, CC 0.41, debris at 1,500 feet"*. Far from the radar the debris can drop out of a scan while the tornado goes on, so it's held through one scan, and *"The radar no longer sees debris, though a tornado can go on without it"* comes after two without it, with one soft hollow beep. It doesn't mean the tornado is over. "Seen" is the app's choice of at least six of the radar's boxes with debris beside rotation of 35 knots or more; fewer is "may be".
- **Tight, strong rotation**: rotation a mile and a half across or less, said when it first becomes strong or very strong in 12 minutes: *"Rotation measured very strong, tight, about 1,500 feet up."* "Measured" is what tells it from the radar's own mesocyclone strength, which can differ. Strong is a rotational velocity of 45 knots or more and very strong 60, the app's choice, and tight is a mile across or less. When the radar's own rotation news is said in the same scan, the two are one clause, and debris already gives the height: *"The radar is seeing debris lofted by a likely tornado, about 5,500 feet up; rotation getting stronger, now very strong, and measured tight."* In radar terms: *"inbound 117, outbound 97, Vrot 107 knots, 1.2 miles across, at 1,500 feet"*, or *"gate to gate"* when the two are side by side on the radar's picture. Not said when the radar's own tornado signature or rotation reaching down is said in the same scan.
- **Where the rotation is**, when it's 2 miles or more from the storm's centre, as it can be at a big storm's back edge: *"The strongest rotation is 3 miles west of Moore, away from the storm's centre."*, or *"…over Moore, …"*, or *"…over your location, …"* at home.

Rotation is measured only where the storm's echo is: a strong wind shift in clear air near the radar, which the radar's velocity folding can make, isn't a tornado and isn't told.

It's measured only for storms within 50 miles of a place, as reading the pictures is about a megabyte a scan for each radar. Replays measure their storms near the town too. Like everything else here, it's the radar's reading, not a warning: debris on radar is strong evidence of a tornado, but the Weather Service's warning is what counts.

### Lines of storms and bow echoes

From the same lowest scan, the app looks for lines of storms: strong echo (40 dBZ or more) at least 60 miles long and three times as long as it is wide, small gaps between its storms bridged. A forecaster may call such a line a QLCS (quasi-linear convective system). Where the line's leading edge, the side the storms are moving toward, bulges out ahead of the line either side, it reads the radar's winds behind the bulge. With 50 knots or more there, it's a bow, the line pushed out by the wind behind it, where damaging straight-line winds are most likely.

- **A line forming** is said once, by the storm nearest its middle, on its second scan, once it has moved: *"Part of a line of storms about 170 miles long, running northeast to southwest, moving east-southeast at 50 miles an hour. Storm Z9, Davenport radar, 12:37 PM scan. …"*, or in radar terms *"line of 40 dBZ echo, 170 miles long, oriented northeast to southwest, motion toward 120 degrees at 44 knots"*. The motion is the line's own: how far its leading edge moved across it since the scan before. That's often faster than its storms, which slide along the line as it moves; it's left out when it isn't known, or under 5 miles an hour. Which way the line runs is said to the nearest of four (north to south, northeast to southwest, east to west, northwest to southeast), and which way it moves to the nearest of 16 points, or in degrees in radar terms. It isn't said again as its middle moves from storm to storm. A line of supercells is a line by its shape as much as a squall line is, so the app says only what the shape is.
- **Rotation on a storm in a line** says so after the storm's name: *"Storm H4, on a line of storms, Jackson radar, 8:06 PM scan."*, or *"line-embedded"* in radar terms. Rotation in a line can form and reach the ground quickly, with less warning than a lone storm's. Not said when the line or its bow is the news, as that says it already.
- **A bow** is said by the storm leading it, and urgent: *"The leading edge of a bow in the line of storms, 8 miles ahead of the line on either side, with winds of at least 130 miles an hour behind it, about 5,500 feet up. Storm L9, Davenport radar, 12:30 PM scan. …"* In radar terms: *"bow echo, apex 8 miles ahead, rear inflow 112 knots at 5,500 feet"*. The wind is what the radar's beam measures at its height there, not at the ground, and only the part of it along the beam, so the wind is at least that. Those winds are aloft; gusts at the ground are usually lower, as Storms mode's `S` says after the bow. A bow on its own, not part of a line, is *"Bowing out 8 miles ahead of its sides, …"*. Like debris it's held through one scan without it, and said again only when it comes back after two.
- **A radar's first-scan summary** counts them: *"a line of storms about 180 miles long; 2 bow echoes with strong winds behind them"*, or *"1 line of 40 dBZ echo, longest 180 miles, 2 bow echoes"*.
- **Storms mode's `S`** adds the line the storm is part of, which way it runs and how it's moving, and the bow it leads.

Lines are looked for only while the radar's pictures are being read, which is only while a storm is within 50 miles of one of your places, and only within about 140 miles of the radar. The Iowa derecho of 10 August 2020 on the Davenport radar is what the app was tuned on: it found the bow passing Cedar Rapids with 112 knots behind it. Lines and bows are the app's own reading of the lowest scan, not the Weather Service's products, and can differ from a forecaster's call.

### Hail and rotation near your places

The app also reads NOAA's mosaic of all radars combined (MRMS) around home and your favorites every two minutes, and tells you when it shows, within 3 miles of one of them:

- **Hail**, estimated three quarters of an inch or larger: *"Hail up to 1 inch, quarter size, estimated, 3 miles southwest of you. From all radars combined, NOAA's mosaic at 9:28 PM."* It's said again only when it reaches a larger named size, *"Hail near you getting larger: …"*, and once it has been under three quarters for 10 minutes, *"The hail near you has ended."*
- **Rotation that passed**, moderate or stronger on the mosaic's track of spin near the ground over the last hour: *"Very strong rotation passed 2 miles southwest of you in the last hour, near the ground, strength 38. The radar sees spin, not a tornado."* It's said again only when it's a band stronger, and forgotten after an hour with none near.

Where the hail or spin *is*, not where a storm may go: storms heading your way are the radar detections' news above. Hail of 2 inches or more and strong or very strong rotation are urgent; the rest are routine, and *How much to tell* chooses which you hear. The urgent ones play two buzzing beeps with no tick, the sound for NOAA's estimates, and a line saying which; the routine ones play the radar's routine sound, one smooth beep and a tick. The hail ending is quiet unless it was 2 inches or more. Each has a notification, so they reach you in the tray. They go with *Announce what the radars detect in storms*, in the same radar words. Like the rest, this is the radar's reading, not a warning.

### Lightning near your places

With Settings → What to tell me → *Announce lightning near your places* on (it's off at first), the app reads the lightning the GOES weather satellite sees, every minute, and tells you when there's lightning within 10 miles of home or a favorite. The satellite sees *flashes*, in cloud and to the ground alike, and places each one to within about 5 miles, so distances are "about":

- **Lightning within 10 miles**, the nearest first: *"Lightning within 10 miles of you, the nearest about 6 miles northwest: 4 flashes in the last 5 minutes. Seen by a weather satellite."* The first time lightning is told after the app starts, it adds *"Flashes include in-cloud lightning."*
- **Within 3 miles**, once more: *"Lightning within 3 miles of you, the nearest about 2 miles north: 3 flashes in the last 5 minutes. Seen by a weather satellite."*
- **None for 30 minutes**: *"No lightning within 10 miles of you seen by the weather satellite for 30 minutes. The most was 24 flashes a minute, at 9:20 PM."* Said only when the satellite's files covered all 30 minutes: when some were missing, the 30 minutes start again after them, as a missing file is no lightning *seen*, not none there.

- **A lightning jump in a storm**: a storm the radars track, within 50 miles of home or a favorite, whose flashes a minute suddenly rise well past how much they'd been changing over the ten minutes before, to 10 a minute or more: *"Lightning jumped in storm W0 on the Paducah radar: 24 flashes a minute, up from 6 four minutes ago. It is 12 miles west of you, moving east at 35 miles an hour, reaching you about 9:40 PM. Seen by a weather satellite."* A jump often comes before hail, damaging wind or a tornado, and often doesn't. It's said once a storm in 15 minutes, needs 14 minutes of the satellite's files without a gap, and is storm news: *How much to tell* at *Routine changes too* or more.

When the newest flash is more than two minutes old, its time is said: *"…, the latest at 9:14 PM."* In radar terms: *"GLM: 4 flashes within 10 miles of you in the last 5 minutes, nearest about 6 miles northwest."*; with *Both*, the plain words with *(GOES GLM)* after the satellite. A favorite is told by name.

Lightning within 10 miles, the 30 minutes without, and a jump have a quiet notification; within 3 miles also plays two buzzing beeps, NOAA's estimate sound, then *"Lightning detected close by."* All of them reach you in the tray, as notifications, like the radar's other news. This is what the satellite saw, not a warning or advice; *How much to tell* doesn't apply to lightning near your places.

The satellite's files are large, about 80 megabytes an hour, so they're read only while the radars track a storm within 50 miles of home or a favorite, or lightning told near one hasn't been said to have ended. That's why it has its own switch: on a metered connection, leave it off. While it's on, replays tell lightning near the storm's town too.

### NOAA's storm chances

NOAA's storm model, ProbSevere, is a computer program at the National Weather Service's centres that looks at each storm every two minutes, from the radars, the weather satellite's lightning and the air around the storm, and gives its chance of producing a tornado, hail an inch or larger, or wind of 58 miles an hour or more in the next hour. With Settings → What to tell me → *Announce NOAA's storm chances (ProbSevere)* on (it's on at first), the app reads it for the storms the radars track within 50 miles of home or a favorite, and tells you when a storm's chance of one of them reaches 30, 50 or 70 percent:

- *"NOAA's storm model, an estimate and not a warning, gives storm W0 on the Paducah radar a 52 percent chance of a tornado in the next hour, up from 18 percent eight minutes ago. The chance of hail an inch or larger is 40 percent, and of wind of 58 miles an hour or more, 35 percent. It is 12 miles west of you, moving east at 35 miles an hour, reaching you about 9:40 PM."*

Each level is said once for a storm, only on the way up. A chance that falls under half the level for 10 minutes and then reaches it again is said again. Hazards that reach a level together are one message, tornado first. *"an estimate and not a warning"* comes before every tornado chance, and before the first hail or wind chance after the app starts. A storm new to the model says *"its first estimate for this storm"*. In radar terms: *"ProbSevere, cell W0, Paducah radar: ProbTor 52%, up from 18% in 8 minutes; ProbHail 40%, ProbWind 35%."*; with *Both*, *(ProbSevere)* follows the model's name.

**What the percentages mean.** They're a statistical model's estimate, made from how storms that looked like this one behaved in the past. A 52 percent chance of a tornado means about half of such storms made one; the other half didn't. Expect false alarms: a storm the model gives a high chance often does nothing, and now and then a storm it gave a low chance does. It's one more thing to listen to, not a warning. The Weather Service's warnings are a forecaster's judgment, and they come first.

A tornado chance of 50 percent or more is urgent storm news: it plays two buzzing beeps with no tick, NOAA's estimate sound, and has a notification, under *How much to tell* at *Strong rotation and large hail too* or more. The other chances are routine and quiet, with a quiet notification, at *Routine changes too* or more. They reach you in the tray, like other storm news. They never play the warning sound, never use the alert channel, and never bring the window forward.

Turning it off leaves the radar's own tornado signature news and the Weather Service's warnings as they are. It reads about a kilobyte to find the newest file and the file itself, under 1 megabyte an hour, only while a storm is within 50 miles of one of your places. NOAA keeps the model's files only a day, so replays don't have it.

### Storm reports

When spotters, emergency managers, police, the public and others tell the Weather Service what a storm did, the office sends it out as a local storm report. The app reads every office's reports, from the Iowa Environmental Mesonet, about once a minute, and tells you the ones near home and your favorites: a tornado, funnel cloud or waterspout within 50 miles, and hail a penny or larger, a thunderstorm wind gust of 50 miles an hour or more, thunderstorm wind damage, or flash flooding within 30 miles. Snow, rain and river floods are in the reports too, and aren't told.

The event comes first, then where it is from you, the nearest town, when and who reported it, then the office's own words: *"Tornado reported 8 miles west of you, near Trio, Alabama, 3 minutes ago, by the Weather Service. The report says: Tornado debris signature observed at County Road 29 and Highway 82."* A report near a favorite is told from it, by name.

While the radars are watched, a report the radar had a storm near is followed by that storm, how near it was, and where it is now, in the radar narration's words, before what the report says: *"Storm W0 on Birmingham radar was about 3 miles from there at the time. It is 5 miles west of you, moving east at 35 miles an hour, reaching you about 4:10 PM."* It says how near, not that this storm made what was reported: the radar's storm centre is the middle of its rain. Nothing is said when no storm was within 8 miles, or the radar's newest scan is over 15 minutes old.

The office's shorthand is said in words, a remark in capitals is said in ordinary case, and a remark too long to listen to is cut at a sentence.

- **Each report is told once**, though offices send the same report again in later bulletins. A funnel cloud later reported as a tornado is told again, as a tornado.
- **Only reports from the last hour** are told: one of an hour ago is history. Reports from the hour before the app started are told when it starts.
- **In a busy hour**, every tornado report is told, and up to three others, nearest first; the rest are counted: *"And 4 more storm reports near your places. Map Navigation's Storm reports mode lists them."*

A tornado report knocks twice, twice over, with an urgent desktop notification; the others knock twice, with an ordinary one, carrying everything that was said, so a report you missed can be read again in your system's notification history, or heard again in Map Navigation's [Storm reports mode](#storm-reports-mode). One sound plays for each check, after any alert sound. A report has already happened, so it is told politely, never as an alert, and it never brings the window forward. Turn these off in Settings → What to tell me → *Announce storm reports near your places*; warnings are told whatever that says.

## Storm and fire outlooks

The Storm Prediction Center, in Norman, Oklahoma, rates the risk of severe storms (tornadoes, damaging wind or large hail) for today and the next two days, on five levels: Marginal (1), Slight (2), Enhanced (3), Moderate (4) and High (5). The app tells you when home, or a favorite you switch on with `O` in Favorites, first has a risk on one of those days, politely, with a soft open chord and a desktop notification, so it reaches you with the window closed to the tray:

*"Severe storm outlook for Huntsville, AL. Today: Slight Risk, level 2 of 5. Chance within 25 miles: tornado 2 percent, damaging wind 15 percent."*

The percentages are the forecasters' chance of that hazard within 25 miles of the place. After that you hear about that day again only when its risk changes: *"Today: raised to Enhanced Risk, level 3 of 5, from Slight Risk"*, or lowered, or *"no severe risk now; it was Marginal Risk."* Today's outlook is updated five times a day, and most updates keep the same risk; those aren't news, so they aren't told. Nor is a change in the chances alone: the risk level is drawn from them, so a change that matters moves it. After midnight, the day before's outlook runs until early morning beside the new day's, and is called *Tonight*. A risk told for Tuesday on Sunday isn't told again on Monday, unless it has changed. General thunderstorms alone aren't a severe risk and aren't told. Risks already out when the app starts are told then.

An outlook is for planning your day, not a warning, and it is never worded or sounded as one. A watch or warning, when one comes, is what counts. Settings → What to tell me → Storm and fire outlooks turns home's off.

### Fire weather

The same forecasters rate the risk of fires spreading, from wind and dry air, for today and tomorrow, on three levels: Elevated (1), Critical (2) and Extremely Critical (3). They also mark where dry thunderstorms are likely, isolated or scattered: storms whose lightning can start fires while bringing little rain. The app tells these the same way, with the same soft chord:

*"Fire weather outlook for Amarillo, TX. Tomorrow: Critical fire weather, level 2 of 3."*

And again only when a day's risk changes: *"Today: Fire weather raised from Critical to Extremely Critical, level 3 of 3"*, or *"No fire weather risk now. It was Elevated."* A Red Flag Warning, when one is issued, comes as an alert like any other warning. Home's fire outlooks have their own checkbox in Settings → What to tell me → Storm and fire outlooks; a favorite gets them along with its storm outlooks when you press `O`.

### Reading the outlooks

Press `O` from the scenes (or `Ctrl+5` from anywhere in the desktop app) to read the outlooks now in effect, whether or not they're news. It opens with home's risk today. Then there's a section for each day: storms today, tomorrow and the day after, and fire weather today and tomorrow, each with the time it was issued. After those come the forecasters' own discussions, one for each day: the headline, their summary, and the reasoning, for the whole country. They're in the forecasters' words, abbreviations and all.

- `↑` `↓` — sections
- `←` `→` — paragraphs
- `Home` / `End` — the first or last section
- `Enter` — read the whole section. In a discussion, which can be long, it reads the paragraph you're on
- `Page Down` / `Page Up` — the next or previous favorite. Every favorite is there, switched on or not
- `O` or `Esc` — back to the scenes

If a day's outlook can't be read, its section says so, and it's tried again each time you open the outlooks. If only an older copy is at hand, it says when that was issued. The Storm Prediction Center covers the 48 states between Canada and Mexico, so there are no outlooks for places in Alaska, Hawaii or the territories.

## Hurricanes

The National Hurricane Center, in Miami, tracks every hurricane, tropical storm and tropical depression in the Atlantic and the eastern and central Pacific, and forecasts where each one's center will go for the next five days. The app tells you when one is first forecast to come within 500 miles of home, or of a favorite you switch on with `H` in Favorites: politely, with a soft swirl of four notes and a desktop notification, so it reaches you with the window closed to the tray.

*"Hurricane Melissa, category 4, is forecast to come within 100 miles of Hamilton, Bermuda. Its center is about 1,250 miles southwest of Hamilton, Bermuda, moving north-northeast at 8 miles an hour, with top winds of 145 miles an hour. Forecast to pass nearest early Friday morning, about 70 miles northwest of Hamilton, Bermuda, as a hurricane."*

After that you hear about it again when it's forecast nearer, within 250 and then 100 miles; when it strengthens or weakens, a new category or a new name (*"Tropical Storm Melissa is now Hurricane Melissa, category 1"*); and once when it's no longer forecast to come within 500 miles, or when the Hurricane Center stops advising on it because it has died out or is no longer tropical. Each new advisory, every six hours, moves the forecast track a little. A track that moves back out a band isn't told, and the 500-mile line counts only once a storm is well past it, at 550, so a storm on the edge isn't told coming and going with every advisory. Storms already out when the app starts are told then. Nothing is said while none is near.

Distances are to the storm's center, and a hurricane's winds reach out from it: tropical-storm winds can be felt a hundred miles or more away. The hurricane and tropical storm watches and warnings for where you are come from the National Weather Service as alerts, with their own sounds, and they are what to act on. Settings → What to tell me → Hurricanes turns home's off.

## River and coastal floods

The National Water Prediction Service reads thousands of river and tide gauges, and the river forecast centers forecast many of them days ahead: how high the water will crest, and when. Each gauge has flood stages set by the local Weather Service office, minor, moderate and major. The app tells you when a gauge within 15 miles of home, or of a favorite you switch on with `R` in Favorites, is flooding or forecast to: politely, with three soft notes stepping up and a desktop notification, so it reaches you with the window closed to the tray.

*"Flood forecast for Tar River at Tarboro: minor flooding, cresting at 19.5 feet tomorrow morning. Flood stage is 19 feet. It's at 15.9 feet now."*

*"Flooding now for St. Johns River near Sanford: major, at 9.1 feet. Flood stage is 5.5 feet. Forecast to crest at 9.2 feet after midnight tonight."*

A gauge is named as the Weather Service names it, with your place added when the name doesn't already say where: *"Contentnea Creek at Hookerton, near Kinston, NC"*. After the first notice you hear about it again when the forecast is raised to a worse level, when the forecast flood arrives, when the flooding gets worse, and once when it's over: *"Flooding over for Tar River at Tarboro: below flood stage, and not forecast to flood again"*, or *"Flood no longer forecast"* if it never flooded. Easing from major to minor isn't told: it's still flooding. Action stage, when the water is near flood stage and officials start to prepare, isn't told either. A gauge near home and a favorite is told once, named with the nearer. Gauges already flooding when the app starts are told then. When more than three gauges change at once, as in a big flood, you hear them as one summary, worst first: *"5 flood changes at gauges near your places, worst first: St. Johns River near Sanford, major flooding now; …"*

Tide gauges on the coast count too, so coastal flooding at high tide is told the same way. The flood warnings themselves come from the National Weather Service as alerts, with their own sounds, and they are what to act on. Settings → What to tell me → River and coastal floods turns home's off.

## Earthquakes

The app tells you about earthquakes the US Geological Survey has located near home, and near any favorite you switch on with `E` in Favorites. By default: magnitude 3.5 and up, within 100 miles of home. It checks every couple of minutes, so you hear one a few minutes after it happens, once, politely:

*"An earthquake, magnitude 4.5, 19 miles southwest of home, 37 minutes ago, near Manhattan Beach, California."*

A soft chime that falls plays, after any warning sound rather than over it, and a desktop notification shows it too. A quake is told only in its first hour, so one the USGS finishes locating later isn't told late. Three or more in one check, as in a run of aftershocks, are told as one: how many, and the largest. Map Navigation's [Earthquakes mode](#earthquakes-mode) lists the past week's, smaller ones too.

**This is not an earthquake warning.** It is told after the shaking, from the USGS's list of earthquakes that have happened. An app on the web can't warn you before shaking arrives: the seconds of warning come from **ShakeAlert**, the USGS's early warning system on the West Coast, delivered through:

- **Wireless Emergency Alerts** on your phone, for the strongest shaking. On by default; check that Emergency Alerts are on in your phone's settings.
- **Android Earthquake Alerts**, built into Android phones, which uses ShakeAlert where it runs and phones' own sensors elsewhere. In Settings, under Safety and emergency.
- **MyShake**, the free app from UC Berkeley, which alerts for lighter shaking than Wireless Emergency Alerts do.

Settings → What to tell me → Earthquakes turns home's off, and sets the smallest magnitude (2.5 to 6) and how far away (25 to 500 miles), for home and favorites alike.

## NOAA Weather Radio

The application can stream live NOAA Weather Radio transmitters in the background, via weatherUSA's community relay network, on an independent audio channel. Narration ducks the music but **never** ducks the radio — the radio might be telling you about a warning.

- `0` — turn the radio on or off. Turning it on says the station, its town, and how far it is from home.
- `9` / `Shift+9` — the next station, farther from home, or back to a nearer one
- `Shift+0` — say which station is playing
- `2` / `Shift+2` — radio volume up / down 5%, announced
- Settings → Sound → NOAA Weather Radio — enable, station picker, volume

**Choosing a station.** Until you choose one, the radio plays the station nearest home, by distance, and moves with home when you change it. `9` goes through the others from the nearest outward, and says each one: *"WNG676, Clearwater, Minnesota, 40 miles from home. 2 of 118."* The radio changes when you stop pressing, so you can go past several quickly. At either end it says *"Nearest station."* or *"Farthest station."* and stays there. Coming back to the nearest one follows home again; any other stays until you change it.

While the radio is on, the top of the window shows the station: *"Weather Radio: KEC65 Minneapolis and St. Paul, MN"*.

**Using the picker.** In Settings, type a call sign or a city or state: "KEC", "Denver", "TX". Leave it blank for the station nearest home. After a pause your screen reader hears how many stations match. Down and Up walk the matches without leaving the field, Enter chooses one, and Escape closes the list (a second Escape closes Settings). You can also type a call sign that isn't listed, such as KEC49 or KEC55_2. If what you typed isn't a station or a call sign, it isn't saved, and the field says why. If the live station check fails, the note read with the field says so.

The stations are receivers that volunteers run and weatherUSA relays, about 118 of them in December 2026. The Weather Service has about 1,000 transmitters; the rest can't be heard over the internet this way, so the nearest station may be some distance from you. The list is read again each time the radio is turned on and each time Settings opens.

**If a stream fails**, the player retries with increasing delays; after five consecutive failures it says the station is unavailable. `9` goes on to the next one, and turning the radio off and on with `0` tries the same one again.

**On the web version**, Weather Radio comes through the website itself, because browsers won't play the relay's streams directly. If it plays in the desktop app but not in your browser, the website's side of it is down; try again later, or use the desktop app.

## Themes: seven generations of hardware

Ten themes recreate seven generations of TWC hardware. A theme sets the visual skin, typography, background art, music pool, **scene order**, and default narrator. Change it in Settings → General → Theme.

They are not equally complete. Some are finished reconstructions; others are correct in palette and typography while their distinctive page layouts are still being built. Honest status is given for each.

**WeatherStar 3000 (1988–1990)** — TWC's pre-4000 local unit. Blocky coloured text on a dark blue/purple field. No narration (the 3000 had no local voice, so its default narrator is Silent), no graphical weather icons, and no radar — the 3000 couldn't render it locally, so the scene order drops it. *Status: palette and typography correct; the text-page renderer stack is not built yet.*

**WeatherStar Jr (1993–2014)** — the budget Wegener unit for small cable operators. Inherited the 3000's product set and screen layouts; the only WS4000 DNA is the cleaner typeface. Text-only pages, no on-unit radar, no cartoon icons. *Status: as WS3000 — awaiting the same renderer stack.*

**WeatherStar 4000 v1 (1992–1995)** — the iconic one, from the years Dan Chandler's voice introduced each screen. Flat orange header strip with a dark-blue diagonal cut on the right, full-bleed solid blue content pane with a cyan inner border, yellow Star4000 Extended titles, gold Star4000 Large temperatures, and the 4000's own 1992 icon set. Extended Forecast is three vertical day-panels. The Almanac gets its own orange-top/purple-bottom split background. Radar has dedicated dark-blue chrome with an inline intensity legend. No bottom footer. *Status: most complete of the WeatherStar themes.*

**WeatherStar 4000 v2 (2005–2009)** — late-era redesign on the same hardware, and the application's default theme. Skewed parallelogram orange header over a narrow dark-blue band, a floating cyan-glow content box with a drop shadow on an orange-to-purple vertical gradient, and an always-on footer bar carrying contextual data. Radar switches to a pink/purple header with an eight-step PRECIP legend and a light off-white basemap with red state borders. Current Conditions adds a pressure-trend arrow and a ceiling field. The footer cycles through the temperature, wind, pressure and, where the station reports it, month-to-date precipitation; it steps aside on radar, as the real one did.

**WeatherStar XL (1998–2005)** — Interstate and Frutiger typography, deep navy palette, blue-sky cumulus wallpaper, 7-Day Outlook. *Status: the most complete theme overall.*

**Weatherscan Local (1999–2003)** — the pre-IntelliStar era running on XL hardware. Regional photographic backgrounds (neighbourhood, forest, ocean, mountain, southwest), Akzidenz-Grotesk typography, upper and lower display line text strips framing the content, and Trammell Starks' *Music for Local Forecast* as the soundtrack. No skylines, no yellow wedges — those came later.

**Weatherscan V1 (2003–2005)** — first era on the IntelliStar platform. City-skyline backgrounds with the "weatherscan" wordmark in blue Frutiger, and colour-coded arc-side curves per segment: yellow for local forecast, orange traffic, blue travel and airport, green garden and golf, teal health, purple ski. The 15-track in-house jazz catalogue, with Amy Bargeron as the voice.

**Weatherscan V2 L-bar (2005–2022)** — the final redesign, and the one most people remember from the shutdown. Interstate Bold in the outer chrome, Frutiger retained inside the content panel, the same skylines and segment accents, and the 33-track remastered stereo jazz catalogue. This is the only machine that renders in a different *shape* rather than just a different palette: a permanent left column carries the logo, the current observations and a long-range radar loop, and the scene content occupies a window to its right.

The column never speaks. `Tab` doesn't go to it and it never announces anything, so it can't interrupt a scene — the observations simply change underneath you every minute. To read it, use your screen reader's landmark navigation (`D` in NVDA and JAWS) and look for the region called "L bar", or browse into it with the arrow keys in browse mode. Everything in it is also available as a full scene: Current Conditions for the observations, Local Doppler Radar for a storm-by-storm walk of the radar.

In a narrow window the column folds into a band above the scene, since side by side there's too little room to read either.

**IntelliStar 1 (2003–2013)** — black-to-navy gradient palette with muted gold accents, Interstate typography, and a pool of 254 city-gradient backgrounds that rotate between scenes. Allan Jackson's voice, on the screens the real unit narrated: he reads the current conditions, the local forecast and alerts, names the Week Ahead, radar and traffic, and says nothing on the others. Your screen reader still reads every screen. *Status: icons and typography correct; several pre-2007 page layouts are still generic.*

**IntelliStar 2 / 2 Jr HD (2013–2022)** — the modern HD look. Bright blue palette, Interstate chrome with Helvetica Neue LDL body text (matching the June 2008 LDL redesign), and a combined background pool of 254 sharp HD generics plus 28 blurred IS2 Jr plates. Severe weather draws from a dedicated LOT8 severe background set. Jim Cantore's voice. The Local on the 8s windowed frame is built: the scene sits in a window above the LOT8s bar, which carries the wordmarks as text because the original logo art isn't in the repo.

**High contrast** (Settings → General → Display) can be layered on any theme for low vision. It replaces the photographs behind the text with black, so the text isn't fighting a picture.

## Narrators

The narrators are libraries of recorded voice clips, stitched together at runtime into sentences — the same technique the real hardware used.

- **Allan Jackson** — the deepest library by far, thousands of clips: current conditions, extended and hourly forecasts, local forecast narratives, alerts. The definitive TWC local-forecast voice. Default for the WeatherStar XL, IntelliStar 1 and Weatherscan Local.
- **Jim Cantore** — IntelliStar 2 era, including warning headlines and snow accumulation phrasing.
- **Amy Bargeron** — the voice of Weatherscan; scene intros for V1 and V2.
- **Chandler** — Dan Chandler's WeatherStar 4000 product intros, used until 1995.
- **Silent** — no clip narration at all. Era-correct for the WeatherStar 3000, which had no local voice, and the default for the later WeatherStar 4000 and the WeatherStar Jr, which had no Vocal Local (on those two you can still pick a voice in Settings). Your screen reader still announces everything, so nothing is lost — you just get the machine as it actually was.

Override the narrator for any theme in Settings → Sound → Audio → Voice narrator.

**Clip confidence.** Clip libraries were reconstructed from fan archives, and not every filename's meaning is certain. Each clip carries a confidence rating — confirmed, likely, or guess — and the "Clip confidence threshold" setting controls how adventurous the matching is. Set it to *confirmed* for only verified clips; *likely* (the default) is a good balance; *guess* uses everything. Anything without a suitable clip is simply carried by your screen reader instead, so a stricter setting means less recorded voice, never less information.

## Music and the audio mixer

Audio runs on three independent buses: **music**, **voice**, and **radio**.

- Narration **ducks** the music — music drops in level while a clip plays, then comes back.
- Narration **never** ducks the radio, because Weather Radio may be delivering a warning.
- Each bus has its own volume, adjustable live and persisted.

Music pools are era-matched to the theme: Trammell Starks' *Music for Local Forecast* for the WeatherStar and Weatherscan Local eras, the Weatherscan in-house jazz catalogue for V1 and V2, and dedicated IntelliStar 1 and 2 pools.

- `Ctrl+M` — mute/unmute music
- `Ctrl+Shift+→` — skip to the next track
- `1` / `Shift+1` — music volume up / down 5%

## Settings reference

Open with `,` (comma) or `Ctrl+,`; in Map Navigation's Grid Explorer, where comma steps the radar back a scan, with `Ctrl+,`. Close with Escape, which also silences speech, and takes you back where you were. Settings is a dialog: `Tab` and `Shift+Tab` move through its controls without leaving it, and the app's shortcuts wait until it's closed, so typing in it never sets anything off behind it.

Settings has five tabs: General, Sound, What to tell me, Scenes, and Updates and media (in the desktop app). It opens on the tab you used last, with focus on that tab, so your screen reader says which tab you're on and how many there are. Left and Right Arrow (or Up and Down) move between the tabs and show each one at once; Home and End go to the first and last. `Tab` goes from the tab into its settings, and on to **Close**. From anywhere in Settings, `Ctrl+Tab` or `Ctrl+Page Down` goes to the next tab and `Ctrl+Shift+Tab` or `Ctrl+Page Up` to the one before.

### General

**Accessibility**
- *Single-key shortcuts* — on by default. Turn off if you use speech recognition or press keys by accident: `M`, `N`, `R`, `Space`, the digits, comma and `?` stop working. The arrows, Page Up and Page Down, Escape, the function keys and every key with Ctrl keep working: `Ctrl+1` to `Ctrl+4` open the views in the desktop app, `Ctrl+,` opens Settings, `F1` or `Ctrl+/` opens Help, `Shift+F1` says the keys for where you are and `Ctrl+Space` pauses.
- *Map grid step* — default cursor step for Grid Explorer (1, 3, 5, 10 or 25 miles). Also changeable live with `[` and `]`.

**Theme**
- *Theme* — one of the ten hardware eras

**Display**
- *High contrast* — black backgrounds with yellow and white text, layered on any theme. It is also on whenever your system asks for more contrast, such as Windows High Contrast, whatever this box says.
- *Velocity colours* — the radar's velocity on Map Navigation's map: green toward the radar and red away, as usual, or blue toward and orange away, for colour-blind eyes. Either way toward is the lighter colour.
- *Reduce motion* — icons stand still, the radar shows its latest picture instead of a loop, the crawls stop, and the WeatherStar 4000's conditions bar shows every reading at once. Also on whenever your system asks for reduced motion.

**Startup** (installed desktop app)
- *Start when I log in* — off by default. Starts in the background, in the tray or minimized: alerts only.

### Sound

**Audio**
- *Background music* — on/off, and volume
- *Use voice clips for narration* — turn the recorded narrators off entirely and rely on your screen reader
- *Voice narrator* — override the theme's default
- *Clip confidence threshold* — confirmed / likely / guess
- *Post-narration delay* — how long a scene lingers after a narrator clip finishes, in seconds

**Alert sounds**
- *Alert sound volume* — separate from music volume. At 0, alerts reach you through your screen reader and notifications only.
- *Use the weather machine's own alert beeps* — off by default. Plays the theme's recorded beep, such as the NWS four-beep, instead of the standard sounds. Themes without one use the standard sounds.
- *Spoken narrator alert clips* — on by default, on themes with a narrator. After an Act now or Emergency sound, the narrator says the warning.
- *Play buttons* — hear each sound, with what it means

**NOAA Weather Radio**
- *Enable*, *station* (autocomplete over the live list), *volume*

### What to tell me

Weather Service warnings are announced whatever these say.

**Rain and snow on radar**
- *Announce rain and snow found on the radar map* — on by default. New, approaching and strengthening rain and snow the app finds in the radar picture. One heading for home or within 30 miles also gets the radar's sound, one smooth beep and a tick, and a desktop notification. Map Navigation's Rain and snow mode lists them.

**What the radars detect**
- *Announce what the radars detect in storms* — on by default. Rotation, tornado signatures and large hail, from the Weather Service radars near your places. A tornado signature, strong rotation or large hail also gets a sound and a desktop notification. Map Navigation's Storms mode lists these storms whether this is on or not.
- *Radar words* — *Plain words*; *Radar terms (TVS, mesocyclone, delta-V)*; or *Both: plain words, then radar terms in brackets*, the default and the longest to listen to. Notification titles are always in plain words.
- *How much to tell* — *Tornado signatures only*; *Strong rotation and large hail too*; *Routine changes too*, the default; or *Everything, including every new storm*. Each includes the ones above it.

**Lightning**
- *Announce lightning near your places* — off by default. Lightning flashes within 10 miles of home or a favorite, seen by a weather satellite (GOES), and when none has been seen there for 30 minutes; within 3 miles also gets a sound. Lightning jumps in a storm are told as storm news, under *How much to tell*. Uses about 80 megabytes an hour, only while the radars track a storm within 50 miles of one of your places. See [Lightning near your places](#lightning-near-your-places).

**Storm model**
- *Announce NOAA's storm chances (ProbSevere)* — on by default. NOAA's computer estimate of each storm's chance of a tornado, hail an inch or larger, or wind of 58 miles an hour or more in the next hour, for storms within 50 miles of home or a favorite. Told when a chance reaches 30, 50 or 70 percent, as storm news under *How much to tell*. It speaks and notifies in the tray, as other storm news does. An estimate, not a warning: it does not replace NWS warnings. Uses under 1 megabyte an hour. See [NOAA's storm chances](#noaas-storm-chances).

*Radar words* is available while *Announce what the radars detect in storms*, *Announce lightning near your places* or *Announce NOAA's storm chances (ProbSevere)* is on, and is the lightning's and the storm model's words too. *How much to tell* is available while *Announce what the radars detect in storms* or *Announce NOAA's storm chances (ProbSevere)* is on.

The two switches are for two sources, and one storm can be told by both: as heavy rain heading for home, and for the rotation in it. Turn either off to hear only the other. Anyone who had turned off the single switch these replaced finds both off.

**Storm reports**
- *Announce storm reports near your places* — on by default. Tornadoes, hail, damaging wind and flash flooding reported to the Weather Service, within 30 miles of home or a favorite, or 50 for a tornado or funnel cloud. Each gets a sound and a desktop notification.

**Discussions**
- *Tell discussions covering home* — on by default. Favorites use `D` in Favorites.
- *Kinds to tell* — severe storms and tornadoes, winter weather, and heavy rain and flash flooding, for home and favorites alike. All on by default.

**Storm and fire outlooks**
- *Tell storm outlooks for home* — on by default. Favorites use `O` in Favorites.
- *Tell fire weather outlooks for home* — on by default. Favorites get them with `O` too.

**Hurricanes**
- *Tell hurricanes for home* — on by default. Favorites use `H` in Favorites.

**River and coastal floods**
- *Tell river and coastal floods for home* — on by default. Favorites use `R` in Favorites.

**Earthquakes**
- *Tell earthquakes near home* — on by default. Favorites use `E` in Favorites.
- *Smallest to tell* — magnitude 2.5 to 6; 3.5 by default.
- *Farthest to tell* — 25 to 500 miles; 100 by default.

**Night sky**
- *Tell when the northern lights may be visible from home* — on by default. At most once a night.

**Notifications** (desktop app)
- *Send test notification* — check that your system shows them

### Scenes

**Scene Cycle**
- *Automatically advance scenes* — turn off to step through them yourself with Page Down and Page Up
- *Scene length* — half as long to ten times as long as normal. Shorter settings never cut a scene off before its text can be read.
- A checkbox per scene, in two groups: the core loop and the extras. Turn off anything you don't care about and it leaves the rotation.

### Updates and media (desktop app)

**Updates** (installed desktop app)
- *This is version …* — the version you have.
- *Check for updates automatically* — on by default. See [Updates](#updates).
- *Check for updates now*, *What's new*, and *Update to version …* when there's a newer one.

**Media library** (installed desktop app)
- A checkbox per pack, with its size and whether it's installed. See [The media library](#the-media-library).
- *Choose all not installed* and *Choose none*.
- *Download and install*, *Stop download*, and *Restart now* once the packs are downloaded.

All settings apply immediately and persist between sessions.

## Full keyboard reference

Press `F1` (or `?`) at any time for this list in the app. `Shift+F1` says just the keys for where you are, and what each one does: in the scenes, in Favorites, in each mode of Map Navigation, in the forecast discussion or in tonight's sky. It works from the ZIP field too, and with single-key shortcuts off.

| Key | Action |
|-----|--------|
| `Shift+F1` | Say the keys for where you are, and what each does |
| `F1` | Help: every key |
| `F2` | What's new in this version |
| `Page Down` / `Page Up` | Next / previous scene. `Ctrl+→` / `Ctrl+←` do the same |
| `←` `→` `↑` `↓` | Navigate within the current scene or mode |
| `Home` / `End` | First / last item in row or list |
| `Shift+↓` / `Shift+↑` | Scroll the scene, when it doesn't fit the window |
| `Ctrl+Plus` / `Ctrl+Minus` / `Ctrl+0` | Zoom in / out / back to 100% (Cmd on a Mac) |
| `Space` / `Ctrl+Space` | Pause / resume the scene loop |
| `R` | Say the current scene again |
| `N` or `Ctrl+1` | Map Navigation — `Page Down` / `Page Up` switch Storms / Rain and snow / Alerts / Discussions / Earthquakes / Storm reports / Replay / Grid |
| `M` or `Ctrl+2` | Favorites — `Z` add ZIP, `Enter` set home, `A` warnings on / off, `D` discussions on / off, `F` forecast discussions on / off, `O` storm outlooks on / off, `H` hurricanes on / off, `R` river floods on / off, `E` earthquakes on / off, `Delete` remove |
| `S` or `Ctrl+3` | Tonight's sky — `↑` `↓` sections, `←` `→` paragraphs, `Enter` a whole section, `Page Down` / `Page Up` the next place |
| `T` or `Ctrl+4` | The forecast discussion — `↑` `↓` sections, `←` `→` paragraphs, `Enter` a whole section, `Page Down` / `Page Up` the next office |
| `O` or `Ctrl+5` | The storm and fire outlooks — `↑` `↓` sections, `←` `→` paragraphs, `Enter` a whole section or a discussion's paragraph, `Page Down` / `Page Up` the next place |
| `[` / `]` | (Grid Explorer) smaller / larger cursor step |
| `L` / `Shift+L` | (Grid Explorer) next / previous layer: rain and snow, reflectivity, velocity, storm-relative velocity, correlation coefficient |
| `Ctrl+M` | Mute / unmute music |
| `Ctrl+Shift+→` | Next music track |
| `0` | Weather Radio on / off |
| `9` / `Shift+9` | Next Weather Radio station, farther from home / back to a nearer one |
| `Shift+0` | Say which Weather Radio station is playing |
| `1` / `Shift+1` | Music volume up / down 5% |
| `2` / `Shift+2` | Weather Radio volume up / down 5% |
| `3` | Speak active weather alerts |
| `,` or `Ctrl+,` | Settings (`Ctrl+,` only in the Grid Explorer) |
| `F1`, `?` or `Ctrl+/` | Help |
| `Esc` | Exit Favorites, Map Nav, the forecast discussion, tonight's sky or the outlooks; in a dialog, silence speech and close it; otherwise silence speech |
| `Ctrl+Q` | Quit the desktop app (`Command+Q` on a Mac). Closing the window only hides it to the tray |

**Getting between the views.** `N`, `M`, `S`, `T` and `O` open their view from the scenes, and the same letter takes you back. Inside a view, letters are that view's own: `T` in Favorites doesn't open the forecast discussion. `Ctrl+1` to `Ctrl+5` work from anywhere, in the order Map Navigation, Favorites, tonight's sky, the forecast discussion, the storm and fire outlooks. They go straight from one view to another, and the one you're in takes you back to the scenes. They work with single-key shortcuts off, and from the ZIP field. They're in the desktop app only: in a web browser, `Ctrl` and a number change browser tabs.

The plain number keys are reserved for instant audio and alert control rather than scene jumping, on the theory that volume and "what are the alerts" are what you need *right now*, while scene selection can afford a Page Down or two.

## Built for screen readers

For anyone wondering what the app does to stay out of a screen reader's way.

- **Urgent news doesn't wait.** A warning interrupts; a scene description waits its turn. A warning never waits behind a scene description.
- **The same thing twice is said twice.** Press `R` twice and you hear the scene twice, where many apps fall silent the second time.
- **Escape really stops it.** Escape silences what the app was saying, not just the sentence in progress.
- **Dialogs are dialogs.** When Settings, Help or the welcome dialog opens, your screen reader goes into it, `Tab` stays inside it, and the app's shortcuts wait until it closes. Closing it puts you back where you were.
- **Shortcuts that need Shift work.** `?` is Shift and the slash key on a US keyboard, and it opens Help.
- **Failures are spoken.** A scene whose data can't be fetched says so and tries again, rather than showing nothing. Old data shown because the network is down is said to be old. A Weather Radio station that keeps failing says so, and what to try. If a scene crashes, the app says so and recovers at the next scene.
- **Motion stops when you ask.** Reduce motion, in Settings or your system's own setting, stills every animation, including the animated weather icons.

The details, for developers, are in `docs/architecture.md`.

## Your data and privacy

There is no account, no sign-in, and no tracking. The app runs on your own computer.

Your home location, favorites and settings are saved on your own computer, or in your browser for the web version. Weather data is requested directly by your device from public sources: api.weather.gov for forecasts and alerts, api.zippopotam.us for ZIP lookup, RainViewer for radar, the FAA for airport delays, the Storm Prediction Center for storm and fire outlooks and mesoscale discussions, NOAA's tropical map service for hurricanes, the National Water Prediction Service for river and coastal floods, NOAA Tides and Currents for tide times, NOAA's Space Weather Prediction Center for the northern lights, the US Geological Survey for earthquakes, and the weatherUSA relay for Weather Radio. The National Weather Service asks API users to identify themselves, so requests carry an application name and a contact address.

On the web version, the website never sees your location: your browser asks those public services directly. The map's streets come through the website, which asks for the map squares around where you're looking, not for where you are.

## The media library

The music, the narrators' recorded voices, the era fonts, the weather icons and the background pictures together are about 1.3 GB, so they don't come with the app. **The app works without them**: it uses your system's fonts, plays no music, and your screen reader does all the talking. Nothing is missing from what you're told; it just looks and sounds plain.

### From Settings, in the desktop app

The easiest way: open Settings with `,` (comma) and go to the **Updates and media** tab. Each pack is a checkbox, saying its size and whether it's installed, for example *"Music, 504 MB, not installed"*. They come in two groups: the packs every theme uses, and each theme's own pictures and sounds. Ticked to begin with are what's missing for every theme, the theme you're using, and anything with an update.

1. Tick the packs you want, or leave the choice as it is. **Choose all not installed** ticks every pack you don't have yet, and **Choose none** clears them all.
2. Choose **Download and install**. The button says how many packs you've chosen and how much it will download.
3. Your screen reader tells you as each pack starts and at each quarter of the way. You can close Settings and carry on; the download goes on. **Stop download** stops it, and the next **Download and install** carries on where it stopped.
4. When it's done, choose **Restart now**, or quit and open the app again. The packs go in place as it starts.

Each pack is checked against its published checksum before it's unpacked, so a damaged download is never installed. When a pack you have is updated on the website, Settings says *"update available"* beside it, and about a minute after the app starts it tells you once, through your screen reader and a silent notification: *"A media update is available: Station sounds. To get it, open Settings with comma and go to the Updates and media tab."* Nothing downloads until you choose to. Packs you never installed aren't mentioned, and with *Check for updates automatically* off the app doesn't look. If you've chosen a theme whose own pack isn't installed, the theme menu says so.

This works in the installed app. The web version gets the library from the website as it goes and needs nothing installed.

### By hand

You can also download the packs yourself from the [downloads page](https://weather.codyhurst.com/downloads#dl-media-heading). Each pack is one part of the library, so you can take only what you want:

| Pack | Size | What it adds |
|---|---|---|
| `assets-shared-music` | 504 MB | The music for every era |
| `assets-shared-narration` | 358 MB | The narrators' voices |
| `assets-devices-` followed by a machine's name | Up to 227 MB each | Each machine's own pictures and sounds: IntelliStar 2 is the largest. Take the ones for the themes you use |
| `assets-shared-icons` | 104 MB | Weather icons |
| `assets-shared-fonts` | 17 MB | Each era's typefaces |
| All other packs | A few MB each | Backgrounds, logos, sounds and data the scenes use |

Then:

1. Quit the app with `Ctrl+Q` (`Command+Q` on a Mac), or Quit in the tray menu. Closing its window only hides it.
2. Unpack every pack you downloaded into one folder, the app's **assets** folder, below.
3. Start the app again.

The assets folder is:

| Computer | The assets folder |
|---|---|
| Windows | `%APPDATA%\accessible-weather-center\assets` |
| Mac | `~/Library/Application Support/accessible-weather-center/assets` |
| Linux | `~/.config/accessible-weather-center/assets` |

The packs are `.tar.gz` files. **On Windows 10 or 11**, the Command Prompt can unpack them with no other software. Open it (press the Windows key, type `cmd` and press Enter), and type these two lines, pressing Enter after each. You can copy each line from here and paste it into the Command Prompt with `Ctrl+V`. They assume the packs are in your Downloads folder:

```
mkdir "%APPDATA%\accessible-weather-center\assets"
for %f in ("%USERPROFILE%\Downloads\assets-*.tar.gz") do tar -xzf "%~f" -C "%APPDATA%\accessible-weather-center\assets"
```

The second line takes a few minutes for the whole library and says nothing until it's done; when the prompt comes back, it is. If you'd rather not type commands, an unpacking program such as 7-Zip can do it instead: unpack each pack into the assets folder, which you can reach by typing `%APPDATA%\accessible-weather-center\assets` into File Explorer's address bar after making the folder.

**On Linux**, in a terminal, type these two lines:

```
mkdir -p ~/.config/accessible-weather-center/assets
for f in ~/Downloads/assets-*.tar.gz; do tar -xzf "$f" -C ~/.config/accessible-weather-center/assets; done
```

**On a Mac**, in Terminal, the folder's name has a space in it, so it's in quotes:

```
mkdir -p ~/"Library/Application Support/accessible-weather-center/assets"
for f in ~/Downloads/assets-*.tar.gz; do tar -xzf "$f" -C ~/"Library/Application Support/accessible-weather-center/assets"; done
```

Each pack unpacks into a folder of its own inside the assets folder, so they don't overwrite each other, and you can add more later the same way. Beside the packs, a file called `SHA256SUMS` lists each one's checksum, to check a download arrived whole.

Where the library comes from, and who made it, is in the README's attribution section. How it's encoded is in `docs/asset-pipeline.md`.

## Updates

The desktop app checks weather.codyhurst.com for a new version about a minute after it starts, and then every 10 minutes while it runs. *How often to check*, on the Updates and media tab, makes that every hour, every 6 hours or once a day instead. Each check fetches one small file. When there is one, you hear two soft chimes, the second higher, and your screen reader says *"Accessible Weather Center version 0.19.0 is available. You have 0.18.0. To update, open Settings with comma and go to the Updates and media tab."* A desktop notification says the same. You're told once each time the app runs, and the window never jumps to the front for it.

To update, open Settings with `,` (comma) and go to the **Updates and media** tab:

1. *This is version …* says which version you have, and below it, which version is available.
2. Choose **Update to version …**. Your screen reader hears the download at each quarter of the way, and **Stop download** stops it.
3. The download is checked against its published checksum, so a damaged one is never installed. Then the app says it's ready, closes, updates itself and opens again, usually in under a minute. Your settings, places and media library stay as they were.

How it updates depends on how you installed it:

| Installed with | What Update does |
|---|---|
| The Windows installer | Installs the new version quietly over the old one, then opens it |
| The Windows portable | Saves the new version in the same folder and tells you its name. Quit the old one with `Ctrl+Q` and start the new one |
| The Linux AppImage | Replaces the AppImage file with the new one, then opens it |
| The .deb, the tar.gz or macOS | **Open the downloads page in your browser**, to install it the usual way |

**Check for updates now** checks straight away and says what it found. To stop the checks, untick *Check for updates automatically*; **Check for updates now** still works.

### What's new

The first time a new version starts, a short dialog says what changed. Read it from the top with the arrow keys, then press Escape or choose **Close** to go back to the weather display. `F2`, or **What's new** in Settings → Updates and media, opens it again any time.

## Troubleshooting

**No sound at all.** Audio needs one keypress after launch ("Press any key to start audio"). Then check that music and radio volumes weren't nudged to zero with `1` and `2`.

**Two voices talking over each other.** That's your screen reader and a recorded narrator, by design: apart from the short alert line below, the app has no speaking voice of its own. If the narrator gets in the way, turn off *Use voice clips for narration* in Settings → Sound → Audio; your screen reader still says everything. The short line after an alert sound, such as *"Tornado warning."*, plays only when you've closed the window, so it never joins them.

**Scenes advance before I finish reading.** Raise *Scene length* in Settings → Scenes, press `R` to hear the scene again and start its time over, press `Space` to pause, or turn off *Automatically advance scenes* and drive the loop yourself with Page Down.

**Scenes say "unavailable".** The National Weather Service can't be reached. The app tries again on its own, and shows the last forecast it had where it has one, saying how old it is. A scene that errored shows a retry note and heals on the next cycle.

**Weather Radio won't play.** The transmitter's relay may be down — after five retries the app says so. Press `9` for the next station; the list has only stations being relayed now. Work and school networks sometimes block radio streams altogether.

**A shortcut doesn't fire.** If focus is in a text field (ZIP entry, station picker), ordinary keys type instead of triggering shortcuts — press Escape first. NVDA users: the app forces focus mode automatically, but if you manually switched to browse mode, switch back with NVDA+Space.

**Page Down, Page Up and the arrows do nothing, but letters like `M` and `N` still work.** Your screen reader has left the weather display. Press `Tab`: it takes you back to the display, and the app reminds you of the keys. With NVDA, if `Tab` doesn't help, press NVDA+Space to switch to focus mode.

**A drop-down list turns into a list when I press Enter.** That's how your screen reader shows a drop-down's choices. Up and Down Arrow change the choice without opening it; Alt+Down Arrow opens the full list, and Enter or Escape closes it again.

**No music or narrator voices, and the fonts look plain.** The media library isn't installed, or isn't in the right folder. In the desktop app, open Settings → Updates and media and download it; see [The media library](#the-media-library). If you downloaded packs there and didn't restart, restart now.

**The media library won't download.** Settings says why in words: no internet connection, the website not answering, or not enough disk space. Choose **Download and install** again to carry on where it stopped. As a last resort, download the packs by hand from the downloads page.

**Something crashed.** A crashed scene announces a display problem with a recovery hint and repairs itself on the next scene change. If the whole app is wedged, restarting loses nothing — every setting and place is persisted.

**The application vanished with no warning.** It should tell you first: an unrecoverable error raises a notification reading "Accessible Weather Center has stopped" and names a log file. If you want to report it, that file has the details:

| Platform | Log location |
|---|---|
| Windows | `%APPDATA%\accessible-weather-center\logs\main-crash.log` |
| macOS | `~/Library/Application Support/accessible-weather-center/logs/main-crash.log` |
| Linux | `~/.config/accessible-weather-center/logs/main-crash.log` |

If the app disappeared and that file does *not* exist, it was killed from outside — the operating system's out-of-memory handler, a task manager, or a power event — rather than crashing on its own.

**There's no icon in the system tray.** On Linux, some desktops, GNOME in particular, need an AppIndicator extension before any app's tray icon appears. Without a tray, closing the window minimizes it to the taskbar instead, and it still watches for alerts.
