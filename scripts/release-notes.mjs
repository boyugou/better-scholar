#!/usr/bin/env node
// The text of a release: the entry of CHANGELOG.md for the version, with the store's address and the steps to install the zip above it.
//
//   node scripts/release-notes.mjs v2.42.0
//
// Exit status 1 when the tag is not the version in src/manifest.json, or the changelog has no entry for it: a release that says another version than its package
// cannot be told apart later.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const STORE = "https://chromewebstore.google.com/detail/better-scholar/dpfjckphhckbfonimeabheibjebhfjoe";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// the lines of a version's entry, without its heading (null when there is none)
export function entry(changelog, version) {
  const lines = changelog.split(/\r?\n/), at = lines.findIndex((l) => l.startsWith("## ") && l.slice(3).split(/\s/)[0] === version);
  if (at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  return lines.slice(at + 1, end < 0 ? undefined : end).join("\n").trim();
}

export function notes(tag, { manifest, changelog }) {
  const version = manifest.version;
  if (tag !== "v" + version) throw new Error(`the tag is ${tag}, the version in src/manifest.json is ${version}`);
  const text = entry(changelog, version);
  if (!text) throw new Error(`CHANGELOG.md has no entry for ${version}`);
  return `**Install:** from the [Chrome Web Store](${STORE}), which also keeps it up to date (a new version is there once Google has reviewed it).\n\n**By hand:** download \`better-scholar-chrome-${version}.zip\` below and unzip it into a folder that you keep. Open \`chrome://extensions\`, turn on *Developer mode*, press *Load unpacked* and choose the folder. To update, replace the files in that same folder (Chrome keeps the settings of an unpacked extension by its folder's place), press the reload icon on the Better Scholar card, and reload the open Scholar tabs.\n\n${text}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  try { process.stdout.write(notes(process.argv[2] || "", { manifest: JSON.parse(read("src/manifest.json")), changelog: read("CHANGELOG.md") })); } catch (e) { console.error(e.message); process.exit(1); }
}
