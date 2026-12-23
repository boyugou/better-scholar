// Dev tool: does anything on the settings page (and the panel in its preview) run out of its box, get cut, or make the page scroll sideways — in each of the 30
// languages, at several widths, light and dark? It builds the web demo (scripts/build-demo.mjs: the real settings page in a plain page), serves it, and measures.
//   node scripts/overflow-audit.mjs                       every language, seven widths (the narrowest two: the frame of the website on a phone), both schemes (a few minutes)
//   node scripts/overflow-audit.mjs --lang de,ja --width 900,390 --scheme dark       a part of that
//   node scripts/overflow-audit.mjs --long-names [spaced|cjk|wide]
//                 every renamable text named with 30 characters (the longest a name can be) and the venue list on: "spaced" (default) is words with spaces,
//                 "cjk" 30 full-width characters in a row, "wide" 30 capital Ws in a row (a stress test: nothing real is that wide)
//   node scripts/overflow-audit.mjs --scale 1.25          at a display scaling of 125 % (Windows laptops: 125 %, 150 %, 175 %), where text is laid out to fractions of a pixel
// Exit code 1 if anything is found. Nothing here is a dependency; it needs the same Chromium as the end-to-end tests.
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1].split(",") : fallback; };
const built = spawnSync("node", [path.join(root, "scripts/build-demo.mjs")], { encoding: "utf8" });
if (built.status !== 0) { console.error(built.stderr || built.stdout); process.exit(1); }
const demo = path.join(root, "dist", "demo");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "src/manifest.json"), "utf8"));
const languages = arg("lang", fs.readdirSync(path.join(root, "src/_locales")).map((c) => c.replace("_", "-")));
const widths = arg("width", ["1360", "1100", "900", "700", "420", "330", "300"]).map(Number);          // (330 and 300: the settings page in the website's frame on a 390 and a 360 px phone)
const schemes = arg("scheme", ["light", "dark"]);
const scale = Number(arg("scale", ["1"])[0]);
const longAt = process.argv.indexOf("--long-names");
const longNames = longAt > 0;
const longKind = longNames && process.argv[longAt + 1] && !process.argv[longAt + 1].startsWith("--") ? process.argv[longAt + 1] : "spaced";
const LONG = { spaced: "Wmw Wmw Wmw Wmw Wmw Wmw Wmw Wm", cjk: "漢".repeat(30), wide: "W".repeat(30) }[longKind];
const LABELS = Object.fromEntries(Object.keys(createRequire(import.meta.url)(path.join(root, "src/lib/prefs.js")).NAMES).map((k) => [k, LONG]));

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const file = path.normalize(path.join(demo, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (!file.startsWith(demo)) { res.writeHead(403).end(); return; }
  const f = fs.existsSync(file) && fs.statSync(file).isDirectory() ? path.join(file, "index.html") : file;
  fs.readFile(f, (err, data) => (err ? res.writeHead(404).end() : res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }).end(data)));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const { pw, chromiumPath } = await import(pathToFileURL(path.join(root, "test/e2e/find-browser.mjs")).href);
const browser = await pw.chromium.launch({ executablePath: chromiumPath, args: process.env.CI ? ["--no-sandbox"] : [] });

// In the page: the elements whose text or box goes outside the box that holds them. A box is a button, a row, a card, a cell, a label…; the overlays of the preview's
// editor (tags, rails, drop bar) are meant to stick out and are left out.
function measure(opts) {
  for (const d of document.querySelectorAll("details")) d.open = true;                      // (what is folded away is measured too: the name help, the unranked list, the tray)
  const BOXES = "button, .opt, .row, .card, .chip-theme, label, summary, td, th, .seg-btn, .name-edit, .toc a, .opt-search-box, .rr-sec, .rr-copybar";
  const SKIP = ".pv-tag, .pv-rail, .pv-drop, .pv-rename, .pv-tray, .rr-sr, [hidden], .sr-only, .skip, .demo-bar, .rr-dd-list, .rr-suggest";
  const out = [];
  const desc = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) {
    const wide = [...document.body.querySelectorAll("*")].filter((el) => !el.closest(SKIP) && el.getBoundingClientRect().right > doc.clientWidth + 1 && el.getBoundingClientRect().width).slice(0, 3).map(desc);
    out.push({ kind: "page scrolls sideways", what: `scrollWidth ${doc.scrollWidth} > ${doc.clientWidth}; beyond the edge: ${wide.join(", ") || "(nothing visible)"}` });
  }
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest(SKIP) || el.matches(SKIP)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    // text cut by its own box
    if ((cs.overflowX === "hidden" || cs.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1 && (el.textContent || "").trim() && cs.textOverflow !== "ellipsis" && !el.matches(".opt-search, .chip-sample, .rr-bars, .toc") && !el.closest(".chip-theme")) {
      out.push({ kind: "cut by its own box", what: `${desc(el)} ${el.scrollWidth} > ${el.clientWidth}: "${(el.textContent || "").trim().slice(0, 40)}"` });
    }
    // a one-word label of a script that has spaces ("Ad|d", "Hinzufü|gen"): the word's text is on more than one line
    const label = (el.textContent || "").trim();
    if (!opts.longNames && el.matches("button, summary, label, a") && !(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(label) && label.length > 6) && /^[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-я\u0590-\u06ff\u0900-\u097f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af.'’]{2,}$/.test(label) && !el.closest(".rr-dd-list")) {          // (not with every name at 30 letters in a row: such a name breaks where it must)
      const range = document.createRange(), lines = new Set();
      for (const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); walker.nextNode();) {          // (the text only: an icon beside it has a box of its own)
        range.selectNodeContents(walker.currentNode);
        for (const q of range.getClientRects()) if (q.width > 0.5) lines.add(Math.round(q.top / 4));
      }
      if (lines.size > 1 && !(label.length >= 16 && doc.clientWidth <= 330)) out.push({ kind: "a word broken in two", what: `${desc(el)}: "${label.slice(0, 30)}" is on ${lines.size} lines` });
    }
    // runs out of the box that holds it
    const box = el.parentElement && el.parentElement.closest(BOXES);
    if (box && !box.contains(document.querySelector(".pv-rail")) && (el.childElementCount === 0 || el.matches(".rr-chip, .name-input, input, select, button"))) {
      const b = box.getBoundingClientRect();
      const bs = getComputedStyle(box);
      const clipped = bs.overflowX !== "visible";
      if ((r.right > b.right + 1.5 || r.left < b.left - 1.5) && b.width > 0 && !(bs.display === "inline" && !clipped)) {
        out.push({ kind: clipped ? "cut by the box that holds it" : "sticks out of the box that holds it", what: `${desc(el)} ${Math.round(r.left)}..${Math.round(r.right)} not in ${desc(box)} ${Math.round(b.left)}..${Math.round(b.right)}${(el.textContent || "").trim() ? `: "${(el.textContent || "").trim().slice(0, 30)}"` : ""}` });
      }
    }
  }
  // any word of a script that has spaces, cut in two by the end of a line ("Extensio|n language": a label squeezed beside its control) — the check above sees one-word labels only
  if (!opts.longNames) {
    const WORD = /[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-яͰ-Ͽ\u0590-\u06ff\u0900-\u097f][A-Za-zÀ-ÖØ-öø-ÿĀ-žА-яͰ-Ͽ\u0590-\u06ff\u0900-\u097f.'’]{4,}/g;          // (a soft hyphen ends a word: each part is checked)
    const range = document.createRange(), seen = new Set();
    for (const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walker.nextNode();) {
      const node = walker.currentNode, el = node.parentElement;
      if (!el || el.closest(SKIP) || el.closest(".rr-dd-list") || ["SCRIPT", "STYLE", "OPTION", "TEXTAREA", "CODE", "PRE"].includes(el.tagName) || el.closest("code, pre")) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || !el.getClientRects().length) continue;
      for (const m of node.data.matchAll(WORD)) {
        let boxes;
        if (node.data[m.index - 1] === "\u00ad") {          // (the hyphen drawn where a soft hyphen breaks the line — Finnish "Yhteis-|ensimmäinen" — is reported with the next letter: of that letter, its own box, the last)
          range.setStart(node, m.index); range.setEnd(node, m.index + 1);
          const first = [...range.getClientRects()].filter((q) => q.width > 0.5).pop();
          range.setStart(node, m.index + 1); range.setEnd(node, m.index + m[0].length);
          boxes = [...(first ? [first] : []), ...range.getClientRects()];
        } else {
          range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
          boxes = [...range.getClientRects()];
        }
        const tops = new Set(boxes.filter((q) => q.width > 0.5).map((q) => Math.round(q.top / 4)));
        if (m[0].length >= 16 && doc.clientWidth <= 330) continue;          // (a compound of 16 letters or more — Finnish "Viittausmetriikkataulukko", "Yhteisensimmäinen" — is cut on a phone: nothing but a hyphen would help)
        if (tops.size > 1 && !seen.has(desc(el) + m[0])) { seen.add(desc(el) + m[0]); out.push({ kind: "a word broken in two (any word)", what: `${desc(el)}: "${m[0]}" is on ${tops.size} lines` }); }
      }
    }
  }
  return out;
}

const found = new Map();                                              // "kind · what (selectors only)" → where it was seen
let loads = 0;
for (const scheme of schemes) for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  if (longNames) await page.addInitScript((labels) => { try { localStorage.setItem("rr-demo:sync:prefs", JSON.stringify({ labels, panel: { venues: { show: true } } })); } catch (e) { /* no localStorage */ } }, LABELS);
  for (const lang of languages) {
    await page.goto(`${origin}/?lang=${lang}`);
    await page.waitForSelector("#card-table");
    // (one name's field is opened from its pencil, in a row with a switch; the other rows are measured with the pencil)
    // (from the keyboard: the page's controls answer a person's events only, not a script's click())
    if (!longNames) {
      await page.locator("#card-metrics .name-open:visible").first().press("Enter");
      await page.waitForFunction(() => document.activeElement.matches("#card-metrics .name-input"), null, { timeout: 3000 });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.waitForTimeout(120);
    loads++;
    for (const f of await page.evaluate(measure, { longNames })) {
      const key = f.kind + " · " + f.what.replace(/[0-9.]+/g, "#").replace(/"[^"]*"/g, "").trim();
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(`${lang}@${width}${scheme === "dark" ? "d" : ""}: ${f.what}`);
    }
  }
  await ctx.close();
  process.stderr.write(`${scheme} ${width}px done\n`);
}
await browser.close();
server.close();
console.log(`${loads} page loads (version ${manifest.version}; ${languages.length} languages × ${widths.length} widths × ${schemes.length} schemes${scale !== 1 ? `, at ${scale * 100} %` : ""})`);
// the one known limit: a chip keeps its name on one line, so a chip named with 30 characters is cut in a preview of 330 px or less (reported, not counted)
const known = (key, where) => longNames && /^cut by its own box · span#rr-chip#rr-chip-mark/.test(key) && where.every((w) => +w.match(/@(\d+)/)[1] <= 330);
let problems = 0;
for (const [key, where] of found) {
  const k = known(key, where);
  if (!k) problems++;
  console.log(`\n${k ? "· (known limit)" : "✗"} ${key}\n    ${where.length} time(s), e.g. ${where.slice(0, 3).join("\n         ")}`);
}
console.log(problems ? `\n${problems} kind(s) of problem` : "\nNothing runs out of its box, is cut or scrolls sideways" + (found.size ? " (but the known limit above)." : "."));
process.exit(problems ? 1 : 0);
