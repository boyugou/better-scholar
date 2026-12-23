// Dev tool: does the matcher take a journal for a venue it is not? It reads the name of every journal in Crossref's public list (190,000 on 2026-12-23) in the forms Scholar prints it, and lists
// those that get the rank of a conference, or of a journal of another name, the journals with the most papers first. A name alone is a hard test: on a profile most lines
// have a volume and an issue, which say "journal"; Scholar Metrics, search results and many lines without an issue do not.
//   node scripts/journal-names.mjs pull            the names, into the git-ignored .cache/journals.json (some 200 requests, one a second; no key, no account, no e-mail address)
//   node scripts/journal-names.mjs [--all] [N]     the N (default 200) largest journals read wrongly; --all: the right readings too
// What a review of the list found is pinned in test/venues.test.js.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), file = path.join(root, ".cache", "journals.json");
const require = createRequire(import.meta.url), args = process.argv.slice(2);

if (args[0] === "pull") {
  const rows = [];
  let cursor = "*", total = Infinity;
  while (rows.length < total) {
    let m = null;
    for (let i = 0; i < 5 && !m; i++) {
      try {
        const r = await fetch(`https://api.crossref.org/journals?rows=1000&cursor=${encodeURIComponent(cursor)}`, { signal: AbortSignal.timeout(90000) });
        if (r.status === 401 || r.status === 403) { console.error("refused:", r.status); process.exit(1); }
        if (r.ok) m = (await r.json()).message;
      } catch { /* asked again below */ }
      if (!m) await new Promise((f) => setTimeout(f, 5000 * (i + 1)));
    }
    if (!m || !m.items.length) break;
    total = m["total-results"];
    for (const j of m.items) rows.push([j.title, (j.counts || {})["total-dois"] || 0, (j.ISSN || [])[0] || ""]);
    cursor = m["next-cursor"];
    if (rows.length % 20000 === 0) console.error(rows.length, "of", total);
    await new Promise((f) => setTimeout(f, 1000));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rows));
  console.error(rows.length, "journals of", total);
  process.exit(rows.length === total ? 0 : 1);
}

if (!fs.existsSync(file)) { console.error("no .cache/journals.json: node scripts/journal-names.mjs pull"); process.exit(2); }
const resolver = require("../src/lib/venues.js").createResolver({ strict: true, ccf: require("../src/data/ccf.js").venues, core: require("../src/data/core.js").venues, aliases: require("../src/data/aliases.js") });
const key = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/^the\s+/, "").replace(/\(.*?\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const FORMS = [(n) => n, (n) => `${n}, 2015`, (n) => `${n} 12, 2017`, (n) => `${n}, 1-20, 2018`, (n) => `${n} 12 (3), 45-60, 2019`];
const best = new Map();          // one row a name, the largest journal of it
for (const [title, papers] of JSON.parse(fs.readFileSync(file, "utf8"))) { const n = String(title || "").replace(/\s+/g, " ").trim(); if (n && !(best.get(n) >= papers)) best.set(n, papers); }
const all = args.includes("--all"), limit = Number(args.find((a) => /^\d+$/.test(a))) || 200, out = [];
for (const [name, papers] of best) {
  const read = FORMS.map((f) => { const m = resolver.resolve(f(name)); return [m.ccf, m.core].filter(Boolean).filter((x) => all || !(x.kind === "J" && key(x.name) === key(name))).map((x) => `${x.tier || x.rank} ${x.abbr || x.name}${x.kind === "J" ? " (journal)" : ""} by ${x.rule}`).join(" + "); });
  if (read.some(Boolean)) out.push([papers, name, read]);
}
out.sort((a, b) => b[0] - a[0]);
for (const [papers, name, read] of out.slice(0, limit)) console.log(`${String(papers).padStart(7)}  ${name}  =>  ${[...new Set(read.filter(Boolean))].join("  |  ")}  [${read.map((r) => (r ? "x" : ".")).join("")}]`);
console.log(`${best.size} names, ${out.length} listed${all ? "" : " as read wrongly, or as another journal's name"}; in brackets the forms: the name, with a year, a volume, pages, a volume and an issue`);
