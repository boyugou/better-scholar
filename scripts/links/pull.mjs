// Dev tool: collects what the addresses of papers say about their venue, from Crossref's public records, for scripts/links/build.mjs (which writes data/links-2026.json).
// No key, no account and no e-mail address goes into any request. One request at a time. Every source is saved under the git-ignored .cache/links/ as it goes, and a run
// starts where the last one stopped.
//   acm        every proceedings volume of the ACM: its number (10.1145/<number>) and its title
//   acm-journals  every issue of the ACM's journals: its number and the journal's name
//   springer   every volume of the book series that carry conference proceedings: its DOI (10.1007/<ISBN>) and its title
//   ieee       every paper of the IEEE: its number (ieeexplore.ieee.org/document/<number>) under the title of its volume or its journal, a file for each month in which Crossref got them
//   conferences  what Springer calls the conference of each of those volumes, in the records of their chapters since about 2017 ("International Conference on Graph Transformation", ICGT):
//              the words Scholar prints for a chapter. For scripts/links/names.mjs, not for the table
//   journals   each journal of the CCF list: ISSNs, DOIs and landing addresses of articles Crossref finds under its official name
//   acm-papers  each paper of the ACM's journals that has a number of its own: its journal, volume and issue, and how often it is cited
//   siam       every proceedings volume of SIAM: its ISBN (a paper is 10.1137/1.<ISBN>.<number>) and its title
//   papers     the papers of the ranked journals whose DOI says nothing of the journal: Springer's and Kluwer's until 2004, SIAM's (lib/links.js, paperIn)
//   sample     random papers with their address and venue, never used to build the table: what scripts/links/check.mjs measures it on
//   node scripts/links/pull.mjs [<source> …]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { writeRows } from "./rows.mjs";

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
  // All of them, not only the listed venues': Crossref's records of whole volumes lack some (ISCAS 2005, 2007 and 2009, ICPR 2004), a title with a comma cannot stand in a filter, and a number is
  // known to be on neither list only if its paper was read. A walk now and then ends some papers short; one in two hundred may be lacking, since a number that was not read says nothing. Months that are over do not change any more, so that a
  // later run reads the new ones alone. Not here: volumes the IEEE's site has too, but whose DOIs are the ACM's (some years of ICSE, DAC, SC and MICRO).
  async ieee() {
    const DAY = 864e5, day = (t) => new Date(t).toISOString().slice(0, 10), today = day(Date.now());
    fs.mkdirSync(path.join(dir, "ieee"), { recursive: true });
    // (two values of one kind: either. 10.23919 is the IEEE's prefix for volumes whose rights are another's: DATE, the Chinese and the American Control Conference)
    const filter = "prefix:10.1109,prefix:10.23919,type:proceedings-article,type:journal-article,type:book-chapter";
    // the papers of some days, by DOI; null if too few came
    const walk = async (from, until) => {
      for (let round = 0; round < 2; round++) {
        const papers = new Map();
        let cursor = "*", total = Infinity;
        while (papers.size < total) {
          const m = await get(`works?filter=${filter},from-created-date:${day(from)},until-created-date:${day(until)}&rows=1000&select=DOI,resource,container-title&cursor=${encodeURIComponent(cursor)}`);
          await sleep(1000);
          if (!m) break;
          const before = papers.size;
          total = m["total-results"]; cursor = m["next-cursor"];
          for (const w of m.items) papers.set(w.DOI, [first(w["container-title"]), +(/(?:document\/|arnumber=)(\d+)/.exec(address(w)) || [])[1] || 0]);
          if (papers.size === before) break;
        }
        if (papers.size < total) console.error("ieee short", day(from), day(until), papers.size, "of", total);
        if (papers.size >= total * 0.995) return papers;
      }
      if (from >= until) return null;
      const middle = from + Math.floor((until - from) / DAY / 2) * DAY, a = await walk(from, middle), b = a && await walk(middle + DAY, until);
      return b && new Map([...a, ...b]);
    };
    // (the newest first; Crossref got nothing of the IEEE's before the April of 2002)
    for (let y = +today.slice(0, 4), m = +today.slice(5, 7) - 1; y >= 2002; m ? m-- : (m = 11, y--)) {
      const from = Date.UTC(y, m, 1), until = Date.UTC(y, m + 1, 0), file = path.join("ieee", day(from).slice(0, 7)), had = load(file, null);
      if (had && had.read > day(until + DAY)) continue;          // (read when the month was over)
      const papers = await walk(from, until), by = new Map();
      if (!papers) { console.error("ieee skip", file); continue; }
      let without = 0;
      for (const [title, n] of papers.values()) if (!n) without++; else if (by.has(title)) by.get(title).push(n); else by.set(title, [n]);
      save(file, { read: today, papers: papers.size, without, titles: Object.fromEntries([...by].map(([t, numbers]) => [t, writeRows(numbers)])) });
      console.error(file, papers.size, "papers,", by.size, "titles", without ? `(${without} without a number)` : "");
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
