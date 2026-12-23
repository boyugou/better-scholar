// Dev tool: collects what the addresses of papers say about their venue, from Crossref's public records, for scripts/links/build.mjs (which writes data/links-2026.json).
// No key, no account and no e-mail address goes into any request. One request at a time. Every source is saved under the git-ignored .cache/links/ as it goes, and a run
// starts where the last one stopped.
//   acm        every proceedings volume of the ACM: its number (10.1145/<number>) and its title
//   acm-journals  every issue of the ACM's journals: its number and the journal's name
//   springer   every volume of the book series that carry conference proceedings: its DOI (10.1007/<ISBN>) and its title
//   ieee       every proceedings volume of the IEEE: its DOI and its title
//   conferences  what Springer calls the conference of each of those volumes, in the records of their chapters since about 2017 ("International Conference on Graph Transformation", ICGT):
//              the words Scholar prints for a chapter. For scripts/links/names.mjs, not for the table
//   journals   each journal of the CCF list: ISSNs, DOIs and landing addresses of articles Crossref finds under its official name
//   acm-papers  each paper of the ACM's journals that has a number of its own: its journal, volume and issue, and how often it is cited
//   ieee-papers  each IEEE volume of a ranked venue: the numbers of its papers (ieeexplore.ieee.org/document/<number>) and how often each is cited
//   ieee-journals  each paper of the IEEE's ranked journals: its number there, its year and how often it is cited
//   siam       every proceedings volume of SIAM: its ISBN (a paper is 10.1137/1.<ISBN>.<number>) and its title
//   papers     the papers of the ranked journals whose DOI says nothing of the journal: Springer's and Kluwer's until 2004, SIAM's (lib/links.js, paperIn)
//   sample     random papers with their address and venue, never used to build the table: what scripts/links/check.mjs measures it on
//   node scripts/links/pull.mjs [<source> …]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { IEEE_MEANT } from "./meant.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const dir = path.join(root, ".cache", "links");
fs.mkdirSync(dir, { recursive: true });
const load = (name, fallback) => { const f = path.join(dir, name + ".json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback; };
const save = (name, value) => { const f = path.join(dir, name + ".json"); fs.writeFileSync(f + ".part", JSON.stringify(value)); fs.renameSync(f + ".part", f); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 0; i < 5; i++) {
    let slow = false;
    try {
      const r = await fetch("https://api.crossref.org/" + url, { signal: AbortSignal.timeout(90000) });
      if (r.ok) return (await r.json()).message;
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("refused " + r.status), { stop: true });
      slow = r.status === 429;          // (too many requests: a longer rest)
    } catch (e) { if (e.stop) throw e; }
    await sleep((slow ? 20000 : 4000) * (i + 1));
  }
  return null;
}
const first = (a) => (Array.isArray(a) ? a[0] : a) || "";
const address = (w) => ((w.resource && w.resource.primary) || {}).URL || "";

// Every record of a filter, one year of publication after another. A walk with one cursor through all of them is not to be trusted: Crossref now and then answers with a page that is
// not full and no error, long before the end (17,092 volumes of Lecture Notes in Computer Science came as 2,938). So each year is walked by itself and its records are counted
// against the total Crossref gives for it; a year that comes short is asked for again. State: { rows, years: { year: how many } }; `take` returns the row to keep, its first
// item being the key, or null.
async function all(name, filter, select, take) {
  const st = load(name, {}), rows = new Map((st.rows || []).map((r) => [r[0], r])), years = st.years || {};
  const put = () => save(name, { rows: [...rows.values()], years });
  const head = await get(`works?filter=${filter}&rows=0`);
  if (!head) { console.error(name, "no answer"); return; }
  let seen = Object.values(years).reduce((a, b) => a + b, 0);
  if (!st.years && rows.size >= head["total-results"]) { console.error(name, "is whole:", rows.size); return; }
  const short = [];
  for (let y = new Date().getFullYear() + 1; y >= 1950 && seen < head["total-results"]; y--) {
    if (years[y] !== undefined) continue;
    for (let round = 0; round < 3 && years[y] === undefined; round++) {
      let cursor = "*", got = 0, total = 0;
      do {
        const m = await get(`works?filter=${filter},from-pub-date:${y},until-pub-date:${y}&rows=1000&select=${select}&cursor=${encodeURIComponent(cursor)}`);
        await sleep(1000);
        if (!m || !m.items.length) { total = m ? m["total-results"] : Infinity; break; }
        for (const w of m.items) { const r = take(w); if (r) rows.set(r[0], r); }
        got += m.items.length; total = m["total-results"]; cursor = m["next-cursor"];
      } while (got < total);
      if (got >= total) { years[y] = got; seen += got; } else if (round === 2) short.push(`${y}: ${got} of ${total}`);
    }
    put();
    if (years[y]) console.error(name, y, years[y], "·", seen, "of", head["total-results"], "·", rows.size, "rows");
    // (an empty year is often the one before the first: is there anything older? A few records have no year at all, so the total is not always reached)
    if (years[y] === 0) { const older = await get(`works?filter=${filter},until-pub-date:${y - 1}&rows=0`); await sleep(500); if (older && older["total-results"] === 0) break; }
  }
  if (short.length) console.error(name, "SHORT, run it again:", short.join("; "));
}

// (a name with commas cannot stand in a filter: Lecture Notes of the Institute for Computer Sciences, Social Informatics and Telecommunications Engineering, by its ISSN)
const SERIES = ["Lecture Notes in Computer Science", "Communications in Computer and Information Science", "IFIP Advances in Information and Communication Technology",
  "IFIP — The International Federation for Information Processing", "Lecture Notes in Business Information Processing", "issn:1867-8211",
  "Advances in Intelligent Systems and Computing", "Lecture Notes in Networks and Systems"];

// (a walk that ends a few papers short of Crossref's count is good enough where each paper stands for itself; one that ends far short is not)
const WHOLE = 0.97;
const resolverOf = () => {
  const venues = require(path.join(root, "src/lib/venues.js"));
  return venues.createResolver({ ccf: require(path.join(root, "src/data/ccf.js")).venues, core: require(path.join(root, "src/data/core.js")).venues, aliases: require(path.join(root, "src/data/aliases.js")) });
};

const SOURCES = {
  acm: () => all("acm", "prefix:10.1145,type:proceedings", "DOI,title", (w) => [w.DOI, first(w.title)]),
  ieee: () => all("ieee", "prefix:10.1109,type:proceedings", "DOI,title", (w) => [w.DOI, first(w.title)]),
  // (one row for each issue, from its first paper that comes by)
  "acm-journals": () => all("acm-journals", "prefix:10.1145,type:journal-article", "DOI,container-title", (w) => { const id = (/^10\.1145\/(\d+)\.\d/.exec(w.DOI) || [])[1], t = first(w["container-title"]); return id && t ? [+id, t] : null; }),
  // (since about 2017 a paper of the ACM's journals has a number of its own instead of its issue's: 10.1145/3447582. The issue of the Proceedings of the ACM on … names the conference)
  "acm-papers": () => all("acm-papers", "prefix:10.1145,type:journal-article", "DOI,container-title,volume,issue,is-referenced-by-count", (w) => {
    const id = (/^10\.1145\/(\d+)$/.exec(w.DOI) || [])[1], t = first(w["container-title"]);
    return id && t ? [+id, t, w.volume || "", w.issue || "", w["is-referenced-by-count"] || 0] : null;
  }),
  async springer() {
    for (const [i, s] of SERIES.entries()) await all("springer-" + i, `prefix:10.1007,type:book,${s.startsWith("issn:") ? s : "container-title:" + encodeURIComponent(s)}`, "DOI,title,subtitle", (w) => [w.DOI, first(w.title), first(w.subtitle)]);
  },
  // (a volume's first chapter says it for all; where there is no first chapter — a second part whose numbers go on, a volume that begins with a preface — the next few are asked for)
  async conferences() {
    const out = load("conferences", {}), value = (w, name) => ((w.assertion || []).find((a) => a.name === name) || {}).value || "";
    const recent = (r) => { const y = Math.max(0, ...[...`${r[1]} ${r[2]}`.matchAll(/\b20\d\d\b/g)].map((m) => +m[0])); return y ? y >= 2016 : /^10\.1007\/978-(?:3-03|981)/.test(r[0]); };
    const volumes = SERIES.flatMap((_, i) => load("springer-" + i, { rows: [] }).rows).filter(recent).map((r) => r[0]);
    for (const chapter of [1, 2, 3, 10, 30]) {
      const left = volumes.filter((v) => !out[v]);
      for (let i = 0; i < left.length; i += 80) {
        const m = await get(`works?filter=${left.slice(i, i + 80).map((v) => `doi:${v}_${chapter}`).join(",")}&rows=100&select=DOI,assertion`);
        await sleep(1000);
        if (!m) { console.error("skip", chapter, i); continue; }
        for (const w of m.items) out[w.DOI.replace(/_\d+$/, "")] = [value(w, "conference_name"), value(w, "conference_acronym"), value(w, "conference_id")];
        save("conferences", out);
      }
      console.error("conferences: chapter", chapter, "·", Object.keys(out).length, "of", volumes.length, "volumes");
    }
  },
  async journals() {
    const out = load("journals", {});
    for (const v of require(path.join(root, "src/data/ccf.js")).venues.filter((x) => x.kind === "J")) {
      if (out[v.name]) continue;
      const m = await get(`works?query.container-title=${encodeURIComponent(v.name.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim())}&filter=type:journal-article,from-pub-date:1990&rows=60&select=DOI,container-title,ISSN,resource`);
      if (!m) { console.error("skip", v.name); continue; }
      out[v.name] = m.items.map((w) => [w.DOI, first(w["container-title"]), w.ISSN || [], address(w)]);
      save("journals", out);
      await sleep(700);
    }
    // Second round: the search puts "Computer Fraud & Security" before the Journal of Computer Security. Where it found none of a journal's own papers, and for the former names of a journal, the papers come by the
    // ISSN of Crossref's own list of journals (scripts/journal-names.mjs pull): of the largest journal of each name that is the listed one's.
    const list = path.join(root, ".cache", "journals.json"), resolver = resolverOf(), names = new Map(), key = (s) => s.toLowerCase().replace(/&/g, "and").replace(/^the /, "").replace(/[^a-z0-9]+/g, " ").trim();
    if (!fs.existsSync(list)) { console.error("no .cache/journals.json: node scripts/journal-names.mjs pull"); return; }
    for (const [t, papers, issn] of JSON.parse(fs.readFileSync(list, "utf8"))) if (t && issn && papers >= 100 && !((names.get(key(t)) || [])[1] >= papers)) names.set(key(t), [t, papers, issn]);
    for (const [t, , issn] of names.values()) {
      const m = [t, t + " 12 (3), 123-145, 2019"].map((x) => resolver.resolve(x).ccf).find((x) => x && x.kind === "J" && x.rule === "name");
      if (!m || (out[m.name] || []).filter((r) => r[2].includes(issn)).length > 2) continue;
      const got = await get(`works?filter=type:journal-article,issn:${issn}&rows=60&select=DOI,container-title,ISSN,resource`);
      if (!got) { console.error("skip", t); continue; }
      out[m.name] = [...(out[m.name] || []), ...got.items.map((w) => [w.DOI, first(w["container-title"]), w.ISSN || [], address(w)])];
      console.error("journals", m.name, "·", t, issn, got.items.length);
      save("journals", out);
      await sleep(1500);
    }
    console.error("journals", Object.keys(out).length);
  },
  async "ieee-papers"() {
    const out = load("ieee-papers", {}), resolver = resolverOf();
    const titles = [...new Set(load("ieee", { rows: [] }).rows.filter((r) => /^10\.1109\//.test(r[0])).map((r) => r[1]))].filter((t) => { const m = resolver.resolve(IEEE_MEANT[t] || t); return m.ccf || m.core; });
    // Several volumes in one question (Crossref takes some seconds for each, however much it holds), page after page until all the papers it counts are there: a walk that ends short is asked again,
    // volume by volume the second time. The newest volumes first: they are what a search shows most.
    // A title with a comma cannot be asked for that way (the comma ends the filter): it is searched for, the papers of that very title come first, and the first page without one is the end.
    const year = (t) => Math.max(0, ...(t.match(/\b(?:19|20)\d{2}\b/g) || []).map(Number));
    const left = titles.filter((t) => !out[t]).sort((a, b) => year(b) - year(a)), again = [];
    const number = (w) => [+(/document\/(\d+)/.exec(address(w)) || [])[1], w["is-referenced-by-count"] || 0], sorted = (d) => [...new Map(d.filter(([n]) => n))].sort((a, b) => a[0] - b[0]);
    const read = async (set) => {
      const docs = new Map(set.map((t) => [t, []])), names = set.map((t) => `container-title:${encodeURIComponent(t)}`).join(",");
      let cursor = "*", got = 0, total = 0;
      do {
        const m = await get(`works?filter=prefix:10.1109,type:proceedings-article,${names}&rows=1000&select=DOI,resource,container-title,is-referenced-by-count&cursor=${encodeURIComponent(cursor)}`);
        if (!m) return false;
        total = m["total-results"];
        if (!m.items.length) break;
        for (const w of m.items) { const d = docs.get(first(w["container-title"])); if (d) d.push(number(w)); }
        got += m.items.length; cursor = m["next-cursor"];
        await sleep(1000);
      } while (got < total);
      if (got < total * WHOLE) return false;
      for (const [t, d] of docs) out[t] = sorted(d);
      return true;
    };
    const search = async (t) => {
      const docs = [], y = year(t), dates = y ? `,from-pub-date:${y - 1},until-pub-date:${y + 1}` : "";
      for (let offset = 0; offset < 10000; offset += 1000) {
        const m = await get(`works?filter=prefix:10.1109,type:proceedings-article${dates}&query.container-title=${encodeURIComponent(t)}&rows=1000&offset=${offset}&select=DOI,resource,container-title,is-referenced-by-count`);
        if (!m) return false;
        const own = m.items.filter((w) => first(w["container-title"]) === t);
        docs.push(...own.map(number));
        await sleep(1000);
        if (!own.length || m.items.length < 1000 || first(m.items.at(-1)["container-title"]) !== t) break;
      }
      out[t] = sorted(docs);
      return true;
    };
    const told = () => { save("ieee-papers", out); console.error("ieee-papers", Object.keys(out).length, "of", titles.length); };
    const plain = left.filter((t) => !t.includes(",")), commas = left.filter((t) => t.includes(","));
    for (const [i, t] of commas.entries()) { if (!await search(t)) console.error("skip", t); if (i % 10 === 9) told(); }
    for (let i = 0; i < plain.length; i += 10) { if (!await read(plain.slice(i, i + 10))) again.push(...plain.slice(i, i + 10)); told(); }
    for (const t of again) if (!await read([t])) console.error("skip", t);
    told();
  },
  // (by the ISSNs that data/links-2026.json has for them, a whole journal at a time)
  async "ieee-journals"() {
    const out = load("ieee-journals", {}), issns = new Map();
    for (const [issn, t] of Object.entries(JSON.parse(fs.readFileSync(path.join(root, "data/links-2026.json"), "utf8")).issn)) if (/\bIEEE\b/.test(t)) issns.set(t, [...(issns.get(t) || []), issn]);
    for (const [t, own] of issns) {
      if (out[t]) continue;
      const papers = new Map();
      let cursor = "*", got = 0, total = 0;
      do {
        const m = await get(`works?filter=prefix:10.1109,type:journal-article,${own.map((x) => "issn:" + x).join(",")}&rows=1000&select=DOI,resource,published,is-referenced-by-count&cursor=${encodeURIComponent(cursor)}`);
        if (!m) { total = Infinity; break; }
        total = m["total-results"];
        if (!m.items.length) break;
        for (const w of m.items) { const d = +(/document\/(\d+)/.exec(address(w)) || [])[1]; if (d) papers.set(d, [d, (((w.published || {})["date-parts"] || [])[0] || [])[0] || 0, w["is-referenced-by-count"] || 0]); }
        got += m.items.length; cursor = m["next-cursor"];
        await sleep(1000);
      } while (got < total);
      if (got < total * WHOLE) { console.error("skip", t, got, "of", total); continue; }
      out[t] = [...papers.values()].sort((a, b) => a[0] - b[0]);
      save("ieee-journals", out);
      console.error("ieee-journals", Object.keys(out).length, "of", issns.size, "·", t, out[t].length);
    }
  },
  // (one row for each volume, from the first paper that comes by: Crossref has the papers of SODA and SDM since 2018 as chapters of a book, the older ones as papers of proceedings)
  async siam() {
    for (const [i, type] of ["proceedings-article", "book-chapter"].entries()) await all("siam-" + i, "prefix:10.1137,type:" + type, "DOI,container-title", (w) => {
      const id = (/^10\.1137\/1\.(97[89]\d{10})\./.exec(w.DOI) || [])[1], t = first(w["container-title"]);
      return id && t ? [id, t] : null;
    });
  },
  async papers() {
    const out = load("papers", {}), file = JSON.parse(fs.readFileSync(path.join(root, "data/links-2026.json"), "utf8")), { paperIn } = require(path.join(root, "src/lib/links.js"));
    const springer = new Set(Object.values(file.springerJournals)), issns = new Map();
    for (const [issn, t] of Object.entries(file.issn)) if (springer.has(t) || /^SIAM /.test(t)) issns.set(t, [...(issns.get(t) || []), issn]);
    for (const [t, own] of issns) {
      if (out[t]) continue;
      const rows = new Map();
      let cursor = "*", got = 0, total = 0;
      do {
        const m = await get(`works?filter=type:journal-article,${springer.has(t) ? "until-pub-date:2005," : ""}${own.map((x) => "issn:" + x).join(",")}&rows=1000&select=DOI,is-referenced-by-count&cursor=${encodeURIComponent(cursor)}`);
        if (!m) { total = Infinity; break; }
        total = m["total-results"];
        if (!m.items.length) break;
        for (const w of m.items) { const n = paperIn(w.DOI); if (n) rows.set(n, [n, w["is-referenced-by-count"] || 0]); }
        got += m.items.length; cursor = m["next-cursor"];
        await sleep(1000);
      } while (got < total);
      if (got < total * WHOLE) { console.error("skip", t, got, "of", total); continue; }
      out[t] = [...rows.values()].sort((a, b) => a[0] - b[0]);
      save("papers", out);
      console.error("papers", Object.keys(out).length, "of", issns.size, "·", t, out[t].length);
    }
  },
  async sample() {
    const out = load("sample", []);
    for (const [prefix, type, times] of [["10.1145", "proceedings-article", 40], ["10.1109", "proceedings-article", 60], ["10.1007", "book-chapter", 60], ["10.1007", "journal-article", 30], ["10.1016", "journal-article", 40], ["10.1109", "journal-article", 20], ["10.1145", "journal-article", 10], ["10.1002", "journal-article", 15], ["10.1111", "journal-article", 15]]) {
      const have = out.filter((x) => x.p === prefix && x.type === type).length;
      for (let i = Math.floor(have / 100); i < times; i++) {
        const m = await get(`works?filter=prefix:${prefix},type:${type},from-pub-date:1995&sample=100&select=DOI,container-title,title,resource,ISSN`);
        if (!m) break;
        for (const w of m.items) out.push({ p: prefix, type, doi: w.DOI, ct: w["container-title"] || [], url: address(w), issn: w.ISSN || [] });
        save("sample", out);
        await sleep(700);
      }
      console.error("sample", prefix, type, out.filter((x) => x.p === prefix && x.type === type).length);
    }
  }
};
const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(SOURCES)) {
  if (!SOURCES[name]) { console.error("no source", name); process.exit(1); }
  console.error("==", name);
  await SOURCES[name]();
}
