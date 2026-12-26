#!/bin/bash
# TEMPORARY: see .github/workflows/mac-notify-probe.yml
# Runs the packaged app with a stand-in main script, signed and with a broken
# signature (as our old builds), and prints what macOS says to a notification.
set -u
APP="release/mac-arm64/Accessible Weather Center.app"
OUT="$PWD/probe-out"; mkdir -p "$OUT"; sw_vers
codesign -dv "$APP" 2>&1; spctl -a -vv "$APP" 2>&1
cat > "$OUT/main.js" <<'J'
const { app, Notification } = require("electron");
const say = (...a) => console.log("PROBE", ((Date.now() - t0) / 1000).toFixed(1), ...a);
const t0 = Date.now();
const live = [];
const send = (tag) => {
  const n = new Notification({ title: "Probe " + tag, body: "Test", silent: true });
  live.push(n);
  n.on("show", () => say(tag, "SHOWN"));
  n.on("failed", (_e, err) => say(tag, "FAILED", err));
  n.show();
};
app.whenReady().then(() => {
  say("ready", process.versions.electron, "supported", Notification.isSupported());
  send("first");
  setTimeout(() => send("later"), 20000);
  setTimeout(async () => {
    try { say("delivered", (await Notification.getHistory()).map((n) => n.title).join(", ") || "none"); } catch (e) { say("history", String(e)); }
    app.quit();
  }, 26000);
});
J
run() { # name bundle-id sign?
  local D="$OUT/$1.app"
  cp -R "$APP" "$D"
  rm -f "$D/Contents/Resources/app.asar"; mkdir "$D/Contents/Resources/app"
  cp "$OUT/main.js" "$D/Contents/Resources/app/main.js"
  echo '{"name":"probe","version":"1.0.0","main":"main.js"}' > "$D/Contents/Resources/app/package.json"
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $2" "$D/Contents/Info.plist"
  [ "$3" = sign ] && codesign --force --deep --sign - "$D" 2>&1
  echo "=== $1"; codesign --verify --deep --strict "$D" 2>&1 && echo "signature valid"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$D"
  open -n -g --env ELECTRON_DEBUG_NOTIFICATIONS=1 --stdout "$OUT/$1.log" --stderr "$OUT/$1.log" "$D" --args --enable-logging --user-data-dir="$OUT/ud-$1"
  sleep 8; screencapture -x "$OUT/$1-prompt.png"
  # Answer macOS's own "allow notifications?" prompt, if there is one.
  osascript -e 'tell application "System Events" to tell process "NotificationCenter" to get entire contents of windows' 2>&1 | cut -c1-1500
  osascript <<'A' 2>&1
tell application "System Events" to tell process "NotificationCenter"
  repeat with e in (entire contents of window 1)
    repeat with a in (actions of e)
      if description of a is "Allow" then
        perform a
        return "allowed"
      end if
    end repeat
    try
      if name of e is "Allow" then
        click e
        return "clicked Allow"
      end if
    end try
  end repeat
end tell
return "no Allow found"
A
  sleep 16; screencapture -x "$OUT/$1-after.png"; sleep 8
  grep -E "PROBE|otification" "$OUT/$1.log"; rm -rf "$OUT/ud-$1" "$D"
}
run signed com.codyhurst.awcprobe.signed sign
run unsigned com.codyhurst.awcprobe.unsigned no
log show --last 4m --style compact --predicate 'process == "usernoted" OR process == "usernotificationsd" OR process == "NotificationCenter"' 2>/dev/null | grep -i awcprobe | head -60 | cut -c1-400
exit 0
