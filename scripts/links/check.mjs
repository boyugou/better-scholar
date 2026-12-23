// Dev tool: how often is the venue that lib/links.js reads from a paper's address the right one? Measured on random papers from Crossref (scripts/links/pull.mjs sample), which are not used to
// build the table: each has its address and the whole name of its venue, which lib/venues.js reads on its own.
//
//   node scripts/links/check.mjs             the counts, and every paper where the two disagree
//   node scripts/links/check.mjs --missed    also the ranked papers whose address says nothing, by venue
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const file = path.join(root, ".cache", "links", "sample.json");
if (!fs.existsSync(file)) { console.error("no sample: run node scripts/links/pull.mjs sample"); process.exit(1); }
const sample = JSON.parse(fs.readFileSync(file, "utf8"));
const ccf = require(path.join(root, "src/data/ccf.js")).venues, core = require(path.join(root, "src/data/core.js")).venues;
const resolver = require(path.join(root, "src/lib/venues.js")).createResolver({ ccf, core, aliases: require(path.join(root, "src/data/aliases.js")) });
const index = require(path.join(root, "src/lib/links.js")).createIndex(require(path.join(root, "src/data/links.js")), resolver, { ccf, core });
const say = (m) => (m && [m.ccf && `CCF ${m.ccf.tier} ${m.ccf.abbr || m.ccf.name}`, m.core && `CORE ${m.core.rank} ${m.core.abbr}`].filter(Boolean).join(" · ")) || "";
const text = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();

// the address as Scholar links it: the publisher's page, which Crossref records; the DOI in the form of the publisher's site otherwise
const addressOf = (w) => (w.p === "10.1145" ? `https://dl.acm.org/doi/abs/${w.doi}` : w.p === "10.1007" ? `https://link.springer.com/${w.type === "book-chapter" ? "chapter" : "article"}/${w.doi}` : /linkinghub\.elsevier\.com\/retrieve\/pii\/(\w+)/.test(w.url) ? `https://www.sciencedirect.com/science/article/pii/${/pii\/(\w+)/.exec(w.url)[1]}` : w.url || `https://doi.org/${w.doi}`);
const seen = new Set(), by = {}, wrong = [], missed = new Map();
for (const w of sample) {
  if (seen.has(w.doi) || !w.ct.length) continue;
  seen.add(w.doi);
  const names = w.ct.map(text), journal = w.type === "journal-article";
  // (a chapter's names are the volume's and its series': "Lecture Notes in Computer Science" is no answer about the volume)
  const own = names.filter((n) => !/^(?:Lecture Notes in|Communications in Computer|IFIP|Advances in Intelligent|Lecture Notes)/i.test(n)).map((n) => resolver.resolve(journal ? `${n} 12 (3), 123-145, 2019` : n));
  const truth = own.map(say).find(Boolean) || "", link = index.find(addressOf(w)), read = say(link);
  const b = by[`${w.p} ${w.type}`] || (by[`${w.p} ${w.type}`] = { papers: 0, ranked: 0, "by address": 0, right: 0, disagree: 0, "none by address": 0 });
  b.papers++;
  if (truth) b.ranked++;
  if (read) { b["by address"]++; if (read === truth) b.right++; else { b.disagree++; wrong.push([read, truth || "—", names.join(" | "), w.doi]); } }
  else if (truth) { if (link && (link.track || link.unlisted)) { b["none by address"]++; wrong.push(["none", truth, names.join(" | "), w.doi]); } else missed.set(truth, (missed.get(truth) || 0) + 1); }
}
console.table(by);
const groups = new Map();
for (const [read, truth, name, doi] of wrong) { const k = `${read}  instead of  ${truth}  |  ${name}`; groups.set(k, [...(groups.get(k) || []), doi]); }
for (const [k, dois] of [...groups].sort((a, b) => b[1].length - a[1].length)) console.log(String(dois.length).padStart(4), k, " e.g.", dois[0]);
if (process.argv.includes("--missed")) for (const [k, n] of [...missed].sort((a, b) => b[1] - a[1]).slice(0, 80)) console.log("missed", String(n).padStart(4), k);
