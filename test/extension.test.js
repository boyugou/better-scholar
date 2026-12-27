"use strict";
// Structural checks on the extension package: manifest, locales, bundled data.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const src = path.join(root, "src");
const read = (p) => fs.readFileSync(path.join(src, p), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const locale = (l) => JSON.parse(read(`_locales/${l}/messages.json`));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

test("scripts/check-data-fresh.mjs is valid and reads the addresses and checksums the datasets record", () => {
  const r = spawnSync(process.execPath, ["--check", path.join(root, "scripts", "check-data-fresh.mjs")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const meta = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8")).meta;
  for (const k of ["pdfUrl", "pdfSha256", "indexPage"]) assert.ok(meta("ccf-2026.json")[k], "ccf meta." + k);
  for (const k of ["exportUrl", "csvSha256", "portal", "edition"]) assert.ok(meta("core-2026.json")[k], "core meta." + k);
  assert.match(meta("ccf-2026.json").pdfSha256, /^[0-9a-f]{64}$/);
  assert.match(meta("core-2026.json").csvSha256, /^[0-9a-f]{64}$/);
  assert.ok(fs.readFileSync(path.join(root, ".github", "workflows", "data-fresh.yml"), "utf8").includes("scripts/check-data-fresh.mjs"), "the weekly workflow runs it");
  // (the day the CCF's catalogue was last seen: a real day that is not in the future, or the run would never ask for a look)
  const seen = /const CCF_SEEN = "(\d{4}-\d\d-\d\d)", GRACE = 120;/.exec(fs.readFileSync(path.join(root, "scripts", "check-data-fresh.mjs"), "utf8"));
  assert.ok(seen && new Date(seen[1]).toISOString().startsWith(seen[1]) && Date.parse(seen[1]) <= Date.now(), "CCF_SEEN");
});

test("scripts/release-notes.mjs: the changelog's entry of the tagged version; a tag of another version, or a version with no entry, is refused", async () => {
  const { entry, notes, STORE } = await import("../scripts/release-notes.mjs");
  const changelog = "# Changelog\n\n## 2.10.0 — 2026-01-02\n\n- Ten.\n\n### More\n\n- Eleven.\n\n## 2.1.0 — 2026-01-01\n\n- One.\n";
  assert.equal(entry(changelog, "2.10.0"), "- Ten.\n\n### More\n\n- Eleven.");
  assert.equal(entry(changelog, "2.1.0"), "- One.", "the last entry; 2.1.0 is not 2.10.0");
  assert.equal(entry(changelog, "2.1"), null);
  assert.match(notes("v2.1.0", { manifest: { version: "2.1.0" }, changelog }), /better-scholar-chrome-2\.1\.0\.zip[\s\S]*- One\./);
  assert.throws(() => notes("v2.1.0", { manifest: { version: "2.10.0" }, changelog }), /the tag is v2\.1\.0/);
  assert.throws(() => notes("v3.0.0", { manifest: { version: "3.0.0" }, changelog }), /no entry for 3\.0\.0/);
  assert.ok(entry(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"), manifest.version), "the changelog has an entry for the version of the manifest");
  assert.ok(notes("v2.1.0", { manifest: { version: "2.1.0" }, changelog }).includes(STORE));
  for (const file of ["README.md", "README.zh-CN.md", "docs/ROADMAP.md", "store/README.md"]) {
    const items = fs.readFileSync(path.join(root, file), "utf8").match(/https:\/\/chromewebstore\.google\.com\/detail\/[\w/-]+/g) || [];
    assert.ok(items.length && items.every((u) => u === STORE), file + " links to the extension's page in the Chrome Web Store, and to no other");
  }
  const release = fs.readFileSync(path.join(root, ".github", "workflows", "release.yml"), "utf8");
  assert.ok(release.includes("scripts/release-notes.mjs") && release.includes("--draft"), "a pushed tag makes a draft: publishing is the owner's click");
});

test("manifest: MV3, least privilege, nothing in the background but the options-page relay", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.host_permissions, undefined, "content-script matches are enough");
  assert.deepEqual(manifest.background, { service_worker: "background.js" }, "a service worker and nothing else (no persistent page, no module)");
  assert.deepEqual(manifest.options_ui, { page: "options/options.html", open_in_tab: true });
  assert.equal(manifest.web_accessible_resources, undefined, "no page may reach into the extension");
  assert.equal(manifest.optional_permissions, undefined);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.default_locale, "en");
  assert.ok(Number(manifest.minimum_chrome_version) >= 110);
});

test("manifest: the panel runs only on Scholar profile pages, the language redirect on Scholar's search and profile pages, the chips on its result pages; each on every Scholar domain", () => {
  const cs = manifest.content_scripts;
  assert.equal(cs.length, 3);
  const m = cs[0].matches;
  assert.equal(m.length, 187);
  assert.equal(new Set(m).size, m.length, "no duplicate patterns");
  assert.equal(m[0], "https://scholar.google.com/citations*");
  for (const p of m) assert.match(p, /^https:\/\/scholar\.google\.[a-z.]+\/citations\*$/, p);
  // the redirect: the same domains, whole sites (it checks the path itself), a tiny script at document start and nothing else
  const r = cs[1];
  assert.deepEqual(r.matches, m.map((p) => p.replace(/\/citations\*$/, "/*")));
  assert.deepEqual(r.js, ["lib/i18n.js", "content/lang-redirect.js"]);
  assert.equal(r.run_at, "document_start");
  assert.equal(r.css, undefined);
  // the result pages: the chips on them, without the panel's scripts
  const s = cs[2];
  assert.deepEqual(s.matches, m.map((p) => p.replace(/\/citations\*$/, "/scholar?*")));
  assert.equal(s.js.at(-1), "content/results.js");
  assert.ok(!s.js.includes("content/panel.js") && !s.js.includes("content/main.js"));
  // (one order for the files both load: a file never comes before one it needs)
  const shared = (list, other) => list.filter((f) => other.includes(f));
  assert.deepEqual(shared(s.js, cs[0].js), shared(cs[0].js, s.js));
});

test("manifest: every referenced file exists, and scripts load in dependency order", () => {
  const cs = manifest.content_scripts[0];
  for (const f of [...manifest.content_scripts.flatMap((c) => [...c.js, ...(c.css || [])]), manifest.action.default_popup, manifest.options_ui.page, manifest.background.service_worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) {
    assert.ok(fs.existsSync(path.join(src, f)), "missing " + f);
  }
  const idx = (f) => cs.js.indexOf(f);
  assert.ok(idx("lib/names.js") < idx("lib/analysis.js"));
  assert.ok(idx("lib/marks.js") < idx("lib/analysis.js"));
  assert.ok(idx("lib/names.js") < idx("lib/awards.js"));
  assert.ok(idx("data/awards.js") < idx("content/main.js"));
  assert.ok(idx("lib/venues.js") < idx("content/main.js"));
  assert.ok(idx("data/ccf.js") < idx("content/main.js") && idx("data/core.js") < idx("content/main.js") && idx("data/aliases.js") < idx("content/main.js"));
  assert.ok(idx("content/dom.js") < idx("content/store.js") && idx("content/scholar.js") < idx("content/panel.js") && idx("content/panel.js") < idx("content/main.js"));
  assert.ok(idx("content/dom.js") < idx("content/chips.js") && idx("content/chips.js") < idx("content/main.js"));
  assert.ok(idx("lib/prefs.js") < idx("content/main.js"));
  // every script on disk is loaded by the manifest, the popup page or the settings page
  const pages = read("popup/popup.html") + read("options/options.html");
  for (const f of walk(path.join(src, "lib")).concat(walk(path.join(src, "content"))).filter((x) => x.endsWith(".js"))) {
    const rel = path.relative(src, f).split(path.sep).join("/");
    assert.ok(manifest.content_scripts.some((c) => c.js.includes(rel)) || pages.includes("../" + rel), `${rel} is not loaded anywhere`);
  }
});

test("pages: the popup and the settings page load only files that exist, dependencies first", () => {
  for (const [page, scripts] of [["popup/popup.html", ["lib/i18n.js", "lib/query.js", "lib/prefs.js", "lib/marks.js", "lib/metrics.js", "lib/history.js", "content/dom.js", "content/store.js", "popup/popup.js"]], ["options/options.html", ["lib/i18n.js", "lib/query.js", "lib/prefs.js", "lib/palette.js", "lib/agent.js", "lib/marks.js", "lib/metrics.js", "lib/history.js", "lib/venues.js", "data/aliases.js", "data/ccf.js", "data/core.js", "content/dom.js", "content/chips.js", "content/panel.js", "content/store.js", "options/editor.js", "options/options.js"]]]) {
    const html = read(page);
    const refs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(page), m[1])));
    assert.deepEqual(refs, scripts, page);
    for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(fs.existsSync(path.join(src, path.posix.dirname(page), m[1])), `${page}: missing ${m[1]}`);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, "no inline scripts (they would break the extension CSP)");
  }
});

test("background.js only opens the settings page, hands out this extension's own language files and notes an install or update", () => {
  const code = read("background.js").replace(/^\s*\/\/.*$/gm, "");
  assert.match(code, /chrome\.runtime\.onMessage\.addListener/);
  assert.match(code, /chrome\.runtime\.openOptionsPage\(\)/);
  assert.match(code, /sender\.id !== chrome\.runtime\.id/, "only this extension's own scripts may ask");
  // the one fetch reads a file of this package, nothing from the network
  assert.equal((code.match(/fetch\(/g) || []).length, 1);
  assert.match(code, /fetch\(chrome\.runtime\.getURL\("_locales\//);
  // the one thing it stores: a flag, on an install or an update, for the popup (PRIVACY.md says so)
  assert.equal((code.match(/chrome\.storage/g) || []).length, 1);
  assert.match(code, /chrome\.storage\.local\.set\(\{ reloadHint: true \}\)/);
  for (const bad of ["XMLHttpRequest", "WebSocket", "chrome.tabs", "chrome.scripting", "importScripts", "eval(", "http"]) assert.ok(!code.includes(bad), "background.js must not use " + bad);
  assert.ok(code.split("\n").filter((l) => l.trim()).length <= 16, "keep it tiny");
});

test("locales: same keys in every language, manifest strings defined", () => {
  const en = locale("en"), zh = locale("zh_CN");
  const enKeys = Object.keys(en), zhKeys = Object.keys(zh);
  const onlyOneIn = (a, b) => a.filter((k) => !b.includes(k));
  // English may carry extra "…One" singular forms; every other key must exist in both
  assert.deepEqual(onlyOneIn(enKeys, zhKeys).filter((k) => !k.endsWith("One")), [], "keys missing from zh_CN");
  assert.deepEqual(onlyOneIn(zhKeys, enKeys), [], "keys missing from en");
  for (const field of ["name", "description"]) {
    const key = /^__MSG_(\w+)__$/.exec(manifest[field])[1];
    assert.ok(en[key] && zh[key], "manifest " + field);
  }
  assert.ok(manifest.description.length > 0 && en.extDescription.message.length <= 132, "Web Store description limit");
  // placeholders: every $N1$ in a message is declared, and declared the same in both languages
  for (const [k, v] of Object.entries(en)) {
    const used = [...v.message.matchAll(/\$N(\d)\$/g)].map((m) => m[1]);
    assert.deepEqual(Object.keys(v.placeholders || {}).sort(), [...new Set(used)].map((n) => "n" + n).sort(), k);
    if (zh[k]) {
      const zused = [...zh[k].message.matchAll(/\$N(\d)\$/g)].map((m) => m[1]);
      assert.deepEqual([...new Set(zused)].sort(), [...new Set(used)].sort(), "placeholder mismatch in zh_CN: " + k);
    }
  }
});

test("every string the UI asks for exists in the English catalog", () => {
  const en = locale("en");
  const used = new Set();
  for (const f of walk(path.join(src, "content")).concat(walk(path.join(src, "popup")), walk(path.join(src, "options"))).filter((x) => x.endsWith(".js"))) {
    const text = fs.readFileSync(f, "utf8");
    for (const m of text.matchAll(/\b(?:t|tn)\(\s*"(\w+)"/g)) used.add(m[1]);
    // dynamic keys built from small lookup tables
    // (a `path: "…"` is a settings path such as "markName", not a message)
    for (const m of text.matchAll(/(?<!\bpath):\s*"((?:role|chip|rule|copy|srcC|tip|mark[A-Z])\w*)"/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !en[k]);
  assert.deepEqual(missing, [], "messages used in code but not defined");
  // and no catalog entry is dead weight (singular "…One" forms are looked up dynamically)
  const code = walk(src).filter((x) => /\.(js|html)$/.test(x) && !x.includes("_locales")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const dead = Object.keys(en).filter((k) => !k.endsWith("One") && !code.includes(`"${k}"`) && !code.includes(`__MSG_${k}__`) && !JSON.stringify(manifest).includes(`__MSG_${k}__`));
  assert.deepEqual(dead, [], "unused messages");
});

test("bundled data files are up to date with data/*.json", () => {
  const r = spawnSync(process.execPath, [path.join(root, "scripts", "build-data.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test("source files stay free of debugging leftovers and remote code", () => {
  for (const f of walk(src).filter((x) => x.endsWith(".js") && !x.includes(`${path.sep}data${path.sep}`))) {
    const text = fs.readFileSync(f, "utf8");
    assert.ok(!/\bdebugger\b/.test(text), f);
    assert.ok(!/console\.log\(/.test(text), "console.log in " + f);
    assert.ok(!/\beval\(|new Function\(|https?:\/\/[^\s"']*\.js\b/.test(text), "dynamic code in " + f);
  }
});

test("the scripts ask other sites under a generic client name: no account, no address and no project in a request's header", () => {
  for (const f of walk(path.join(__dirname, "..", "scripts")).filter((x) => /\.(?:mjs|js|sh)$/.test(x))) {
    for (const line of fs.readFileSync(f, "utf8").split("\n").filter((l) => /user-agent|\bUA =|mailto=/i.test(l))) assert.ok(!/boyugou|better-?scholar|github|mailto|@[a-z]+\./i.test(line), path.basename(f) + ": " + line.trim().slice(0, 160));
  }
});

test("the repository root holds no stray fetched pages (*.html)", () => {
  const stray = fs.readdirSync(path.join(__dirname, "..")).filter((f) => /\.html?$/i.test(f));
  assert.deepEqual(stray, []);
});

test("text colours on the extension's own surfaces keep a 4.5:1 contrast (found by an axe-core audit)", () => {
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const css = (f) => fs.readFileSync(path.join(src, f), "utf8");
  const faint = (f, nth) => [...css(f).matchAll(/--(?:rr-)?faint:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1])[nth];
  const cases = [
    ["content/styles.css", 0, ["#ffffff", "#f6f8fb"]],
    ["options/options.css", 0, ["#ffffff", "#f6f8fb"]],
    ["options/options.css", 1, ["#202124", "#2d2e31", "#292a2d"]],
    ["popup/popup.css", 0, ["#ffffff"]],
    ["popup/popup.css", 1, ["#202124"]]
  ];
  for (const [f, nth, grounds] of cases) for (const g of grounds) assert.ok(ratio(faint(f, nth), g) >= 4.5, `${f} faint #${nth} ${faint(f, nth)} on ${g}: ${ratio(faint(f, nth), g).toFixed(2)}`);
  assert.ok(ratio("#0d652d", "#cce5d4") >= 4.5, "the last-author name on its tint");
  assert.ok(ratio("#5f6368", "#e4eefc") >= 4.5 && ratio("#5f6368", "#e4f1e8") >= 4.5, "Scholar's grey lines on the row tints");
});

test("every script in src/ parses (a syntax slip such as a duplicate declaration would otherwise only show in the browser)", () => {
  const vm = require("node:vm");
  for (const f of walk(src).filter((x) => x.endsWith(".js"))) {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(f, "utf8"), { filename: f }), path.relative(src, f));
  }
});

test("docs/ARCHITECTURE.md gives the main content script's files in the manifest's order", () => {
  const doc = fs.readFileSync(path.join(root, "docs", "ARCHITECTURE.md"), "utf8");
  const block = doc.split("```").find((b) => b.trim().startsWith("lib/i18n.js → "));
  assert.ok(block, "the load-order block of docs/ARCHITECTURE.md");
  assert.deepEqual(block.split(/→|\n/).map((s) => s.trim()).filter(Boolean), manifest.content_scripts[0].js);
});
