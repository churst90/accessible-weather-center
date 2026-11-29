/**
 * Start at login, into the tray.
 *
 * Windows and macOS keep login items themselves (`app.setLoginItemSettings`).
 * Electron doesn't do it on Linux, where the XDG autostart spec is a
 * `.desktop` file in ~/.config/autostart, which every desktop that has a
 * session (MATE, GNOME, KDE, Xfce, Cinnamon) runs at login. Off until the
 * user switches it on in Settings; the file or the login item is then the
 * only record of it, so there is nothing to fall out of step.
 *
 * Started at login, the app opens to the tray in the background: alerts
 * only, no window, no music. Nobody asked for a weather window at login.
 */

/** Given to the app at login, so it starts in the tray. */
export const BACKGROUND_ARG = "--background";

export const AUTOSTART_FILE = "accessible-weather-center.desktop";

/** The autostart directory: $XDG_CONFIG_HOME/autostart, else ~/.config/autostart. */
export function autostartDir(env: Record<string, string | undefined>, home: string): string {
  const config = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.startsWith("/") ? env.XDG_CONFIG_HOME : `${home}/.config`;
  return `${config}/autostart`;
}

/**
 * The program to start at login: the AppImage itself when run from one (the
 * executable inside is in a mount that is gone after exit), else the
 * executable, as the .deb and tar.gz installs run it.
 */
export function autostartExec(env: Record<string, string | undefined>, execPath: string): string {
  return env.APPIMAGE || execPath;
}

/**
 * Quote one Exec argument as the Desktop Entry spec says: in double quotes,
 * with `"`, `` ` ``, `$` and `\` backslashed; then backslashes doubled
 * again, as the value is itself a string (spec, "The Exec key"). The .deb
 * installs to "/opt/Accessible Weather Center", so the quotes are needed.
 */
export function quoteExecArg(arg: string): string {
  const quoted = `"${arg.replace(/(["`$\\])/g, "\\$1")}"`;
  return quoted.replace(/\\/g, "\\\\");
}

export function autostartEntry(exec: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Accessible Weather Center",
    "Comment=Weather alerts in the background",
    `Exec=${quoteExecArg(exec)} ${BACKGROUND_ARG}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "X-MATE-Autostart-enabled=true",
    ""
  ].join("\n");
}
