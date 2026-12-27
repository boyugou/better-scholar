#!/usr/bin/env node
// The checks, chosen by what changed, or all of them.
//
//   npm run check                    what the changes since origin/main touch (committed, staged, unstaged and new files)
//   npm run check:all                everything CI runs on Linux
//   node scripts/check.mjs <name> …  those checks only (names as --list prints them)
//     --list                         say what would run and why, and run nothing
//     --since <commit>               compare with another commit than origin/main
//     --ci-browser                   run the browser checks on the Playwright that CI pins for the end-to-end parts in .github/workflows/test.yml (its Chromium is another than the one
//                                    npx brings), installed under the git-ignored .cache/ the first time
//
// Made for a machine that several sessions and worktrees share. Checks that need a browser take a slot in a folder all of them see, so that together they never run
// more browsers than the load leaves room for: four on a quiet machine, two on a busy one, one on an overloaded one (one is always allowed: a run is late, not stuck).
// Everything runs at a low priority. A starved browser misses its time limits, so a failure under load says so: run that check again alone before believing it.
// Exit 0 only when every check that ran passed. The logs go to $CHECK_LOGS (default: a new temporary folder).
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

// What the extension draws on a page, and what the checks themselves are made of
const DRAWN = /^src\/(?!_locales\/)/, WORDS = /^src\/_locales\//, HARNESS = /^test\/e2e\/(?!demo\.mjs|results)/, FIXTURES = /^test\/fixtures\/profiles\//;
const RESULTS = /^src\/(content\/(results|pages)|lib\/(results|links|pages)|data\/links)|^test\/(e2e\/results|fixtures\/(results|metrics))/;          // (the search results page: its own script and check)
const PROFILE = (f) => (DRAWN.test(f) && !RESULTS.test(f)) || HARNESS.test(f) || FIXTURES.test(f);
const SETTINGS = (f) => /^src\/(options|lib|content)\//.test(f) && !RESULTS.test(f);

// name, command, does it need a browser, and which changed files call for it (true: always). In the order of what tells soonest.
const e2e = (part) => ["node", ["test/e2e/run.mjs"], { E2E_PART: String(part) }];
const node = (...args) => ["node", args];
export const CHECKS = [
  { name: "unit", run: ["npm", ["test"]], when: () => true },
  { name: "data", run: node("scripts/build-data.mjs", "--check"), when: () => true },
  { name: "claims", run: node("store/chrome/check-claims.mjs"), when: () => true },
  { name: "package", run: ["bash", ["scripts/package-chrome.sh"], { PACKAGE_DIR: path.join(os.tmpdir(), "better-scholar-package-check") }], when: (f) => f.startsWith("src/") || f === "scripts/package-chrome.sh" },
  { name: "e2e-1", browser: true, run: e2e(1), when: PROFILE },
  { name: "e2e-2", browser: true, run: e2e(2), when: (f) => PROFILE(f) || WORDS.test(f) },
  { name: "e2e-3", browser: true, run: e2e(3), when: PROFILE },
  { name: "e2e-4", browser: true, run: e2e(4), when: PROFILE },
  { name: "results", browser: true, run: node("test/e2e/results.mjs"), when: (f) => RESULTS.test(f) || DRAWN.test(f) || f === "test/e2e/find-browser.mjs" },
  { name: "axe", browser: true, run: node("scripts/axe-audit.mjs"), when: (f) => DRAWN.test(f) || WORDS.test(f) || f === "scripts/axe-audit.mjs" },
  // (these three build the web demo into dist/demo, so they run one after the other: `alone` names what they share)
  { name: "demo", browser: true, alone: "dist/demo", run: node("test/e2e/demo.mjs"), when: (f) => SETTINGS(f) || /demo/.test(f) },
  { name: "overflow", browser: true, alone: "dist/demo", run: node("scripts/overflow-audit.mjs", "--width", "1360,700,330", "--scheme", "light"), when: (f) => SETTINGS(f) || WORDS.test(f) || f === "scripts/overflow-audit.mjs" },
  { name: "overflow-names", browser: true, alone: "dist/demo", run: node("scripts/overflow-audit.mjs", "--long-names", "spaced", "--lang", "en,de,ja,ar,ru,fi", "--width", "700,330", "--scheme", "light"), when: (f) => SETTINGS(f) || f === "scripts/overflow-audit.mjs" },
  { name: "overflow-scaled", browser: true, alone: "dist/demo", ci: true, run: node("scripts/overflow-audit.mjs", "--scale", "1.5", "--width", "1360,330", "--scheme", "light"), when: () => false }
];

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
export function chosen(files) {
  return CHECKS.map((c) => ({ ...c, because: files.filter((f) => c.when(f)) })).filter((c) => c.because.length);
}

// ---- slots for browsers, shared by every worktree and session on this machine: one file per running browser check, named by its process ----------------------------------
const slotDir = path.join(os.tmpdir(), "better-scholar-browser-slots");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const taken = () => fs.readdirSync(slotDir).filter((f) => {
  if (alive(parseInt(f, 10))) return true;
  fs.rmSync(path.join(slotDir, f), { force: true });          // (a run that was killed)
  return false;
});
// (Windows has no load average: it reports 0, and four run)
const room = () => { const perCore = os.loadavg()[0] / os.cpus().length; return perCore < 1 ? 4 : perCore < 2 ? 2 : 1; };
async function slot(name) {
  fs.mkdirSync(slotDir, { recursive: true });
  const file = path.join(slotDir, `${process.pid}-${name}`);
  for (let told = false; ; ) {
    // (taken first and counted after: two that see the last place at once both step back, and try again at different moments)
    if (taken().length < room()) { fs.writeFileSync(file, ""); if (taken().length <= room()) return () => fs.rmSync(file, { force: true }); fs.rmSync(file, { force: true }); }
    if (!told) { told = true; console.log(`  waits   ${name}: ${taken().length} browser check${taken().length === 1 ? "" : "s"} running on this machine, load ${os.loadavg()[0].toFixed(0)} on ${os.cpus().length} cores`); }
    await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
  }
}

// CI's Playwright and its Chromium, from the version the workflow names
function ciBrowser() {
  const version = /playwright@([\d.]+)/.exec(fs.readFileSync(".github/workflows/test.yml", "utf8"))[1];
  const dir = path.join(root, ".cache", "playwright-" + version), at = path.join(dir, "node_modules", "playwright");
  const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: path.join(dir, "browsers") };
  if (!fs.existsSync(path.join(dir, "ready"))) {
    console.log(`installing Playwright ${version} and its Chromium under .cache/ (once)`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
    execFileSync("npm", ["install", "--no-save", "--no-package-lock", "playwright@" + version], { cwd: dir, stdio: "inherit" });
    execFileSync(process.execPath, [path.join(at, "cli.js"), "install", "chromium"], { cwd: dir, env, stdio: "inherit" });
    fs.writeFileSync(path.join(dir, "ready"), "");
  }
  const chromium = execFileSync(process.execPath, ["-e", `console.log(require(${JSON.stringify(at)}).chromium.executablePath())`], { env, encoding: "utf8" }).trim();
  return { PLAYWRIGHT_PATH: at, CHROMIUM_PATH: chromium };
}

async function main() {
  const args = process.argv.slice(2), has = (f) => args.includes(f);
  // (a word it does not know must not start all the checks: the usage is the comment at the top of this file)
  const odd = args.find((a, i) => a.startsWith("-") && !["--all", "--list", "--since", "--ci-browser"].includes(a));
  if (odd) {
    const usage = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1).filter((l, i, all) => i < all.findIndex((x) => !x.startsWith("//"))).map((l) => l.replace(/^\/\/ ?/, "")).join("\n");
    console.log((["--help", "-h"].includes(odd) ? "" : `unknown option ${odd}\n\n`) + usage);
    process.exit(["--help", "-h"].includes(odd) ? 0 : 2);
  }
  const since = has("--since") ? args[args.indexOf("--since") + 1] : "origin/main";
  const named = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--since");
  const unknown = named.filter((n) => !CHECKS.some((c) => c.name === n));
  if (unknown.length) { console.error(`no check named ${unknown.join(", ")}; the names: ${CHECKS.map((c) => c.name).join(", ")}`); process.exit(2); }

  let list;
  if (named.length) list = CHECKS.filter((c) => named.includes(c.name));
  else if (has("--all")) list = CHECKS;
  else {
    const files = [...new Set([...git("diff", "--name-only", git("merge-base", since, "HEAD")[0]), ...git("ls-files", "--others", "--exclude-standard")])];
    if (!files.length) { console.log(`nothing changed since ${since}`); return; }
    list = chosen(files);
    console.log(`${files.length} file${files.length === 1 ? "" : "s"} changed since ${since}`);
  }
  if (has("--list")) { for (const c of list) console.log(`  ${c.name.padEnd(16)}${c.because ? c.because.slice(0, 3).join(", ") + (c.because.length > 3 ? ` and ${c.because.length - 3} more` : "") : ""}`); return; }

  const logs = process.env.CHECK_LOGS || fs.mkdtempSync(path.join(os.tmpdir(), "check."));
  fs.mkdirSync(logs, { recursive: true });
  const env = { ...process.env, ...(has("--ci-browser") ? ciBrowser() : {}) };
  console.log(`checking ${git("rev-parse", "--short", "HEAD")[0]}${git("status", "--porcelain").length ? " and what is not committed" : ""}: ${list.map((c) => c.name).join(", ")}; logs in ${logs}`);
  const t0 = Date.now(), nice = process.platform === "win32" ? [] : ["nice", "-n", "10"], results = [];

  const run = (c) => new Promise((done) => {
    const [cmd, argv, extra] = c.run, log = path.join(logs, c.name + ".log"), out = fs.openSync(log, "w"), from = Date.now();
    const line = [...nice, cmd, ...argv];
    const child = spawn(line[0], line.slice(1), { env: { ...env, ...extra }, stdio: ["ignore", out, out], shell: process.platform === "win32" });
    const end = (code) => {
      fs.closeSync(out);
      const text = fs.readFileSync(log, "utf8"), skipped = /skipped: Playwright or a Chromium build was not found/.test(text);
      const r = { c, log, text, ok: code === 0 && !skipped, skipped, load: os.loadavg()[0] };
      results.push(r);
      console.log(`  ${r.ok ? "ok    " : skipped ? "SKIPPED" : "FAILED"}  ${c.name}  ${((Date.now() - from) / 1000).toFixed(0)} s`);
      done();
    };
    child.on("error", (e) => { fs.writeSync(out, String(e)); end(1); });
    child.on("exit", (code) => end(code));
  });
  const chains = new Map();          // what a check shares with others -> the last of them
  await Promise.all(list.map(async (c) => {
    if (!c.browser) return run(c);
    const go = async () => { const free = await slot(c.name); try { await run(c); } finally { free(); } };
    if (!c.alone) return go();
    const next = (chains.get(c.alone) || Promise.resolve()).then(go);
    chains.set(c.alone, next);
    return next;
  }));

  const bad = results.filter((r) => !r.ok);
  for (const r of bad) {
    console.log(`\n==> ${r.c.name} (${r.log})`);
    const lines = r.text.trimEnd().split("\n"), at = lines.findIndex((l) => /E2E FAILED|^not ok|Error|✗/.test(l));
    console.log((at < 0 ? lines.slice(-20) : lines.slice(Math.max(0, at - 2), at + 25)).join("\n"));
    if (r.c.browser && r.load > os.cpus().length) console.log(`(the load was ${r.load.toFixed(0)} on ${os.cpus().length} cores: run it again alone before believing it — node scripts/check.mjs ${r.c.name})`);
  }
  console.log(`\n${bad.length ? `${bad.length} of ${results.length} checks failed` : `all ${results.length} checks passed`} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = bad.length ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
