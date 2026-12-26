// electron-builder's afterPack hook: gives the Mac app a free "ad-hoc"
// signature, one that names no developer. electron-builder 25 can only sign
// with an Apple certificate, and we have none.
//
// It's here for notifications: since Electron 42 they go through an API that
// macOS allows only signed apps. It doesn't get the app past Gatekeeper, so
// the README's quarantine step is still needed.
import { execFileSync } from "node:child_process";
import path from "node:path";

export default async function signMac({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== "darwin") return;
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  const codesign = (...args) => execFileSync("codesign", [...args, app], { stdio: "inherit" });
  codesign("--force", "--deep", "--sign", "-");
  codesign("--verify", "--deep", "--strict", "--verbose=2");
}
