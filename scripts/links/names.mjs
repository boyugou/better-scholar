// Dev tool: does the matcher know the conferences by the names their publisher gives them? Springer's records of papers say which conference a volume is of ("International Conference on
// Graph Transformation", ICGT; scripts/links/pull.mjs conferences), and Scholar prints those words for the volume's papers. A list may word the same name another way ("… Graph
// Transformations"), and names are compared whole. For every conference this puts side by side what its volumes' titles say and what its name says as a line of Scholar's.
//   missed    the volumes have a rank, the name has none: an alias is wanted
//   other     the name says another venue than the volumes do, or the volumes say nothing and the name does: one of the two is wrong, or the volumes are a companion's
//   acronym   neither has a rank, but the acronym is a listed venue's that shares words with the name: a name to look at, more often another event of the same letters
//   node scripts/links/names.mjs [missed|other|acronym]
//   node scripts/links/names.mjs --write      the names into test/fixtures/springer-conferences.json (then `npm run test:update` fills in what each gets, to be read before it is committed)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const cached = (name) => { const f = path.join(root, ".cache", "links", name + ".json"); if (!fs.existsSync(f)) { console.error(`no ${name}: node scripts/links/pull.mjs springer conferences`); process.exit(1); } return JSON.parse(fs.readFileSync(f, "utf8")); };
const ccf = require(path.join(root, "src/data/ccf.js")).venues, core = require(path.join(root, "src/data/core.js")).venues;
const resolver = require(path.join(root, "src/lib/venues.js")).createResolver({ ccf, core, aliases: require(path.join(root, "src/data/aliases.js")) });
const books = JSON.parse(fs.readFileSync(path.join(root, "data", "links-2026.json"), "utf8")).books;
const say = (line) => { const m = resolver.resolve(line); return m.secondary ? "" : [m.ccf && `CCF ${m.ccf.abbr || m.ccf.name}`, m.core && `CORE ${m.core.abbr || m.core.name}`].filter(Boolean).join(" · "); };
const squeeze = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (s) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !/^(?:international|conference|symposium|annual|workshop|proceedings|with|from|european|asian|pacific)$/.test(w)).map((w) => w.slice(0, 5)));
const listed = new Map();
for (const v of [...ccf.filter((x) => x.kind === "C"), ...core]) { const a = squeeze(v.abbr || v.acronym || ""); if (a) listed.set(a, [...(listed.get(a) || []), v]); }

if (process.argv[2] === "--write") {
  const rows = new Map();
  for (const [name, acronym] of Object.values(cached("conferences"))) if (name) { const a = acronym.replace(/['’ ]*(?:(?:19|20)\d\d|(?<=['’ ])\d\d)$/, ""); rows.set(JSON.stringify([name, a]), [name, a, ""]); }
  const sorted = [...rows.values()].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
  fs.writeFileSync(path.join(root, "test", "fixtures", "springer-conferences.json"), "[\n" + sorted.map((r) => " " + JSON.stringify(r)).join(",\n") + "\n]\n");
  console.log(sorted.length, "names; now: npm run test:update");
  process.exit(0);
}

const names = new Map();
for (const [doi, [name, acronym]] of Object.entries(cached("conferences"))) {
  if (!name) continue;
  const n = names.get(name) || { volumes: 0, acronyms: new Set(), said: new Map() };
  const title = books[doi.replace(/^10\.1007\//, "")], said = title ? say(title) || "a companion" : "";
  n.volumes++; if (acronym) n.acronyms.add(acronym);
  if (said) n.said.set(said, title);
  names.set(name, n);
}
const found = { missed: [], other: [], acronym: [] };
let same = 0, none = 0;
for (const [name, n] of [...names].sort((a, b) => b[1].volumes - a[1].volumes)) {
  const line = say(`${name}, 100-115, 2021`), said = [...n.said.keys()].filter((s) => s !== "a companion");
  const row = `${String(n.volumes).padStart(4)}  ${name} (${[...n.acronyms].slice(0, 3).join(", ")})`;
  if (line && said.includes(line)) same++;
  else if (line) found.other.push(`${row}\n        the name: ${line} · the volumes: ${[...n.said].map(([s, t]) => `${s}, "${t.slice(0, 110)}"`).slice(0, 2).join("; ") || "nothing"}`);
  else if (said.length) found.missed.push(`${row}\n        ${[...n.said].filter(([s]) => s !== "a companion").map(([s, t]) => `${s}, "${t.slice(0, 110)}"`).slice(0, 2).join("; ")}`);
  else {
    const near = [...n.acronyms].flatMap((a) => listed.get(squeeze(a)) || []).filter((v) => { const w = words(name); return [...words(v.name)].some((x) => w.has(x)); });
    if (near.length) found.acronym.push(`${row}\n        ${near.map((v) => `${v.tier ? "CCF" : "CORE"} ${v.abbr || v.acronym}, ${v.name}`).join("; ")}`); else none++;
  }
}
for (const kind of process.argv[2] ? [process.argv[2]] : Object.keys(found)) console.log(`\n== ${kind}: ${found[kind].length}\n${found[kind].join("\n")}`);
console.log(`\n${names.size} names: ${same} say what their volumes say, ${found.missed.length} missed, ${found.other.length} other, ${found.acronym.length} with a listed acronym, ${none} on neither list`);
