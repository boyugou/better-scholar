// What the address of a paper says about its venue. Google Scholar cuts the venue of a search result after a few words ("Proceedings of the …, 2020"), but the link
// under the title often names the volume the paper is in: dl.acm.org/doi/10.1145/3318464.3386134 is paper 3386134 of volume 3318464, the proceedings of SIGMOD 2020;
// aclanthology.org/2020.acl-main.5 is a paper of ACL's main volume; sciencedirect.com/science/article/pii/S0004370218305988 carries the ISSN 0004-3702.
//
// Pure (no DOM, no chrome.*), and nothing is asked of any site: the address is only read. The volumes are a bundled table (data/links.js, from data/links-2026.json: publishers'
// own titles of the volumes, read by lib/venues.js when the table is built), and a few sites name the venue in the address itself (SITES below).
//
// find(url) → { ccf, core }   a listed venue (rows as lib/venues.js gives them, rule "link"; either may be null)
//             { track: true } a volume known to be something else than a listed venue's papers: its workshops, its companion volume
//             { unlisted: true } a journal or a conference that is on neither list
//             null            the address says nothing
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).links = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---- the table, packed: "<step>:<venue>,<step>:<venue>…", the ids of a kind in ascending order, each as its distance from the one before (base 36), and the place of its
  // venue in `venues` (base 36; the same venue as the id before is left out). Venue 0 is "not a listed venue's papers".
  function pack(entries) {
    let last = 0, venue = -1;
    return entries.slice().sort((a, b) => a[0] - b[0]).map(([id, v]) => {
      const s = (id - last).toString(36) + (v === venue ? "" : ":" + v.toString(36));
      last = id; venue = v;
      return s;
    }).join(",");
  }
  function unpack(text) {
    const out = new Map();
    let id = 0, venue = 0;
    for (const s of text ? text.split(",") : []) {
      const at = s.indexOf(":");
      id += parseInt(at < 0 ? s : s.slice(0, at), 36);
      if (at >= 0) venue = parseInt(s.slice(at + 1), 36);
      out.set(id, venue);
    }
    return out;
  }
  // Numbers of single papers (the IEEE's, the ACM's journals'), in rows without a gap: [first, last, venue], ascending and without overlap. There are very many, and the volumes that came out in the same
  // weeks have theirs among each other, so each row is a few characters: the gap before it and whether it is longer than one, how much longer, and the venue by how lately it was
  // used (0: not used yet, and then the venue itself). A number is written in characters of five bits, the lowest first; the sixth bit says that more follow.
  const SIGNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function packRows(rows) {
    let out = "", last = -1;
    const lately = [];
    const put = (n) => { while (n > 31) { out += SIGNS[32 + n % 32]; n = Math.floor(n / 32); } out += SIGNS[n]; };
    for (const [from, to, venue] of rows) {
      if (from <= last || to < from) throw new Error("rows out of order at " + from);
      put((from - last - 1) * 2 + (to > from ? 1 : 0));
      if (to > from) put(to - from - 1);
      const at = lately.indexOf(venue);
      put(at + 1);
      if (at < 0) put(venue); else lately.splice(at, 1);
      lately.unshift(venue);
      last = to;
    }
    return out;
  }
  function unpackRows(text) {
    const from = [], to = [], venue = [], lately = [], value = new Uint8Array(128);
    for (let i = 0; i < 64; i++) value[SIGNS.charCodeAt(i)] = i;
    let at = 0, last = -1;
    const get = () => { let n = 0, unit = 1, v; do { v = value[text.charCodeAt(at++)]; n += (v & 31) * unit; unit *= 32; } while (v > 31); return n; };
    const end = text ? text.length : 0;
    while (at < end) {
      const gap = get(), first = last + 1 + Math.floor(gap / 2);
      last = gap % 2 ? first + get() + 1 : first;
      let i = get();
      const v = i ? lately[i - 1] : get();
      for (i = i ? i - 1 : lately.length; i > 0; i--) lately[i] = lately[i - 1];          // (in place: with splice and unshift the IEEE's rows take three times as long, on every page that asks)
      lately[0] = v;
      from.push(first); to.push(last); venue.push(v);
    }
    return { from, to, venue };
  }

  // The number a Springer volume is filed under: the ISBN in its DOI (10.1007/978-3-030-58452-8, 10.1007/3-540-45748-8), or the number older volumes have (10.1007/11681878).
  // An ISBN of ten characters may end in X; it gets a range of its own above every number of thirteen digits.
  function bookNumber(s) {
    const k = s.replace(/-/g, "").toUpperCase();
    if (/^\d{8}$|^\d{13}$/.test(k)) return +k;
    if (/^\d{9}[\dX]$/.test(k)) return 1e14 + +k.slice(0, 9) * 11 + (k[9] === "X" ? 10 : +k[9]);
    return 0;
  }
  // An ISSN as a number, its last sign left out: it follows from the others, and an ISSN is one only if it does
  const issnNumber = (s) => (/^\d{4}-?\d{3}[\dX]$/i.test(s) ? +s.replace("-", "").slice(0, 7) + 1 : 0);          // (+ 1: none is 0)
  const isIssn = (s) => { const d = [...s.replace("-", "").toUpperCase()].map((c) => (c === "X" ? 10 : +c)); return d.length === 8 && d.reduce((sum, v, i) => sum + v * (8 - i), 0) % 11 === 0; };

  // ---- what a DOI says of the journal its paper is in. The builder of the table (scripts/links/build.mjs) reads the papers of each listed journal with the same functions.
  // The journal's ISSN, as most publishers wrote it into their numbers at some time
  const ISSN_IN = [
    /^10\.(?:1017|1142|1016|1111|1002)\/(?:s|j\.)(\d{4}-?\d{3}[\dx])/,          // 10.1017/S1351324900002230, 10.1142/S0218001404003241, 10.1111/j.1467-8659.2009.01412.x, 10.1016/S0004-3702(97)00043-X
    /^10\.1016\/(\d{4}-\d{3}[\dx])\(/,                      // 10.1016/0004-3702(81)90024-2
    /^10\.1002\/(?:\(sici\))?(\d{4}-\d{3}[\dx])\(/,          // 10.1002/(SICI)1097-024X(199904)29:4<…
    /^10\.1111\/(\d{4}-\d{3}[\dx])\./,                      // 10.1111/1467-8659.00236
    /^10\.1186\/(\d{4}-\d{3}[\dx])-/,                       // 10.1186/1471-2105-10-421
    /^10\.1044\/(\d{4}-\d{3}[\dx])\(/,                      // 10.1044/1092-4388(2001/075)
    /^10\.3724\/sp\.j\.(\d{4}-\d{3}[\dx])\./,               // 10.3724/SP.J.2096-5796.2019.0011
    /^10\.1080\/(\d{7}[\dx])\./,                          // 10.1080/10447318.2020.1741118
    /^10\.1207\/s(\d{7}[\dx])/,                           // 10.1207/s15327051hci2003_1
    /^10\.1137\/s(\d{7}[\dx])\d/,                         // 10.1137/S0097539795293172
    /^10\.1177\/(\d{7}[\dx])\d{8,10}$/,                   // 10.1177/0278364913491297
    /^10\.2753\/[a-z]{3}(\d{4}-\d{3}[\dx])/                // 10.2753/MIS0742-1222280209
  ];
  function issnIn(doi) {
    const d = doi.toLowerCase();
    for (const r of ISSN_IN) { const m = r.exec(d); if (m && isIssn(m[1])) return m[1].replace("-", "").toUpperCase(); }
    return "";
  }
  // The first seven signs of it, with nothing to check them by: 10.1080/01449290500330331 (0144-929X), 10.1162/106365601750406055 (1063-6560)
  const issnStart = (doi) => (/^10\.(?:1080\/(\d{7})\d{8,13}|1162\/(\d{7})\d{8,11})$/.exec(doi) || []).slice(1).find(Boolean) || "";
  // The publisher's code for it: 10.1111/cgf.13210, 10.1049/iet-cvi.2018.…, 10.1016/j.artint.2018.…, 10.1371/journal.pcbi.…, 10.1093/comjnl/7.4.308, 10.1049/iet-sen:20080010, 10.1023/B:MACH.0000033117.…
  // (one letter is a publisher's, not a journal's; those of SIAM's old papers are two figures: 10.1137/0221003)
  function codeIn(doi) {
    const d = doi.toLowerCase(), m = /^(10\.\d{4,9}\/(?:j\.|journal\.)?[a-z]{2,}(?:-[a-z]+)?)[-.\d_:/]/.exec(d) || /^(10\.1023\/b:[a-z]{4})\./.exec(d) || /^(10\.1137\/0[1-9])\d{5}$/.exec(d);
    if (m && !/palgrave$/.test(m[1])) return m[1];
    const old = /^10\.1057\/palgrave[./]([a-z]+)[./]/.exec(d) || /^10\.1044\/\d{4}_(jslhr)-/.exec(d);
    return old ? d.slice(0, 8) + old[1] : "";
  }
  // The number of a paper whose DOI says nothing of its journal: 10.1007/BF00288933, 10.1007/PL00009266, 10.1023/A:1010933404324 (Springer's and Kluwer's until 2004) and
  // SIAM's since about 2008, 10.1137/130933770 and 10.1137/21M1416771 (the last sign is computed from the others). One range of numbers for each kind.
  function paperIn(doi) {
    const m = /^10\.(?:1007\/(bf|pl)(\d{8})|1023\/a:(\d{13})|1137\/(\d{2})m?(\d{6})[\dx])$/i.exec(doi);
    return !m ? 0 : m[3] ? +m[3] : m[4] ? 2e8 + +(m[4] + m[5]) : (m[1].toLowerCase() === "pl" ? 1e8 : 0) + +m[2];
  }

  // ---- sites whose addresses name the venue: the host, the path, and the venue's line for lib/venues.js — `null`: no papers of a listed venue. The first that fits decides.
  // Each is for the addresses of the conference's own papers; a path of another shape says nothing.
  const NEURIPS = "Advances in Neural Information Processing Systems";
  const CVF = { cvpr: "IEEE/CVF Conference on Computer Vision and Pattern Recognition", iccv: "IEEE/CVF International Conference on Computer Vision", wacv: "IEEE/CVF Winter Conference on Applications of Computer Vision", accv: "Asian Conference on Computer Vision", eccv: "European Conference on Computer Vision" };
  const USENIX = { osdi: "USENIX Symposium on Operating Systems Design and Implementation", nsdi: "USENIX Symposium on Networked Systems Design and Implementation", atc: "USENIX Annual Technical Conference", usenixatc: "USENIX Annual Technical Conference",
    fast: "USENIX Conference on File and Storage Technologies", usenixsecurity: "USENIX Security Symposium", sec: "USENIX Security Symposium", lisa: "Large Installation System Administration Conference", soups: "Symposium On Usable Privacy and Security" };
  const OJS_AAAI = { AAAI: "Proceedings of the AAAI Conference on Artificial Intelligence", ICAPS: "International Conference on Automated Planning and Scheduling", ICWSM: "International AAAI Conference on Web and Social Media", HCOMP: "AAAI Conference on Human Computation and Crowdsourcing" };
  const OPEN = { edbt: "International Conference on Extending Database Technology", icdt: "International Conference on Database Theory" };
  const MIT = { tacl: "Transactions of the Association for Computational Linguistics", coli: "Computational Linguistics", neco: "Neural Computation", evco: "Evolutionary Computation 12 (3), 123-145", artl: "Artificial Life 12 (3), 123-145" };
  const HINDAWI = { scn: "Security and Communication Networks", wcmc: "Wireless Communications and Mobile Computing", ijis: "International Journal of Intelligent Systems" };
  const AAAI = { ...OJS_AAAI, KDD: "International Conference on Knowledge Discovery and Data Mining", KR: "International Conference on Principles of Knowledge Representation and Reasoning" };
  const LIPICS = { CCC: "Computational Complexity Conference", ICALP: "International Colloquium on Automata, Languages and Programming", STACS: "Symposium on Theoretical Aspects of Computer Science", ESA: "European Symposium on Algorithms", SOCG: "International Symposium on Computational Geometry",
    CONCUR: "International Conference on Concurrency Theory", ECOOP: "European Conference on Object-Oriented Programming", DISC: "International Symposium on Distributed Computing", SAT: "International Conference on Theory and Applications of Satisfiability Testing", CP: "International Conference on Principles and Practice of Constraint Programming",
    MFCS: "International Symposium on Mathematical Foundations of Computer Science", ISAAC: "International Symposium on Algorithms and Computation", CSL: "Annual Conference on Computer Science Logic", ICDT: "International Conference on Database Theory", ITP: "International Conference on Interactive Theorem Proving",
    ECRTS: "Euromicro Conference on Real-Time Systems", CPM: "Annual Symposium on Combinatorial Pattern Matching",
    FSCD: "International Conference on Formal Structures for Computation and Deduction", OPODIS: "International Conference on Principles of Distributed Systems", FSTTCS: "IARCS Annual Conference on Foundations of Software Technology and Theoretical Computer Science", SEA: "International Symposium on Experimental Algorithms",
    COSIT: "Conference on Spatial Information Theory", IPEC: "International Symposium on Parameterized and Exact Computation", ITCS: "Innovations in Theoretical Computer Science Conference", WABI: "Workshop on Algorithms in Bioinformatics", TIME: "International Symposium on Temporal Representation and Reasoning", AFT: "Advances in Financial Technologies" };
  const lower = (s) => s.toLowerCase();
  const SITES = [
    [/(?:^|\.)neurips\.cc$|^papers\.nips\.cc$/, (p) => (/^\/(?:paper|paper_files\/paper)\/\d{4}\//.test(p) || /^\/paper\/\d+-/.test(p) ? NEURIPS : undefined)],
    [/^proceedings\.iclr\.cc$/, (p) => (/^\/paper_files\/paper\/\d{4}\/.*Conference/.test(p) ? "International Conference on Learning Representations" : undefined)],
    [/^openaccess\.thecvf\.com$/, (p) => { const m = /^\/content(?:_([a-z]+)_\d{4}(_workshops)?|\/([a-z]+)\d{4}(W)?)\//i.exec(p); if (!m) return undefined; const v = CVF[lower(m[1] || m[3])]; return m[2] || m[4] ? null : v; }],
    [/(?:^|\.)ecva\.net$/, (p) => (/^\/papers\/eccv_\d{4}\/papers_ECCV\//.test(p) ? CVF.eccv : undefined)],
    // (…/conference/osdi20/presentation/x, …/system/files/osdi20-x.pdf, …/system/files/conference/nsdi12/nsdi12-final138.pdf, …/legacy/event/osdi04/tech/full_papers/dean/dean.pdf)
    [/(?:^|\.)usenix\.org$/, (p) => { const m = /^\/conference\/([a-z]+)\d{2}(?:-\d+)?\/(?:presentation|technical-sessions\/presentation)\//.exec(p) || /^\/system\/files\/(?:conference\/[a-z]+\d{2}\/)?([a-z]+)\d{2}(?:spring|summer|fall|winter)?[-_][^/]+$/.exec(p)
      || /^\/(?:legacy\/)?(?:events?|publications\/library\/proceedings)\/([a-z]+)\d{2,4}\/(?:tech\/)?full_papers\//.exec(p); return m ? USENIX[m[1]] : undefined; }],
    [/^ojs\.aaai\.org$/, (p) => { const m = /^\/(?:index\.php\/)?([A-Z]+)\/article\//.exec(p); return m ? OJS_AAAI[m[1]] : undefined; }],
    [/(?:^|\.)ijcai\.org$/, (p) => (/^\/proceedings\/(?:19|20)\d{2}\/\d+/i.test(p) ? "International Joint Conference on Artificial Intelligence" : undefined)],
    [/(?:^|\.)vldb\.org$/, (p) => (/^\/pvldb\/(?:vol)?\d+\//.test(p) ? "Proceedings of the VLDB Endowment" : undefined)],
    [/(?:^|\.)jmlr\.org$/, (p) => (/^\/papers\/(?:v|volume)\d+\//.test(p) ? "Journal of Machine Learning Research" : undefined)],
    [/^direct\.mit\.edu$/, (p) => { const m = /^\/(tacl|coli|neco|evco|artl)\/article/.exec(p); return m ? MIT[m[1]] : undefined; }],
    // (Cambridge and the IOS Press write the journal's whole name)
    [/(?:^|\.)cambridge\.org$/, (p) => { const m = /^\/core\/journals\/([a-z-]+)\/article\//.exec(p); return m ? m[1].replace(/-/g, " ") + " 12 (3), 123-145" : undefined; }],
    [/^content\.iospress\.com$/, (p) => { const m = /^\/articles\/([a-z-]+)\/[a-z]+[\d-]+/.exec(p); return m ? m[1].replace(/-/g, " ") + " 12 (3), 123-145" : undefined; }],
    [/^pubs\.aip\.org$/, (p) => (/^\/(?:asa\/)?jasa\/article/.test(p) ? "The Journal of the Acoustical Society of America" : undefined)],
    [/(?:^|\.)hindawi\.com$/, (p) => { const m = /^\/journals\/(scn|wcmc|ijis)\/\d{4}\//.exec(p); return m ? HINDAWI[m[1]] : undefined; }],
    [/^lmcs\.episciences\.org$/, (p) => (/^\/\d+(?:\/|$)/.test(p) ? "Logical Methods in Computer Science" : undefined)],
    [/(?:^|\.)jair\.org$/, (p) => (/^\/index\.php\/jair\/article\//.test(p) ? "Journal of Artificial Intelligence Research" : undefined)],
    // (not NDSS's own site: the papers of its workshops are under /ndss-paper/ too, and the names of the files do not say)
    [/(?:^|\.)roboticsproceedings\.org$/, (p) => (/^\/rss\d+\/p\d+\./.test(p) ? "Robotics: Science and Systems" : undefined)],
    [/(?:^|\.)cidrdb\.org$/, (p) => (/^\/cidr\d{4}\/papers\//i.test(p) ? "Conference on Innovative Data Systems Research" : undefined)],
    [/^proceedings\.kr\.org$/, (p) => (/^\/\d{4}\/\d+\//.test(p) ? "International Conference on Principles of Knowledge Representation and Reasoning" : undefined)],
    [/(?:^|\.)(?:bmva\.org|bmva-archive\.org\.uk)$/, (p) => (/^\/bmvc\/\d{4}\/(?:files\/)?papers\//.test(p) ? "British Machine Vision Conference" : undefined)],
    [/^proceedings\.mlsys\.org$/, (p) => (/^\/(?:paper|paper_files\/paper)\/\d{4}\//.test(p) ? "Conference on Machine Learning and Systems" : undefined)],
    [/^archives\.ismir\.net$/, (p) => (/^\/ismir\d{4}\/paper\//.test(p) ? "International Society for Music Information Retrieval Conference" : undefined)],
    // (the older proceedings at the AAAI, each paper named by its conference: AAAI/2005/AAAI05-123.pdf, KDD/1996/KDD96-037.pdf; a student's abstract or a demonstration has other letters)
    [/(?:^|\.)aaai\.org$/, (p) => { const m = /^\/(?:papers\/)?([a-z]+)\/(?:19|20)\d{2}\/([a-z]+)\d{2}-\d+\.pdf$/i.exec(p); return m && lower(m[1]) === lower(m[2]) ? AAAI[m[1].toUpperCase()] : undefined; }],
    // (EDBT's and ICDT's own site: "paper-65.pdf" is a paper, "tutorial-1.pdf" and "demo-6.pdf" are not)
    [/(?:^|\.)openproceedings\.org$/, (p) => { const m = /^\/\d{4}\/conf\/(edbt|icdt)\/([^/]+)$/i.exec(p); return m ? (/tutorial|demo|poster|keynote/i.test(m[2]) ? null : OPEN[lower(m[1])]) : undefined; }],
    [/^journals\.plos\.org$/, (p) => (/^\/ploscompbiol\/article/.test(p) ? "PLOS Computational Biology" : undefined)],
    [/^drops\.dagstuhl\.de$/, (p) => { const m = /\/LIPIcs\.([A-Za-z]+)\.\d{4}\.\d+/i.exec(p); return m ? LIPICS[m[1].toUpperCase()] : undefined; }],
    [/^tches\.iacr\.org$/, (p) => (/^\/index\.php\/TCHES\/article\//.test(p) ? "IACR Transactions on Cryptographic Hardware and Embedded Systems" : undefined)],
    [/^tosc\.iacr\.org$/, (p) => (/^\/index\.php\/ToSC\/article\//.test(p) ? "IACR Transactions on Symmetric Cryptology" : undefined)],
    [/(?:^|\.)petsymposium\.org$/, (p) => (/^\/popets\/\d{4}\//.test(p) ? "Proceedings on Privacy Enhancing Technologies" : undefined)],
    [/(?:^|\.)isca-(?:archive|speech)\.org$/, (p) => (/\/interspeech_\d{4}\//i.test(p) ? "Annual Conference of the International Speech Communication Association (INTERSPEECH)" : undefined)]
  ];

  // Publishers none of whose journals is on a list, by the prefix of their DOIs: medicine and the natural sciences, for the most part (JAMA, ACS, APA, Nature, RSC, NEJM, PNAS, IOP, Lippincott, the Royal
  // Society, APS, Science, BMJ, Annual Reviews, AHA, Frontiers, MDPI, De Gruyter, eLife; PLOS but for its Computational Biology, INFORMS but for its Journal on Computing). Two listed journals were at two of them once: EJIS at Nature, JAMIA at the BMJ.
  // scripts/links/build.mjs stops if a sample paper of a listed journal is met here.
  const OUTSIDE = /^10\.(?:1001|1021|1037|1038(?!\/sj\.ejis)|1039|1056|1073|1088|1097|1098|1103|1126|1136(?!\/(?:jamia|amiajnl))|1146|1161|1287\/(?!ijoc)[a-z]{4}\.|1371\/journal\.p(?!cbi)|1515|3389|3390|7554)(?:\/|[a-z\d])/i;
  // ... and the sites of the same publishers whose addresses have no DOI
  const OUTSIDE_SITES = [[/^nature\.com$/, /^\/(?:articles|[a-z]+\/journal)\/(?!palgrave|sj\.ejis|ejis)/], [/^jamanetwork\.com$/, /^\/journals\//], [/^(?:(?!jamia)[a-z-]+\.)?bmj\.com$/, /^\/content\//],
    [/^pubs\.rsc\.org$/, /\/content\/article/], [/^elifesciences\.org$/, /^\/articles\//], [/^journals\.plos\.org$/, /^\/(?!ploscompbiol\/)plos[a-z]+\/article/],
    [/(?:^|\.)hindawi\.com$/, /^\/journals\/(?:cin|mpe|complexity|jhe|bmri|cmmm|js|sp|am|misy|acisc|jat)\//]];          // (Hindawi has listed journals too, `HINDAWI`)

  // data: data/links.js (null: the sites alone), whose `venues` are [row of the CCF list, row of the CORE list], -1 for none; resolver: lib/venues.js, whose rows answer;
  // lists: { ccf, core }, the rows. The table is unpacked when the first address asks for it.
  function createIndex(data, resolver, lists) {
    const tables = {};
    const table = (kind) => tables[kind] || (tables[kind] = unpack(data && data[kind]));
    const venueAt = (i) => {
      if (i === undefined) return null;
      if (i === 0) return { track: true };
      const [ccf, core] = data.venues[i - 1];
      if (ccf < -1) return null;          // (known to be unknown)
      if (ccf < 0 && core < 0) return { unlisted: true };
      const a = ccf < 0 ? null : lists.ccf[ccf], b = core < 0 ? null : lists.core[core];
      return resolver.rows(a && a.name, b && b.name, "link", a && a.kind);
    };
    // a paper by its own number at the IEEE's site, or in a DOI of the ACM's
    const rows = {};
    const paperAt = (kind, n, none = null) => {
      const r = rows[kind] || (rows[kind] = unpackRows(data && data[kind]));
      let lo = 0, hi = r.from.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (n < r.from[mid]) hi = mid - 1; else if (n > r.to[mid]) lo = mid + 1; else return venueAt(r.venue[mid]);
      }
      return none;
    };
    // (Springer's journals, and those of the publishers whose addresses have the ISSN, are all in the table where a list has them, so one that is not there is on neither: `unlisted`)
    const journalAt = (kind, n) => venueAt(table(kind).get(n)) || (data && data[kind] ? { unlisted: true } : null);
    const code = (s) => (data && data.codes && Object.hasOwn(data.codes, s) ? venueAt(data.codes[s]) : null);

    // (the whole name of a venue, as an address tells it; one that no list has is `unlisted`)
    const named = (line) => { const m = resolver.resolve(line); return m.ccf || m.core ? resolver.rows(m.ccf && m.ccf.name, m.core && m.core.name, "link", m.ccf && m.ccf.kind) : { unlisted: true }; };

    // a DOI, wherever it stands in the address: the publisher's prefix and the volume or the journal its suffix begins with
    function byDoi(doi) {
      let m;
      if ((m = /^10\.1145\/(\d+)\.\d/.exec(doi))) return venueAt(table("acm").get(+m[1]));
      if ((m = /^10\.1145\/(\d+)$/.exec(doi))) return paperAt("acmPapers", +m[1]);
      if ((m = /^10\.(?:1007|1186|1140|1057)\/s(\d{5})(?:-|\d{7}$)/i.exec(doi))) return journalAt("springerJournals", +m[1]);
      if ((m = /^10\.(?:1007\/(97[89][\d-]{10,14}|[\d-]{9,13}[\dX]|\d{8})(?:_|$)|1137\/1\.(97[89]\d{10})(?:\.|$))/i.exec(doi))) return venueAt(table("books").get(bookNumber(m[1] || m[2])));
      if (/^10\.14778\//.test(doi)) return code("10.14778");
      if (/^10\.(?:1515|2478|56553)\/popets-/i.test(doi)) return named("Proceedings on Privacy Enhancing Technologies");          // (at De Gruyter, Sciendo and by itself: a conference's journal at publishers without a listed one)
      const n = paperIn(doi), issn = issnIn(doi), start = issnStart(doi);
      if (n) return paperAt("papers", n);
      if (issn) return journalAt("issn", issnNumber(issn));
      if (start) return venueAt(table("issn").get(+start + 1));
      return code(codeIn(doi)) || (OUTSIDE.test(doi) ? { unlisted: true } : null);
    }

    function find(url) {
      let u;
      if (String(url || "").length > 4000) return null;
      try { u = new URL(url); } catch (e) { return null; }
      if (!/^https?:$/.test(u.protocol)) return null;
      const host = lower(u.hostname).replace(/^www\./, "");
      let path = u.pathname;
      try { path = decodeURIComponent(path); } catch (e) { /* a stray %: as it is */ }
      for (const [site, read] of SITES) {
        if (!site.test(host)) continue;
        const line = read(path, host);
        if (line === null) return { track: true };
        if (line === undefined) break;          // (a path of another shape: a DOI in it may still say)
        return named(line);
      }
      let m;
      if (host === "ieeexplore.ieee.org" && (m = /\/document\/(\d+)/.exec(path))) return paperAt("ieee", +m[1], data && data.ieee ? { unlisted: true } : null);          // (all its papers were read, and the numbers that were not are in the table as unknown)
      if (host === "aclanthology.org" && (m = /^\/(?:anthology\/)?(?:(\d{4}\.[a-z0-9]+-[a-z0-9]+)\.\d+|(W\d{2}-\d{2})\d{2}|([A-Z]\d{2}-\d)\d{3})/.exec(path))) return code("acl:" + (m[1] || m[2] || m[3]));          // (the old numbers of workshops, W14-5001, have two digits for the volume)
      if (host === "proceedings.mlr.press" && (m = /^\/v(\d+)\//.exec(path))) return venueAt(table("pmlr").get(+m[1]));
      if (/(?:^|\.)(?:sciencedirect|elsevier)\.com$/.test(host) && (m = /\/pii\/S?(\d{7}[\dX])\d/i.exec(path))) return isIssn(m[1]) ? journalAt("issn", issnNumber(m[1])) : null;
      // (Cell and The Lancet write the ISSN into the paper's number, S0092-8674(20)30820-6; MDPI begins the path with it)
      if ((/(?:^|\.)(?:cell|thelancet)\.com$/.test(host) && (m = /\/S(\d{4}-\d{3}[\dX])\(\d\d\)/i.exec(path))) || (host === "mdpi.com" && (m = /^\/(\d{4}-\d{3}[\dX])\//i.exec(path)))) return isIssn(m[1]) ? journalAt("issn", issnNumber(m[1])) : null;
      if (OUTSIDE_SITES.some(([site, shape]) => site.test(host) && shape.test(path))) return { unlisted: true };
      if (host === "academic.oup.com" && (m = /^\/([a-z_]+)\/(?:advance-)?article(?:-abstract|-pdf)?\//.exec(path))) return code("10.1093/" + m[1]);
      if ((m = /(?:^|\/)(10\.\d{4,9}\/[^\s?#]+)/.exec(path))) return byDoi(m[1].replace(/(?:\/(?:full|full-text|fulltext|abstract|summary|pdf|epdf|html|xml|meta|references|type\/journal_article))+\/?$|\.pdf$|\/$/i, ""));
      return null;
    }
    return { find };
  }

  return { createIndex, pack, unpack, packRows, unpackRows, bookNumber, issnNumber, isIssn, issnIn, codeIn, paperIn, SITES, OUTSIDE };
});
