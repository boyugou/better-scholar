// Dev tool: where may the matcher be wrong on real lines? Two lists to read by eye; most entries are right as they are, the errors are among them:
//   missed    lines without a rank that hold a listed conference's whole name, word by word (three words or more): a name the aliases lack, or words around it that no rule knows
//   doubtful  ranks that rest on an acronym while few of the line's other words are the venue's: a namesake
// Grouped by venue, the largest group first. The lines are those of scripts/diff-matcher.mjs, and the publishers' volume titles where scripts/links/pull.mjs has fetched them.
//   node scripts/review-matcher.mjs missed|doubtful [<lines per venue, 4>] [<venue>]
// After a change to the matcher: `npm run diff:matcher -- --gains`, and read what it lists.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const [mode, per = "4", only] = process.argv.slice(2);
if (!["missed", "doubtful"].includes(mode)) { console.error("node scripts/review-matcher.mjs missed|doubtful [<lines per venue>] [<venue>]"); process.exit(2); }

const { createResolver, canonTokens } = require(path.join(root, "src/lib/venues.js"));
const ccf = require(path.join(root, "src/data/ccf.js")).venues, core = require(path.join(root, "src/data/core.js")).venues, aliases = require(path.join(root, "src/data/aliases.js"));
const resolver = createResolver({ ccf, core, aliases, strict: true });          // (strict: a rule that breaks is an error here, not a line without a rank)

const lines = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/venues.expected.json"), "utf8"))));
for (const l of fs.readFileSync(path.join(root, "test/fixtures/real-titles.txt"), "utf8").split("\n")) if (l) lines.add(l);
const pulled = path.join(root, ".cache", "links");
for (const f of fs.existsSync(pulled) ? fs.readdirSync(pulled) : []) {
  if (!/^(?:springer-\d+|ieee|acm)\.json$/.test(f)) continue;
  for (const [, title, subtitle] of JSON.parse(fs.readFileSync(path.join(pulled, f), "utf8")).rows) {
    lines.add((f.startsWith("springer") && subtitle ? `${title}: ${subtitle}` : String(title)).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
  }
}

// every conference with its names: the official one and the aliases'
const names = new Map();
const add = (venue, name) => { if (venue) names.set(venue, [...(names.get(venue) || []), name.replace(/\([^)]*\)/g, " ")]); };
for (const v of ccf) if (v.kind === "C") add(v.abbr || v.name, v.name);
for (const v of core) add(v.acronym, v.name);
for (const a of aliases.aliases || aliases) for (const n of [...(a.names || []), ...(a.former || [])]) for (const v of new Set([a.ccf, a.core])) add(v, n);

const groups = new Map();
const note = (venue, line) => { if (!only || venue === only) groups.set(venue, [...(groups.get(venue) || []), line]); };
if (mode === "missed") {
  const whole = [...names].flatMap(([v, list]) => list.map((n) => [canonTokens(n, "noOrg"), v])).filter(([t]) => t.length >= 3).map(([t, v]) => [` ${t.join(" ")} `, v]);
  for (const line of lines) {
    if (!/conference|symposium|workshop|proceedings|congress|meeting/i.test(line)) continue;
    const m = resolver.resolve(line);
    if (m.ccf || m.core || m.secondary || m.refused) continue;
    const words = ` ${canonTokens(line, "noOrg").join(" ")} `, hit = whole.find(([t]) => words.includes(t));
    if (hit) note(hit[1], line);
  }
} else {
  const COMMON = /^(?:the|and|for|with|from|international|national|annual|european|asian?|pacific|conference|conf|symposium|workshop|proceedings|proc|acm|ieee|ifip|usenix|aaai|siam|springer|lecture|notes|world|congress|joint|meeting|held|virtual|event|papers?|selected|revised|part|volume|pages|cat|edition|arxiv|preprint|\w*(?:teenth|tieth|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth))$/;
  const wordsOf = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z]+/g, " ").split(" ").filter((w) => w.length > 2 && !COMMON.test(w)).map((w) => w.replace(/(?:ations?|ies|es|s|al|ic|ing|ed|ions?|y|e)$/, ""));
  // (behind the acronym and its year come the place and the publisher's words)
  const inFront = (line, venue) => { const at = line.search(new RegExp(`${String(venue).replace(/[^A-Za-z0-9]+/g, "[^A-Za-z0-9]*")}[ '’-]*\\d{2}`, "i")); return at > 10 ? line.slice(0, at) : line; };
  for (const line of lines) {
    const m = resolver.resolve(line);
    for (const [hit, venue] of [[m.ccf, m.ccf && m.ccf.abbr], [m.core, m.core && m.core.abbr]]) {
      if (!hit || hit.rule !== "acronym" || (hit === m.core && m.ccf && m.ccf.rule === "acronym")) continue;
      const own = new Set((names.get(venue) || [hit.name]).flatMap(wordsOf)), words = wordsOf(inFront(line, venue)).filter((w) => !String(venue).toLowerCase().includes(w));
      if (words.length >= 2 && words.filter((w) => own.has(w)).length < words.length * 0.4) note(venue, line);
    }
  }
}
console.log(`${lines.size} lines; ${[...groups.values()].reduce((n, g) => n + g.length, 0)} to read, ${groups.size} venues`);
for (const [venue, group] of [...groups].sort((a, b) => b[1].length - a[1].length)) console.log(`${venue} (${group.length})\n${group.slice(0, +per).map((l) => `      ${l.slice(0, 200)}`).join("\n")}`);
