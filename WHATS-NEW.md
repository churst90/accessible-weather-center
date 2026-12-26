# What's new

The short, plain version of each release. The full detail is in [CHANGELOG.md](CHANGELOG.md).

## 0.21.1 — 26 December 2026

Three fixes worth having soon.

**Alerts say when they really end.** The Active Alerts screen and Map Navigation gave the time the Weather Service's message runs out, which can be days before the storm is over. A winter storm warning in force until Saturday could say it ended this afternoon. They now give the real end, with the day. Notifications already had it right.

**"Until further notice" when there's no set end.** River flood warnings often have none, and the app used to make one up. This was wrong in notifications too.

**Orca stays out of the closed window.** On Linux, with the app closed to the tray, Orca could land in the hidden window and start reading weather updates. It no longer does.

## 0.21.0 — 24 December 2026

Where the storm is, in words you'd use, and a narrator that sounds more like himself.

**Storm notifications name the town.** A notification about a storm now says the town it's near: "The storm is near Brent, Alabama." More than 10 miles from any town, it says the county. It says what it's about, "The hail is near…", "The rotation passed near…", so it isn't taken for where you are.

**Which way a line of storms runs and how fast it moves.** A line of storms is now told with its direction and speed: "Part of a line of storms about 170 miles long, running northeast to southwest, moving east-southeast at 50 miles an hour."

**Rotation on a line of storms says so.** Rotation in a line can form and reach the ground quickly, so rotation, a tornado signature or debris on a storm in a line adds "on a line of storms".

**Rotation's spoken line says its strength.** With the window closed, moderate and very strong rotation both said "Strong rotation detected." Each now says its own strength, as the notification does.

**Narration without gaps.** The narrator's clips play one after another without the pauses a slow disk or a busy computer used to put between them.

**Music fades between tracks.** The end of one track crosses into the start of the next. Skipping a track still changes it at once.

**More of Dan Chandler.** 153 of his 202 recordings are used now, up from 98, including his longer lines about the radar's colours. He sometimes tells you the radar is coming up, but only when it really is, and he doesn't open a screen the same way twice running.

**Text follows your default font size.** A larger font set in your system or browser makes the app's text larger in every theme, not only zoom.

**Told when a media pack has an update.** About a minute after the app starts, if a pack you have has a newer copy on the website, you hear which one and where to get it: Settings, Updates and media tab. Nothing downloads until you choose to, and packs you never installed aren't mentioned.

## 0.20.0 — 10 December 2026

The radar release: what the radars see inside storms, told as it happens. More from a tester using NVDA.

**What the radars see.** The app now listens to the Weather Service's radars near your places and tells you what they find inside storms: rotation, very tight rotation that can mean a tornado, and large hail. It's the radar's reading, not a warning.

**Where the warned storm is.** Tornado and severe thunderstorm warnings now tell you where the storm is, which way it's going and how fast, and when it reaches you or how close it passes. Each update says the new position, and if the storm is heading your way a quiet notification says so too.

**Storm reports.** When someone reports a tornado, hail, damaging wind or flash flooding to the Weather Service near one of your places, the app tells you what, where, when and who saw it, with a knock and a notification. A tornado report knocks twice as much. It's what already happened, not a warning.

**Which storm it was.** A storm report now says which storm the radar had near it, how near, and where that storm is now. In Map Navigation's Storms mode, a storm with a tornado reported in the last half hour goes to the top, and Enter lists the storm reports near its track.

**When a radar goes down.** If one of the radars near you stops sending, the app says so, which radar sees you instead, and how high its beam is over you, and says again when it's back. When the Weather Service posts a notice that one of those radars is down for repairs or back in service, you hear it in their words, with the times on your clock.

**A watch's chances.** When a tornado or severe thunderstorm watch starts at one of your places, the app follows it with the Storm Prediction Center's chances: for a tornado watch, the chance of two or more tornadoes and of a strong one. The watch's number comes with them, and Map Navigation says it too, so you can tell two watches apart. In Map Navigation's Alerts mode, Enter on the watch reads all of them, with the hail, wind and storm motion expected.

**Storm reports in Map Navigation.** A new mode, just before Grid Explorer, lists the storm reports near your places from the past 12 hours, newest first, so you can hear one again. Enter reads the whole report.

**Two radar switches.** Settings has one for rain and snow the app finds on the radar map, and one for what the radars detect, so you can hear either without the other.

**Storms in Map Navigation.** The first mode, Storms, now lists those storms, most urgent first. Arrows walk them, and R, H, S, T, P and V tell you a storm's rotation, hail, structure, trend, past scans and which radar sees it; O sorts them nearest first. The rain and snow list that used to be Storms is now the second mode, Rain and snow.

**The radar's own pictures.** In Map Navigation's Grid Explorer, L and Shift+L choose what the arrows read: rain and snow, or the nearest radar's reflectivity, velocity, storm-relative velocity or correlation coefficient. The map draws the same layer, with a word for every colour. Comma and period step back through the radar's last 12 scans, and Space loops them.

**Rotation and debris, measured by the app.** The app reads the radar's lowest scans itself and says how strong, tight and high a storm's rotation is. If the radar sees debris lofted by a likely tornado, you hear that urgently, and how high it goes.

**Lines of storms and bows.** A long line of storms is said once, and the part of it bowing out ahead with damaging wind behind it is said urgently.

**NOAA's mosaic and storm model.** Hail and rotation from all radars combined near your places, and NOAA's storm model's chance of a tornado, large hail or damaging wind in the next hour. Both are estimates, not warnings, and say so.

**Lightning near your places.** A new switch, off at first, tells you lightning within 10 miles that a weather satellite sees, and when it's been quiet for half an hour. With it on, a storm whose lightning suddenly jumps is said too.

**Replay a past storm.** Map Navigation's Replay mode plays back the tornadic storms at Mayfield, Rolling Fork, Joplin and Moore, scan by scan, in the radar's words.

**The Local Radar scene says what the radars detect**, such as how many storms have tight rotation or large hail.

**Simpler radar sounds.** The radar's sounds are now even beeps on one note: more beeps means more urgent, and a small tick at the end means it's the radar's own reading. Three buzzing beeps are signs of a tornado; one soft beep says something has ended or a radar is back. The Weather Service's alert sounds are unchanged, apart from Special Marine Warnings below.

**A short spoken line when the window is closed.** Once you've closed the window, an alert sound is followed by a second or two saying what it was: "Tornado warning.", "TVS, tornado signature detected. Near home." With the window open you hear the sound, then the narration and your screen reader, as before. The lines come with the media library's Sounds pack: Settings, Updates and media tab, will offer the update.

**Fewer notifications on a busy day.** Past a few radar notices in ten minutes, the rest are gathered into one. A tornado signature or debris always has its own.

**Special Marine Warnings** now have the act-now sound, as a severe thunderstorm warning does.

**Updates sooner.** The app checks for a new version every 10 minutes now. To check less often, choose every hour, every 6 hours or once a day in Settings, on the Updates and media tab.

**Quieter going back.** Escape back to the scenes says only "Weather display", not a list of keys.

**The arrows always answer.** At the end of a list, or in a list with one thing in it, an arrow says the last thing again, so you know the key worked. Favorites with no places says so.

**Settings tabs said once.** NVDA said each tab twice as you moved between them. Now it says each once.

## 0.19.1 — 29 November 2026

Keys that make more sense wherever you are, from a tester using NVDA.

**The keys for where you are.** Press Shift+F1 anywhere and you hear the keys for that place, and what each one does: the scenes, Favorites, each mode of Map Navigation, the forecast discussion, tonight's sky. F1 opens help with every key, and F2 this message. Opening Favorites or Map Navigation no longer reads out every key first.

**Going between the views.** Control+1 is Map Navigation, Control+2 Favorites, Control+3 tonight's sky and Control+4 the forecast discussion. They work from anywhere, straight from one view to another, and the one you're in takes you back to the scenes. N, M, S and T still open them from the scenes. Inside a view, letters are only that view's, so T in Favorites no longer opens the discussion.

**The grid explorer is quieter.** In Map Navigation's Grid Explorer, NVDA said the keys and the whole readout on every arrow press, sometimes twice. Now the keys are said once, and each move says only where you are and what's there.

## 0.19.0 — 29 November 2026

Updates come to you now, and some fixes for NVDA.

**Updates.** The app checks for a new version when it starts and every six hours. When there is one, you hear two soft chimes and a message saying which version it is. Open Settings with comma, go to the Updates and media tab, and choose Update. It downloads, closes, updates and opens again by itself. You can turn the checks off there too.

**Settings in tabs.** Settings is split into five tabs: General, Sound, What to tell me, Scenes, and Updates and media. Left and Right Arrow change tab, Tab goes into it, and Control+Tab changes tab from anywhere in Settings. It opens on the tab you used last.

**What's new.** This message. It shows once, the first time a new version starts, and again from Settings, on the Updates and media tab.

**When the arrows stop working.** If Page Down, Page Up and the arrows do nothing with NVDA, press Tab. That takes you back to the weather display.

**Choosing media packs.** In Settings, on the Updates and media tab, Choose all not installed ticks every pack you don't have, and Choose none clears them. The download button says how many you've chosen and how big they are.

## 0.18.0 — 29 November 2026

More of what the forecasters know, told to you before you'd think to ask: storms days ahead, fire weather, hurricanes, floods and the sea. And the music and voices now install from Settings.

**The media library, from Settings.** In the desktop app, open Settings and go to Media library. Each part is listed with its size and whether you have it. Choose Download and install, and when it's done, Restart now. Your screen reader hears how it's going, and you can close Settings while it downloads. Stop it and it carries on later where it stopped.

**Storm outlooks.** When the Storm Prediction Center expects severe storms near home, today or in the next two days, the app tells you the risk, from level 1 of 5 to 5, with the chance of a tornado, damaging wind or large hail. Again only when it changes.

**Fire weather.** The same, for days when dry, windy weather lets fires spread, level 1 of 3 to 3.

**Hurricanes.** When a hurricane or tropical storm is forecast to come within 500 miles of home, you hear where it is, how strong, and when and how near it should pass, and again as it comes closer or changes.

**River and coastal floods.** When a river or tide gauge near home floods or is forecast to, you hear how high, the crest and when, and when it's over.

**Marine Forecast.** Homes near the coast get a new scene: the forecast for the nearest waters, in words rather than abbreviations, and the next four tides.

**Your favorites too.** In Favorites, O turns on storm and fire outlooks for a place, H hurricanes, and R floods.

**Storms on radar** are now told like the rest, with a soft ping and a notification when one is heading for home. The radar also says what changed in the last ten minutes, and in Map Navigation, where the radar can't see low rain far from its site.

**Start when I log in,** in Settings under Startup. Off until you turn it on. The app starts quietly in the tray, alerts only.

## 0.17.0 — 28 November 2026

Two new things to hear about that aren't the weather: earthquakes near you, and the night sky.

**Earthquakes.** When the US Geological Survey locates an earthquake near home, magnitude 3.5 or more within 100 miles unless you change it in Settings, the app tells you a few minutes later, with a soft chime and a notification. Press E on a place in Favorites to hear about it too. Map Navigation has a new Earthquakes mode listing the past week's.

**Not an earthquake warning.** The app tells you after an earthquake happens. It can't warn you before shaking. In California, Oregon and Washington, keep Emergency Alerts on in your phone, or install MyShake; Android's own earthquake alerts work there and elsewhere. The manual says more.

**Tonight's sky.** Press S. You'll hear when it gets dark, the moon, how cloudy it will be, which planets are up and where, what's coming up (meteor showers, eclipses, the next solstice or equinox), whether the northern lights are likely, and when the space station goes over where you can see it. Page Down moves to your favorites.

**The northern lights.** When they may be visible from home, the sky is dark and mostly clear, the app tells you once that night, with a soft rising chime. Turn it off in Settings, under Night sky.

## 0.16.0 — 28 November 2026

This release is about looking more like the real units, and about a calmer screen for anyone who needs one.

**The radar in Weatherscan's colours.** The map used to show the radar service's own blues, which no Weather Channel unit ever showed. It's now painted the way Weatherscan painted it: rain light green through dark green to yellow, orange and red, and snow grey turning white. A key under the map reads Light to Heavy, or Rain and Snow when there's snow in the loop. Anything the storm list calls heavy rain is yellow or redder on the map, and the map no longer draws a faint wash where nothing is falling. The WeatherStar 4000 v2 uses the steps of its own key. For screen readers, the map's description now names the colours.

**What changed in the forecast discussion.** Press T and it now starts with what changed since the office's previous discussion: *"Changed since the 11:37 AM CST issue: aviation."*, or that everything, or nothing, has. Each section's heading says Changed or New where it is.

**Reduce motion, in Settings, under Display.** Icons stand still, the radar shows its latest picture instead of a loop, the crawls stop, and the WeatherStar 4000's conditions bar shows every reading at once. Your system's own reduce-motion setting still works too; either one is enough.

**The moon on the Almanac.** The next four phases of the moon, as the WeatherStar 4000 showed them, each with its day and date. The arrows walk the row: *"Full Moon, Wednesday, December 23."*

**Up Next on the Weatherscan Local.** An optional scene, off until you switch it on in Settings, saying the next three products the loop will show.

**The IntelliStar 2 looks more like itself.** Its Alerts scene shows the unit's own animated icon before each warning, and its Local on the 8s bar uses the typeface the real one did. The icons are decoration, and screen readers aren't told about them.

**Also:**
- On the IntelliStar 2, the rundown no longer drops the product on screen when you switch it off in Settings while it's showing.
- Arrowing through a grid or list no longer runs a value into its position: *"Wind NW 10. 4 of 9."*
- New-discussion notices no longer count sections that only moved or were renamed as changed.
- The code is now licensed under the GPL, version 3 or later.

## 0.15.0 — 28 November 2026

This release is about hearing more than home's warnings, and hearing why the forecast says what it does.

**The forecasters' reasoning, read to you.** Press T for the forecast discussion from your local National Weather Service office: how sure they are, what could go differently, and what they're watching. Up and Down step through its sections, Left and Right through the paragraphs, and Enter reads a whole section. It says when it was written and which sections changed, and if it's more than twelve hours old, it says that first. Page Down moves on to the offices for your other places.

**Mesoscale discussions.** A mesoscale discussion is a short note from a national forecast center about a small area where storms or heavy rain may develop, and it often comes before a watch. When one's outline covers home, you hear it once, with a soft chime of its own, the chance of a watch, until when, and the forecasters' summary. Press D on a saved place to hear the ones over it too. Map Navigation has a new Discussions mode that lists the ones in effect, so you can hear one again.

**New forecast discussions, as they come out.** Press F on a place, home included, and when its office issues a new discussion, you hear which sections changed, so you know whether it's worth reading now.

**Warnings at your other saved places.** Press A on a saved place to hear its warnings, said with the place's name. Watches and advisories stay with home.

None of these is presented as a warning. They're read after whatever you were hearing, never over it, with a desktop notification, and they never bring the app to the front. Mesoscale discussions about home are on from the start; everything else is off until you switch it on.

**Also:**
- News said while you were busy, or while a dialog was open, is no longer lost.
- A held Delete key in Favorites no longer removes place after place.

## 0.14.0 — 27 November 2026

This release is about trust: when the app tells you something, it should be right, and you should be able to hear it, see it and reach it.

**It says the right weather.**
- A Tornado Watch is no longer announced as a Tornado Warning, and a flood advisory no longer plays the flash flood warning.
- The recorded narrator no longer adds weather the forecast doesn't have, such as "windy" on a calm night, or afternoon rain at night.
- Wind changes and speeds are read the way the National Weather Service wrote them, and every forecast day is named, holidays included.

**Alerts sound like what you should do.** There are six alert sounds, from Emergency down to All clear, chosen by what the alert asks of you. They have their own volume, and Settings plays each one so you can learn them. An update to an alert says what changed instead of repeating itself.

**Every screen gives you time to read it.** Scenes wait for the narration to finish, you can make them last longer, and Space or Ctrl+Space pauses the loop. Each value is read once, in words: "72 degrees", not "72 F 72°".

**Easier to use from the keyboard.** Page Down and Page Up change scenes, so Tab works normally again. Space presses buttons. Ctrl+Q quits the desktop app.

**Easier to see.** High contrast follows your system setting everywhere, including the radar, which now marks its bands with letters and patterns as well as colour. Zoom works in the desktop app, and a zoomed scene scrolls instead of being cut off. Shift+Down and Shift+Up scroll it from the keyboard.

**Truer to the hardware.** Each machine has its own era's weather icons and its own narrator: Dan Chandler on the early WeatherStar 4000, Allan Jackson on the IntelliStar and XL, reading the screens the real units read.

**Also:**
- The radar tells snow from rain.
- Forms say what's wrong, and say it out loud.
- First run works offline: type your coordinates instead of a ZIP.
- The desktop app tells you if your system blocked a notification, Settings can send a test one, and the tray tells you where the window went.

## 0.13.0 — 11 August 2026

- **It runs in a browser.** The whole app works at weather.codyhurst.com/app with nothing to install.
- **The media library is 74% smaller**, 5.2 GB down to 1.3 GB, with nothing removed.
- **It asks where you are, once,** and says the city back so a mistyped ZIP is caught by ear.
- **The desktop app finds its own media, has an icon, and no longer stops in silence** when something goes wrong.
