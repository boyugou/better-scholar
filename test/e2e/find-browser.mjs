// Locate Playwright and a Chromium build for the end-to-end test and scripts/check-saved-profile.mjs.
// (Branded Chrome ≥137 ignores --load-extension, so use Playwright's bundled Chromium / Chrome for Testing.)
// Not found? Set PLAYWRIGHT_PATH=/path/to/node_modules/playwright and CHROMIUM_PATH=/path/to/Chromium.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);

function findPlaywright() {
  const cands = [process.env.PLAYWRIGHT_PATH];
  const npx = path.join(os.homedir(), ".npm", "_npx");
  if (fs.existsSync(npx)) for (const d of fs.readdirSync(npx)) cands.push(path.join(npx, d, "node_modules", "playwright"));
  cands.push("playwright");
  for (const c of cands.filter(Boolean)) { try { return require(c); } catch (e) { /* next */ } }
  return null;
}

function findChromium(pw) {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  // a Playwright-installed Chromium (CI: `npx playwright install chromium`)
  try { const p = pw && pw.chromium.executablePath(); if (p && fs.existsSync(p)) return p; } catch (e) { /* fall through to the macOS cache */ }
  const cache = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  if (!fs.existsSync(cache)) return null;
  const dirs = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => parseInt(b.slice(9)) - parseInt(a.slice(9)));
  for (const d of dirs) {
    for (const arch of ["chrome-mac-arm64", "chrome-mac"]) {
      const p = path.join(cache, d, arch, "Chromium.app", "Contents", "MacOS", "Chromium");
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// The checks read English texts, so the browser's own language has to be English whatever the machine's is; the extension takes it for "Follow the browser". Each system has its
// own way: Windows reads --lang, Linux the LANGUAGE variable, and macOS only the application's AppleLanguages. That one is an argument of two words, which Playwright does not
// pass on, so on a Mac in another language a small launcher script adds it. The script also leaves out the about:blank that Playwright adds: the second word would be a second page
// to open, which a browser without a window refuses. (E2E_SYSTEM_LANGUAGE=zh-CN stands in for the Mac's own language.)
export const inEnglish = { locale: "en-US", env: { ...process.env, LANGUAGE: "en_US" } };
export const ENGLISH_ARGS = ["--lang=en-US"];
function englishOnMac(chromium) {
  if (!chromium || process.platform !== "darwin") return chromium;
  let first = process.env.E2E_SYSTEM_LANGUAGE || "";
  if (!first) { try { first = (/[A-Za-z][\w-]*/.exec(execFileSync("defaults", ["read", "-g", "AppleLanguages"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) || [""])[0]; } catch (e) { /* no such setting */ } }
  if (!first || /^en\b/i.test(first)) return chromium;
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rr-chromium-")), "chromium-in-english.sh");
  fs.writeFileSync(script, `#!/bin/sh
n=$#
while [ $n -gt 0 ]; do a=$1; shift; [ "$a" = about:blank ] || set -- "$@" "$a"; n=$((n-1)); done
exec '${chromium.replace(/'/g, "'\\''")}' "$@" -AppleLanguages "(en-US)"
`, { mode: 0o755 });
  process.on("exit", () => { try { fs.rmSync(path.dirname(script), { recursive: true, force: true }); } catch (e) { /* the system clears its temporary folder */ } });
  return script;
}

const pw = findPlaywright();
export { pw };
export const chromiumPath = englishOnMac(findChromium(pw));
