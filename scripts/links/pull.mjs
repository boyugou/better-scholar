// Dev tool: collects what the addresses of papers say about their venue, from Crossref's public records, for scripts/links/build.mjs (which writes data/links-2026.json).
// No key, no account and no e-mail address goes into any request. One request at a time. Every source is saved under the git-ignored .cache/links/ as it goes, and a run
// starts where the last one stopped.
//   acm        every proceedings volume of the ACM: its number (10.1145/<number>) and its title
//   acm-journals  every issue of the ACM's journals: its number and the journal's name
//   springer   every volume of the book series that carry conference proceedings: its DOI (10.1007/<ISBN>) and its title
//   ieee       every proceedings volume of the IEEE: its DOI and its title
//   journals   each journal of the CCF list: ISSNs, DOIs and landing addresses of articles Crossref finds under its official name
//   ieee-docs  each IEEE volume of a ranked venue: the numbers of its papers (ieeexplore.ieee.org/document/<number>)
//   sample     random papers with their address and venue, never used to build the table: what scripts/links/check.mjs measures it on
//   node scripts/links/pull.mjs [<source> …]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const dir = path.join(root, ".cache", "links");
fs.mkdirSync(dir, { recursive: true });
const load = (name, fallback) => { const f = path.join(dir, name + ".json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback; };
const save = (name, value) => { const f = path.join(dir, name + ".json"); fs.writeFileSync(f + ".part", JSON.stringify(value)); fs.renameSync(f + ".part", f); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch("https://api.crossref.org/" + url, { signal: AbortSignal.timeout(90000) });
      if (r.ok) return (await r.json()).message;
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("refused " + r.status), { stop: true });
    } catch (e) { if (e.stop) throw e; }
    await sleep(4000 * (i + 1));
  }
  return null;
}
const first = (a) => (Array.isArray(a) ? a[0] : a) || "";
const address = (w) => ((w.resource && w.resource.primary) || {}).URL || "";

// Every record of a filter, a thousand at a time; the cursor is kept with what came, so that a stopped run goes on
async function all(name, filter, select, take) {
  const st = load(name, { cursor: "*", done: false, rows: [] });
  while (!st.done) {
    const m = await get(`works?filter=${filter}&rows=1000&select=${select}&cursor=${encodeURIComponent(st.cursor)}`);
    if (!m) { console.error(name, "stops at", st.rows.length); return false; }
    st.rows.push(...m.items.map(take));
    st.cursor = m["next-cursor"];
    st.done = m.items.length < 1000;
    save(name, st);
    console.error(name, st.rows.length, "of", m["total-results"]);
    await sleep(1000);
  }
  return true;
}

const SERIES = ["Lecture Notes in Computer Science", "Communications in Computer and Information Science", "IFIP Advances in Information and Communication Technology",
  "IFIP — The International Federation for Information Processing", "Lecture Notes in Business Information Processing", "Lecture Notes of the Institute for Computer Sciences, Social Informatics and Telecommunications Engineering",
  "Advances in Intelligent Systems and Computing", "Lecture Notes in Networks and Systems"];

const resolverOf = () => {
  const venues = require(path.join(root, "src/lib/venues.js"));
  return venues.createResolver({ ccf: require(path.join(root, "src/data/ccf.js")).venues, core: require(path.join(root, "src/data/core.js")).venues, aliases: require(path.join(root, "src/data/aliases.js")) });
};

const SOURCES = {
  acm: () => all("acm", "prefix:10.1145,type:proceedings", "DOI,title", (w) => [w.DOI, first(w.title)]),
  ieee: () => all("ieee", "prefix:10.1109,type:proceedings", "DOI,title", (w) => [w.DOI, first(w.title)]),
  async "acm-journals"() {
    const st = load("acm-journals", { cursor: "*", done: false, seen: 0, issues: {} });
    while (!st.done) {
      const m = await get(`works?filter=prefix:10.1145,type:journal-article&rows=1000&select=DOI,container-title&cursor=${encodeURIComponent(st.cursor)}`);
      if (!m) { console.error("acm-journals stops at", st.seen); return; }
      for (const w of m.items) { const id = (/^10\.1145\/(\d+)\.\d/.exec(w.DOI) || [])[1], t = first(w["container-title"]); if (id && t) st.issues[id] = t; }
      st.seen += m.items.length; st.cursor = m["next-cursor"]; st.done = m.items.length < 1000;
      save("acm-journals", st);
      if (st.seen % 10000 === 0 || st.done) console.error("acm-journals", st.seen, "of", m["total-results"], Object.keys(st.issues).length, "issues");
      await sleep(700);
    }
  },
  async springer() {
    for (const [i, s] of SERIES.entries()) await all("springer-" + i, `prefix:10.1007,type:book,container-title:${encodeURIComponent(s)}`, "DOI,title,subtitle", (w) => [w.DOI, first(w.title), first(w.subtitle)]);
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
    console.error("journals", Object.keys(out).length);
  },
  async "ieee-docs"() {
    const out = load("ieee-docs", {}), resolver = resolverOf();
    const titles = [...new Set(load("ieee", { rows: [] }).rows.map((r) => r[1]))].filter((t) => { const m = resolver.resolve(t); return m.ccf || m.core; });
    let n = 0;
    for (const t of titles) {
      if (out[t]) continue;
      const m = await get(`works?filter=prefix:10.1109,type:proceedings-article,container-title:${encodeURIComponent(t.replace(/,/g, " "))}&rows=1000&select=DOI,resource,container-title`);
      if (!m) { console.error("skip", t); continue; }
      out[t] = m.items.filter((w) => first(w["container-title"]) === t).map((w) => +(/document\/(\d+)/.exec(address(w)) || [])[1]).filter(Boolean).sort((a, b) => a - b);
      if (++n % 25 === 0) { save("ieee-docs", out); console.error("ieee-docs", Object.keys(out).length, "of", titles.length); }
      await sleep(500);
    }
    save("ieee-docs", out);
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
