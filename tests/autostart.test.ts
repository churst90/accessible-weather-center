import { test } from "node:test";
import assert from "node:assert/strict";
import { autostartDir, autostartEntry, autostartExec, quoteExecArg } from "../electron/autostart";

test("the autostart file goes where XDG says, and a relative XDG_CONFIG_HOME is ignored", () => {
  assert.equal(autostartDir({}, "/home/c"), "/home/c/.config/autostart");
  assert.equal(autostartDir({ XDG_CONFIG_HOME: "/x/cfg" }, "/home/c"), "/x/cfg/autostart");
  assert.equal(autostartDir({ XDG_CONFIG_HOME: "cfg" }, "/home/c"), "/home/c/.config/autostart");
});

test("an AppImage starts itself, not the executable in its temporary mount", () => {
  assert.equal(autostartExec({ APPIMAGE: "/home/c/AWC.AppImage" }, "/tmp/.mount_x/awc"), "/home/c/AWC.AppImage");
  assert.equal(autostartExec({}, "/opt/Accessible Weather Center/accessible-weather-center"), "/opt/Accessible Weather Center/accessible-weather-center");
});

test("Exec quotes the path as the Desktop Entry spec says, spaces and all", () => {
  assert.equal(quoteExecArg("/opt/Accessible Weather Center/awc"), '"/opt/Accessible Weather Center/awc"');
  // A literal $ is \$ inside the quotes, and the backslash doubled in the value.
  assert.equal(quoteExecArg("/a$b"), '"/a\\\\$b"');
  assert.equal(quoteExecArg('/a"b'), '"/a\\\\"b"');
  const entry = autostartEntry("/opt/Accessible Weather Center/awc");
  assert.match(entry, /^Exec="\/opt\/Accessible Weather Center\/awc" --background$/m);
  assert.match(entry, /^\[Desktop Entry\]\nType=Application\n/);
});
