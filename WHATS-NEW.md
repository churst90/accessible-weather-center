# What's new

The short, plain version of each release. The full detail is in [CHANGELOG.md](CHANGELOG.md).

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
