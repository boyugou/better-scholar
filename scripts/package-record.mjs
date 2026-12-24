#!/usr/bin/env node
// The record of a built package (store/chrome/package-check.md, part B), read from the zip itself.
//
//   bash scripts/package-chrome.sh && node scripts/package-record.mjs            # checks the zip and prints the record
//   node scripts/package-record.mjs --write                                      # …and writes it into package-check.md
//
// It refuses (exit 1) a zip that is not src/ as committed, that holds a file which should not ship, or whose manifest breaks a limit of the store. Needs `unzip`.
import { readFileSync, writeFileSync, statSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const sha = (data) => createHash("sha256").update(data).digest("hex");
const n = (x) => x.toLocaleString("en-US");
const files = (dir, at = "") => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(dir, join(at, d.name)) : [join(at, d.name).replaceAll("\\", "/")])).sort((a, b) => (a < b ? -1 : 1));

const manifest = JSON.parse(readFileSync(join(root, "src", "manifest.json"), "utf8"));
const name = `better-scholar-chrome-${manifest.version}.zip`, zip = join(root, "dist", name);
const problems = [];
const need = (ok, what) => { if (!ok) problems.push(what); };

need(!run("git", ["status", "--porcelain", "--", "src"]).trim(), "src/ has changes that are not committed: the record names the commit it was built from");
need(/No errors detected/.test(run("unzip", ["-t", zip])), "unzip -t reports errors");
const listed = run("unzip", ["-Z1", zip]).split("\n").filter(Boolean);
const odd = listed.filter((f) => /(^|\/)\.|\.(md|mjs|sh|map)$|test|fixture/.test(f));
need(!odd.length, "files that should not ship: " + odd.join(", "));
need(listed.includes("manifest.json"), "manifest.json is not at the root");

const dir = mkdtempSync(join(tmpdir(), "package-record-"));
let inside;
try {
  run("unzip", ["-q", zip, "-d", dir]);
  inside = files(dir).map((f) => ({ f, data: readFileSync(join(dir, f)) }));
} finally { rmSync(dir, { recursive: true, force: true }); }
const src = files(join(root, "src")).filter((f) => !/(^|\/)\./.test(f));
need(src.join() === inside.map((x) => x.f).join(), "the zip does not hold the files of src/");
for (const { f, data } of inside) if (src.includes(f)) need(data.equals(readFileSync(join(root, "src", f))), "not the file in src/: " + f);

const locales = inside.filter((x) => x.f.startsWith("_locales/")).map((x) => ({ code: x.f.split("/")[1], size: x.data.length, m: JSON.parse(x.data.toString("utf8")) }));
const lengths = locales.map((l) => [l.code, [...l.m.extDescription.message].length]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
need(lengths[0][1] <= 132, "a description is longer than 132 characters: " + lengths[0].join(" "));
const patterns = manifest.content_scripts.flatMap((c) => c.matches);
need(patterns.every((p) => /^https:\/\/scholar\.google\.[a-z.]+\/(citations|scholar\?)?\*$/.test(p)), "a match pattern that is not Scholar's");
need(JSON.stringify(manifest.permissions) === '["storage"]' && !manifest.host_permissions && !manifest.optional_permissions, "a permission beyond storage");

if (problems.length) { for (const p of problems) console.error("package-record: " + p); process.exit(1); }

const total = inside.reduce((t, x) => t + x.data.length, 0);
const folders = new Map();
for (const { f, data } of inside) { const k = f.includes("/") ? f.split("/")[0] + "/" : "(root)"; const at = folders.get(k) || { files: 0, bytes: 0 }; at.files++; at.bytes += data.length; folders.set(k, at); }
const bytes = readFileSync(zip);
const digest = sha(inside.map((x) => `${sha(x.data)}  ./${x.f}\n`).join(""));          // (the same as part A's command: `find . -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256`)
const sizes = locales.map((l) => l.size).sort((a, b) => a - b);
const record = `## B. Record: ${name}

Built from \`src/\` as of commit \`${run("git", ["log", "-1", "--format=%h", "--", "src"]).trim()}\`, version ${manifest.version}; written by \`scripts/package-record.mjs\` on ${new Date().toLocaleDateString("sv")}. When \`src/\` changes, build again and
replace this record (part A).

| | |
|---|---|
| File | \`dist/${name}\` |
| Size | ${n(statSync(zip).size)} bytes |
| SHA-256 of the file | \`${sha(bytes)}\` |
| Digest of the contents | \`${digest}\` |
| Entries | ${listed.length}: ${inside.length} files and ${listed.length - inside.length} folders |
| Uncompressed | ${n(total)} bytes |
| \`unzip -t\` | no errors |
| Against \`src/\` | the same files, byte for byte |
| Content script 1 | ${n(manifest.content_scripts[0].js.length)} JS files on ${manifest.content_scripts[0].matches.length} patterns |
| Content script 2 | ${manifest.content_scripts[1].js.length} JS files on ${manifest.content_scripts[1].matches.length} patterns |
| Content script 3 | ${manifest.content_scripts[2].js.length} JS files on ${manifest.content_scripts[2].matches.length} patterns |

By folder:

| Folder | Files | Uncompressed bytes |
|---|---|---|
${[...folders].sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => `| \`${k}\` | ${v.files} | ${n(v.bytes)} (${Math.round((v.bytes / total) * 100)}%) |`).join("\n")}
| Total | ${inside.length} | ${n(total)} |

The files, with their sizes in bytes (the ${locales.length} files \`_locales/<code>/messages.json\` are ${n(sizes[0])} to ${n(sizes[sizes.length - 1])} bytes each):

\`\`\`text
${inside.filter((x) => !x.f.startsWith("_locales/")).map((x) => String(x.data.length).padStart(8) + "  " + x.f).join("\n")}
\`\`\`

The description's length in characters, longest first (the store takes 132): ${lengths.map((l) => l.join(" ")).join(", ")}.
`;

if (process.argv.includes("--write")) {
  const page = join(root, "store", "chrome", "package-check.md"), text = readFileSync(page, "utf8");
  const START = "<!-- record:start (written by scripts/package-record.mjs) -->\n", END = "<!-- record:end -->";
  const a = text.indexOf(START), b = text.indexOf(END);
  if (a < 0 || b < a) { console.error("package-record: package-check.md has no place for the record"); process.exit(1); }
  writeFileSync(page, text.slice(0, a + START.length) + record + text.slice(b));
  console.log(`wrote the record of ${name} into store/chrome/package-check.md`);
} else console.log(record);
