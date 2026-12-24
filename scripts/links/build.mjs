// Dev tool: writes data/links-2026.json from what scripts/links/pull.mjs saved and from the two volume lists that scripts/page-cache.mjs saved (the ACL Anthology's venue pages and
// PMLR's front page). The file says which volume a paper's address names, by the publisher's own title of the volume; scripts/build-data.mjs reads each title with
// lib/venues.js and packs the answers into src/data/links.js, so a change of the matcher changes the table too.
//
//   node scripts/links/build.mjs             write the file, and say what went in
//   node scripts/links/build.mjs --odd       list the titles that say more than their venue's name, for a person to read (do so after every pull)
//
// What goes in: a volume whose title the matcher gives a rank, and a volume of a listed venue that is not its papers' own ("… Workshops", "… Companion"), which keeps
// a rank off a result whose line names the conference only. Of the ACM's volumes the others go in too, by number alone: their titles are all known, so the address says
// that no list has the venue, and nobody needs to ask Scholar. (After a pull, read the unranked titles that are near a listed name: a few have a slip of the pen, MEANT below.)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readRows, writeRanges, writeRows } from "./rows.mjs";
import { IEEE_MEANT } from "./meant.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const read = (name) => { const f = path.join(root, ".cache", "links", name + ".json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };
const need = (name) => { const v = read(name); if (!v || v.done === false) { console.error(`.cache/links/${name}.json is not complete: run node scripts/links/pull.mjs ${name.replace(/-\d+$/, "")}`); process.exit(1); } return v; };
const venues = require(path.join(root, "src/lib/venues.js")), links = require(path.join(root, "src/lib/links.js"));
const ccf = require(path.join(root, "src/data/ccf.js")).venues, core = require(path.join(root, "src/data/core.js")).venues;
const resolver = venues.createResolver({ ccf, core, aliases: require(path.join(root, "src/data/aliases.js")) });
const text = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&(?:amp;)+/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&ndash;/g, "–").replace(/\s+/g, " ").trim();
const ranked = (t) => { const m = resolver.resolve(t); return !!(m.ccf || m.core); };
const journal = (t) => { const m = resolver.resolve(t); return !!(m.ccf && m.ccf.kind === "J"); };
const beside = (t) => { const m = resolver.resolve(t); return !!(m.refused || m.secondary); };

const out = { meta: { read: new Date().toISOString().slice(0, 10), sources: ["api.crossref.org", "aclanthology.org", "proceedings.mlr.press"] }, acm: {}, acmBeside: [], acmOther: [], books: {}, springerJournals: {}, issn: {}, pmlr: {}, codes: {}, ieee: {}, acmPapers: {}, papers: {} };

// ---- the ACM's volumes. A few titles name a listed venue and are something else: read by a person, with the reason
const NOT = {
  800014: "the Computer Science Conference of 1984, held with the SIGCSE symposium", 800187: "the SIGGRAPH Core System's specification", 131341: "the program of SIGGRAPH '92", 73877: "the catalogue of an art show",
  265973: "a video tape", 281388: "a catalogue of art and animation",
  1810295: "ICSE 2010's second volume: new ideas, demonstrations, education, workshops", 2800835: "the adjunct volume of UbiComp and ISWC 2015 (the main one is 2750858)", 3344948: "ECSA 2019's companion volume",
  1187293: "SIGGRAPH 2005's award recipients", 1179124: "SIGGRAPH 2006's award recipients", 1278261: "SIGGRAPH 2007's award recipients", 1401611: "SIGGRAPH 2008's award recipients",
  3450617: "a part of SIGGRAPH 2021's programme (that year's papers are in the Transactions on Graphics)"
};
// …and titles with a slip of the pen, or the conference's name twice, read by a person: what they are
const MEANT = {
  860435: "ACM SIGIR Conference on Research and Development in Information Retrieval, 2003", 949305: "ACM SIGPLAN Conference on Object-Oriented Programming, Systems, Languages, and Applications, 2003",
  509907: "ACM Symposium on Theory of Computing, 2002", 36206: "International Conference on Architectural Support for Programming Languages and Operating Systems, 1987", 3610661: "International Conference on Multimodal Interaction, 2023",
  3678957: "International Conference on Multimodal Interaction, 2024", 888251: "ACM SIGPLAN International Conference on Principles and Practice of Declarative Programming, 2003", 343048: "Annual Conference on Innovation and Technology in Computer Science Education, 2000",
  968363: "Eye Tracking Research and Applications, 2004", 1973009: "Great Lakes Symposium on VLSI, 2011", 3625468: "ACM Multimedia Systems Conference, 2024", 3688351: "ACM International Systems and Storage Conference, 2024", 2725494: "Foundations of Genetic Algorithms, 2015",
  800056: "ACM SIGCOMM Conference, 1984",
  // (MIR, whose workshops are ICMR's already, in its two years as a conference)
  1460096: "International Conference on Multimedia Retrieval, 2008", 1743384: "International Conference on Multimedia Retrieval, 2010"
};
for (const [doi, title] of need("acm").rows) {
  const id = (/^10\.1145\/(\d+)$/.exec(doi) || [])[1], t = text(title);
  if (!id || !t) continue;
  // (the older titles end in the event's sign, which is not always its acronym: "… symposium on Computational geometry - SCG '87")
  const line = MEANT[id] || (ranked(t) ? t : beside(t) ? "" : [t.replace(/\s+-\s+[^-]*['’]\d{2,4}$/, "")].find(ranked));
  if (NOT[id] || line === "") out.acmBeside.push(+id); else if (line) out.acm[id] = line; else out.acmOther.push(+id);
}
// …and the issues of its journals, numbered from the same row: every article's DOI begins with its issue's (10.1145/3386569.3392400 is of the Transactions on Graphics)
for (const [id, title] of read("acm-journals") ? need("acm-journals").rows : []) if (!out.acm[id]) { if (ranked(title)) out.acm[id] = title; else out.acmOther.push(+id); }
for (const k of ["acmBeside", "acmOther"]) out[k] = [...new Set(out[k])].sort((a, b) => a - b);

// ---- Springer's volumes, by the number in the DOI. The title is the subject, the subtitle the event ("Multi-Agent Systems", "22nd European Conference, EUMAS 2025, …"), so the two are read as one
// line, and what it says counts. Where it says nothing, one half does only when it names the event itself: a title with the event's word in it ("6th Conference on Automated Deduction"),
// a subtitle that has the conference's whole name ("33rd European MPI Users' Group Meeting, …"). Any other title alone is a subject or a journal's name ("Supercomputing", "Computer Networks").
const EVENT = /\b(?:conference|symposium|workshop|congress|meeting|colloquium)\b|\b[A-Z][A-Za-z&-]*[A-Z][A-Za-z]*[ '’-]*\d{2,4}\b/i;
const named = (t) => { const m = resolver.resolve(t); return !m.refused && [m.ccf, m.core].some((b) => b && b.kind !== "J" && b.rule === "name"); };
const BESIDE = new Set(["978-3-031-80139-6", "3-540-60793-5"]);          // (ICPR 2024's volume of competitions; the invited sessions of ACCV 1995)
const springer = Array.from({ length: 8 }, (_, i) => need("springer-" + i).rows).flat();
// A volume whose record has its title alone: "Business Process Management", "Information Security and Privacy". The title is no evidence by itself — "Pattern Recognition" is also a journal, "Financial
// Cryptography and Data Security" also the title of the workshops' volume — but the same title in other years, with its subtitle, says whose it is: where every one of those is the same venue's main
// volume, this one is too, whatever the matcher makes of the title ("Information Security and Privacy" is ACISP's).
const byTitle = new Map(), titleKey = (a) => venues.canonTokens(a, "full").join(" ");
const answer = (t) => { const m = resolver.resolve(t); return m.refused || m.secondary ? "" : JSON.stringify([m.ccf && m.ccf.kind !== "J" ? m.ccf.name : "", m.core ? m.core.name : ""]); };
const NOTHING = JSON.stringify(["", ""]);
for (const [, title, subtitle] of springer) {
  const a = text(title), b = text(subtitle);
  if (!b) continue;
  const key = titleKey(a);
  if (!byTitle.has(key)) byTitle.set(key, new Set());
  byTitle.get(key).add(answer(`${a}: ${b}`));
}
// (the line that is written is the title itself or a name of the venue: the first that the matcher reads as that venue on both lists)
const sameTitle = (a) => {
  const said = [...(byTitle.get(titleKey(a)) || [])];
  if (said.length !== 1 || !said[0] || said[0] === NOTHING) return "";
  return [a, ...JSON.parse(said[0]).reverse()].find((t) => t && answer(t) === said[0]) || "";
};
// Volumes whose title says "Workshops" because the listed venue is one, or two of them held together; and one that holds a conference and its workshops, of which nothing is said.
const SSPR = "Structural, Syntactic, and Statistical Pattern Recognition", FMICS = "International Workshop on Formal Methods for Industrial Critical Systems";
const MAIN = { "3-540-44522-6": SSPR, 11815921: SSPR, "978-3-540-89689-0": SSPR, "978-3-030-73973-7": SSPR, "978-3-031-23028-8": SSPR, "978-3-031-80507-3": SSPR, "978-3-319-45943-1": FMICS, "978-3-319-67113-0": FMICS,
  "978-3-030-72376-7": "International Workshop on Coordination, Organizations, Institutions, Norms, and Ethics for Governance of Multi-Agent Systems" };
const MIXED = new Set(["978-3-642-38027-3"]);          // (GPC 2013)
// The records of a volume's chapters name their conference, and that name is what Scholar prints for each of them, whichever volume it is: "International Conference on Business Process Management" for
// the main volume, the BPM Forum's and the workshops'. So a volume beside a listed conference is written down too where only its chapters' line would say so, and a few conferences whose volumes
// never have their name in the title are known by it (`--chapters` prints both kinds, to be read).
const conferences = read("conferences") || {}, byChapters = [];
const KNOWN_BY_CHAPTERS = new Set(["DigitalForensics", "Diagrams", "FAW", "WorldCIST", "SEA"]);
// (the forums of BPM and CAiSE, MICCAI's challenges, the services federation, ARES's cross-domain track, and a volume of WorldS4 whose records say WorldCIST)
const OF_ANOTHER = /\bForum\b|\bChallenges?\b|\bHeld (?:as Part of|in Conjunction)\b|\bCD-ARES\b|\bWorldS4\b/i;
for (const [doi, title, subtitle] of springer) {
  const id = doi.replace(/^10\.1007\//, ""), a = text(title), b = text(subtitle);
  if (!links.bookNumber(id)) continue;
  const line = b ? `${a}: ${b}` : a, [name, sign] = conferences[doi] || [], acronym = (sign || "").replace(/['’ ]*(?:20)?\d\d$/, "");
  const said = name ? text(acronym && !name.includes("(") ? `${name} (${acronym})` : name) : "", printed = !!said && named(said);
  if (MIXED.has(id)) continue;
  if (MAIN[id]) out.books[id] = MAIN[id];
  else if (BESIDE.has(id)) out.books[id] = "Workshop: " + line;
  else if (beside(line)) { if (printed || [line, a, b].some((t) => t && ranked(t)) || resolver.resolve(a).refused) out.books[id] = line; }
  else if (!b && !EVENT.test(a) && sameTitle(a)) out.books[id] = sameTitle(a);
  else if (ranked(line) && !journal(line)) out.books[id] = line;
  else if (b && /\b(?:conference|symposium|workshop)\b/i.test(a) && named(a)) out.books[id] = a;
  else if (b && /\b(?:conference|meeting)\b/i.test(b) && !/\b(?:forum|challenges?)\b|\(MS-17\)/i.test(b) && named(b)) out.books[id] = b;
  else if (printed) {
    const kind = KNOWN_BY_CHAPTERS.has(acronym) && !/\bWorldS4\b/.test(line) ? "known" : OF_ANOTHER.test(line) ? "beside" : "left";
    if (kind !== "left") out.books[id] = kind === "known" ? said : "Workshop: " + line;
    byChapters.push(`${kind}  ${id}  ${said}  <=  ${line}`);
  }
}
if (process.argv.includes("--chapters")) console.log(byChapters.join("\n"));

// …and SIAM's, which have an ISBN in the DOI too (10.1137/1.9781611977073.5 is a paper of SODA)
for (const [id, title] of [0, 1].flatMap((i) => need("siam-" + i).rows)) { const t = text(title); if (ranked(t) || beside(t)) out.books[id] = t; }

// ---- journals: how the addresses of each one's papers name it. A pattern counts when nine in ten of the journal's sampled papers have it, and no other journal's.
{
  // (with an issue, which says "journal", and by itself: a journal whose volumes are known by their years is not found under a made-up one)
  const isOf = (t, name) => [t + " 12 (3), 123-145, 2019", t].some((x) => { const m = resolver.resolve(x); return m.ccf && m.ccf.name === name; });
  const byName = new Map(), nameKey = (s) => titleKey(s.replace(/^the /i, "")) + (/\(\d{4}\)$/.exec(s) || [""])[0];
  for (const [t, papers, issn] of JSON.parse(fs.readFileSync(path.join(root, ".cache", "journals.json"), "utf8"))) if (t && issn && papers >= 100 && !((byName.get(nameKey(t)) || [])[0] >= papers)) byName.set(nameKey(t), [papers, issn]);
  const largest = (ct, s) => (byName.get(nameKey(text(ct))) || [])[1] === s;          // (of that very name: MDPI's Journal of Cybersecurity and Privacy, the largest of its own, began as "Cybersecurity", which is SpringerOpen's)
  const sampled = (read("sample") || []).filter((w) => w.type === "journal-article" && w.ct[0]).map((w) => [links.codeIn(w.doi), text(w.ct[0])]).filter(([c]) => c);
  const claims = new Map();          // "kind|value" → Map(journal → share)
  for (const [name, items] of Object.entries(need("journals"))) {
    const listed = items.filter(([, ct]) => { return isOf(text(ct), name); });
    // (another publisher's journal may have the same name: only the papers that have an ISSN of the most papers' count, or of the largest journal of that name in Crossref's list — Cognition is
    // Elsevier's, not Nepal's; the list has the former names too: the IEEE Transactions on Neural Networks)
    const counts = new Map();
    for (const [, , issn] of listed) for (const s of issn) counts.set(s, (counts.get(s) || 0) + 1);
    const most = [...counts].sort((x, y) => y[1] - x[1])[0], issns = new Set(listed.filter(([, ct, issn]) => issn.some((s) => (most && s === most[0]) || largest(ct, s))).flatMap(([, , issn]) => issn));
    const own = listed.filter(([, , issn]) => !issn.length || issn.some((s) => issns.has(s)));
    if (own.length < 3) continue;
    const seen = new Map();
    for (const [doi, , issn, url] of own) {
      const d = doi.toLowerCase(), m = /^10\.(?:1007|1186|1140|1057)\/s(\d{5})(?:-|\d{7}$)/.exec(d), c = links.codeIn(d), inDoi = links.issnIn(d);          // (what lib/links.js reads out of a DOI)
      if (links.OUTSIDE.test(d)) { console.error("lib/links.js, OUTSIDE: a listed journal is published there:", name, doi); process.exit(1); }
      if (m) seen.set("springerJournals|" + m[1], (seen.get("springerJournals|" + m[1]) || 0) + 1);
      else if (c && !/^10\.(?:1109|1145|1007|1137\/[a-z]|1016|1038\/sj|3724\/sp|1186\/preaccept|1371\/image|3390)/.test(c)) seen.set("codes|" + c, (seen.get("codes|" + c) || 0) + 1);
      // (a journal's former ISSN stands in the DOIs of its older papers, whatever the record says: 0376-5075, Computer Networks until 1984)
      // (Elsevier's address has it too: …/pii/S1567832614000046 is of the Journal of Logical and Algebraic Methods in Programming, whose former ISSN is 1567-8326)
      const inUrl = (/\/pii\/S?(\d{7}[\dX])\d/i.exec(url || "") || [])[1];
      for (const x of new Set([inDoi, inUrl && links.isIssn(inUrl) ? inUrl.toUpperCase() : ""])) {
        const s = x && x.slice(0, 4) + "-" + x.slice(4);
        if (s && !issn.includes(s)) seen.set("issn|" + s, (seen.get("issn|" + s) || 0) + 1);
      }
      for (const s of issn) seen.set("issn|" + s.toUpperCase(), (seen.get("issn|" + s.toUpperCase()) || 0) + 1);
    }
    for (const [k, n] of seen) { if (!claims.has(k)) claims.set(k, new Map()); claims.get(k).set(name, n / own.length); }
  }
  for (const [k, by] of [...claims].sort()) {
    const [kind, value] = k.split("|"), top = [...by].sort((a, b) => b[1] - a[1])[0];
    // (a publisher changes its codes over the years: a few papers of the sample are enough where no other listed journal has the pattern — it is that journal's, for a part of its papers; the prefixes that
    // many journals share are left out above)
    if (by.size > 1 || top[1] < 0.015) { if (by.size > 1) console.error("two journals:", k, [...by.keys()].join(" / ")); continue; }
    // (…and no other journal at all, as far as the random sample knows: 10.1016/j.jss is the Journal of Systems and Software's and the Journal of Surgical Research's)
    if (kind === "codes" && sampled.some(([c, t]) => c === value && !isOf(t, top[0]))) { console.error("another journal has it:", value, sampled.find(([c, t]) => c === value && !isOf(t, top[0]))[1]); continue; }
    out[kind][value] = top[0];
  }
  out.codes["10.14778"] = "Proceedings of the VLDB Endowment";
}

// ---- the ACL Anthology and PMLR. Volumes whose title says another thing than what is in them, read by a person
const OTHER = {
  "W99-07": "Conference on Computational Natural Language Learning (CoNLL), 1999",          // ("EACL 1999: CoNLL-99 Computational Natural Language Learning")
  "N07-4": "Human Language Technologies: Demonstrations",                                   // (NAACL 2007's system demonstrations, under the conference's own title)
  "W03-04": "Conference on Computational Natural Language Learning (CoNLL), 2003",          // ("Proceedings of the Seventh Conference on Natural Language Learning at HLT-NAACL 2003")
  "C88-1": "International Conference on Computational Linguistics, 1988", "C88-2": "International Conference on Computational Linguistics, 1988",          // ("Coling Budapest 1988 Volume 1: International …")
  "P11-2": "Annual Meeting of the Association for Computational Linguistics, 2011 (Short Papers)",          // (it has the main volume's title)
  "W14-50": null                                                                            // (a joint session of INLG and SIGDIAL)
};
const pages = fs.readdirSync(path.join(root, ".cache", "pages")).filter((f) => f.endsWith(".html")).map((f) => fs.readFileSync(path.join(root, ".cache", "pages", f), "utf8"));
for (const p of pages) {
  if (/ACL Anthology/.test(p)) for (const m of p.matchAll(/href="?\/volumes\/([^\/">]+)\/"?[^>]*>([\s\S]*?)<\/a>/g)) {
    // (J is the journal Computational Linguistics, whose titles of 1974 to 1991 say so in many ways; a volume of Findings or of short papers may have its conference's own title, as IJCNLP's of 2025 have)
    const t = OTHER[m[1]] || (/^J\d\d-/.test(m[1]) ? "Computational Linguistics" : (/^\d{4}\.findings-/.test(m[1]) && !/findings/i.test(m[2]) ? "Findings: " : "") + text(m[2]) + (/-short$/.test(m[1]) && !/short/i.test(m[2]) ? " (Short Papers)" : ""));
    if (m[1] in OTHER && !OTHER[m[1]]) continue;
    if (/^[A-Z]\d\d-\d+$|^\d{4}\.[a-z0-9]+-[a-z0-9]+$/.test(m[1]) && (ranked(t) || beside(t))) out.codes["acl:" + m[1]] = t;
  }
  if (/Proceedings of Machine Learning Research/i.test(p)) for (const m of p.matchAll(/<li><a href="v(\d+)"><b>Volume \d+<\/b><\/a>([\s\S]*?)<\/li>/g)) {
    // (only a title that is the conference and its year: "TerraBytes at ICML 2025" and "Proceedings of Audio-AAAI 2026" are workshops that do not say so)
    const t = text(m[2]);
    if (ranked(t) && /^(?:Proceedings of )?[A-Z][A-Za-z]+ \d{4}(?: Proceedings)?$/.test(t)) out.pmlr[m[1]] = t;
    else if (/workshop|competition|challenge| at |bridge program/i.test(t)) out.pmlr[m[1]] = t.replace(/^(?!.*workshop)/i, "Workshop: ");
  }
}

// ---- papers by numbers of their own: the IEEE's, and those of the ACM's journals since about 2017. Exactly these numbers and not one more: volumes that came to the site in the same weeks have
// theirs among each other, so that ranges with gaps of up to 60 gave 14 of 66 papers of the sample another conference's rank, with gaps of 2 still 3, and without any none.
{
  // (a number that two volumes of different venues claim is left out)
  const papers = (kind, volumes) => {
    const of = new Map(), twice = new Set();
    for (const [line, numbers] of volumes) if (ranked(line)) for (const n of numbers) { const before = of.get(n); if (before && before !== line && answer(before) !== answer(line)) twice.add(n); else if (!before) of.set(n, line); }
    const by = new Map();
    for (const [n, line] of of) if (!twice.has(n)) { if (!by.has(line)) by.set(line, []); by.get(line).push(n); }
    out[kind] = Object.fromEntries([...by].map(([line, numbers]) => [line, writeRows(numbers)]));
    console.error(kind, by.size, "volumes", of.size - twice.size, "papers;", twice.size, "claimed twice");
    return twice;
  };
  // The IEEE's, every paper of it (a file for each month, scripts/links/pull.mjs): the listed venues' with their venue, and those of workshops and companions. The others, four of five, are not written down,
  // but the numbers that were not read are: such a number says nothing, since it may be of a volume under another publisher's DOIs (some years of ICSE, DAC, SC and MICRO). So a number that is in no row was
  // read and is of no listed venue. A few numbers are lacking everywhere (front matter, withdrawn papers): a hole too small for a volume, between two papers of no listed venue, counts as read.
  const HOLE = 5, titles = new Map(), kinds = new Map(), torn = new Set();
  for (const f of fs.readdirSync(path.join(root, ".cache", "links", "ieee")).filter((x) => x.endsWith(".json")).sort())
    for (const [t, rows] of Object.entries(read("ieee/" + f.slice(0, -5)).titles)) titles.set(t, [...(titles.get(t) || []), ...readRows(rows)]);
  const each = (rows, f) => { for (const [from, to] of rows) for (let n = from; n <= to; n++) f(n); };
  const volumes = [];
  // (some records before 2005 have the IEEE's own code of the event behind the title: "… Symposium on Security and Privacy SECPRI-02". It is no part of the name, and with these codes the papers are another
  // event's than the title says, so that nothing is known of them)
  const CODE = /^(.+) ([A-Z][A-Z0-9]{1,6})-\d{1,2}$/, ASTRAY = new Set(["ICDCSW", "CACSD", "BMAS", "ISAPM", "SPI", "CIBCB", "MEMSYS"]);
  // (the annual convention of the IEEE in India, 1990, and two books with a journal's title)
  const NOT_LISTED = /^(?:ACE '90.*|Evolutionary Computation|Computational Intelligence)$/;
  for (const [t, rows] of titles) {
    const [, name, code] = CODE.exec(text(t)) || [], line = IEEE_MEANT[t] || name || text(t), kind = ranked(line) && !NOT_LISTED.test(t) ? 2 : beside(line) ? 1 : 0;
    if (kind && ASTRAY.has(code)) continue;
    if (kind === 2) { const numbers = []; each(rows, (n) => numbers.push(n)); volumes.push([line, numbers]); }
    each(rows, (n) => { if (kinds.has(n) && kinds.get(n) !== kind) torn.add(n); kinds.set(n, kind); });
  }
  // (a number under two titles that do not agree is as if it was not read: 156 are of VTC 2003-Fall and of a symposium on design for the environment)
  for (const n of papers("ieee", volumes.map(([line, numbers]) => [line, numbers.filter((n) => !torn.has(n))]))) torn.add(n);
  for (const n of torn) kinds.delete(n);
  const aside = [], unread = [];
  let last = -1, before = -1;
  for (const n of [...kinds.keys()].sort((a, b) => a - b)) {
    const kind = kinds.get(n), small = before === kind && kind < 2 && n - last <= HOLE + 1;
    if (n > last + 1 && !small) unread.push([last + 1, n - 1]);
    if (kind === 1) { if (small) aside.at(-1)[1] = n; else aside.push([n, n]); }
    last = n; before = kind;
  }
  unread.push([last + 1, 1e9]);          // (and every number to come)
  out.ieeeBeside = writeRanges(aside); out.ieeeUnread = writeRanges(unread);
  console.error("ieee beside", aside.length, "rows, not read", unread.length, "rows; read", kinds.size, "papers up to", last);
  // (the issue of the Proceedings of the ACM on … says which conference a paper is of: "Proceedings of the ACM on Programming Languages 5 (POPL)")
  const lines = new Map();
  for (const [n, t, volume, issue] of (read("acm-papers") || { rows: [] }).rows) {
    const line = /^Proceedings of the ACM on\b/i.test(t) && volume && issue ? `${text(t)} ${volume} (${text(issue)})` : text(t);
    if (!lines.has(line)) lines.set(line, []);
    lines.get(line).push(n);
  }
  papers("acmPapers", lines);
  // (the journals on neither list, by number alone: all the ACM's journal papers were read, so these are known to be nothing — a number that was not read stays unknown)
  const listed = new Set([...lines].filter(([line]) => ranked(line)).flatMap(([, numbers]) => numbers));
  out.acmPapersOther = writeRows([...new Set([...lines].filter(([line]) => !ranked(line)).flatMap(([, numbers]) => numbers))].filter((n) => !listed.has(n)).sort((a, b) => a - b));
  papers("papers", Object.entries(read("papers") || {}).map(([t, rows]) => [text(t), rows.map((r) => r[0])]));
}

if (process.argv.includes("--odd")) {
  const COMMON = /^(?:proceedings?|the|annual|international|national|conference|symposium|workshop|meeting|acm|ieee|ifip|usenix|on|of|and|in|for|with|held|jointly|joint|sig[a-z]*|part|volume|vol|edition|revised|selected|papers|full|research|technical|advances|european|asian|asia|pacific|world|congress|\w*(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|teenth|tieth|ty)|st|nd|rd|th|january|february|march|april|may|june|july|august|september|october|november|december|usa|china|uk)$/;
  for (const kind of ["acm", "books"]) for (const [id, t] of Object.entries(out[kind])) {
    const m = resolver.resolve(t), names = new Set([m.ccf, m.core].filter(Boolean).flatMap((b) => `${b.name} ${b.abbr}`.toLowerCase().split(/[^a-z]+/)));
    const extra = t.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !names.has(w) && !COMMON.test(w));
    if (names.size && extra.length) console.log([kind, id, (m.ccf || m.core).abbr || (m.ccf || m.core).name, (m.ccf || m.core).rule, extra.join(" "), t].join("\t"));
  }
  process.exit(0);
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true })));
for (const k of ["acm", "books", "springerJournals", "issn", "pmlr", "codes", "ieee", "acmPapers", "papers"]) out[k] = sorted(out[k]);
// (one volume a line, so that a change can be read)
const body = Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: ` + (["meta", "acmBeside", "acmOther", "acmPapersOther", "ieeeBeside", "ieeeUnread"].includes(k) ? JSON.stringify(v) : Array.isArray(v) ? `[\n${v.map((r) => JSON.stringify(r)).join(",\n")}\n]` : `{\n${Object.entries(v).map(([a, b]) => `${JSON.stringify(a)}: ${JSON.stringify(b)}`).join(",\n")}\n}`)).join(",\n");
fs.writeFileSync(path.join(root, "data", "links-2026.json"), `{\n${body}\n}\n`);
console.log(Object.fromEntries(Object.entries(out).filter(([k]) => k !== "meta").map(([k, v]) => [k, Array.isArray(v) ? v.length : Object.keys(v).length])));
