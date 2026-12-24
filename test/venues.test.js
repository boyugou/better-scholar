"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { slowdown } = require("./helpers/speed.js");
const path = require("node:path");
const venues = require("../src/lib/venues.js");
const ccf = require("../src/data/ccf.js");
const core = require("../src/data/core.js");
const aliases = require("../src/data/aliases.js");

const resolver = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, strict: true });     // strict: a throwing rule fails the test instead of being contained
// a journal's volume of a year, where aliases.js knows its numbering (`volumeYear`), else 12 (the made-up lines' volume)
const volumeOf = (abbr, year) => { const a = aliases.find((x) => x.ccf === abbr && Array.isArray(x.volumeYear)); return a ? a.volumeYear[1] + year - a.volumeYear[0] : 12; };
const FIX = path.join(__dirname, "fixtures");

// compact "CCF A ACL · CORE A* ACL" form used by the snapshot and the assertions
function brief(raw) {
  const r = resolver.resolve(raw);
  const parts = [];
  if (r.ccf) parts.push(`CCF ${r.ccf.tier} ${r.ccf.abbr || r.ccf.name}`);
  if (r.core) parts.push(`CORE ${r.core.rank} ${r.core.abbr}`);
  return parts.join(" · ");
}

test("bundled datasets are the 2026 editions with the official totals", () => {
  assert.equal(ccf.meta.counts.conference.total, 386);
  assert.equal(ccf.meta.counts.journal.total, 295);
  const tier = (t) => ccf.venues.filter((v) => v.tier === t).length;
  assert.deepEqual([tier("A"), tier("B"), tier("C")], [95, 245, 341]);
  assert.equal(core.meta.edition, "ICORE2026");
});

test("prepare strips volume / pages / years and flags truncation", () => {
  const p = venues.prepare("Nature 521 (7553), 436-44, 2015");
  assert.equal(p.name, "Nature");
  assert.equal(p.hasVolume, true);
  assert.equal(venues.prepare("Advances in neural information processing systems 36, 46595-46623, 2023").plain,
    "Advances in neural information processing systems");
  assert.equal(venues.prepare("ISCA 2014 42 (3), 361-372, 2014").name, "ISCA");
  const t = venues.prepare("10th USENIX symposium on operating systems design and implementation (OSDI …, 2012");
  assert.equal(t.truncated, true);
  assert.equal(t.plain, "10th USENIX symposium on operating systems design and implementation");
  assert.equal(venues.prepare("ICLR 2022 [arXiv preprint arXiv:2110.11309], 2021").name, "ICLR");
  assert.equal(venues.prepare("Computer Vision and Pattern Recognition (CVPR), 2022, 2022").plain, "Computer Vision and Pattern Recognition");
});

test("the audit's headline bugs stay fixed", () => {
  // CVPR was badged CCF-C (the ICPR/PR tie) in the old matcher
  for (const s of [
    "Proceedings of the IEEE conference on computer vision and pattern recognition, 770-778, 2016",
    "Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition, 2023",
    "Proceedings of the IEEE Conference on Computer Vision and Pattern …, 2019",
    "Computer Vision and Pattern Recognition (CVPR), 2022, 2022"
  ]) assert.equal(brief(s), "CCF A CVPR · CORE A* CVPR", s);
  // every unrelated "IEEE …" string used to inherit 'Proceedings of the IEEE' = CCF-A
  for (const s of [
    "IEEE Access 8, 123456-123478", "IEEE Sensors Journal 20 (5), 2000-2010",
    "IEEE Transactions on Industrial Electronics 65 (3), 1-10", "IEEE Transactions on Power Systems 33 (1), 1-9",
    "IEEE Photonics Technology Letters 30 (2), 1-4", "Audio, Speech, and Language Processing, IEEE Transactions on 20, 14-22, 2012".replace("Audio", "Video")
  ]) assert.equal(brief(s), "", s);
  // "machine learning" inside another name used to give it ICML's tier
  for (const s of ["Coursera: Neural networks for machine learning, 2012", "Transactions on machine learning research, 2023", "Foundations and Trends in Machine Learning 4 (1), 1-106", "Learning in graphical models, 355-368, 1998"]) {
    assert.equal(brief(s), "", s);
  }
  // abbreviations that are ordinary words / tech-report numbers
  for (const s of ["Technical Report CRG-TR-96-1, University of Toronto, 1996", "Proceedings of the 1988 connectionist models summer school 1, 21-28, 1988",
    "Mass Spectrometry Reviews 25 (3), 1-30", "Health Affairs 35 (5), 1-10", "Networking and Internet Architecture"]) {
    assert.equal(brief(s), "", s);
  }
  // (BMC Bioinformatics, by contrast, really is a CCF-C journal in the 2026 list)
  assert.equal(brief("BMC Bioinformatics 20 (1), 1-12"), "CCF C BMC Bioinformatics");
  // the journal is the journal, the conference is the conference
  assert.equal(brief("Machine learning, 555-610, 1990"), "CCF B Machine Learning");
  assert.equal(brief("International conference on machine learning, 8748-8763, 2021"), "CCF A ICML · CORE A* ICML");
  assert.equal(brief("Pattern Recognition 45 (1), 1-20"), "CCF B PR");
  assert.equal(brief("Information Fusion 50, 71-91, 2019"), "", "a journal volume must not match the conference FUSION");
  assert.equal(brief("Commun. Acm 60, 84-90, 2017"), "", "not CCF-listed, and not ICC");
});

test("same name, different kind: Computer Graphics Forum is the journal, Computer Graphics International the conference", () => {
  assert.equal(brief("Computer graphics forum 33 (3), 351-360, 2014"), "CCF B CGF");
  assert.equal(brief("Computer Graphics Forum (EuroVis'13), 2013"), "CCF B CGF");
  assert.equal(brief("Computer Graphics International 2012"), "CCF C CGI · CORE C CGI");
  assert.equal(brief("Proceedings of Computer Graphics International, 2015"), "CCF C CGI · CORE C CGI");
  // a bare "Forum on …" is still a conference name
  assert.equal(brief("Forum on specification and design languages, 2012"), "CORE C FDL");
});

test("CHI proceedings carry the acronym inside the name", () => {
  for (const s of [
    "Proceedings of the 2017 chi conference on human factors in computing systems …, 2017",
    "Proceedings of the 2018 CHI Conference on Human Factors in Computing Systems …, 2018",
    "Proceedings of the CHI Conference on Human Factors in Computing Systems, 2024",
    "Proceedings of the SIGCHI conference on Human factors in computing systems …, 2007"
  ]) assert.equal(brief(s), "CCF A CHI · CORE A* CHI", s);
  assert.equal(brief("Extended Abstracts of the 2018 CHI Conference on Human Factors in Computing Systems, 2018"), "", "extended abstracts are not the main track");
  // a book of abstracts holds no full papers either (a real line); the singular is a word of names ("Abstract Interpretation"), and stays one
  assert.equal(brief("31th International Conference on Neural Information Processing (ICONIP) abstracts"), "", "an abstracts volume is not the main track");
  assert.equal(brief("Book of Abstracts of the International Conference on Machine Learning, 2019"), "");
  assert.ok(brief("International Conference on Verification, Model Checking, and Abstract Interpretation, 2019"), "VMCAI keeps its rank");
});

test("a truncated name is not claimed on one common word, nor when a complete name also fits", () => {
  // INFOCOM's "Joint Conference of the IEEE Computer and Communications Societies" is not CCS (and, see below, not CIT either)
  assert.equal(brief("Proceedings IEEE 24th Annual Joint Conference of the IEEE Computer and …, 2005"), "CCF A INFOCOM · CORE A* INFOCOM");
  // the visible words are ICSE's whole name (IEEE named twice, "Volume 1" cut off) — and also the start of SEKE's, which a name that
  // is complete in front of a volume number is not
  assert.equal(brief("2015 IEEE/ACM 37th IEEE international conference on software engineering 1 …, 2015"), "CCF A ICSE · CORE A* ICSE");
  // "Principles of …" could be PODC, PODS or POPL
  assert.equal(brief("Proceedings of the twenty-first annual symposium on Principles of …, 2002"), "");
  // but a rare lone word still identifies its venue, and ACM/IEEE order does not matter
  assert.equal(brief("Proceedings of the twenty-third international conference on architectural …, 2018"), "CCF A ASPLOS · CORE A* ASPLOS");
  assert.equal(brief("Proceedings of the 33rd ACM/IEEE International Conference on Automated …, 2018"), "CCF A ASE · CORE A* ASE");
  assert.equal(brief("Proceedings of the ACM/IEEE 42nd international conference on software …, 2020"), "CCF A ICSE · CORE A* ICSE");
});

test("joint SIG names are not read as one SIG's acronym", () => {
  // "ACM SIGMOD-SIGACT-SIGART symposium" is PODS, not SIGMOD
  assert.equal(brief("Proceedings of the twenty-fifth ACM SIGMOD-SIGACT-SIGART symposium on …, 2006"), "CCF B PODS · CORE A* PODS");
  assert.equal(brief("Proceedings of the 2005 ACM SIGMOD international conference on Management of …, 2005"), "CCF A SIGMOD · CORE A* SIGMOD");
  assert.equal(brief("Proceedings of the 44th ACM SIGPLAN Symposium on Principles of Programming …, 2017"), "CCF A POPL · CORE A* POPL");
  assert.equal(brief("Proceedings of the 35th annual ACM SIGPLAN-SIGACT symposium on Principles of …, 2008"), "CCF A POPL · CORE A* POPL");
});

test("SIGGRAPH proceedings, the SIGGRAPH newsletter, courses and a publisher's name", () => {
  // every pre-2003 SIGGRAPH paper is printed this way — cut right after "and", it is not Computer Graphics International
  assert.equal(brief("Proceedings of the 28th annual conference on Computer graphics and …, 2001"), "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  assert.equal(brief("Proceedings of the 25th annual conference on Computer graphics and interactive techniques, 1998"), "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  assert.equal(brief("ACM SIGGRAPH 2003 Papers, 376-381, 2003"), "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  assert.equal(brief("Acm Siggraph 2011 Papers, 1-12, 2011"), "CCF A SIGGRAPH · CORE A* SIGGRAPH", "Scholar sometimes title-cases the acronym");
  assert.equal(brief("ACM SIGGRAPH Asia 2010 papers, 1-10, 2010"), "CORE A* SiggraphA");
  assert.equal(brief("ACM SIGGRAPH computer graphics 25 (4), 285-288, 1991"), "", "the SIGGRAPH newsletter is neither the conference nor Computer Graphics Forum");
  assert.equal(brief("ACM SIGGRAPH 2005 Courses, 268-es, 2005"), "", "courses are a tutorial track");
  assert.equal(brief("Proceedings of the ACM SIGGRAPH/EUROGRAPHICS conference on Graphics hardware …, 2004"), "", "a joint-sponsor chain is not SIGGRAPH's acronym");
  assert.equal(brief("ACM SIGGRAPH/Eurographics Symposium on Computer Animation, 2010"), "CCF B SCA · CORE B SCA");
  assert.equal(brief("Computer Graphics International 2012"), "CCF C CGI · CORE C CGI");
  assert.equal(brief("Computer graphics forum 28 (3), 831-838, 2009"), "CCF B CGF");
  // a publisher is not a venue
  assert.equal(brief("ACM, 2011"), "");
  assert.equal(brief("IEEE, 2003"), "");
  assert.equal(brief("Proceedings of the IEEE 86 (11), 2278-2324, 1998"), "CCF A Proc. IEEE");
});

test("abbreviated journal names and older conference names", () => {
  assert.equal(brief("ACM Trans. Graph. 33 (4), 144:1-144:11, 2014"), "CCF A TOG");
  assert.equal(brief("IEEE Trans. Pattern Anal. Mach. Intell. 40 (1), 2018"), "CCF A TPAMI");
  assert.equal(brief("J. ACM 12, 1965"), "CCF A JACM");
  assert.equal(brief("Proceedings of the 2006 ACM/IEEE Conference on Supercomputing, 83-es, 2006"), "CCF A SC · CORE A SC");
  assert.equal(brief("SC'05: Proceedings of the 2005 ACM/IEEE Conference on Supercomputing, 11-11, 2005"), "CCF A SC · CORE A SC");
  assert.equal(brief("Proceedings of the 2007 symposium on Interactive 3D graphics and games, 167-174, 2007"), "CCF B I3D · CORE B I3DG");
});

test("CORE now fires on the strings Scholar really prints", () => {
  assert.equal(brief("Advances in neural information processing systems 36, 46595-46623, 2023"), "CCF A NeurIPS · CORE A* NeurIPS");
  assert.equal(brief("Proceedings of the 29th symposium on operating systems principles, 611-626, 2023"), "CCF A SOSP · CORE A* SOSP");
  assert.equal(brief("Proceedings of the 2018 International Conference on Management of Data, 601-613, 2018"), "CCF A SIGMOD · CORE A* SIGMOD");
  assert.equal(brief("Proceedings of the AAAI Conference on Artificial Intelligence 34 (05), 7464-7471, 2020"), "CCF A AAAI · CORE A* AAAI");
  assert.equal(brief("10th USENIX symposium on operating systems design and implementation (OSDI …, 2012"), "CCF A OSDI · CORE A* OSDI");
});

test("acronym forms: leading, one-word, acronym+year, parenthesised", () => {
  assert.equal(brief("ISCA 2014 42 (3), 361-372, 2014"), "CCF A ISCA · CORE A* ISCA");
  assert.equal(brief("Osdi 8 (4), 7, 2008"), "CCF A OSDI · CORE A* OSDI");
  assert.equal(brief("Ndss, 2011"), "CCF A NDSS · CORE A* NDSS");
  assert.equal(brief("NDSS 5, 3-4, 2005"), "CCF A NDSS · CORE A* NDSS");
  assert.equal(brief("EMNLP 2015 [arXiv preprint arXiv:1508.04025], 1412–1421, 2015"), "CCF B EMNLP · CORE A* EMNLP");
  assert.equal(brief("30th USENIX security symposium (USENIX Security 21), 2633-2650, 2021"), "CCF A USENIX Security · CORE A* USENIX-Security");
  assert.equal(brief("2005 IEEE Symposium on Security and Privacy (S&P'05), 226-241, 2005"), "CCF A S&P · CORE A* SP");
  assert.equal(brief("IEEE INFOCOM 2004 4, 2253-2262, 2004"), "CCF A INFOCOM · CORE A* INFOCOM");
});

test("truncated names resolve only when unambiguous", () => {
  assert.equal(brief("Proceedings of the 14th ACM conference on Computer and communications …, 2007"), "CCF A CCS · CORE A* CCS");
  assert.equal(brief("Proceedings of the 2016 ACM SIGSAC conference on computer and communications …, 2016"), "CCF A CCS · CORE A* CCS");
  assert.equal(brief("Proceedings of the 2019 Conference of the North American Chapter of the …, 2019"), "CCF B NAACL · CORE A NAACL");
  assert.equal(brief("Proceedings of the 2012 joint conference on empirical methods in natural …, 2012"), "CCF B EMNLP · CORE A* EMNLP");
  assert.equal(brief("Proceedings of the 3rd international symposium on Information processing in …, 2004"), "CCF B IPSN", "'in' ≠ 'and': not IPMU");
  assert.equal(brief("Journal of Machine Learning…, 2008"), "CCF A JMLR");
  // visible text too generic to know which symposium: stay silent
  assert.equal(brief("Proceedings of the 44th Annual IEEE/ACM international symposium on …, 2011"), "");
  assert.equal(brief("Proceedings of the 4th…, 2007"), "");
  // …but not when the event words in front of the one word left (here "annual international symposium on computer") begin exactly one
  // venue's name that calls itself annual: that is ISCA (see the test on event words below)
  assert.equal(brief("Proceedings of the 40th Annual International Symposium on Computer …, 2013"), "CCF A ISCA · CORE A* ISCA");
});

test("ties are broken by the event word, and by the organisation named in the string", () => {
  assert.equal(brief("Proceedings of the 2017 symposium on cloud computing, 445-451, 2017"), "CCF B SoCC", "symposium, not the JCC conference — and not CORE's IEEE conference on Cloud Computing either");
  assert.equal(brief("Proceedings of the 5th ACM conference on Electronic commerce, 102-111, 2004"), "CORE A* EC", "ACM EC, not ICEC");
  assert.equal(brief("NSDI"), "CCF A NSDI");
  assert.equal(brief("8th USENIX Symposium on Networked Systems Design and Implementation (NSDI 11), 2011"), "CCF A NSDI", "CORE does not rank NSDI; USENIX is not an acronym");
});

test("journals: transactions, reversed order, proceedings-of", () => {
  assert.equal(brief("IEEE Transactions on Pattern Analysis and Machine Intelligence 39 (6), 1137-1149"), "CCF A TPAMI");
  assert.equal(brief("Audio, Speech, and Language Processing, IEEE Transactions on 20, 14-22, 2012"), "CCF B TASLP");
  assert.equal(brief("Proceedings of the IEEE 105 (9), 1666-1704, 2017"), "CCF A Proc. IEEE");
  assert.equal(brief("ACM Transactions on Information and System Security (TISSEC) 10 (4), 1-26, 2008"), "CCF B TOPS");
  assert.equal(brief("Neural computation 18 (7), 1527-1554, 2006"), "CCF B Neural Computation");
});

test("secondary tracks get no badge, unless the venue's own name says so", () => {
  for (const s of [
    "Findings of the Association for Computational Linguistics: ACL 2023, 1-15",
    "NeurIPS 2023 Workshop on Foundation Models for Decision Making",
    "Proceedings of the ACM SIGCOMM 2018 Conference on Posters and Demos",
    "2nd USENIX workshop on hot topics in cloud computing (HotCloud 10), 2010",
    "Extended Abstracts of the 2019 CHI Conference on Human Factors in Computing Systems",
    "ACL System Demonstrations, 55–60, 2014",
    "Proceedings of the CoNLL 2017 Shared Task: Multilingual Parsing from Raw …, 2017"
  ]) assert.equal(brief(s), "", s);
  assert.equal(resolver.resolve("Findings of the Association for Computational Linguistics: ACL 2023").secondary, "finding");
  assert.equal(brief("Proceedings of the 11th ACM Workshop on Hot Topics in Networks, 31-36, 2012"), "CCF C HotNets");
});

test("renamed venues match their former names and abbreviations (from the catalogue's own notes)", () => {
  assert.match(brief("IEEE Virtual Reality, 2019"), /^CCF A VR/, "VR was 'IEEE Virtual Reality'");
  assert.match(brief("International World Wide Web Conference"), /^CCF A WWW/);
  assert.match(brief("USENIX Annual Technical Conference, 2018"), /CCF A ACM SIGOPS ATC/);
  assert.match(brief("USENIX ATC 2019"), /CCF A ACM SIGOPS ATC/, "former abbreviation");
});

test("preprints, books and report series are never badged", () => {
  for (const s of ["arXiv preprint arXiv:1503.02531, 2015", "Cambridge: Cambridge University Press, 2008", "https://github.com/facebookresearch/Detectron, 2018", "", "Cited on 14 (8), 2, 2012"]) {
    assert.equal(brief(s), "", s);
  }
});

test("every alias points at a real dataset row", () => {
  for (const a of aliases) {
    if (a.shadow) { assert.ok(a.shadow.length && a.shadow.every((x) => /^[A-Za-z][A-Za-z0-9-]{2,14}$/.test(typeof x === "string" ? x : x.acronym)), "shadow acronyms"); continue; }   // (an unranked event: no row to point at)
    if (a.periodicals || a.issued) continue;          // (on neither list: tested by itself)
    if (a.ccf) {
      const kind = a.kind || "C";
      const hit = ccf.venues.filter((v) => v.kind === kind && venues.squash(v.abbr || v.name) === venues.squash(a.ccf) && (!a.ccfTier || v.tier === a.ccfTier) && (!a.ccfName || v.name === a.ccfName));
      assert.ok(hit.length, `CCF row not found for alias ${JSON.stringify(a.ccf)} (${kind})`);
    }
    if (a.core) {
      const hit = core.venues.filter((v) => venues.squash(v.acronym) === venues.squash(a.core) && (!a.coreRank || v.rank === a.coreRank) && (!a.coreName || v.name === a.coreName));
      assert.ok(hit.length, `CORE row not found for alias ${JSON.stringify(a.core)}`);
    }
    assert.ok(a.ccf || a.core, "alias needs a target");
    assert.ok((a.names && a.names.length) || a.noBareAcronym || (a.abbrs && a.abbrs.length) || (a.volumeAcronyms && a.volumeAcronyms.length) || (a.former && a.former.length) || (a.exact && a.exact.length) || (a.literal && a.literal.length) || (a.also && a.also.length) || (a.fullOnly && a.fullOnly.length) || (a.volume && a.volume.length) || (a.uncut && a.uncut.length) || (a.starts && a.starts.length) || a.trackVolume === true || (Array.isArray(a.edition) && a.edition.length >= 2) || (Array.isArray(a.volumeYear) && a.volumeYear.length === 2) || ([].concat(a.reach).length > 0 && [].concat(a.reach).every((w) => typeof w === "string" && /^[a-z]+$/i.test(w))));
  }
});

test("snapshot: every venue string in the real-profile corpora", () => {
  const corpora = {};
  for (const f of ["hinton", "kaiming-he", "ion-stoica"]) {
    corpora[f] = JSON.parse(fs.readFileSync(path.join(FIX, "profiles", f + ".json"), "utf8")).rows.map((r) => r[1]);
  }
  const extra = JSON.parse(fs.readFileSync(path.join(FIX, "venues.json"), "utf8"));
  for (const [k, v] of Object.entries(extra)) if (!k.startsWith("_")) corpora[k] = v;
  const actual = {};
  for (const list of Object.values(corpora)) for (const raw of list) actual[raw] = brief(raw);
  const file = path.join(FIX, "venues.expected.json");
  if (process.env.UPDATE_SNAPSHOTS) {
    const sorted = Object.fromEntries(Object.entries(actual).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(file, JSON.stringify(sorted, null, 1) + "\n");
    return;
  }
  // a missing snapshot must never silently disable the regression guard
  assert.ok(fs.existsSync(file), "test/fixtures/venues.expected.json is missing — restore it from git (or review the output and run `npm run test:update`)");
  const expected = JSON.parse(fs.readFileSync(file, "utf8"));
  const diffs = [];
  for (const raw of Object.keys(actual)) {
    if (!(raw in expected)) diffs.push(`new     ${JSON.stringify(raw)} -> ${JSON.stringify(actual[raw])}`);
    else if (expected[raw] !== actual[raw]) diffs.push(`changed ${JSON.stringify(raw)}\n          was: ${JSON.stringify(expected[raw])}\n          now: ${JSON.stringify(actual[raw])}`);
  }
  for (const raw of Object.keys(expected)) if (!(raw in actual)) diffs.push(`gone    ${JSON.stringify(raw)}`);
  assert.equal(diffs.length, 0, "venue results changed (review, then run `npm run test:update`):\n" + diffs.slice(0, 40).join("\n"));
});

// test/fixtures/springer-conferences.json: the 2,264 conferences of Springer's volumes since 2016 by the names and acronyms Springer gives them, which are what Scholar prints for their papers
// (scripts/links/names.mjs --write). Each has the ranks its line gets and, where they differ, those of the line with the acronym behind the name. Most are on neither list: a rank is as wrong there
// as a missing one is at the others.
test("snapshot: the conferences of Springer's volumes, by the names Springer gives them", () => {
  const file = path.join(FIX, "springer-conferences.json"), rows = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(rows.length > 2200, `${rows.length} conferences`);
  const now = rows.map(([name, acronym]) => { const a = brief(`${name}, 100-115, 2021`), b = acronym ? brief(`${name} (${acronym}), 100-115, 2021`) : a; return a === b ? [name, acronym, a] : [name, acronym, a, b]; });
  if (process.env.UPDATE_SNAPSHOTS) { fs.writeFileSync(file, "[\n" + now.map((r) => " " + JSON.stringify(r)).join(",\n") + "\n]\n"); return; }
  const diffs = now.filter((r, i) => JSON.stringify(r) !== JSON.stringify(rows[i])).map((r) => `${r[0]} (${r[1]}): ${JSON.stringify(rows.find((x) => x[0] === r[0] && x[1] === r[1]).slice(2))} -> ${JSON.stringify(r.slice(2))}`);
  assert.equal(diffs.length, 0, "results changed (review, then run `npm run test:update`):\n" + diffs.slice(0, 40).join("\n"));
});

// Scholar's own DOM prints truncated venues as "… California …, 2009" (a no-break space
// before the ellipsis), which the plain-space fixtures did not show until the live page was checked.
test("no-break spaces (as in Scholar's DOM) change nothing", () => {
  const strings = Object.keys(JSON.parse(fs.readFileSync(path.join(FIX, "venues.expected.json"), "utf8")));
  const fresh = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases });
  const key = (r) => JSON.stringify([r.ccf && [r.ccf.tier, r.ccf.name], r.core && [r.core.rank, r.core.name], r.secondary]);
  const bad = [];
  for (const s of strings) {
    const plain = key(fresh.resolve(s));
    for (const variant of [s.replace(/ …/g, " …"), s.replace(/ /g, " "), s.replace(/ /g, " ")]) {
      if (key(fresh.resolve(variant)) !== plain) bad.push(JSON.stringify(variant));
    }
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test("resolving is fast enough for large profiles", () => {
  const strings = Object.keys(JSON.parse(fs.readFileSync(path.join(FIX, "venues.expected.json"), "utf8")));
  const fresh = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases });
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) for (const s of strings) fresh.resolve(s + " ".repeat(i));   // defeat the cache
  const ms = Date.now() - t0;
  assert.ok(ms < (1000 + 0.25 * strings.length * 3) * slowdown(), `resolved ${strings.length * 3} strings in ${ms} ms`);   // (about 0.05 ms each when alone, more when the other test files run beside it; the budget grows with the corpora)
});

test("NeurIPS Datasets and Benchmarks Track is NeurIPS, in every spelling Scholar prints", () => {
  const A = "CCF A NeurIPS · CORE A* NeurIPS";
  for (const s of [
    "NeurIPS 2025 Datasets and Benchmarks Track",                       // seen on a real profile
    "NeurIPS Datasets and Benchmarks Track, 2024", "NeurIPS Datasets and Benchmarks", "NeurIPS Track on Datasets and Benchmarks",
    "NIPS Datasets and Benchmarks Track", "NeurIPS Datasets and Benchmarks Track (Round 2)", "NeurIPS D&B Track",
    "Advances in Neural Information Processing Systems 36, 2023 (Datasets and Benchmarks Track)",
    "Advances in Neural Information Processing Systems 35, 2022 - Datasets and Benchmarks",
    "Neural Information Processing Systems Datasets; Benchmarks Track, 2023",
    "Thirty-fifth Conference on Neural Information Processing Systems Datasets and Benchmarks Track (Round 2)",
    "The Thirty-eight Conference on Neural Information Processing Systems Datasets and Benchmarks Track, 2024"
  ]) assert.equal(brief(s), A, s);
  // the phrase is only dropped, never trusted on its own: a workshop on the subject or a title that says it is not NeurIPS
  for (const s of ["NeurIPS 2025 Workshop on Datasets and Benchmarks", "Workshop on Datasets and Benchmarks for Foo", "Datasets and Benchmarks for Deep Learning", "Datasets and Benchmarks Track"]) {
    assert.equal(brief(s), "", s);
  }
});

test("a dropped 'h' in a spelled-out ordinal does not hide the conference (Thirty-eight / Thirty-nine)", () => {
  const A = "CCF A NeurIPS · CORE A* NeurIPS";
  assert.equal(brief("The Thirty-eight Conference on Neural Information Processing Systems"), A);
  assert.equal(brief("The Thirty-nine Conference on Neural Information Processing Systems"), A);
  assert.equal(brief("The Thirty-eighth Conference on Neural Information Processing Systems"), A);
  assert.equal(brief("Thirty-seventh AAAI Conference on Artificial Intelligence"), brief("AAAI Conference on Artificial Intelligence"));
  // the typo rule only reads "eight" / "nine" after a tens word; a lone "Eight" stays a word of the name
  assert.equal(brief("Eight Conference on Neural Information Processing Systems"), "");
});

test("tracks that are not a conference's main proceedings get no badge: tiny papers, blog posts, symposium series, competitions, sister conferences, journal-first", () => {
  for (const s of [
    "ICLR 2025 Blogpost Track", "ICLR 2024 Tiny Papers Track", "The Twelfth International Conference on Learning Representations (Tiny Papers)",
    "NeurIPS 2024 Creative AI Track", "NeurIPS 2023 Competition Track", "AAAI Spring Symposium Series", "Proceedings of the AAAI Symposium Series 2 (1), 2023",
    "AAAI 2024 Fall Symposium", "IJCAI 2023 Sister Conferences Track", "IJCAI 2023 Journal Track", "ICSE 2024 Journal-First Papers"
  ]) assert.equal(brief(s), "", s);
  // …while the main conferences and the main-conference tracks keep theirs
  for (const s of [
    "Proceedings of the AAAI Conference on Artificial Intelligence 37 (13), 2023", "ICLR 2025", "NeurIPS 2025 Datasets and Benchmarks Track", "ICML 2024 Position Paper Track",
    "Proceedings of the Thirty-Second International Joint Conference on Artificial Intelligence, 2023"
  ]) assert.notEqual(brief(s), "", s);
});

test("an organisation word before the acronym is not part of it ('ACM CCS 2023'), and a PMLR volume tail is not a venue", () => {
  assert.equal(brief("ACM CCS 2023"), "CCF A CCS · CORE A* CCS");
  assert.equal(brief("ACM SIGMOD 2024"), "CCF A SIGMOD · CORE A* SIGMOD");
  assert.equal(brief("IEEE INFOCOM 2020"), "CCF A INFOCOM · CORE A* INFOCOM");
  assert.equal(brief("IEEE/ACM ASE 2023"), "CCF A ASE · CORE A* ASE");
  for (const s of ["ACM", "IEEE", "IEEE 2020", "ACM Press 2019", "IEEE Access"]) assert.equal(brief(s), "", s);
  const icml = "CCF A ICML · CORE A* ICML";
  assert.equal(brief("Proceedings of the 41st International Conference on Machine Learning, PMLR 235:12345-12367"), icml);
  assert.equal(brief("International Conference on Machine Learning, PMLR, 2023"), icml);
  assert.equal(brief("Proceedings of Machine Learning Research"), "", "the series itself is not a venue");
});

test("'Proceedings of the ACM Web Conference 2024' is WWW", () => {
  for (const s of ["Proceedings of the ACM Web Conference 2024", "Proceedings of the ACM Web Conference 2023, 123-134", "The ACM Web Conference 2022", "The Web Conference", "WWW 2025"]) {
    assert.equal(brief(s), "CCF A WWW · CORE A* WWW", s);
  }
});

test("a publisher with only a year, an ordinal or the cut is no venue (Scholar's search results print 'Advances in neural …', '2023 IEEE 39th …'): not Proceedings of the IEEE", () => {
  // read on the live search page of 2026-10-13: "2023 IEEE 39th …, 2023" was badged CCF A as the journal Proceedings of the IEEE
  for (const s of ["2023 IEEE 39th …, 2023", "2019 IEEE …", "2019 IEEE …, 2019", "IEEE 39th …", "2019 IEEE", "The 39th IEEE …", "2019 IEEE/IEEE …", "2019 ACM …", "ACM 2019", "2020 SIAM …, 2020", "2019 USENIX …"]) assert.equal(brief(s), "", s);
  // the journals that are literally titled that way still are — with their volume; a CUT "Proceedings of the IEEE …" is the start of a conference of the IEEE (CVPR, ICCV …)
  assert.equal(brief("Proceedings of the IEEE 108 (3), 2020"), "CCF A Proc. IEEE");
  assert.equal(brief("Proceedings of the IEEE …, 2016"), "");
  assert.equal(brief("Proceedings of the IEEE conference on computer vision and pattern recognition, 2016"), "CCF A CVPR · CORE A* CVPR");
  assert.equal(brief("Proceedings of the IEEE, 1-17, 2014"), "CCF A Proc. IEEE");
  // and a conference of the IEEE that says what it is is its own
  assert.equal(brief("2023 IEEE 39th International Conference on Data Engineering (ICDE), 2023"), "CCF A ICDE · CORE A* ICDE");
});

test("a bare publisher is not a venue: the ACL Anthology's publisher name, AAAI Press, NIPS Foundation", () => {
  // seen on a real profile: a NAACL paper printed as just "Association for Computational Linguistics, 2013" (it was badged ACL)
  for (const s of ["Association for Computational Linguistics, 2013", "Association for Computational Linguistics", "The Association for Computational Linguistics, 2015",
    "Association for Computational Linguistics, 175-186, 2019", "AAAI Press, 2015", "AAAI Press, 1233-1239, 2012", "NIPS Foundation, 2015"]) assert.equal(brief(s), "", s);
  // …but the same words with an acronym, or as the conference they name, still are
  assert.equal(brief("Association for Computational Linguistics (ACL 2016)"), "CCF A ACL · CORE A* ACL");
  assert.equal(brief("ACL, 2017"), "CCF A ACL · CORE A* ACL");
  assert.equal(brief("Annual Meeting of the Association for Computational Linguistics, 2019"), "CCF A ACL · CORE A* ACL");
  assert.equal(brief("Proceedings of the AAAI Conference on Artificial Intelligence 32 (1), 2018"), "CCF A AAAI · CORE A* AAAI");
});

test("a special interest group's magazine is not its conference: SIGMOD Record, SIGKDD Explorations, SIGPLAN Notices, SIGIR Forum", () => {
  // real strings from database and data-mining profiles; "Sigmod" in title case used to slip through as the SIGMOD conference
  for (const s of ["ACM SIGMOD Record 29 (2), 1-12, 2000", "ACM Sigmod Record 27 (2), 13-24, 1998", "SIGMOD Record 31 (4), 2002", "ACM SIGMoD record 28 (2), 61-72, 1999",
    "ACM SIGKDD Explorations Newsletter 14 (2), 20-28, 2013", "SIGKDD Explorations 6 (1), 2004", "ACM SIGPLAN Notices 40 (6), 15-26, 2005", "ACM SIGIR Forum 45 (1), 2011",
    "ACM SIGecom Exchanges 10 (1), 2011"]) assert.equal(brief(s), "", s);
  // the conferences themselves, with the same words around them, still match
  assert.equal(brief("Proceedings of the 2007 ACM SIGMOD international conference on Management of data, 2007"), "CCF A SIGMOD · CORE A* SIGMOD");
  assert.equal(brief("ACM SIGMOD 2024"), "CCF A SIGMOD · CORE A* SIGMOD");
});

test("one or two plain words are a field, not a conference: 'Data mining' (a book chapter) is not ICDM — unless the name really is those words", () => {
  for (const s of ["Data mining, 39-82, 2012", "Data Mining, 2012", "Software engineering, 2012", "Computer vision, 2010"]) assert.equal(brief(s), "", s);
  assert.equal(brief("Pacific Graphics, 2010"), "CCF B PG", "a curated alias that is just those words");
  assert.equal(brief("ACM Multimedia, 307-316, 2006"), "CCF A ACM MM · CORE A* ACMMM", "an organisation word is evidence enough");
  assert.equal(brief("Machine learning 37 (2), 183-233, 1999"), "CCF B Machine Learning", "the journal of that name");
  assert.equal(brief("IEEE International Conference on Data Mining, 2008"), "CCF B ICDM · CORE A* ICDM");
  assert.equal(brief("Proceedings of the 3rd ACM SIGCOMM Conference on Internet Measurement, 91-100, 2003"), "CCF B IMC · CORE A IMC", "a known acronym dropped from the name still leaves a name");
});

test("KDD and SIGKDD are one venue in both lists; ECML, PKDD and ECML PKDD likewise", () => {
  for (const s of ["KDD 2014, 1286-1295, 2014", "SIGKDD 2014", "KDD, 2013", "Proceedings of the 15th ACM SIGKDD international conference on Knowledge discovery and data mining, 2009"]) {
    assert.equal(brief(s), "CCF A SIGKDD · CORE A* KDD", s);
  }
  const ecml = "CCF B ECML-PKDD · CORE A ECML PKDD";
  for (const s of ["ECML, 454-465, 2007", "ECML PKDD 2010, 274-290, 2010", "PKDD 2003, 2003", "ECML-PKDD 2021", "European Conference on Machine Learning, 2005",
    "Joint European Conference on Machine Learning and Knowledge Discovery in Databases, 2008"]) assert.equal(brief(s), ecml, s);
});

test("Scholar's cut-off name that goes on as a venue with the string's own event word: '… Conference on Distributed Computing …' is ICDCS, not the symposium DISC", () => {
  // (the cut string fits ICDCS, DCOSS and ICDCN alike: nothing is claimed — and above all not the symposium DISC)
  assert.equal(brief("Proceedings of 16th International Conference on Distributed Computing …, 1996"), "", "DISC is a symposium; ICDCS, DCOSS and ICDCN are conferences whose names go on");
  assert.equal(brief("Proceedings of the 20th International Conference on Distributed Computing …, 2019"), "", "ICDCN's real title, cut at 76 characters");
  // a complete name followed by a cut stays what it is
  assert.equal(brief("Proceedings of the 28th international conference on Software engineering …, 2006"), "CCF A ICSE · CORE A* ICSE");
  assert.equal(brief("Proceedings of the SIGCHI conference on human factors in computing systems …, 2010"), "CCF A CHI · CORE A* CHI");
  assert.equal(brief("Proceedings of the ACM SIGOPS 22nd symposium on Operating systems principles …, 2009"), "CCF A SOSP · CORE A* SOSP");
});

test("a cut-off name with one common word left is read through the event words in front of it: '… annual international symposium on computer …' is ISCA", () => {
  const isca = "CCF A ISCA · CORE A* ISCA";
  for (const s of ["Proceedings of the 44th annual international symposium on computer …, 2017", "Proceedings of the 25th annual international symposium on Computer …, 1998",
    "Proceedings of the 50th annual international symposium on computer …, 2023"]) assert.equal(brief(s), isca, s);
  // without "annual" the same words fit several venues (IFIP Performance, …): nothing is claimed
  assert.equal(brief("Proceedings of the 3rd international symposium on Computer …, 1990"), "");
  // never when the event words say something else: a conference on computers is not the symposium
  assert.equal(brief("IEEE conference on computer …, 2010"), "");
  // and one venue, not "any of the same rating": 'Principles of …' fits PODC and POPL alike
  assert.equal(brief("Proceedings of the twenty-first annual symposium on Principles of …, 2002"), "");
});

test("'Annual International Conference on the Theory and Applications of …' is EUROCRYPT (the annual one), the same without 'annual' is not claimed", () => {
  for (const s of ["Annual International Conference on the Theory and Applications of …, 2010", "annual international conference on the theory and applications of …, 2011"]) {
    assert.equal(brief(s), "CCF A EUROCRYPT · CORE A* EuroCrypt", s);
  }
  assert.equal(brief("International Conference on the Theory and Applications of …, 2005"), "");
});

test("USENIX ATC's 'General Track' is its main program; the AAAI conference on Human Computation is HCOMP, not AAAI (the lists disagree, the name wins)", () => {
  assert.equal(brief("USENIX ATC, General Track, 263-276, 2000"), "CCF A ACM SIGOPS ATC · CORE A USENIX");
  assert.equal(brief("USENIX Annual Technical Conference, General Track, 2004"), "CCF A ACM SIGOPS ATC · CORE A USENIX");
  assert.equal(brief("Proceedings of the AAAI Conference on Human Computation and Crowdsourcing 7 …, 2019"), "CORE B HCOMP", "CCF does not list HCOMP; it must not call it AAAI");
  assert.equal(brief("Proceedings of the AAAI Conference on Artificial Intelligence 32 (1), 2018"), "CCF A AAAI · CORE A* AAAI");
  assert.equal(brief("Tenth International AAAI Conference on Web and Social Media, 2016"), "CCF B ICWSM · CORE A ICWSM");
  // two acronyms for one venue are not a disagreement
  assert.equal(brief("Proceedings of the 15th ACM SIGKDD international conference on Knowledge discovery and data mining, 2009"), "CCF A SIGKDD · CORE A* KDD");
});

test("the ACM Digital Library's citation form names the event whatever follows: 'SC18: International Conference for …' is SC", () => {
  const sc = "CCF A SC · CORE A SC";
  for (const s of ["SC18: International Conference for High Performance Computing, Networking …, 2018", "SC20: International Conference for High Performance Computing, Networking …, 2020",
    "SC11: Proceedings of 2011 International Conference for High Performance Computing, Networking, Storage and Analysis, 2011",
    "SC'18: International Conference for High Performance Computing, Networking, Storage and Analysis, 2018", "SC '19: Proceedings of the International Conference for High Performance Computing, Networking, Storage and Analysis, 2019"]) {
    assert.equal(brief(s), sc, s);
  }
  assert.equal(brief("ICSE '06: Proceedings of the 28th international conference on Software engineering, 2006"), "CCF A ICSE · CORE A* ICSE");
  // (the start is SC's own: no other venue says "International Conference for High Performance Computing"; 6 strings of the real profiles — aliases.js `starts`)
  assert.equal(brief("Proceedings of the international conference for high performance computing …, 2021"), sc);
  assert.equal(brief("Proceedings of the international conference on high performance computing …, 2021"), "", "no acronym, and the visible words fit several venues");
});

test("ICSM is the old name of ICSME", () => {
  for (const s of ["International Conference on Software Maintenance, 2003. ICSM 2003 …, 2003", "ICSM 2008, 2008", "IEEE International Conference on Software Maintenance and Evolution (ICSME), 2014"]) {
    assert.equal(brief(s), "CCF B ICSME · CORE A ICSME", s);
  }
});

// ---- found on eight more real profiles (multimedia, speech, design automation, wireless, graphics): the five wrong badges first

test("'Joint' says what kind of event it is: '… Annual Joint Conference of the IEEE Computer and …' is INFOCOM, not the IEEE Computer and Information Technology conference", () => {
  const infocom = "CCF A INFOCOM · CORE A* INFOCOM";
  for (const s of ["Proceedings. Twenty-First Annual Joint Conference of the IEEE Computer and …, 2002",
    "IEEE INFOCOM 2003. Twenty-second Annual Joint Conference of the IEEE Computer and Communications Societies, 2003",
    "Twenty-First Annual Joint Conference of the IEEE Computer and Communications Societies, 2002"]) assert.equal(brief(s), infocom, s);
  // the conference that really is about computers and information technology is still CIT, and its cut-off name is not INFOCOM
  assert.equal(brief("2012 IEEE 12th International Conference on Computer and Information Technology, 2012"), "CORE C CIT");
  assert.equal(brief("Proceedings of the IEEE International Conference on Computer and …, 2010"), "CORE C CIT");
  // a venue that is not called joint is not what a "joint" string cut short means; the official names that are printed without the word still match
  assert.equal(brief("Proceedings of the 16th Conference on Autonomous Agents and MultiAgent …, 2017"), "CCF B AAMAS · CORE A AAMAS");
  assert.equal(brief("Proceedings of the 29th ACM Joint Meeting on European Software Engineering …, 2021"), "CCF A FSE · CORE A* FSE");
});

test("IEEE's High Performance symposia: a cut-off '13th IEEE International Symposium on High performance …' is HPCA or HPDC, so no badge", () => {
  assert.equal(brief("Proceedings. 13th IEEE International Symposium on High performance …, 2004"), "");
  assert.equal(brief("Proceedings of the 13th IEEE International Symposium on High Performance Distributed Computing, 2004"), "CCF A HPDC · CORE A HPDC");
  assert.equal(brief("Proceedings of the 19th ACM International Symposium on High Performance Distributed Computing, 2010"), "CCF A HPDC · CORE A HPDC");
  assert.equal(brief("2017 IEEE International Symposium on High Performance Computer Architecture (HPCA), 2017"), "CCF A HPCA · CORE A* HPCA");
});

test("a month is a whole word: 'Journal of Marketing' is not 'Journal of' (and so not the Journal of the ACM), a trailing 'Dec. 2010' still goes", () => {
  assert.equal(brief("Journal of Marketing"), "");
  assert.equal(brief("Journal of Marketing 80 (3), 1-20, 2016"), "");
  assert.equal(brief("International Journal of Marketing"), "");
  assert.equal(brief("Journal of the ACM 56 (3), Dec. 2009"), "CCF A JACM");
  assert.equal(brief("Journal of the ACM, December 2009"), "CCF A JACM");
  assert.equal(brief("SIGCOMM, Sept. 2008"), "CCF A SIGCOMM · CORE A* SIGCOMM");
});

test("a one-word string that is an English word or a journal's whole name is not the conference of that acronym unless it is written in capitals", () => {
  for (const w of ["Crisis", "Fast", "Spin", "Image", "Cluster", "Wine", "Group", "mAbs"]) assert.equal(brief(w), "", w);
  for (const w of ["FAST", "NDSS", "Ndss"]) assert.notEqual(brief(w), "", w);
  assert.equal(brief("Interact 1, 593-601, 2001"), "CCF C INTERACT · CORE B Interact");
  assert.equal(brief("date 2, 1138, 2002"), "CCF B DATE · CORE A DATE");
});

test("no shadow acronym is the abbreviation of a ranked venue (it would silence it)", () => {
  const abbr = new Set([...ccf.venues.map((v) => venues.squash(v.abbr || "")), ...core.venues.map((v) => venues.squash(v.acronym || ""))]);
  for (const a of aliases) for (const x of a.shadow || []) if (typeof x === "string") assert.ok(!abbr.has(venues.squash(x)), `${x} is a ranked venue's abbreviation (give it a "with" word)`);
});

test("an unranked event named by its own acronym gets no badge from the ranked venue whose name boils down to the same words (aliases.js `shadow`)", () => {
  for (const x of [
    "IEEE International Conference on Computer and Communications (ICCC)",   // not INFOCOM
    "International Congress on Image and Signal Processing (CISP)",          // not ICISP
    "IEEE Region 10 Symposium (TENSYMP)",                                    // not TENCON
    "International Conference on Computer and Information Technology (ICCIT)"
  ]) assert.equal(brief(x), "", x);
  // the ranked venues themselves, with and without their own acronym
  assert.equal(brief("2022 IEEE International Conference on Joint Cloud Computing (JCC), 79-88, 2022"), "CCF C JCC");   // two real rows of the corpora: CCF's own JCC, not IEEE CLOUD
  assert.equal(brief("International Conference on Computational Creativity (ICCC)"), "CORE C ICCC");
  assert.equal(brief("IEEE Region 10 Conference (TENCON)"), "CORE C Tencon");
  assert.equal(brief("IEEE Conference on Computer Communications (INFOCOM)"), "CCF A INFOCOM · CORE A* INFOCOM");
  assert.equal(brief("International Conference on Image and Signal Processing (ICISP)"), "CORE C ICISP");
});

test("an unranked event's acronym inside the name shadows it too: the Iranian ISCISC is not Inscrypt, though its name is Inscrypt's with 'ISC' in it", () => {
  // (two real rows of test/fixtures/real-titles.txt, badged CCF C Inscrypt before: a shadow counted an acronym in front or in a parenthesis only)
  assert.equal(brief("2012 9th International ISC Conference on Information Security and Cryptology"), "");
  assert.equal(brief("2014 11th International ISC Conference on Information Security and Cryptology"), "");
  assert.equal(brief("2013 10th International ISC Conference on Information Security and Cryptology (ISCISC)"), "");
  // Inscrypt itself, and the Information Security Conference (ISC) of Springer's series, keep theirs
  assert.equal(brief("International Conference on Information Security and Cryptology, 2018"), "", "Springer's records have the name for 11 volumes of Inscrypt and 10 of ICISC, Seoul's");
  assert.equal(brief("International Conference on Information Security and Cryptology (Inscrypt), 2018"), "CCF C Inscrypt");
  assert.equal(brief("International Conference on Information Security and Cryptology (ICISC), 2018"), "");
  assert.equal(brief("Information Security and Cryptology: 15th International Conference, Inscrypt 2019"), "CCF C Inscrypt");
  assert.match(brief("Information Security: 23rd International Conference, ISC 2020, Bali, Indonesia"), /^CCF C ISC/);
});

test("a cut line that stops inside a start many events share is no venue's: it must reach the word that tells the listed one (aliases.js `reach`, 2026-11-04)", () => {
  // (real titles of test/fixtures/real-titles.txt, cut where Scholar cuts a line: scripts/measure-cut-lines.mjs)
  assert.equal(brief("2014 IEEE International Conference on Computational Intelligence and …, 2014"), "", "CICN, CIDS … not CIDM");
  assert.equal(brief("2011 14th IEEE International Conference on Computational Science and …, 2011"), "", "the IEEE's CSE, not ICCSA");
  assert.equal(brief("2015 15th International Conference on Computational Science and Its …, 2015"), "CORE C ICCSA", "ICCSA's own, cut after its \"Its\" (the word is matched as written)");
  assert.equal(brief("Proceedings of the 2023 8th International Conference on Cloud Computing and …, 2023"), "", "not CLOSER");
  assert.equal(brief("Proceedings of the 2017 International Conference on Machine Learning and …, 2017"), "", "not ICMLA");
  // 2026-11-05, the next round: each the start of an unlisted event's whole title in the corpus
  assert.equal(brief("2017 International Conference on Computational Intelligence in Data …, 2017"), "", "ICCIDS (\"… in Data Science\"), not CIDM: its word is \"Mining\" now");
  assert.equal(brief("2011 IEEE Symposium on Computational Intelligence and Data …, 2011"), "", "(so CIDM's own line cut before \"Mining\" has none either: a missing badge, not a wrong one)");
  assert.equal(brief("2018 14th International Conference on Computational Intelligence and Security …, 2018"), "", "CIS, not CISDA");
  assert.equal(brief("2023 IEEE 3rd International Conference on Software Engineering and Artificial …, 2023"), "", "SEAI, not SNPD");
  assert.equal(brief("2026 Second International Conference on Intelligent Systems for …, 2026"), "", "ICISCoIS, not ISMB");
  assert.equal(brief("Proceedings of 1994 IEEE International Symposium on Applications of …, 1994"), "", "of Ferroelectrics, not WACV");
  assert.equal(brief("Proceedings of the 4th Annual International Conference on Management …, 2018"), "", "ICMESD, not SIGMOD");
  assert.equal(brief("Proceedings of the 2020 4th International Conference on Electronic …, 2020"), "", "\"… Electronic Information Technology …\", not either ICEC");
  assert.equal(brief("Proceedings of the 2018 International Conference on Advances in Social …, 2018"), "", "ASSSD, not ASONAM");
  assert.equal(brief("Proceedings of the 2024 IEEE/ACM First International Conference on AI …, 2024"), "", "\"… AI Foundation Models …\", not CAIN");
  assert.equal(brief("International Conference on Computational Intelligence and Multimedia …, 2007"), "", "ICCIMA, not CIMSIVP");
  assert.equal(brief("[1988] Proceedings. The Fourth Conference on Artificial Intelligence …, 1988"), "", "the IEEE's CAIA, not AIME");
  // the venues themselves, by their own lines, whole or cut after the word (SNPD's word is its sponsor's, ACIS, which each of its lines prints before the cut)
  assert.match(brief("2016 15th IEEE International Conference on Machine Learning and Applications (ICMLA), 1-6"), /ICMLA|Machine Learning and Applications/);
  assert.equal(brief("2008 Ninth ACIS International Conference on Software Engineering, Artificial …, 2008"), "CORE C SNPD");
  assert.equal(brief("2011 IEEE Symposium on Computational Intelligence and Data Mining (CIDM), 1-8, 2011"), "CORE C CIDM");
  assert.match(brief("2015 IEEE Symposium on Computational Intelligence for Security and Defense Applications (CISDA), 1-8, 2015"), /^CORE C IEEE CISDA/);
  // a venue short of its word is a rival that the event words may pass over, never the answer: "Symposium … for" is SEAMS's (not CSEET's or SNPD's start), "Annual
  // Meeting of the Special Interest Group on" SIGdial's (not SIGMOD's — whose CORE name is "ACM Special Interest Group on Management of Data Conference")
  assert.equal(brief("2015 IEEE/ACM 10th International Symposium on Software Engineering for …, 2015"), "CORE A SEAMS");
  assert.equal(brief("Proceedings of the 22nd Annual Meeting of the Special Interest Group on …, 2021"), "CORE B SIGdial");
  // an independent review's finds (2026-11-12): the annual narrowing must not drop a rival that stops short of its reach word, and WiMob's numbering (the 11th in 2015)
  assert.equal(brief("7th Annual International Conference on Computer Science …, 2016"), "", "CSEIT, not CSL — FedCSIS's start fits too");
  assert.equal(brief("Proceedings of the 1996 ACM 24th annual conference on Computer science …, 1996"), "", "not CSL");
  assert.equal(brief("2015 IEEE 16th Annual Wireless and …, 2015"), "", "WAMICON's 16th, not WiMob's 11th");
  assert.equal(brief("2015 IEEE 11th International Conference on Wireless and Mobile Computing, Networking and Communications (WiMob), 2015"), "CORE B WiMob");
});

test("names the lists lack: PACT's ACM title without 'Techniques', MASCOTS with 'Computers' (real titles of the corpus, 2026-11-04)", () => {
  assert.equal(brief("Proceedings of the 2016 International Conference on Parallel Architectures and Compilation"), "CCF B PACT · CORE B PACT");
  assert.match(brief("2008 IEEE International Symposium on Modeling, Analysis and Simulation of Computers and Telecommunication Systems"), /^CCF C MASCOTS · CORE B/);
});

test("names the lists lack: SIGCOMM's proceedings title in ACM's plural, GPCE's later name (real titles of the corpus, 2026-11-04)", () => {
  assert.equal(brief("Proceedings of the 2003 conference on Applications, technologies, architectures, and protocols for computer communications, 27-38"), "CCF A SIGCOMM · CORE A* SIGCOMM");
  assert.match(brief("Proceedings of the 2015 ACM SIGPLAN International Conference on Generative Programming: Concepts and Experiences"), /^CORE B GPCE/);
});

test("the IEEE's SoutheastCon, the Volume Visualization symposia and the InfoVis proceedings are not SECON, IEEE VIS and CORE's InfVis (aliases.js `shadow`, 2026-12-24)", () => {
  assert.equal(brief("Proceedings IEEE SoutheastCon 2002 (Cat No 02CH37283) SECON-02"), "");
  assert.equal(brief("IEEE SECON, 1-9, 2010"), "CCF B SECON · CORE B SECON");
  assert.equal(brief("2000 IEEE Symposium on Volume Visualization (VV 2000), 11-18, 2000"), "");
  assert.equal(brief("IEEE Visualization, Volume 2, 2003"), "CCF A IEEE VIS · CORE A IEEE VIS");
  assert.equal(brief("Proceedings IEEE Symposium on Information Visualization (Cat No 98TB100258) INFVIS-98"), "");
});

test("a cut line that begins a listed name with an edition that venue cannot have held that year is another venue's (aliases.js `edition`, 2026-11-04)", () => {
  // (real titles of test/fixtures/real-titles.txt, cut where Scholar cuts a line: scripts/measure-cut-lines.mjs)
  assert.equal(brief("Proceedings of the 2018 10th International Conference on Machine Learning and …, 2018"), "", "ICMLC, not ICML's 35th");
  // (2026-11-05) MMSys, Inscrypt and SECRYPT — and Turkey's ISCTürkiye by its acronym, whole (aliases.js `shadow`)
  assert.equal(brief("Proceedings of the 2019 4th International Conference on Multimedia Systems …, 2019"), "", "not MMSys's 10th");
  assert.equal(brief("Proceedings of the 9th ACM Multimedia Systems Conference, 450-455, 2018"), "CORE A MMSys");
  assert.equal(brief("2024 17th International Conference on Information Security and Cryptology …, 2024"), "", "ISCTürkiye, not Inscrypt's 20th");
  assert.equal(brief("2024 17th International Conference on Information Security and Cryptology (ISCTürkiye), 1-6, 2024"), "");
  assert.equal(brief("Information Security and Cryptology: 11th International Conference, Inscrypt 2015, 2015"), "CCF C Inscrypt");
  assert.equal(brief("2022 15th International Conference on Information Security and Cryptography …, 2022"), "", "ISCTURKEY 2022, not SECRYPT's 19th");
  assert.equal(brief("2024 IEEE 3rd International Conference on Robotics, Automation …, 2024"), "", "RAAICON, not ICRA's 41st");
  assert.equal(brief("2024 IEEE International Conference on Robotics and Automation (ICRA), 16961 …, 2024"), "CCF B ICRA · CORE A* ICRA");
  assert.equal(brief("2016 Second International Conference on Research in Computational …, 2016"), "", "ICRCICN, not RECOMB's 20th");
  assert.equal(brief("Proceedings of the 2024 3rd International Conference on Cyber Security, …, 2024"), "", "not CSCloud's 11th");
  assert.equal(brief("Proceedings of the 20th International Conference on Spoken Language …, 2023"), "", "IWSLT, not the SLT workshop");
  // the venues themselves, by their own lines
  assert.equal(brief("Proceedings of the 25th international conference on Machine learning - ICML '08"), "CCF A ICML · CORE A* ICML");
  assert.equal(brief("Proceedings of the 35th International Conference on Machine Learning, 2018"), "CCF A ICML · CORE A* ICML");
  assert.match(brief("2013 Seventh International Conference on Image and Graphics"), /^CCF C ICIG/);
  assert.match(brief("2022 17th International Conference on Control, Automation, Robotics and Vision (ICARCV)"), /CORE C ICARCV/);
});

test("a place in a parenthesis is no acronym: '(Cambridge, Mass.)' is not the IEEE MASS conference", () => {
  assert.equal(brief("Cell (Cambridge, Mass.)"), "");
  assert.equal(brief("MIT Press (Cambridge, Mass.)"), "");
  assert.equal(brief("Science (New York, N.Y.)"), "");
  assert.equal(brief("IEEE International Conference on Mobile Ad Hoc and Sensor Systems (MASS)"), "CCF C MASS · CORE B MASS");
  assert.equal(brief("MASS 2019"), "CCF C MASS · CORE B MASS");
});

test("names that only look like a venue: 'International Security', 'Journal', 'Journal of Knowledge Management', and an ICTIR that carries SIGIR's name", () => {
  // a political-science journal is not the USENIX Security Symposium; a bare "Journal" is not the Journal of the ACM
  assert.equal(brief("International Security"), "");
  assert.equal(brief("Journal"), "");
  assert.equal(brief("Journal of International Conference Proceedings"), "");
  // Emerald's Journal of Knowledge Management and De Gruyter's Journal of Intelligent Systems are not the International Journals of those names
  assert.equal(brief("Journal of Knowledge Management"), "");
  assert.equal(brief("Journal of Intelligent Systems"), "");
  assert.equal(brief("International Journal of Knowledge Management"), "CCF C IJKM");
  assert.equal(brief("Int. J. Comput. Vis."), "CCF A IJCV");
  assert.equal(brief("Intl J Human-Computer Studies"), "CCF A IJHCS");
  // and the other way round: an "International Journal" of the same words is another journal than the plain Journal on the list (IJCST is not JCST, and no
  // "International Journal of Machine Learning Research" is JMLR) — the plain ones keep their badge
  assert.equal(brief("International Journal of Computer Science and Technology 5 (2), 2014"), "");
  assert.equal(brief("International Journal of Machine Learning Research 2, 2020"), "");
  assert.equal(brief("Int. J. Artificial Intelligence Research 3 (1), 2019"), "");
  assert.equal(brief("International Journal of Parallel and Distributed Computing 7, 2018"), "");
  assert.equal(brief("Journal of Computer Science and Technology 35 (2), 2020"), "CCF B JCST");
  assert.equal(brief("Journal of Machine Learning Research 21 (1), 1-67, 2020"), "CCF A JMLR");
  assert.equal(brief("Journal of Parallel and Distributed Computing 150, 2021"), "CCF B JPDC");
  // Frontiers Media's open-access "Frontiers in Computer Science" (volume 1 in 2019, article numbers) is not Higher Education Press's Frontiers of Computer Science
  // (CCF FCS); in a conference's name "in" and "of" are one: ICFHR keeps its badge either way
  assert.equal(brief("Frontiers in Computer Science 4, 812907, 2022"), "");
  assert.equal(brief("Frontiers of Computer Science 19 (7), 197605, 2025"), "CCF B FCS");
  assert.equal(brief("International Conference on Frontiers in Handwriting Recognition"), "CORE B ICFHR");
  // the ICTIR is no SIGIR; SIGIR with its own acronym in the parenthesis still is
  assert.equal(brief("ACM SIGIR International Conference on Theory of Information Retrieval (ICTIR)"), "");
  assert.equal(brief("ACM SIGIR International Conference on Research and Development in Information Retrieval (SIGIR)"), "CCF A SIGIR · CORE A* SIGIR");
  assert.equal(brief("ACM SIGKDD International Conference on Knowledge Discovery and Data Mining (KDD)"), "CCF A SIGKDD · CORE A* KDD");
});

test("Springer's colon form: 'Series: 18th International Conference, ACR 2020, Place …' is the venue", () => {
  assert.equal(brief("Theory of Cryptography: 18th International Conference, TCC 2020, Durham, NC …, 2020"), "CCF B TCC · CORE B TCC");
  assert.equal(brief("Computer Aided Verification: 13th International Conference, CAV 2001, Paris …, 2003"), "CCF A CAV · CORE A* CAV");
  assert.equal(brief("Search-Based Software Engineering: 17th International Symposium, SSBSE 2025 …, 2026"), "CORE B SSBSE");
  // an acronym that is no conference's proves nothing
  assert.equal(brief("The Internet of Things: First International Conference, IOT 2008, Zurich …, 2008"), "");
});

test("ESEC/FSE as the lead acronym, cut off or not", () => {
  assert.equal(brief("ESEC/FSE '11 Proceedings of the 19th ACM SIGSOFT symposium and the 13th …, 2011"), "CCF A FSE · CORE A* FSE");
  assert.equal(brief("ESEC/FSE 2021 29th ACM Joint European Software Engineering Conference and …, 2021"), "CCF A FSE · CORE A* FSE");
});

test("journals, meetings and series of other fields never get a badge (physics, economics, medicine, mathematics, chemistry, neuroscience)", () => {
  const others = [
  "Physical Review Letters 118 (4), 040501, 2017",
  "Physical Review B 95 (23), 235111, 2017",
  "Physical Review X 8 (3), 031005, 2018",
  "Reviews of Modern Physics 89 (4), 041003, 2017",
  "Nature Physics 13 (5), 460-464, 2017",
  "Science 355 (6320), 52-55, 2017",
  "Journal of High Energy Physics 2019 (5), 1-45, 2019",
  "Annals of Physics 375, 1-30, 2016",
  "Annual Review of Condensed Matter Physics 9, 33-55, 2018",
  "Proceedings of the National Academy of Sciences 114 (11), 2784-2789, 2017",
  "The Quarterly Journal of Economics 134 (3), 1405-1454, 2019",
  "American Economic Review 109 (5), 1648-83, 2019",
  "Econometrica 85 (3), 693-734, 2017",
  "Journal of Political Economy 125 (6), 1873-1910, 2017",
  "The Review of Economic Studies 84 (2), 571-613, 2017",
  "Journal of Econometrics 200 (2), 203-216, 2017",
  "Journal of the American Statistical Association 112 (518), 757-768, 2017",
  "Annals of Statistics 45 (5), 2012-2042, 2017",
  "Statistics in Medicine 36 (12), 1875-1893, 2017",
  "American Journal of Epidemiology 185 (10), 1015-1024, 2017",
  "International Journal of Epidemiology 46 (2), 1-12, 2017",
  "The Lancet 389 (10082), 1885-1906, 2017",
  "New England Journal of Medicine 376, 1713-1722, 2017",
  "JAMA 317 (12), 1228-1238, 2017",
  "BMJ 356, j1, 2017",
  "Epidemiology 28 (4), 540-548, 2017",
  "Annals of Mathematics 187 (3), 1-48, 2018",
  "Journal of the American Mathematical Society 31 (2), 1-50, 2018",
  "Inventiones mathematicae 211 (3), 1-70, 2018",
  "Duke Mathematical Journal 167 (9), 1-60, 2018",
  "Geometry & Topology 22 (4), 1-80, 2018",
  "Proceedings of the London Mathematical Society 117, 1-30, 2018",
  "Advances in Mathematics 321, 1-45, 2017",
  "Communications in Mathematical Physics 358 (2), 1-35, 2018",
  "IEEE Transactions on Signal Processing 65 (12), 3124-3139, 2017",
  "IEEE Transactions on Power Systems 32 (3), 2096-2105, 2017",
  "IEEE Transactions on Industrial Electronics 64 (9), 7120-7130, 2017",
  "Neuron 94 (4), 745-757, 2017",
  "Nature Neuroscience 20 (3), 1-10, 2017",
  "Journal of Neuroscience 37 (12), 3315-3329, 2017",
  "NeuroImage 150, 1-14, 2017",
  "Cerebral Cortex 27 (3), 1-12, 2017",
  "Trends in Cognitive Sciences 21 (6), 1-12, 2017",
  "Psychological Science 28 (5), 1-10, 2017",
  "Journal of Experimental Psychology: General 146 (4), 1-20, 2017",
  "Behavioral and Brain Sciences 40, e1, 2017",
  "Cell 168 (4), 1-20, 2017",
  "Nature Communications 8 (1), 1-10, 2017",
  "Chemical Reviews 117 (3), 1-40, 2017",
  "Journal of the American Chemical Society 139 (9), 3302-3311, 2017",
  "Angewandte Chemie International Edition 56 (42), 13001-13005, 2017",
  "Physical Chemistry Chemical Physics 19 (12), 1-10, 2017",
  "Annual Meeting of the American Physical Society, 2017",
  "APS March Meeting Abstracts 2017, H1-001, 2017",
  "American Physical Society, APS March Meeting 2018, abstract id. L36.001, 2018",
  "Meeting of the American Economic Association, 2018",
  "Joint Statistical Meetings, 2017",
  "Society for Neuroscience Annual Meeting, 2017",
  "International Conference on Learning and Memory, 2017",
  "Proceedings of the International Congress of Mathematicians, 2018",
  "Conference on Quantum Information Processing (QIP), 2018",
  "International Conference on Machine Learning in Medicine, 2018",
  "Proceedings of the 12th International Conference on Public Health, 2017",
  "Annual International Conference of the IEEE Engineering in Medicine and Biology Society, 2017",
  "IEEE International Symposium on Biomedical Imaging (ISBI), 2017",
  "Medical Imaging 2017: Image Processing 10133, 2017",
  "SPIE Medical Imaging, 2017",
  "Foundations and Trends in Machine Learning 10 (3-4), 142-336, 2017",
  "Handbook of Econometrics 6, 1-50, 2017",
  "Science Advances 3 (4), e1602123, 2017",
  "eLife 6, e21226, 2017",
  "Nucleic Acids Research 45 (D1), D1-D10, 2017",
  "Genome Research 27 (2), 1-12, 2017",
  "Communications of the ACM 60 (5), 1-10, 2017",
  "Computer 50 (5), 1-10, 2017",
  "Operations Research 65 (3), 1-20, 2017",
  "Management Science 63 (4), 1-20, 2017",
  "Journal of Finance 72 (3), 1-40, 2017",
  "Review of Financial Studies 30 (4), 1-40, 2017",
  "Journal of Financial Economics 123 (2), 1-30, 2017",
  "Economic Journal 127 (601), 1-30, 2017",
  "Games and Economic Behavior 101, 1-20, 2017",
  "Theoretical Economics 12 (1), 1-30, 2017",
  "Social Networks 48, 1-12, 2017",
  "American Sociological Review 82 (2), 1-30, 2017",
  "Language 93 (1), 1-30, 2017",
  "Linguistic Inquiry 48 (2), 1-30, 2017",
  "Sensors 17 (3), 1-20, 2017",
  "Energies 10 (4), 1-20, 2017",
  "Applied Sciences 7 (2), 1-20, 2017",
  "Remote Sensing 9 (5), 1-20, 2017",
  "Environmental Science & Technology 51 (6), 1-10, 2017",
  "Geophysical Research Letters 44 (8), 1-10, 2017",
  "Journal of Geophysical Research: Solid Earth 122 (3), 1-20, 2017",
  "Monthly Notices of the Royal Astronomical Society 466 (3), 1-20, 2017",
  "The Astrophysical Journal 840 (2), 1-20, 2017",
  "Astronomy & Astrophysics 600, A1, 2017",
  "Journal of Fluid Mechanics 818, 1-30, 2017",
  "Physics of Fluids 29 (4), 1-20, 2017",
  "SIAM Review 59 (1), 1-30, 2017",
  "Combinatorica 37 (2), 1-30, 2017",
  "Journal of Combinatorial Theory, Series B 124, 1-30, 2017",
  "Mathematical Programming 161 (1-2), 1-30, 2017",
  "Automatica 77, 1-12, 2017",
  "IEEE Transactions on Automatic Control 62 (5), 1-12, 2017",
  "International Journal of Control 90 (5), 1-12, 2017",
  "Proceedings of the American Control Conference, 2017",
  "IEEE Conference on Decision and Control, 2017",
  "Annual Allerton Conference on Communication, Control, and Computing, 2017",
  "Winter Simulation Conference, 2017",
  "European Conference on Operational Research, 2017",
  "Asilomar Conference on Signals, Systems and Computers, 2017"
  ];
  for (const s of others) assert.equal(brief(s), "", s);
});

test("a country in parentheses after an acronym is another event: 'HPCA (China)' is not the architecture symposium", () => {
  assert.equal(brief("HPCA (China), 497-502, 2009"), "");
  assert.equal(brief("HPCA, 497-502, 2009"), "CCF A HPCA · CORE A* HPCA");
  assert.equal(brief("2017 IEEE International Symposium on High Performance Computer Architecture (HPCA), 2017"), "CCF A HPCA · CORE A* HPCA");
});

test("an acronym in a hyphenated parenthesis names a conference, never a journal: '(WF-IoT)' is not the IEEE Internet of Things Journal", () => {
  assert.equal(brief("2016 IEEE 3rd world forum on internet of things (WF-IoT), 7-12, 2016"), "");
  assert.equal(brief("IEEE Internet of Things Journal 6 (3), 4921-4934, 2019"), "CCF C IOT");
  // the parts of a joint event's parenthesis still count for the conference
  assert.equal(brief("Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP), 2019"), "CCF B EMNLP · CORE A* EMNLP");
});

test("the Eurographics/ACM SIGGRAPH symposia are not SIGGRAPH, and a cut-off 'ACM Special Interest Group on …' is not any one of them", () => {
  assert.equal(brief("Proceedings of the 2004 Eurographics/ACM SIGGRAPH symposium on Geometry …, 2004"), "CCF B SGP · CORE B SGP");
  assert.equal(brief("Proceedings of the 2003 Eurographics/ACM SIGGRAPH symposium on Computer animation, 2003"), "CCF B SCA · CORE B SCA");
  assert.equal(brief("Proceedings of the 2005 ACM SIGGRAPH/Eurographics symposium on Computer animation, 2005"), "CCF B SCA · CORE B SCA");
  assert.equal(brief("ACM SIGGRAPH 2008 papers, 1-10, 2008"), "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  assert.equal(brief("Acm siggraph 2011 papers, 1-12, 2011"), "CCF A SIGGRAPH · CORE A* SIGGRAPH", "Scholar sometimes prints the acronym in lower case");
  // SIGGRAPH, SIGMOD and SIGCOMM are all CCF A: the badge would be right, its tooltip would name a venue that may be wrong; and CHINZ '03 is a "4th Annual Conference of the ACM Special Interest Group on …" too
  assert.equal(brief("Proceedings of the Annual conference of the ACM Special Interest Group on …, 2020"), "");
  assert.equal(brief("Proceedings of the 2018 conference of the ACM special interest group on data communication, 2018"), "CCF A SIGCOMM · CORE A* SIGCOMM");
});

test("Interspeech, DATE and the other names the dataset spells differently", () => {
  assert.equal(brief("Proc. Interspeech 2004, 889-892, 2004"), "CCF B INTERSPEECH · CORE A Interspeech");
  assert.equal(brief("INTERSPEECH, 1265-1268, 2002"), "CCF B INTERSPEECH · CORE A Interspeech");
  assert.equal(brief("Proceedings 2002 Design, Automation and Test in Europe Conference and …, 2002"), "CCF B DATE · CORE A DATE");
  assert.equal(brief("Proceedings Design, Automation and Test in Europe Conference and Exhibition …, 2004"), "CCF B DATE · CORE A DATE");
  assert.equal(brief("2009 Design, Automation & Test in Europe Conference & Exhibition, 375-380, 2009"), "CCF B DATE · CORE A DATE");
});

test("old names of one venue: TASLP's predecessor, ICMI's 'Multimodal Interfaces', EGSR's 'Rendering Techniques'", () => {
  assert.equal(brief("IEEE Transactions on Speech and Audio Processing 13 (3), 441-450, 2005"), "CCF B TASLP");
  assert.equal(brief("IEEE Transactions on Audio, Speech, and Language Processing 17 (6), 1162-1171, 2009"), "CCF B TASLP");
  assert.equal(brief("Proceedings of the 6th international conference on Multimodal interfaces …, 2004"), "CCF C ICMI · CORE B ICMI");
  assert.equal(brief("Proceedings of the 18th Eurographics conference on Rendering Techniques, 309-320, 2007"), "CCF B EGSR");
  assert.equal(brief("Eurographics Workshop on Rendering Techniques, 115-125, 2001"), "CCF B EGSR", "the workshop is the venue's own name");
  assert.equal(brief("Proceedings of the Eurographics Symposium on Rendering, 2005"), "CCF B EGSR");
});

test("IEEE Xplore's citation form 'Name, 2002. ACR 2002., pages' reads as 'Name (ACR)'", () => {
  assert.equal(brief("IEEE Visualization, 2002. VIS 2002., 355-362, 2002"), "CCF A IEEE VIS · CORE A IEEE VIS");
  assert.equal(brief("Proceedings Visualization, 2001. VIS'01., 21-29, 537, 2001"), "CCF A IEEE VIS · CORE A IEEE VIS");
  assert.equal(brief("IEEE International Conference on Communications, 2003. ICC'03. 2, 1080-1084, 2003"), "CCF C ICC");
  // where the acronym is followed by more name, nothing is rewritten
  assert.equal(brief("Data Mining, 2007. ICDM 2007. Seventh IEEE International Conference on, 292-301, 2007"), "CCF B ICDM · CORE A* ICDM");
  assert.equal(venues.prepare("IEEE Visualization, 2002. VIS 2002., 355-362, 2002").name, "IEEE Visualization (VIS)");
});

test("a workshop co-located with a conference ('OM@ ISWC') is not that conference, Learning@Scale is its own; two lists that read a cut-off name as different venues claim neither", () => {
  assert.equal(brief("OM@ ISWC 2288, 132-137, 2018"), "");
  assert.equal(brief("NLP-DBPEDIA@ ISWC 13, 2013"), "");
  assert.equal(brief("International Semantic Web Conference, 498-514, 2016"), "CCF B ISWC · CORE A ISWC");
  assert.equal(brief("Proceedings of the second (2015) ACM conference on learning@ scale, 75-84, 2015"), "CORE B L@S");
  // CCF reads this as DAI and CORE as ICDCS: at least one is wrong
  assert.equal(brief("Proceedings of the Twelfth International Conference on Distributed …, 2012"), "");
  assert.equal(brief("Proceedings of the 36th annual international symposium on Computer …, 2009"), "CCF A ISCA · CORE A* ISCA");
});

test("ESWC was the European Semantic Web Conference, UMAP is spelled 'Modeling' by its publishers, Hot Chips is one venue under two acronyms", () => {
  assert.equal(brief("European Semantic Web Conference, 343-359, 2020"), "CCF C ESWC · CORE B ESWC");
  assert.equal(brief("Extended semantic web conference, 22-33, 2013"), "CCF C ESWC · CORE B ESWC");
  assert.equal(brief("International Conference on User Modeling, Adaptation, and Personalization …, 2011"), "CORE A UMAP");
  assert.equal(brief("Symposium on High Performance Chips (HOT CHIPS), 2015"), "CCF B HOT CHIPS · CORE C HOTCHIPS (HCS)");
});

// ---- twelve more real profiles (medical imaging, game theory, verification, HRI, semantic web, compilers, education, bioinformatics)

test("a short acronym in a parenthesis needs the venue's own words around it; 'Summits' are meetings of their own", () => {
  assert.equal(brief("USDOE Office of Science (SC), Washington, DC (United States), 2018"), "", "the DOE's Office of Science is not the supercomputing conference");
  assert.equal(brief("2006 IEEE Symposium on Security and Privacy (S&P'06), 15 pp.-16, 2006"), "CCF A S&P · CORE A* SP", "a stray '15 pp.' is not an objection");
  assert.equal(brief("2013 10th Working Conference on Mining Software Repositories (MSR), 121-130, 2013"), "CCF C MSR · CORE A MSR");
  assert.equal(brief("Proceedings of the 2005 ACM/IEEE Conference on Supercomputing (SC), 2005"), "CCF A SC · CORE A SC");
  assert.equal(brief("AMIA Summits on Translational Science Proceedings 2018, 188, 2018"), "", "not the AMIA annual symposium");
  assert.equal(brief("AMIA Annual Symposium Proceedings 2014, 645, 2014"), "CCF C AMIA");
  assert.equal(brief("Machine Translation Summit, 2007"), "CORE C MT SUMMIT", "a venue whose own name says Summit");
});

test("Springer's series form 'Name− ACRONYM 2017 …' cut after the acronym, a numeral typed apart ('41 st'), IEEE Xplore's tag followed by more name", () => {
  assert.equal(brief("Medical Image Computing and Computer Assisted Intervention− MICCAI 2017 …, 2017"), "CCF B MICCAI · CORE A MICCAI");
  assert.equal(brief("Medical Image Computing and Computer-Assisted Intervention - MICCAI 2016 …, 2016"), "CCF B MICCAI · CORE A MICCAI");
  assert.equal(brief("Proceedings of the 41 st International Conference on Machine Learning, 2024"), "CCF A ICML · CORE A* ICML");
  assert.equal(brief("Computer Vision and Pattern Recognition, 2004. CVPR 2004. Proceedings of the …, 2004"), "CCF A CVPR · CORE A* CVPR");
  assert.equal(brief("Parallel and Distributed Processing, 2008. IPDPS 2008. IEEE International …, 2008"), "CCF B IPDPS · CORE A IPDPS");
  assert.equal(brief("IEEE Workshop on Automatic Speech Recognition and Understanding, 2001. ASRU …, 2001"), "CCF C ASRU · CORE C ASRU", "the workshop is the venue's own name");
});

test("a curated name for whole strings only is never the start of a cut-off one; ESEC/FSE's ACM Digital Library titles and FM's old name", () => {
  // "Machine Learning and Knowledge Discovery in Databases" (ECML PKDD) also begins ICMLA's name: a cut-off "… Machine Learning and …" is not claimed for ECML PKDD —
  // nor, since 2026-11-04, for ICMLA: its start stops before "Applications" (aliases.js `reach`), and ICMLC ("… and Cybernetics") held its 11th and 12th the same years
  assert.equal(brief("Proceedings of the 12th International Conference on Machine Learning and …, 2012"), "");
  assert.equal(brief("Machine Learning and Knowledge Discovery in Databases: European Conference, ECML PKDD 2008, Antwerp, Belgium, 2008"), "CCF B ECML-PKDD · CORE A ECML PKDD");
  assert.equal(brief("Machine Learning and Knowledge Discovery in Databases, 2012"), "CCF B ECML-PKDD · CORE A ECML PKDD");
  assert.equal(brief("Proceedings of the 19th ACM SIGSOFT symposium and the 13th European …, 2011"), "CCF A FSE · CORE A* FSE");
  assert.equal(brief("Proceedings of the 10th European software engineering conference held …, 2005"), "CCF A FSE · CORE A* FSE");
  assert.equal(brief("International Symposium of Formal Methods Europe, 503-521, 2003"), "CCF A FM · CORE B FM");
});

test("the words of a cut-off name are judged on the names that begin with it, not on every alias of the venue", () => {
  // CCF's own ASIACRYPT name begins exactly so; CORE's EuroCrypt must not win through its alias that says 'Annual'
  assert.ok(!/EuroCrypt/.test(brief("Annual International Conference on the Theory and Application of …, 2008")));
  assert.equal(brief("Annual International Conference on the Theory and Applications of …, 2008"), "CCF A EUROCRYPT · CORE A* EuroCrypt");
});

test("a cut-off name is not claimed for the one venue of a list when the other list has others that begin the same way; a curated start keeps the dominant reading", () => {
  assert.equal(brief("Proceedings of the 12th International Conference on Principles of …, 2012"), "", "CCF alone would say KR; CORE also lists OPODIS and others");
  assert.equal(brief("Proceedings of the 12th International Conference on Mathematical …, 2012"), "");
  assert.equal(brief("Proceedings of the Twelfth International Conference on Distributed …, 2012"), "");
  // the ACL Anthology's COLING volumes are cut right here: curated (aliases.js `starts`)
  assert.equal(brief("Proceedings of the 23rd international conference on computational …, 2010"), "CCF B COLING · CORE B COLING");
  // (not ICCSA since 2026-11-04: the start stops before its "Its" — aliases.js `reach` —, and ICCS held its 12th in 2012 as ICCSA did)
  assert.equal(brief("Proceedings of the 12th International Conference on Computational Science …, 2012"), "");
  assert.equal(brief("Proceedings of the 36th annual international symposium on Computer …, 2009"), "CCF A ISCA · CORE A* ISCA");
});

test("one venue under two acronyms is no disagreement between the lists (CSFW/CSF, CEC, Big Data, Cloud); a weakened name never contradicts the venue's own event word", () => {
  assert.equal(brief("Proceedings of the 12th IEEE Computer Security Foundations Workshop, 192-202, 1999"), "CCF B CSFW · CORE A CSF");
  assert.equal(brief("2016 IEEE 29th Computer Security Foundations Symposium (CSF), 2016"), "CCF B CSFW · CORE A CSF");
  assert.equal(brief("2010 IEEE Congress on Evolutionary Computation (CEC), 2010"), "CCF C IEEE CEC · CORE B CEC");
  assert.equal(brief("2015 IEEE International Conference on Big Data (Big Data), 2015"), "CCF C IEEE BigData · CORE B BigData");
  assert.equal(brief("2012 IEEE 5th International Conference on Cloud Computing, 2012"), "CCF C IEEE CLOUD · CORE B CLOUD");
  // ACM's symposium is SoCC; CORE lists only IEEE's conference, which a string that says "symposium" is not
  assert.equal(brief("Proceedings of the 1st ACM symposium on Cloud computing, 241-252, 2010"), "CCF B SoCC");
});

// ---- a string must never throw (2.5.9 let a cut-off string that ends in a known acronym reach an index that did not exist)

test("Springer's series form cut after a known acronym ('… Conference, FC …') does not throw", () => {
  const s = "Financial Cryptography and Data Security: 25th International Conference, FC …, 2021";
  assert.doesNotThrow(() => resolver.resolve(s));
  assert.equal(brief(s), "CCF C FC · CORE A FC", "Financial Cryptography: the name is complete before the acronym");
});

test("no real venue string, cut anywhere or given an acronym tail, makes a rule throw; and a throwing rule would only cost the badge", () => {
  const extra = JSON.parse(fs.readFileSync(path.join(FIX, "venues.json"), "utf8"));
  const strings = [];
  for (const [k, v] of Object.entries(extra)) if (!k.startsWith("_")) strings.push(...v);
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const tails = [" MICCAI 2017", " (WF-IoT)", " - ICSE 2019", " ACL", " (SC)", " 2024", ", FC", " @ ISWC"];
  let n = 0;
  for (const s of strings) {
    const words = s.split(" ");
    const cut = words.slice(0, 1 + Math.floor(rnd() * words.length)).join(" ") + " …";
    for (const v of [cut, cut.replace(/…$/, "") + tails[Math.floor(rnd() * tails.length)] + " …", s + tails[Math.floor(rnd() * tails.length)], s.toUpperCase(), s.toLowerCase()]) {
      assert.doesNotThrow(() => resolver.resolve(v), v);
      n++;
    }
  }
  assert.ok(n > 10000);
});

test("a resolver that is not strict contains a throwing rule: the string is simply unranked", () => {
  const data = { ccf: ccf.venues, core: core.venues, aliases };
  const strict = venues.createResolver({ ...data, strict: true });
  const lenient = venues.createResolver(data);
  for (const r of [strict, lenient]) r.index.sources.ccf.C.names = null;       // every lookup in the index now throws
  const s = "Proceedings of the 12th International Conference on Anything at All";
  assert.throws(() => strict.resolve(s));
  const r = lenient.resolve(s);
  assert.equal(r.ccf, null);
  assert.equal(r.core, null);
  assert.equal(lenient.resolve(s), r, "and the verdict is remembered");
});

test("Springer's series form 'Series–ACRONYM YEAR' names the event by its acronym, whatever the series is also called", () => {
  assert.equal(brief("Advances in Cryptology–ASIACRYPT 2009, 1-18, 2009"), "CCF B ASIACRYPT · CORE A ASIACRYPT", "'Advances in Cryptology' is CRYPTO's series title too");
  assert.equal(brief("Advances in Cryptology—ASIACRYPT'94, 398-412, 1995"), "CCF B ASIACRYPT · CORE A ASIACRYPT");
  assert.equal(brief("Advances in Cryptology-CRYPTO 2009, 231-249, 2009"), "CCF A CRYPTO · CORE A* CRYPTO");
  assert.equal(brief("Advances in Cryptology—EUROCRYPT'98, 85-99, 1998"), "CCF A EUROCRYPT · CORE A* EuroCrypt");
  assert.equal(brief("Algorithms–ESA 2011: 19th Annual European Symposium, Saarbrücken, Germany …, 2011"), "CCF B ESA · CORE A ESA");
  assert.equal(brief("Topics in Cryptology–CT-RSA 2014, 227-250, 2014"), "CCF C CT-RSA · CORE B CT-RSA");
  assert.equal(brief("Selected Areas in Cryptography--SAC 2015, 21st International Conference …, 2015"), "CCF C SAC · CORE B SAC");
  assert.equal(brief("Cryptographic Hardware and Embedded Systems-CHES 2007, 195-208, 2007"), "CCF B CHES · CORE A CHES");
  // an acronym that is part of a longer one is not the series form
  assert.equal(brief("ASP-DAC 2004: Asia and South Pacific Design Automation Conference 2004 (IEEE …, 2004"), "CCF C ASP-DAC · CORE B ASPDAC");
});

test("two lists that read the same words as different venues claim neither; an event word never decides for a name read without its organisation", () => {
  // (ISC, by the name Springer gives it, at volume after volume; IFIP's SEC says "IFIP", and never only this)
  assert.equal(brief("International Conference on Information Security, 237-254, 2014"), "CCF C ISC · CORE C ISC");
  assert.doesNotMatch(brief("IFIP International Conference on Information Security, 1-10, 2005"), /ISC/);
  assert.equal(brief("Proceedings of the 21st International Symposium on Principles and Practice …, 2019"), "", "CCF's PPoPP and CORE's PPDP both begin so");
  assert.equal(brief("Proceedings of 16th International Conference on Distributed Computing …, 1996"), "", "CORE has ICDCS and DCOSS, CCF only ICDCS: the visible words fit both");
  assert.equal(brief("Proceedings of the second International Conference on Web Information …, 2001"), "CCF B WISE · CORE B WISE");
});

// From the second independent review of the matcher (2.5.8–2.5.14): strings that read as another venue.
test("review: a series title announces a conference, a sponsor names the community, an event word keeps its venue, and a start never crosses sponsors", () => {
  // Springer's series form: the acronym after the dash names a conference, never a journal that shares it, and an acronym that two venues share proves nothing
  assert.equal(brief("Security and Cryptography for Networks–SCN 2012"), "", "SCN is also the journal Security and Communication Networks");
  assert.equal(brief("Computational Logic—CL 2000"), "", "CL is also a journal");
  assert.equal(brief("World Wide Web–WWW 2021"), "CCF A WWW · CORE A* WWW", "the conference, not the journal of that name");
  assert.equal(brief("Applied Computing–SAC 2013"), "", "ACM's SAC; the series title shares no word with Selected Areas in Cryptography");
  assert.equal(brief("Selected Areas in Cryptography–SAC 2013"), "CCF C SAC · CORE B SAC");
  assert.equal(brief("Advances in Cryptology–ASIACRYPT 2009"), "CCF B ASIACRYPT · CORE A ASIACRYPT");
  // a curated start keeps the sponsors the string names: the IEEE's "… Conference on Computational …" is not COLING
  assert.equal(brief("Proceedings of the 2012 IEEE International Conference on Computational …, 2012"), "");
  assert.equal(brief("Proceedings of the 27th International Conference on Computational …, 2018"), "CCF B COLING · CORE B COLING");
  // the loose pass leaves organisations out on both sides; a special interest group the venue never mentions needs a rare word
  assert.equal(brief("Proceedings of the 14th ACM SIGSAC Workshop on Programming Languages and …, 2019"), "", "PLAS, not the SIGOPS workshop PLOS");
  assert.equal(brief("Proceedings of the 22nd ACM SIGSOFT International Symposium on Foundations …, 2014"), "CCF A FSE · CORE A* FSE");
  // the seq fallback names the sponsors too: ACM/IEEE is IPSN's, not the ACM's CIKM; ACM SIGPLAN is SLE's, not the ACM/IEEE ICSE
  assert.equal(brief("Proceedings of the 17th ACM/IEEE International Conference on Information …, 2018"), "", "IPSN");
  assert.equal(brief("Proceedings of the 13th ACM SIGPLAN International Conference on Software …, 2019"), "", "SLE");
  assert.equal(brief("Proceedings of the 3rd annual ACM/IEEE international conference on Mobile …, 1997"), "CCF A MobiCom · CORE A* MOBICOM", "MobiCom was an ACM/IEEE conference then (an alias)");
  // an exact name with another event word is only the fallback: the symposium that says "symposium" itself comes first
  assert.equal(brief("1998 IEEE International Symposium on Neural Networks (ISNN), 1-12, 1998"), "CORE C ISNN", "not the IEEE Joint Conference IJCNN");
  assert.equal(brief("Proceedings of 37th Conference on Foundations of Computer Science, 2-11, 1996"), "CCF A FOCS · CORE A* FOCS", "Scholar's own word differs from FOCS's 'Symposium', and nothing else fits");
  // a venue's earlier names are aliases
  assert.equal(brief("Proceedings of the 3rd International Conference on Extreme Programming (XP …, 2002"), "CORE B XP");
});

// From sixteen more real profiles (music, geometry, SAT/SMT, theorem proving, social science, education, wireless, concurrency).
test("an acronym in a cut-off name whose other words are not the venue's is not the venue; a place and a publisher is no venue; names Scholar prints in another form", () => {
  assert.equal(brief("Proceedings of the 14th annual ACM SIGCSE conference on Innovation and …, 2009"), "CORE B ITiCSE", "not the SIGCSE Technical Symposium");
  assert.equal(brief("Proceedings of the 14th annual ACM SIGCSE conference on Innovation and technology in computer science education, 2009"), "CORE B ITiCSE");
  assert.equal(brief("Proceedings of the 2011 ACM SIGCOMM conference on Internet measurement …, 2011"), "CCF B IMC · CORE A IMC", "not SIGCOMM");
  assert.equal(brief("Proceedings of the 1st ACM SIGCOMM symposium on software defined networking …, 2015"), "", "SOSR");
  assert.equal(brief("Proceedings of the SIGMETRICS symposium on Parallel and distributed tools …, 1998"), "", "SPDT");
  assert.equal(brief("Proceedings of the 2020 ACM SIGCOMM conference on …, 2020"), "CCF A SIGCOMM · CORE A* SIGCOMM", "nothing but the acronym's own words is cut");
  assert.equal(brief("Nijmegen: ICIS, 2008"), "", "an institute's report series, not the Information Systems conference");
  assert.equal(brief("Cambridge: Cambridge University Press, 2008"), "");
  assert.equal(brief("International Conference on Logic for Programming Artificial Intelligence …, 2010"), "CORE B LPAR");
  assert.equal(brief("Logic for Programming, Artificial Intelligence, and Reasoning, 606-621, 2015"), "CORE B LPAR");
  assert.equal(brief("International conference on affective computing and intelligent interaction …, 2011"), "CORE B ACII", "CORE's name stops at 'Intelligent'");
  assert.equal(brief("International Symposium on Leveraging Applications of Formal Methods, 539-553, 2016"), "CORE C ISoLA", "Scholar cuts the subtitle at its comma");
});

// From twenty-eight more real profiles (databases, ubiquitous computing, distributed systems, games, KR, requirements, SLAM, recommender systems).
test("a spelled-out event wins over the acronym next to it; a digit glued to a short acronym is no year; talks and abstracts are secondary tracks", () => {
  assert.equal(brief("Ninth IEEE International Symposium on Wearable Computers (ISWC'05), 164-167, 2005"), "", "the Wearable Computers symposium, not the Semantic Web conference");
  assert.equal(brief("International symposium on wearable computers (ISWC) 2010, 1-8, 2010"), "");
  assert.equal(brief("International Semantic Web Conference (ISWC), 2019"), "CCF B ISWC · CORE A ISWC", "the one that really is ISWC");
  assert.equal(brief("Proc. KR'96, 304-314, 1996"), "CCF B KR · CORE A* KR", "a two-digit year after two letters is a year");
  assert.equal(brief("IFIP WG2 9, 2000"), "", "a working group, not the graph workshop WG");
  assert.equal(brief("AAAI International Conference on Weblogs and Social Media, 2013"), "CCF B ICWSM · CORE A ICWSM", "ICWSM's first name");
  assert.equal(brief("Proc. ACM Program. Lang. 6 (POPL), 1-29, 2022"), "CCF A POPL · CORE A* POPL", "a journal's abbreviated name before its track is not a spelled-out event");
  assert.equal(brief("ACM SIGGRAPH 2011 Talks, 1-1, 2011"), "");
  assert.equal(brief("ACM SIGGRAPH 98 Conference abstracts and applications, 282, 1998"), "");
  assert.equal(brief("Proceedings 1999 IEEE Symposium on Information Visualization (InfoVis' 99 …, 1999"), "", "the parenthesis names InfoVis; IVBI only begins the same way");
  assert.equal(brief("Proceedings of the 33rd international conference on Machine learning (ICML …, 2016"), "CCF A ICML · CORE A* ICML");
});

test("HCI International is not the journal HCI; a colloquium is not a conference that begins alike; IV is spelled both ways", () => {
  assert.equal(brief("HCI International 1, 5-10, 2001"), "", "the conference series, not the journal");
  assert.equal(brief("Proceedings of the 13th Colloquium for Information Systems Security …, 2009"), "", "CISSE, not ICISSP");
  assert.equal(brief("Proceedings of the 5th International Conference on Information Visualization …, 2001"), "CORE C IV", "not Information Visualization in Biomedical Informatics");
  assert.equal(brief("Information Visualization, 2007. IV'07. 11th International Conference, 631-636, 2007"), "CORE C IV");
});

test("a bare two-digit number after a two-letter acronym is not a year", () => {
  assert.equal(brief("DS 75-4: Proceedings of the 19th International Conference on Engineering Design, 2013"), "", "a Design Society report series");
  assert.equal(brief("KR'96, 304-314, 1996"), "CCF B KR · CORE A* KR", "an apostrophe makes it a year");
  assert.equal(brief("KR 2018, 2018"), "CCF B KR · CORE A* KR");
});

test("ACM's special interest groups are sponsors, not names: 'ACM SIGPLAN International Conference on Functional …' is ICFP", () => {
  assert.equal(brief("Proceedings of the 15th ACM SIGPLAN international conference on Functional …, 2010"), "CCF B ICFP · CORE A ICFP");
  assert.equal(brief("International Conference on Functional Programming, 117-128, 2010"), "CCF B ICFP · CORE A ICFP", "CCF's row spells it 'Function Programming'");
  assert.equal(brief("Proceedings of the 32nd ACM SIGPLAN International Conference on Compiler …, 2023"), "CCF B CC · CORE B CC");
  assert.equal(brief("Proceedings of the seventh ACM SIGACT-SIGMOD-SIGART symposium on Principles …, 1988"), "CCF B PODS · CORE A* PODS");
  assert.equal(brief("Proceedings of the 2024 ACM SIGPLAN International Symposium on Memory …, 2024"), "CORE C ISMM");
});

test("an acronym two venues share counts only with its name: ACM's SAC is not Selected Areas in Cryptography; 'USENIX ATC' is not the trusted-computing ATC", () => {
  assert.equal(brief("SAC 3, 1135-1139, 2003"), "", "ACM's Symposium on Applied Computing is not ranked");
  assert.equal(brief("Selected Areas in Cryptography, 36-55, 2007"), "CCF C SAC · CORE B SAC");
  assert.equal(brief("Selected Areas in Cryptography--SAC 2015, 21st International Conference …, 2015"), "CCF C SAC · CORE B SAC");
  assert.equal(brief("USENIX ATC 7, 2007"), "CCF A ACM SIGOPS ATC · CORE A USENIX");
  assert.equal(brief("2015 USENIX Annual Technical Conference (USENIX ATC 15), 417-429, 2015"), "CCF A ACM SIGOPS ATC · CORE A USENIX");
});

test("the Autonomous Agents conference and ICMAS are AAMAS's earlier forms; UM and AH are UMAP's", () => {
  assert.equal(brief("Proceedings of the third annual conference on Autonomous Agents, 69-76, 1999"), "CCF B AAMAS · CORE A AAMAS");
  assert.equal(brief("Proceedings of the first international conference on Autonomous agents, 228-236, 1997"), "CCF B AAMAS · CORE A AAMAS");
  assert.equal(brief("International Conference on User Modeling, 178-187, 2003"), "CORE A UMAP");
});

test("names that Scholar prints with the sponsor or a former wording: ACM SIGSOFT's ISSTA, the 2004–2010 CVPR, NAACL's HLT titles, an organisation named twice", () => {
  assert.equal(brief("Proceedings of the 31st ACM SIGSOFT International Symposium on Software …, 2022"), "CCF A ISSTA · CORE A ISSTA");
  assert.equal(brief("Proceedings of the 2002 ACM SIGSOFT international symposium on Software …, 2002"), "CCF A ISSTA · CORE A ISSTA");
  // cut after "on" it could be ISSTA or the Foundations of Software Engineering: no badge
  assert.equal(brief("Proceedings of the 2016 24th ACM SIGSOFT International Symposium on …, 2016"), "");
  assert.equal(brief("2010 IEEE Computer Society Conference on Computer Vision and Pattern …, 2010"), "CCF A CVPR · CORE A* CVPR");
  assert.equal(brief("Human Language Technologies: The 2010 Annual Conference of the North …, 2010"), "CCF B NAACL · CORE A NAACL");
  assert.equal(brief("USENIX security Symposium, 11th. USENIX, 2002"), "CCF A USENIX Security · CORE A* USENIX-Security");
});

test("earlier or sponsor-carrying names: SIGCSE's Technical Symposium, SPAA, SenSys, CoNEXT, SECON, SIGdial, PODS under SIGACT-SIGMOD; 'Proceedings ASE 2000.' names the event", () => {
  assert.equal(brief("Proceedings of the 54th ACM Technical Symposium on Computer Science …, 2023"), "CORE A SIGCSE");
  assert.equal(brief("Proceedings of the seventh annual ACM symposium on Parallel algorithms and …, 1995"), "CCF B SPAA · CORE B SPAA");
  assert.equal(brief("Proceedings of the 6th ACM conference on Embedded network sensor systems …, 2008"), "CCF B SenSys");
  assert.equal(brief("Proceedings of the 2008 ACM CoNEXT conference, 1-6, 2008"), "CCF B CoNEXT · CORE A CoNEXT");
  assert.equal(brief("2008 5th Annual IEEE Communications Society Conference on Sensor, Mesh and …, 2008"), "CCF B SECON · CORE B SECON");
  assert.equal(brief("Proceedings of the 18th Annual SIGdial Meeting on Discourse and Dialogue …, 2017"), "CORE B SIGdial");
  assert.equal(brief("Proceedings of the 1st ACM SIGACT-SIGMOD symposium on Principles of database …, 1982"), "CCF B PODS · CORE A* PODS");
  assert.equal(brief("Proceedings ASE 2000. Fifteenth IEEE International Conference on Automated …, 2000"), "CCF A ASE · CORE A* ASE");
  assert.equal(brief("Proceedings LCN 2001. 26th Annual IEEE Conference on Local Computer Networks …, 2001"), "CCF C LCN · CORE B LCN");
  // the proceedings' title word in front of ordinary words is nothing
  assert.equal(brief("Proceedings of Machine Learning Research 97, 1-10, 2019"), "");
});

test("a curated start keeps its own wording: RECOMB's annual 'Computational molecular biology' is not COLING's 'Computational Linguistics'; ASSETS and UbiComp's other spellings", () => {
  assert.equal(brief("Proceedings of the sixth annual international conference on Computational …, 2002"), "CCF B RECOMB · CORE B RECOMB");
  assert.equal(brief("Proceedings of the 23rd international conference on computational …, 2010"), "CCF B COLING · CORE B COLING");
  assert.equal(brief("Proceedings of the fifth international ACM conference on Assistive …, 2002"), "CCF C ASSETS · CORE A ASSETS");
  assert.equal(brief("Proc. Ubicomp 6, 2006"), "CCF A UbiComp");
});

test("the inverted title Scholar prints for older IEEE and ACM journals is read back: 'Computers, IEEE Transactions on' is IEEE Transactions on Computers", () => {
  // real strings of real profiles (single words and several; a line Scholar cut with an ellipsis; the volume or only the pages after it)
  assert.equal(brief("Computers, IEEE Transactions on 60 (3), 386-399, 2011"), "CCF A TC");
  assert.equal(brief("Computers, IEEE Transactions on, 1-1, 2011"), "CCF A TC");
  assert.equal(brief("Communications, IEEE Transactions on 30 (7), 1701-1719, 1982"), "CCF B TCOM");
  assert.equal(brief("Robotics, IEEE Transactions on 30 (2), 310 - 324, 2013"), "CCF B TR");
  assert.equal(brief("Pattern Analysis and Machine Intelligence, IEEE Transactions on 33 (5), 867 …, 2011"), "CCF A TPAMI");
  assert.equal(brief("Graphics, ACM Transactions on 31 (4), 1-11, 2012"), brief("ACM Transactions on Graphics 31 (4), 1-11, 2012"), "the ACM form too");
  assert.equal(brief("Selected Areas in Communications, IEEE Journal on 25 (3), 2007"), brief("IEEE Journal on Selected Areas in Communications 25 (3), 2007"));
  // only that form: nothing else is turned around
  assert.equal(brief("Smith Computers, Transactions on Something 1 (1), 2010"), "", "no IEEE or ACM in front of 'Transactions on': left as it is");
  assert.equal(brief("Proceedings of the IEEE 105 (3), 2017"), brief("Proceedings of the IEEE"), "a name that is not inverted is read as before");
});

test("'Biennial' qualifies an event like 'Annual', and IEEE Xplore's '4 pp.' is a page count, not part of the name", () => {
  assert.equal(brief("Proceedings of 5th Biennial Conference on Innovative Data Systems Research, 2011"), "CCF B CIDR · CORE A CIDR");
  assert.equal(brief("8th Biennial Conference on Innovative Data Systems Research, 2017"), brief("Conference on Innovative Data Systems Research, 2017"));
  assert.equal(brief("2006 IEEE International Symposium on Circuits and Systems, 4 pp., 2006"), "CCF B ISCAS · CORE C ISCAS");
  assert.equal(brief("2006 IEEE International Symposium on Circuits and Systems, 4 pp.-4542, 2006"), "CCF B ISCAS · CORE C ISCAS");
  assert.equal(brief("Biennial Report of the Society, 12 pp., 2006"), "", "a word that is no name is still no venue");
});

test("IEEE MultiMedia is a magazine: it does not take the rank of the symposium whose name it shortens to", () => {
  const magazine = resolver.resolve("IEEE MultiMedia 28 (2), 86-95, 2021");
  assert.deepEqual([magazine.ccf, magazine.core, magazine.kind], [null, null, "J"]);
  assert.equal(resolver.resolve("IEEE MultiMedia, 2019").core, null);
  for (const symposium of ["IEEE International Symposium on Multimedia (ISM), 2020", "International Symposium on Multimedia, 2019"]) {
    const r = resolver.resolve(symposium);
    assert.deepEqual([r.core && r.core.abbr, r.core && r.core.rank], ["ISM", "C"], symposium);
  }
});

test("white space does not matter: a venue with doubled spaces, tabs or line breaks is the same venue — a symposium of a conference with two spaces was taken for the conference", () => {
  const same = (a, b) => assert.deepEqual(resolver.resolve(a), resolver.resolve(b), JSON.stringify(a));
  same("AAAI  Fall  Symposium on Privacy and Language Technologies, 2016", "AAAI Fall Symposium on Privacy and Language Technologies, 2016");
  same("  AAAI Fall\tSymposium on Privacy and Language Technologies,\n2016 ", "AAAI Fall Symposium on Privacy and Language Technologies, 2016");
  same("(NeurIPS 2025)   NeurIPS Creative AI Track, 2025", "(NeurIPS 2025) NeurIPS Creative AI Track, 2025");
  const symposium = resolver.resolve("AAAI  Fall  Symposium on Privacy and Language Technologies, 2016");
  assert.deepEqual([symposium.ccf, symposium.core, symposium.secondary], [null, null, "fall symposium"], "no badge for a symposium");
  // the corpus, with its spaces tripled and padded: the same answer for every string of a sample
  const keys = Object.keys(JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "venues.expected.json"), "utf8"))).filter((_, i) => i % 5 === 0);
  const fresh = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases });
  for (const k of keys) assert.deepEqual(fresh.resolve("  " + k.replace(/ /g, "   ") + "  "), resolver.resolve(k), k);
});

test("a venue printed another way is the same venue: a trailing comma or full stop, other dashes, apostrophes and quotation marks, invisible characters (soft hyphen, zero-width space), composed or decomposed accents, no-break spaces — never a different badge", () => {
  const T = {
    "a trailing comma": (s) => s + ",", "a trailing full stop": (s) => s + " .", "en dashes": (s) => s.replace(/-/g, "–"), "curly quotes": (s) => s.replace(/'/g, "’").replace(/"/g, "”"),
    "zero-width spaces": (s) => s.replace(/ /g, " ​"), "soft hyphens": (s) => s.replace(/([a-z]{6})/g, "$1­"), "decomposed accents": (s) => s.normalize("NFD"), "no-break spaces": (s) => s.replace(/ /g, " ")
  };
  const keys = Object.keys(JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "venues.expected.json"), "utf8"))).filter((_, i) => i % 9 === 0);
  for (const [what, f] of Object.entries(T)) {
    const fresh = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases });
    for (const k of keys) assert.deepEqual(fresh.resolve(f(k)), resolver.resolve(k), `${what}: ${k}`);
  }
  // real cases: a track that a dash or an invisible character used to hide
  for (const s of ["AAAI (Late–Breaking Developments), 2013", "AAAI (Late-Breaking Developments), 2013", "(NeurIPS 2025) NeurIPS Creative AI Track, 2025", "AAAI Fall​ Symposium on Privacy and Language Technologies, 2016"]) {
    const r = resolver.resolve(s);
    assert.ok(r.secondary && !r.ccf && !r.core, s + " is a secondary track: no badge");
  }
  assert.ok(resolver.resolve("CHI‘20: ACM Conference on Human Factors in Computing, 2020").ccf, "a curly apostrophe in an event name no longer hides it");
});

test("an acronym with a page range is the event: 'AAMAS, 1-10, 2016' and 'CSCW, 1-25, 2017' are the conferences, not the journals of those names; no conference acronym is read as a journal", () => {
  for (const [s, abbr, tier] of [["AAMAS, 1-10, 2016", "AAMAS", "B"], ["AAMAS, 566-574, 2016", "AAMAS", "B"], ["CSCW, 1-25, 2017", "CSCW", "A"], ["CSCW, 10-19, 2017", "CSCW", "A"]]) {
    const r = resolver.resolve(s);
    assert.deepEqual([r.ccf && r.ccf.abbr, r.ccf && r.ccf.tier, r.ccf && r.ccf.kind], [abbr, tier, "C"], s);
  }
  // ... but the abbreviation of a journal that no conference has the acronym of is the journal's, with a page range as with a year; a number after it that is a volume or an edition is no page range
  for (const [s, want] of [["ACM DLT, 1-10, 2023", "CCF C ACM DLT"], ["TPAMI, 1-14, 2020", "CCF A TPAMI"], ["IEEE TPAMI, 10-14, 2020", "CCF A TPAMI"], ["TKDE, 1-14, 2020", "CCF A TKDE"],
    ["HCI 91, 73-87, 1991", ""], ["JMLR 49, 1-34, 2016", ""], ["DLT 2019", "CORE C DLT"]]) assert.equal(brief(s), want, s);
  // every conference of the CCF list with an acronym, in four forms: never a journal, never another venue
  const confs = ccf.venues.filter((v) => v.kind === "C" && v.abbr && /^[A-Z][A-Za-z0-9&-]{2,14}$/.test(v.abbr));
  assert.ok(confs.length > 300);
  for (const v of confs) for (const tail of [", 1-10, 2019", " 2019", ", 100-110, 2019", ", 1-12"]) {
    const r = resolver.resolve(v.abbr + tail);
    assert.ok(!r.ccf || (r.ccf.kind === "C" && (r.ccf.abbr === v.abbr || r.ccf.name === v.name)), `${v.abbr}${tail} → ${r.ccf && r.ccf.kind} ${r.ccf && r.ccf.name}`);
  }
});

test("a track at a venue is not the venue: 'Workshop' in a name the venue once had (AISTATS, EGSR, PETS, RV) does not make its workshops the venue's papers; a venue that is a workshop (HotOS, ASRU) keeps its badge", () => {
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core, r.secondary], [null, null, "workshop"], s); };
  for (const s of ["AISTATS Workshop on Causality, 2019", "International Conference on Artificial Intelligence and Statistics Workshops, 2019", "Workshop at AISTATS, 2019",
    "Eurographics Symposium on Rendering Workshops, 2019", "Runtime Verification Workshop, 2019", "PETS Workshop, 2019"]) none(s);
  // ... while the name the venue had, as printed, is the venue
  for (const [s, want] of [["International workshop on artificial intelligence and statistics, 33-40, 2005", "CCF C AISTATS · CORE A AISTATS"], ["Eurographics Workshop on Rendering Techniques, 103-114, 2001", "CCF B EGSR"],
    ["International Workshop on Privacy Enhancing Technologies, 186-206, 2004", "CCF C PETS · CORE A PETS"], ["Proceedings of the 12th IEEE Computer Security Foundations Workshop, 192-202, 1999", "CCF B CSFW · CORE A CSF"],
    ["11th USENIX Workshop on Hot Topics in Storage and File Systems (HotStorage 19), 2019", "CCF C HotStorage"], ["15th workshop on hot topics in operating systems (HotOS XV), 2015", "CCF B HotOS · CORE A HotOS"]]) assert.equal(brief(s), want, s);
  // every conference of both lists, with a track named in nine ways: a badge only from a row whose own official name holds that track word
  const names = [...ccf.venues.filter((v) => v.kind === "C").map((v) => v.name), ...core.venues.map((v) => v.name)].map((n) => n.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim()).filter((n) => !venues.secondaryWord(n));          // (a name that holds a track word has said it already)
  assert.ok(names.length > 1000);
  const forms = [(n) => n + " Workshops, 2019", (n) => "Workshop at " + n + ", 2019", (n) => "Workshop on Causality at the " + n + ", 2019", (n) => n + ": Companion Volume, 2019", (n) => n + " (Demo Track), 2019",
    (n) => "Doctoral Consortium of the " + n + ", 2019", (n) => n + " Posters, 2019", (n) => "Tutorial at the " + n + ", 2019", (n) => n + " Extended Abstracts, 2019"];
  const holds = (name, word) => venues.secondaryWords(name.replace(/\([^()]*\)/g, " ")).includes(word);
  // (a venue the aliases name with the word — SLT is the "Spoken Language Technology Workshop" — may carry it)
  const aliasHolds = (badge, word) => aliases.some((a) => (a.ccf === badge.abbr || a.core === badge.abbr) && [...(a.names || []), ...(a.former || [])].some((n) => holds(n, word)));
  for (const n of names) for (const f of forms) {
    const raw = f(n), word = venues.secondaryWord(raw), r = resolver.resolve(raw);
    for (const badge of [r.ccf, r.core]) if (badge) assert.ok(holds(badge.name, word) || aliasHolds(badge, word), `${raw} → ${badge.name}: a ${word} is not the venue`);
  }
});

test("a journal's own name with a volume is that journal: a one-word title in camel or capital letters is no acronym ('GeoInformatica 12 (3)'), and two journals that boil down to the same words are told apart by the whole name ('Human-Computer Interaction 23 (1)')", () => {
  for (const [s, abbr] of [["GeoInformatica 12 (3), 123-145, 2019", "GeoInformatica"], ["GeoInformatica 23 (1), 2019", "GeoInformatica"], ["GEOINFORMATICA 23 (1), 2019", "GeoInformatica"],
    ["Human–Computer Interaction 23 (1), 47-99, 2008", "HCI"], ["Human-computer interaction 15 (4), 263-322, 2000", "HCI"], ["HUMAN–COMPUTER INTERACTION 23 (4), 406-432, 2008", "HCI"]]) {
    const r = resolver.resolve(s);
    assert.equal(r.ccf && (r.ccf.abbr || r.ccf.name), abbr, s);
  }
  // ... but the proceedings that share those words are not it; the name with no volume (Scholar prints an online-first article so) is the journal, the one the string spells whole
  assert.equal(resolver.resolve("Proceedings of the ACM on Human-Computer Interaction 3 (3), 1-23, 2019").ccf, null);
  for (const s of ["Human-Computer Interaction, 2019", "Human-Computer Interaction"]) assert.equal(resolver.resolve(s).ccf.abbr, "HCI", s);
  // every journal of the CCF list, by its whole name with a volume, an issue, pages and a year, in the three ways Scholar writes it (the two "Proceedings of the ACM on …" journals are the
  // journal-first form of conferences: their papers are POPL's, CSCW's … and stay unranked)
  const journals = ccf.venues.filter((v) => v.kind === "J" && !/^Proceedings of the ACM on /.test(v.name));
  assert.ok(journals.length > 280);
  // (the volume of the year where the journal's numbering is known — aliases.js `volumeYear` — and 12 elsewhere)
  for (const v of journals) for (const f of [(n) => n + ` ${volumeOf(v.abbr, 2019)} (3), 123-145, 2019`, (n) => n.toLowerCase() + ` ${volumeOf(v.abbr, 2019)} (3), 123-145, 2019`, (n) => n.toUpperCase() + ` ${volumeOf(v.abbr, 2019)} (3), 123-145, 2019`,
    // ... and with an article number where the pages would be (ACM's "Article No.: 137", "article 75", "No. 3"; cut off at it)
    (n) => n + ` ${volumeOf(v.abbr, 2020)} (3), Article No.: 45, 2020`, (n) => n.toLowerCase() + ` ${volumeOf(v.abbr, 2020)} (3), article 45, 2020`, (n) => n + ` ${volumeOf(v.abbr, 2020)} (3), Article …, 2020`, (n) => n + ` ${volumeOf(v.abbr, 2020)} (3), No. 45, 2020`]) {
    const raw = f(v.name), r = resolver.resolve(raw);
    assert.ok(r.ccf && r.ccf.kind === "J" && r.ccf.name === v.name, `${raw} → ${r.ccf && r.ccf.name}`);
  }
});

test("the acronym a string opens with decides between venues whose names boil down to the same words: 'AAAI'17: Proceedings of the … AAAI Conference on Artificial Intelligence' is AAAI (CCF A), not IJCAI (B)", () => {
  for (const [s, want] of [["AAAI'17: Proceedings of the Thirty-First AAAI Conference on Artificial Intelligence, 4278-4284, 2017", "CCF A AAAI · CORE A* AAAI"], ["AAAI 2019: 33rd AAAI Conference on Artificial Intelligence, 2019", "CCF A AAAI · CORE A* AAAI"],
    ["IJCAI'18: Proceedings of the 27th International Joint Conference on Artificial Intelligence, 2018", "CCF B IJCAI · CORE A* IJCAI"], ["SDM '19: Proceedings of the SIAM International Conference on Data Mining, 123-145, 2019", "CCF B SDM · CORE A SDM"],
    ["Proceedings of the 3rd ACM SIGCOMM Conference on Internet Measurement, 91-100, 2003", "CCF B IMC · CORE A IMC"], ["Tenth International AAAI Conference on Web and Social Media, 2016", "CCF B ICWSM · CORE A ICWSM"]]) assert.equal(brief(s), want, s);
  // AAAI's own forms ("AAAI-23: Thirty-Seventh AAAI Conference …": the acronym said twice is said once; "… Conference on Artificial Intelligence (AAAI-07)": the acronym in the parenthesis
  // is not IJCAI's), and ACM's journal-first title with the track in its parenthesis ("(ISSTA)" is ISSTA, no longer ICSE; "(FSE)" is the Foundations of Software Engineering, not Fast Software Encryption)
  for (const [s, want] of [["AAAI-23: Thirty-Seventh AAAI Conference on Artificial Intelligence, 2023", "CCF A AAAI · CORE A* AAAI"], ["Proceedings of the 22th Conference on Artificial Intelligence (AAAI-07), 2007", "CCF A AAAI · CORE A* AAAI"],
    ["Proceedings of the ACM on Software Engineering 2 (ISSTA), 1009-1030, 2025", "CCF A ISSTA · CORE A ISSTA"], ["Proceedings of the ACM on Software Engineering 1 (FSE), 338-358, 2024", "CCF A FSE · CORE A* FSE"],
    ["2025 USENIX Annual Technical Conference (ATC'25), 2025", "CCF A ACM SIGOPS ATC · CORE A USENIX"], ["COLING-02: Machine Translation in Asia, 2002", ""], ["DS-30: Proceedings of DESIGN 2002", ""],
    // an acronym in front of a name that says what the event is about, in words that are not the venue's ("ITS" is CORE's Intelligent Tutoring Systems; this is ACM's Interactive Tabletops and Surfaces)
    ["ITS '14: ACM International Conference on Interactive Tabletops and Surfaces, 2014", ""], ["ITS 2014: International Conference on Intelligent Tutoring Systems, 2014", "CORE B ITS"],
    // ... while a theme or a note after the name is no name
    ["Proceedings of DiGRA 2007 Conference: Situated Play, 2007", "CORE C DIGRA"], ["ACM SIGGRAPH 2022 Conference Proceedings, Article No.: 11, Pages 1–10, 2022", "CCF A SIGGRAPH · CORE A* SIGGRAPH"]]) assert.equal(brief(s), want, s);
  // a journal and a conference that are called the same ("Computational Visual Media"): the acronym in the parenthesis names the conference; the bare name is the journal's, as before
  assert.equal(brief("Computational Visual Media (CVM), 2019"), "CCF C CVM");
  assert.equal(brief("Computational Visual Media 5 (2), 123-145, 2019"), "CCF B CVMJ");
  // an abbreviation with its organisation ("USENIX ATC") is not the bare acronym ("ATC" is CORE's Advanced and Trusted Computing)
  assert.equal(brief("ATC 2019"), "CORE C ATC");
  assert.equal(brief("USENIX ATC 2019"), "CCF A ACM SIGOPS ATC · CORE A USENIX");
  // every conference of the CCF list in the forms Scholar prints it, with its acronym where it has a plain one: a badge of another venue is never the answer (a missing one is) —
  // and the same for every conference of the CORE list (the two-letter and the organisation-prefixed acronyms are the collision-prone ones: they are in)
  const same = (r, v) => !r.ccf || r.ccf.abbr === v.abbr || r.ccf.name === v.name;
  const strip = (n) => n.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
  const plain = (a) => a && /^[A-Za-z][A-Za-z0-9&-]{1,}$/.test(a);
  const ccfConfs = ccf.venues.filter((v) => v.kind === "C");
  assert.equal(ccfConfs.length, 386);
  for (const v of ccfConfs) {
    const raws = [`Proceedings of the 12th ${strip(v.name)}, 123-145, 2019`, ...(v.abbr ? [`${strip(v.name)} (${v.abbr}), 123-145, 2019`] : []), ...(plain(v.abbr) ? [`${v.abbr} '19: Proceedings of the ${strip(v.name)}, 123-145, 2019`, `${v.abbr} 2019`] : [])];
    for (const raw of raws) { const r = resolver.resolve(raw); assert.ok(same(r, v), `${raw} → ${r.ccf && r.ccf.abbr}`); }
  }
  for (const v of core.venues) {
    const raws = [`Proceedings of the 12th ${strip(v.name)}, 123-145, 2019`, `${strip(v.name)} (${v.acronym}), 123-145, 2019`, ...(plain(v.acronym) ? [`${v.acronym} '19: Proceedings of the ${strip(v.name)}, 123-145, 2019`] : [])];
    for (const raw of raws) {
      const r = resolver.resolve(raw);
      assert.ok(!r.core || r.core.abbr === v.acronym || r.core.name === v.name, `${raw} → CORE ${r.core && r.core.abbr}`);
      // ... and the CCF list, on a CORE venue's line, names the same venue or nothing ("C&C" is not "CC")
      // (CORE's "SiggraphA" is a spelling nobody prints: "SIGGRAPH Asia" in a made-up "SiggraphA '19:" form is no case)
      assert.ok(!r.ccf || v.acronym === "SiggraphA" || venues.squash(r.ccf.abbr) === venues.squash(v.acronym) || resolver.index.sameVenue(r.ccf.abbr, v.acronym), `${raw} → CCF ${r.ccf && r.ccf.abbr}`);
    }
  }
});

test("what the resolver says about a track: `refused` only when a ranked venue was matched and withheld; the not-ranked breakdown counts secondary tracks of ranked venues, not every string with a track word", () => {
  const metrics = require("../src/lib/metrics.js");
  const r = (s) => resolver.resolve(s);
  assert.equal(r("AISTATS Workshop on Causality, 2019").refused, true);
  assert.equal(r("IEEE Communications Surveys & Tutorials 22 (3), 1909-1941, 2020").refused, false, "a journal that is on no list, whose title says Tutorials, is no track of a ranked venue");
  assert.equal(r("IEEE Communications Surveys & Tutorials 22 (3), 1909-1941, 2020").secondary, null, "... and the box that says why a line has no rank does not call it a tutorial");
  assert.equal(r("The Routledge companion to digital humanities, 2019").refused, false);
  assert.equal(r("ACL 2019").refused, false);
  const paper = (text) => ({ status: "found", role: "first", venue: r(text), venueText: text, citations: 0 });
  const s = metrics.summarize(["AISTATS Workshop on Causality, 2019", "IEEE Communications Surveys & Tutorials 22 (3), 1909-1941, 2020", "A new companion to digital humanities, 2012", "Cryptology ePrint Archive, 2019", "IACR Cryptol. ePrint Arch., 2020", "CoRR abs/1512.03385, 2015", "arXiv preprint arXiv:1, 2020", "Doctoral dissertation, MIT, 2015"].map(paper), "ccf");
  assert.deepEqual(s.unranked, { preprint: 4, secondary: 1, other: 3 });
  // a string with several track words: the venue whose own name holds the first is held to the others
  for (const t of ["International Workshop on Quality of Service (IWQoS) Posters, 2019", "Proceedings of the 15th ACM Workshop on Hot Topics in Networks: Posters, 2016", "IEEE International Conference on Emerging Technologies and Factory Automation Workshops, 2019"]) {
    const x = r(t);
    assert.ok(!x.ccf && !x.core && x.secondary, t);
  }
  assert.ok(venues.secondaryWords("Workshop on X: Posters and Demos").length === 3);
  // topical workshops at a venue that was once a workshop are not its old name
  for (const t of ["AISTATS Workshop on Artificial Intelligence for Healthcare, 2019", "PETS 2019 Workshop on Privacy-Preserving Machine Learning, 2019", "EGSR 2019 Workshop on Rendering for Games, 2019"]) assert.ok(!r(t).ccf && !r(t).core, t);
  // ... and the order of the words in an old name, and a cut-off one
  assert.equal(brief("Proceedings of the 13th IEEE workshop on Computer Security Foundations (CSFW-13), 2000"), "CCF B CSFW · CORE A CSF");
  assert.equal(brief("Eurographics Rendering Workshop, 1998"), "CCF B EGSR");
  assert.equal(brief("Proceedings of the 16th ACM Workshop on Hot Topics in Storage and File …, 2024"), "CCF C HotStorage");
  // an edition printed as the last two digits of the year the line ends with is no volume ("Graphics interface 98, 43-50, 1998"); a regional edition is not the venue it is named after
  assert.equal(brief("Graphics interface 98, 43-50, 1998"), "CCF C GI · CORE B GI");
  assert.equal(brief("ECRTS 2019-31ST EUROMICRO CONFERENCE ON REAL-TIME SYSTEMS, 1-25, 2019"), "CORE B ECRTS", "a year, a dash and an ordinal are no page range");
  assert.equal(brief("USENIX Security 22, 3255-3272, 2022"), "CCF A USENIX Security · CORE A* USENIX-Security");
  assert.equal(brief("Acm siggraph asia 7 (2), 1-10, 2008"), "");
  assert.equal(brief("ACM SIGGRAPH Asia 2009 papers, 1-10, 2009"), "CORE A* SiggraphA");
  assert.equal(brief("Nature 521 (7553), 436-444, 2015"), "");
  // a cut name that ends in dots is a cut name; the text is read in linear time
  assert.equal(brief("Proceedings of the 2019 ACM SIGSAC Conference on Computer and Communications..."), "CCF A CCS · CORE A* CCS");
  const t0 = Date.now();
  resolver.resolve("Nature" + " ,".repeat(40000) + "x");
  assert.ok(Date.now() - t0 < 500, "a long run of punctuation is read in linear time");
});

test("the seventh review: a venue's whole name beats a parenthesised acronym of another (SEC'17); a cut name needs four words that are not connectives; venues that are workshops by name keep their badge; a volume and an issue make a journal's line", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  // the organisation and the name are in the string: it is USENIX Security whatever the parenthesis says (SEC is IFIP's, and an Edge Computing symposium's)
  eq("Proceedings of the 26th USENIX Conference on Security Symposium (SEC'17), 1-18, 2017", "CCF A USENIX Security · CORE A* USENIX-Security");
  // AAAI's other form, "ACRONYM-19:", vetoes a name that boils down to another venue's too
  eq("SDM-19: SIAM International Conference on Data Mining, 2019", "CCF B SDM · CORE A SDM");
  // a cut name shows its start: four words that are not "on" or "and" — not "… Workshop on Artificial Intelligence and …"
  for (const s of ["Proceedings of the 2nd International Workshop on Artificial Intelligence and …, 2019", "Proceedings of the 12th ACM Workshop on Artificial Intelligence and …, 2019"]) assert.deepEqual([resolver.resolve(s).ccf, resolver.resolve(s).core], [null, null], s);
  eq("Proceedings of the 16th ACM Workshop on Hot Topics in Storage and File …, 2024", "CCF C HotStorage");
  // "USENIX ATC" read whole, in the forms Scholar prints it; never as the bare acronym
  for (const s of ["Proceedings of USENIX ATC, 1-14, 2009", "Proc. USENIX ATC, 2009", "2009 USENIX ATC, 1-14, 2009", "usenix atc, 2009"]) eq(s, "CCF A ACM SIGOPS ATC · CORE A USENIX");
  eq("ATC 2019", "CORE C ATC");
  // CCF lists RAID under its old name, CORE under the new one: the acronym in front is the venue of both
  eq("RAID '21: Proceedings of the 24th International Symposium on Research in Attacks, Intrusions and Defenses, 2021", "CCF B RAID · CORE A RAID");
  eq("RAID '08: Proceedings of the 11th International Symposium on Recent Advances in Intrusion Detection, 2008", "CCF B RAID · CORE A RAID");
  // old names with the notes of the CORE list ("prior to 2009 was …", "…; changed 2006")
  eq("PRIMA 2005: Pacific Rim International Workshop on Multi-Agents, 2005", "CORE B PRIMA");
  // a rule that narrowed the venue's names (the cut-name rule) still sees all of them
  eq("Proceedings of the 13th IEEE workshop on Computer Security Foundations, 2000", "CCF B CSFW · CORE A CSF");
  // venues that are workshops by name, or were: the list gives the name of today
  for (const [s, want] of [["2012 IEEE Spoken Language Technology Workshop (SLT), 234-239, 2012", "CCF C SLT"], ["International Workshop on Hybrid Systems: Computation and Control, 25-53, 2005", "CCF B HSCC"],
    ["International workshop on public key cryptography, 68-87, 2009", "CCF B PKC · CORE B PKC"],
    ["International Workshop on Verification, Model Checking, and Abstract …, 2002", "CCF B VMCAI · CORE B VMCAI"], ["22nd International Workshop on Fast Software Encryption, 2015", "CCF B FSE · CORE B FSE"],
    ["International Workshop on Computer Science Logic, 1-17, 1993", "CCF C CSL · CORE B CSL"], ["International Workshop on Recent Advances in Intrusion Detection, 17-35, 2002", "CCF B RAID · CORE A RAID"]]) eq(s, want);
  // ... and a topical workshop at one of them is still a workshop
  for (const s of ["SLT 2021 Workshop on Speech for Healthcare, 2021", "PKC 2019 Workshop on Post-Quantum Standards, 2019", "ICML Workshop on Machine Learning for Music, 2019"]) assert.ok(!resolver.resolve(s).ccf && !resolver.resolve(s).core, s);
  // a volume and an issue make a journal's line: an acronym that is no journal's, buried or leading, is not an event there — but a conference's proceedings with a volume are
  for (const s of ["PLOS Biology 3 (9), e300, 2005", "PLOS ONE 10 (12), e0143055, 2015", "IEEE MICRO 15 (1), 54-64, 1995"]) assert.ok(!resolver.resolve(s).ccf && !resolver.resolve(s).core, s);
  eq("ACM TKDD 6 (1), 2012", "CCF B TKDD");
  eq("Proc. VLDB Endow. 1 (2), 1379-1390, 2008", "CCF A VLDB · CORE A* VLDB");
  eq("VLDB Endowment 8 (7), 738, 2015", "CCF A VLDB · CORE A* VLDB");
  eq("Proceedings of CIDR 8 (1), 28, 2021", "CCF B CIDR · CORE A CIDR");
  eq("CCS 21 (2021), 15-19, 2021", "CCF A CCS · CORE A* CCS");
  eq("KDD 2019 (🌟 Top-3 Most Influential Papers), 2019", "CCF A SIGKDD · CORE A* KDD");
  // "refused" counts the tracks of listed venues whatever the spelling: the string without its track words names the venue
  for (const s of ["CHI'13 Extended Abstracts on Human Factors in Computing Systems, 787-792, 2013", "CHI '13 Extended Abstracts on Human Factors in Computing Systems, 787-792, 2013", "Adjunct Proceedings of the 28th Annual ACM Symposium on User Interface Software and Technology, 2015"]) {
    const r = resolver.resolve(s);
    assert.ok(r.refused && !r.ccf && !r.core, s);
  }
  assert.equal(resolver.resolve("IEEE Communications Surveys & Tutorials 22 (3), 1909-1941, 2020").refused, false);
  // the "@" of a workshop co-located with a conference (CEUR-WS) is a track word
  assert.deepEqual([venues.secondaryWords("NLP-DBPEDIA@ ISWC"), venues.secondaryWords("OM@ ISWC 2288"), venues.secondaryWords("Nature 521")], [["workshop"], ["workshop"], []]);
});

test("the eighth review: a cut name is not a whole one; the old name is the whole name part; notes after a volume are no issue; the same venue in the other list only", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // a cut name shows only the start of the name, and other workshops share it ("Search-Based Software" is Engineering or Testing): no badge for the cut ones, unless the start says four words of its own
  for (const s of ["Proceedings of the 7th International workshop on search-based software …, 2014", "Proceedings of the Second Workshop on Natural Language Generation …, 2022", "International Workshop on Machine Learning …, 2019"]) none(s);
  eq("International Workshop on Search-Based Software Engineering, 2009", "CORE B SSBSE");
  // an old name is the name part whole — not the end of a longer one ("NIPS Workshop on Machine Learning"), not a second track in front of it
  for (const s of ["NIPS Workshop on Machine Learning, 2016", "ICML Workshop on Machine Learning for Music, 2019", "Satellite Workshop of the 2021 IEEE Spoken Language Technology Workshop (SLT), 2021", "Student Workshop, 2012 IEEE Spoken Language Technology Workshop (SLT), 2012"]) none(s);
  eq("PRIMA 2005: Pacific Rim International Workshop on Multi-Agents, 2005", "CORE B PRIMA");
  eq("Proceedings. 11th IEEE Computer Security Foundations Workshop (Cat. No …, 1998", "CCF B CSFW · CORE A CSF");
  eq("Proceedings 15th IEEE Computer Security Foundations Workshop. CSFW-15, 119-128, 2002", "CCF B CSFW · CORE A CSF");
  // where the official name says "Workshop", a workshop about something that is not the venue's own subject is another workshop
  for (const s of ["PKC 2019 Workshop on Post-Quantum Cryptography, 2019", "CHES 2019 Workshop on Hardware Security for Embedded Systems, 2019"]) none(s);
  eq("International Workshop on Practice and Theory in Public Key Cryptography, 2019", "CCF B PKC · CORE B PKC");
  eq("VizSEC 2007: Proceedings of the Workshop on Visualization for Computer …, 2008", "CORE C VizSec");
  // the names a venue had are not its wording: a conference of MSR, SLT, VMCAI is not a clash with them
  eq("2020 IEEE/ACM 17th International Conference on Mining Software Repositories, 2020", "CCF C MSR · CORE A MSR");
  eq("VMCAI-19: International Conference on Verification, Model Checking and Abstract Interpretation, 2019", "CCF B VMCAI · CORE B VMCAI");
  // a note after a number is not a volume's issue: "ASE 19 (Distinguished Paper Award)" is the 19th ASE, not a journal's line
  for (const [s, want] of [["ASE 19 (Distinguished Paper Award), 2019", "CCF A ASE · CORE A* ASE"], ["CSCW 19 (Best Paper Award), 2019", "CCF A CSCW · CORE A CSCW"], ["WWW 19 (Best Paper), 2019", "CCF A WWW · CORE A* WWW"], ["KDD 19 (Oral), 2019", "CCF A SIGKDD · CORE A* KDD"],
    ["ASE 19 (3), 2019", ""]]) eq(s, want === "" ? brief("ASE 19 (3), 2019") : want);
  // another venue that squashes to the same acronym lends no words ("C&C" is Creativity and Cognition, "CC" Compiler Construction)
  eq("C&C '22: Proceedings of the 14th Conference on Creativity and Cognition, 2022", "CORE B C&C");
  // the track count: a journal has no tracks
  assert.equal(resolver.resolve("2019 IEEE symposium series on computational intelligence (SSCI), 230-237, 2019").refused, false);
});

test("the ninth review: a renamed venue's workshops (WACV), the acronym before a former name, spelling variants of a subject, former names with a sponsor, issues like (3S), an ampersand sets two acronyms apart", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // CORE still lists WACV under the name of the IEEE Workshop on Applications of Computer Vision; it is the Winter Conference, and the workshops of it are not it
  eq("Proceedings of the IEEE/CVF Winter Conference on Applications of Computer Vision, 2023", "CORE A WACV");
  eq("Proceedings Fourth IEEE Workshop on Applications of Computer Vision. WACV'98 …, 1998", "CORE A WACV");
  for (const s of ["Proceedings of the IEEE/CVF Winter Conference on Applications of Computer Vision (WACV) Workshops, 2023", "WACV Workshops, 2019"]) none(s);
  // the venue's acronym in front of an old name, "Proceedings of the" after it, an acronym that ends in "s"
  eq("MSR '06: Proceedings of the 2006 international workshop on Mining software repositories, 2006", "CCF C MSR · CORE A MSR");
  eq("CHASE '08: Proceedings of the 2008 international workshop on Cooperative and human aspects of software engineering, 2008", "CORE B CHASE");
  eq("HotStorage '22: Proceedings of the 14th ACM Workshop on Hot Topics in Storage and File Systems, 2022", "CCF C HotStorage");
  eq("CHES 2005: International Workshop on Cryptographic Hardware and Embedded Systems, 2005", "CCF B CHES · CORE A CHES");
  // an old name printed with its sponsor, read without it, is no clash with "Conference" in the venue's wording
  eq("2015 IEEE/ACM 8th International Workshop on Cooperative and Human Aspects of Software Engineering, 2015", "CORE B CHASE");
  // spelling variants of a subject, and the older titles of PEPM and MiSE
  eq("2016 IEEE/ACM 8th International Workshop on Modeling in Software Engineering (MiSE), 2016", "CORE C MISE");
  eq("2017 IEEE/ACM 9th International Workshop on Modelling in Software Engineering (MiSE), 2017", "CORE C MISE");
  eq("PEPM '02: Proceedings of the 2002 ACM SIGPLAN workshop on Partial evaluation and semantics-based program manipulation, 2002", "CCF C PEPM · CORE C PEPM");
  // a cut subject must begin the subject of one of the venue's names, and say two words of it; one word is anybody's
  eq("Proceedings of the 13th international workshop on Network and operating …, 2003", "CCF B NOSSDAV");
  eq("Public Key Cryptography-PKC 2003: 6th International Workshop on Theory and …, 2002", "CCF B PKC · CORE B PKC");
  for (const s of ["Proceedings of the 12th Workshop on Visualization for …, 2019", "Proceedings of the 12th Workshop on Hot Topics in …, 2019"]) none(s);
  // a cut name is no whole name: the whole old name, then the cut (what follows may be a subtitle) — unless its own acronym follows the name
  none("International Workshop on Verification, Model Checking, and Abstract Interpretation …, 2019");
  eq("International Workshop on Verification, Model Checking, and Abstract Interpretation (VMCAI) …, 2019", "CCF B VMCAI · CORE B VMCAI");
  // an issue looks like one: "(3S)", "(5s)", "(3pt2)", Nature's four digits — a note, an "Oral" or a year does not
  for (const [s, want] of [["SIGMOD Rec. 43 (3S), 2014", true], ["IEEE MICRO 35 (5s), 2015", true], ["Nature 521 (7553), 436-444, 2015", true], ["Foo 12 (3pt2), 5, 2015", true], ["ASE 19 (Best Paper), 2019", false], ["CCS 21 (2021), 15-19, 2021", false], ["KDD 19 (Oral), 2019", false]]) assert.equal(venues.prepare(s).hasIssue, want, s);
  none("IEEE MICRO 35 (5s), 2015");
  // an ampersand sets two acronyms apart ("C&C" is Creativity and Cognition, "CC" Compiler Construction) — unless the lists say they are one ("S&P", "SP"; "ASP-DAC", "ASPDAC" differ by a hyphen only)
  for (const s of ["C&C 2022, 2022", "C&C '22, 2022", "C&C 2022: Creativity and Cognition, 2022"]) eq(s, "CORE B C&C");
  eq("S&P 2019, 2019", brief("S&P 2019, 2019"));
  assert.ok(/CCF A S&P/.test(brief("S&P 2019, 2019")) && /CORE A\* SP/.test(brief("S&P 2019, 2019")), brief("S&P 2019, 2019"));
  eq("ASP-DAC 2004: Asia and South Pacific Design Automation Conference 2004 (IEEE …, 2004", "CCF C ASP-DAC · CORE B ASPDAC");
});

test("the tenth review: WACV's IEEE prints, the list view's cut conference line, a generic old title, an exact acronym, an ordinal is no issue, a cut name with its own acronym", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // WACV as IEEE printed it while it was the Workshop (inverted titles, dotted ones, the cut one) is WACV; as the Winter Conference's workshops it is not, in any form
  for (const s of ["Applications of Computer Vision (WACV), 2011 IEEE Workshop on, 155-162, 2011", "Applications of Computer Vision, 2008. WACV 2008. IEEE Workshop on, 1-8, 2008", "2005 Seventh IEEE Workshops on Applications of Computer Vision …, 2005", "2013 IEEE Workshop on Applications of Computer Vision (WACV), 75-82, 2013"]) eq(s, "CORE A WACV");
  // the list view cuts the conference's line ("… Applications of Computer …") and its workshops' line alike: no badge for either; the full title tells them apart
  none("Proceedings of the IEEE/CVF winter conference on applications of computer …, 2020");
  eq("Proceedings of the IEEE/CVF Winter Conference on Applications of Computer Vision, 2023", "CORE A WACV");
  none("Proceedings of the IEEE/CVF Winter Conference on Applications of Computer Vision (WACV) Workshops, 2023");
  // a title as generic as "Workshop on Machine Learning" is every sponsor's: no alias for ICML's first decade
  for (const s of ["IEEE Workshop on Machine Learning, 1-6, 2019", "Proceedings of the Fourth International Workshop on Machine Learning, 337-352, 1987"]) none(s);
  // the exact spelling first: "CC 2019" is Compiler Construction in both lists, "C&C 2022" Creativity and Cognition
  eq("CC 2019, 2019", "CCF B CC · CORE B CC");
  eq("C&C 2022, 2022", "CORE B C&C");
  // an ordinal in parentheses is no issue; a supplement is
  for (const [s, want] of [["CCS 21 (1st), 2021", false], ["Rendering Techniques 2005 (16th)", false], ["Bioinformatics 38 (Supplement_1), i1-i2, 2022", true], ["Foo 12 (Suppl 2), 5, 2015", true], ["Foo 12 (12), 5, 2015", true]]) assert.equal(venues.prepare(s).hasIssue, want, s);
  eq("CCS 21 (1st), 2021", "CCF A CCS · CORE A* CCS");
  // a cut name with the venue's own acronym in front: two words of the old name suffice
  eq("MSR '06: Proceedings of the 2006 international workshop on Mining software …, 2006", "CCF C MSR · CORE A MSR");
  eq("CHASE '08: Proceedings of the 2008 international workshop on Cooperative and human aspects of …, 2008", "CORE B CHASE");
  none("Proceedings of the 2006 international workshop on Mining software …, 2006");
  // spelling of a subject: endings and doubled letters are no difference (DAS's "Systems", MiSE's "Modelling")
  eq("2018 13th IAPR International Workshop on Document Analysis System (DAS), 2018", brief("2018 13th IAPR International Workshop on Document Analysis Systems (DAS), 2018"));
  assert.notEqual(brief("2018 13th IAPR International Workshop on Document Analysis System (DAS), 2018"), "");
});

test("an acronym in a parenthesis after a name of its own is that venue's only if most of the name is the venue's (found with the 9,000 most-cited conferences and journals of OpenAlex)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // other events that share an acronym with a listed one: each spelled out, in full
  for (const s of ["Innovations in Power and Advanced Computing Technologies (i-PACT)", "International Conference on Electronics, Computers and Artificial Intelligence (ECAI)",
    "International Conference on Information, Communications & Signal Processing (ICICS)", "International Conference on Information and Communication Systems (ICICS)", "International Conference on Signal Processing, Communication, Power and Embedded System (SCOPES)",
    "Advanced Solid-State Photonics (TOPS)", "International Conference on Devices, Circuits and Systems (ICDCS)", "International Conference on Computational Cybernetics (ICCC)"]) none(s);
  // the venue itself, spelled out, with abbreviations, with a location, with a sponsor, older names, joint events, a journal's track in the parenthesis
  eq("International Conference on Information and Communications Security (ICICS), 2019", brief("International Conference on Information and Communications Security (ICICS), 2019"));
  assert.notEqual(brief("International Conference on Information and Communications Security (ICICS), 2019"), "");
  eq("Proc. Conf. Des., Autom. Test Euro.(DATE), 2009", "CCF B DATE · CORE A DATE");
  eq("2019 IEEE International Conference on Robotics and Automation (ICRA), Montreal, QC, Canada", "CCF B ICRA · CORE A* ICRA");
  eq("International Conference on Machine Learning (ICML), 2019", "CCF A ICML · CORE A* ICML");
  eq("IEEE International Conference on Computational Science and Engineering (CSE) and IEEE International Conference on Embedded and Ubiquitous Computing (EUC)", "CORE C EUC");
  eq("Conference of the Asia-Pacific Chapter of the Association for Computational Linguistics and the International Joint Conference on Natural Language Processing (AACL-IJCNLP)", "CORE B IJCNLP");
  eq("Proceedings of the ACM on Human-Computer Interaction 4 (CSCW1), 1-26, 2020", "CCF A CSCW · CORE A CSCW");
  eq("International Phoenix Conference on Computers and Communications (IPCCC)", "CCF C IPCCC · CORE C IPCCC");          // (IPCCC's name before 2000)
  eq("Heterogeneous Computing Workshop (HCW)", "CORE C HCW");
  eq("International Conference on Industrial Electronics, Control and Instrumentation (IECON)", "CORE C IECON");
  eq("IEEE International Symposium on Object/Component/Service-Oriented Real-Time Distributed Computing (ISORC)", "CORE C ISORC");
  // a workshop of a renamed venue that does not say "Workshop on": WACV's workshops (the IEEE source name has no "Conference")
  none("IEEE Winter Applications of Computer Vision Workshops (WACVW)");
});

test("the same venue in the other list: what one list's wording finds brings the other list's row (found with the real profiles and the alternate titles of OpenAlex)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // each list words the venue differently: CCF's "ACM SIGCHI Conference on …" / CORE's "Designing Interactive Systems"; CCF's old MobiHoc name; CORE's "High Performance Distributed Computing"
  eq("Proceedings of the 2016 ACM Conference on Designing Interactive Systems, 1-10, 2016", "CCF C DIS · CORE A DIS");
  eq("Proceedings of the 15th ACM international symposium on Mobile ad hoc networking and computing, 2014", "CCF B MobiHoc · CORE B MOBIHOC");
  eq("Proceedings of the 34th International Symposium on High-Performance Parallel and Distributed Computing, 2025", "CCF A HPDC · CORE A HPDC");
  eq("Proceedings of the 2022 ACM on Asia Conference on Computer and Communications Security, 2022", "CCF C AsiaCCS · CORE A AsiaCCS");
  eq("Proceedings of the 15th ACM international symposium on Mobile ad hoc …, 2014", "CCF B MobiHoc · CORE B MOBIHOC");          // (cut off too)
  // a name of one word each (MICRO, ACM MM, VIS, ICS, Middleware) is the same word; the renamed ones the alias table pairs (GLOBECOM, SIGSPATIAL, APWeb, FORTE)
  eq("Proceedings of the ACM International Conference on Supercomputing, 261-270, 2011", "CCF B ICS · CORE A ICS");
  eq("Proceedings of the 12th annual ACM international conference on Multimedia …, 2004", "CCF A ACM MM · CORE A* ACMMM");
  eq("2014 IEEE Global Communications Conference, 698-703, 2014", "CCF C GLOBECOM · CORE B GLOBECOM");
  eq("Proceedings of the 16th ACM SIGSPATIAL international conference on Advances …, 2008", "CCF C SIGSPATIAL · CORE A SIGSPATIAL");
  // two rows of one acronym that are two venues share too few words to be one: FSE is the Foundations of Software Engineering and Fast Software Encryption in both lists
  eq("Proceedings of the ACM on Software Engineering 1 (FSE), 338-358, 2024", "CCF A FSE · CORE A* FSE");
  eq("International Workshop on Fast Software Encryption, 54-72, 2008", "CCF B FSE · CORE B FSE");
  for (const [ccfAbbr, coreAcronym] of [["FSE", "FSE"]]) {
    const rows = resolver.index.partners;
    const sw = [...rows.keys()].filter((e) => e.src === "ccf" && e.abbr === ccfAbbr);
    assert.equal(sw.length, 2);
    for (const e of sw) assert.equal((rows.get(e) || []).length, 1, "each FSE row has exactly one partner: " + e.name);
    for (const [a, other] of [["CC", "Creativity and Cognition"], ["ISC", "Industrial Simulation"], ["GI", "Global Internet"]]) {          // (homonyms: one acronym, two events)
      const x = [...rows.keys()].find((e) => e.src === "ccf" && e.abbr === a);
      assert.ok(!(rows.get(x) || []).some((y) => y.name.includes(other)), a + " and " + other + " are not one venue");
    }
    assert.ok(coreAcronym);
  }
  // a track word that the second venue does not own still blocks it
  none("Proceedings of the 2016 ACM Conference on Designing Interactive Systems Companion Publication, 2016");
});

test("a series title that is the name of an event of its own names that event's acronym: 'American Control Conference - ACC'95' is not CORE's Applied Computing Conference", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  none("Proceedings of 1995 American Control Conference - ACC'95");
  // a series title says no event; an ACM title that says one says the venue's own words
  eq("Advances in Cryptology–ASIACRYPT 2009", "CCF B ASIACRYPT · CORE A ASIACRYPT");
  eq("Proceedings of the ACM SIGPLAN 2002 Conference on Programming language design and implementation - PLDI '02", "CCF A PLDI · CORE A* PLDI");
  eq("Selected Areas in Cryptography–SAC 2013", "CCF C SAC · CORE B SAC");
});

test("sponsors, typos of 'proceedings' and spellings that the lists leave out (OpenAlex alternate titles, real profiles)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  eq("2012 10th IAPR International Workshop on Document Analysis Systems", "CORE B DAS");
  eq("2018 55th ACM/ESDA/IEEE Design Automation Conference", brief("2018 55th ACM/EDAC/IEEE Design Automation Conference"));
  assert.notEqual(brief("2018 55th ACM/ESDA/IEEE Design Automation Conference"), "");
  eq("Proceedings of the International Conference on Web Intelligence, 81-87, 2017", "CORE B WI");
  eq("2008 Ninth ACIS International Conference on Software Engineering, Artificial Intelligence, Networking, and Parallel/Distributed Computing", "CORE C SNPD");
  eq("EAI International Conference on Mobile and Ubiquitous Systems: Computing, Networking and Services", "CCF C MobiQuitous · CORE C Mobiquitous");
  eq("Procedings of the British Machine Vision Conference 2015", "CCF C BMVC · CORE A BMVC");
  eq("Proceesings of the 9th Biennial Conference on Innovative Data Systems Research, 2019", "CCF B CIDR · CORE A CIDR");
  // British and American spellings are one word in a whole name; the start of a cut name keeps the spelling it has
  eq("2014 Second IEEE Working Conference on Software Visualization, 11-19, 2014", "CORE B VISSOFT");
  eq("International Conference on Conceptual Modelling, 167-181, 2002", brief("International Conference on Conceptual Modeling, 167-181, 2002"));
  none("2014 international conference on information visualization theory and …, 2014");
});

test("names Scholar prints that the lists word differently are aliases: older, inverted, singular, with a sponsor left out (and IFIP's, HiPC's, the Phoenix conference are read whole)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  eq("European Conference on Parallel Processing, 112-123, 2011", "CCF B Euro-Par · CORE B EuroPar");
  eq("International Conference on Parallel Processing, 100-110, 2019", "CCF B ICPP · CORE B ICPP");
  eq("European Conference on Logics in Artificial Intelligence, 116-132, 2019", "CORE B JELIA");
  eq("International Conference on Coordination Languages and Models, 160-178, 1996", "CORE C Coordination");
  eq("2011 IEEE Intelligent Vehicles Symposium (IV), 788-793, 2011", "CORE B IEEE-IV");
  eq("Proceedings Real-Time Technology and Applications Symposium, 66-75, 1995", "CCF B RTAS · CORE A RTAS");
  eq("2014 17th Euromicro Conference on Digital System Design, 293-302, 2014", "CORE C DSD");
  eq("International Conference on Passive and Active Network Measurement, 102-111, 2011", "CCF C PAM · CORE B PAM");
  eq("IFIP Conference on Human-Computer Interaction, 440-452, 2009", "CCF C INTERACT · CORE B Interact");
  none("International Conference on Human-Computer Interaction, 137-146, 2011");          // (HCI International: no IFIP, no INTERACT)
  eq("Proceedings of the international conference for high performance computing …, 2015", "CCF A SC · CORE A SC");
  eq("2010 IEEE Wireless Communication and Networking Conference, 1-6, 2010", "CCF C WCNC · CORE B WCNC");
  eq("Proceedings of the 18th International Software Product Line Conference …, 2014", "CORE B SPLC");
  eq("Proceedings of the 2020 ACM Conference on International Computing Education Research", "CORE A ICER");
  eq("2010 6th World Congress on Services, 314-317, 2010", "CORE B SERVICES");
  eq("2005 International Symposium on Empirical Software Engineering, 2005., 10 pp., 2005", "CCF B ESEM · CORE A ESEM");
  eq("Proceedings of the 2025 Conference of the Nations of the Americas Chapter of the Association for Computational Linguistics: Human Language Technologies, 2025", "CCF B NAACL · CORE A NAACL");
  eq("IEEE International Conference on Computer Design: VLSI in Computers and Processors, 2004", "CCF B ICCD · CORE C ICCD");
  eq("2009 9th IEEE/ACM International Symposium on Cluster Computing and the Grid", "CCF C CCGRID · CORE B CCGRID");
  eq("2020 20th IEEE/ACM International Symposium on Cluster, Cloud and Internet Computing", "CCF C CCGRID · CORE B CCGRID");
  eq("International Conference on Networking, Architecture, and Storage, 2017", "CCF C NAS");
  // events of the same acronym that are not listed (aliases.js `shadow`)
  none("2022 International Conference on Information Networking (ICOIN)");
  none("2009 IEEE International SOC Conference (SOCC)");
  // journals: the title without the subtitle the list adds, and the old name of a renamed journal
  eq("Computational Geometry 1 (1), 13-34, 1991", "CCF C CGTA");
  eq("Discrete & Computational Geometry 10 (1), 1-10, 1993", brief("Discrete and Computational Geometry 10 (1), 1-10, 1993"));
  assert.notEqual(brief("Computational Geometry 1 (1), 13-34, 1991"), brief("Discrete & Computational Geometry 10 (1), 1-10, 1993"));
  eq("Journal of Systems Architecture 109, 101809, 2020", "CCF B JSA");
  eq("IEEE Transactions on Neural Networks 18 (6), 1815-1825, 2007", "CCF B TNNLS");
  // a cut "Symposium on Modelling, Analysis and Simulation of …" is MASCOTS in both lists, not the conference MSWiM (CORE's own name has "Model")
  eq("IEEE International Symposium on Modelling, Analysis and Simulation of …, 2019", "CCF C MASCOTS · CORE B MASCOTS");
  eq("ACM International Conference on Modeling, Analysis and Simulation of …, 2012", "CCF C MSWiM · CORE A MSWIM");
  // ... and what is not an alias stays without a badge
  none("International Conference on High Performance Computing, 86-105, 2023");
  none("Proceedings of the 2002 ACM symposium on Applied computing, 32-36, 2002");
});

test("the eleventh review: a pick among venues of one rating is no venue to carry over; sponsors and aliases that read another venue; abbreviated words; plural event words", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // "International Conference on Data Mining" fits ICDM and SDM, which CCF ranks alike (it takes the first) and CORE ranks apart: CORE's A* is not carried over — unless the string says the acronym
  none("Proceedings of the International Conference on Data Mining (DMIN), 2013");          // (an event of its own, at WORLDCOMP in Las Vegas)
  eq("International Conference on Data Mining, 2013", "CCF B ICDM");
  eq("Proceedings of the IEEE International Conference on Data Mining (ICDM), 2013", "CCF B ICDM · CORE A* ICDM");
  eq("SDM '19: Proceedings of the SIAM International Conference on Data Mining, 123-145, 2019", "CCF B SDM · CORE A SDM");
  // the IET and the ACIS organise conferences named after a field (IET's Image Processing, the Computer and Information Science of Kuala Lumpur): they are no sponsors to drop
  none("IET Conference on Image Processing (IPR 2012), 1-6, 2012");
  none("2012 International Conference on Computer & Information Science (ICCIS), 1-5, 2012");
  eq("3rd IET International Conference on Intelligent Environments (IE 07), 40-47, 2007", "CORE B IE");
  eq("2012 IEEE/ACIS 11th International Conference on Computer and Information Science (ICIS), 2012", "CORE C ICIS");
  eq("2008 Ninth ACIS International Conference on Software Engineering, Artificial Intelligence, Networking, and Parallel/Distributed Computing", "CORE C SNPD");
  // an alias that begins another venue's name is for whole strings only (SPLC's, SERVICES'); a title that is also a field counts for a line with a volume (a chapter of a book is no journal)
  none("Proceedings of the 5th international conference on Systems software …, 2010");
  none("2019 IEEE 12th World Conference on …, 2019");
  none("Computational geometry, 307-317, 2000");
  eq("Computational Geometry 11 (2), 69-81, 1998", "CCF C CGTA");
  // two concurrent series of one name, and a venue whose own name begins another's, are no aliases
  none("2008 7th IEEE International Conference on Cybernetic Intelligent Systems, 1-6, 2008");
  none("2015 IEEE 17th International Conference on High Performance Computing …, 2015");
  // "Annu." is "Annual"; "EG/VGTC" are EuroVis's sponsors; "Workshops" is "Workshop"
  eq("Proc. 52nd Annu. IEEE/ACM Int. Symp. Microarchitecture (MICRO), 2019", "CCF A MICRO · CORE A* MICRO");
  eq("Proc. Annu. Int. Cryptology Conf. (CRYPTO), 2019", "CCF A CRYPTO · CORE A* CRYPTO");
  eq("EG/VGTC Conference on Visualization (EuroVis '16), 2016", "CCF B EuroVis · CORE B EuroVis");
  eq("2010 19th IEEE International Workshops on Enabling Technologies: Infrastructures for Collaborative Enterprises, 30-35, 2010", "CORE C WETICE");
});


test("an acronym with its year glued on is the acronym; a workshop co-located with a venue is not the venue", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // IEEE Xplore prints "ICME2000", "SC20: …", "LAK26: …"
  eq("2000 IEEE International Conference on Multimedia and Expo. ICME2000 …, 2000", "CCF B ICME · CORE A ICME");
  eq("2020 SC20: International Conference for High Performance Computing …, 2020", "CCF A SC · CORE A SC");
  eq("Proceedings of the LAK26: 16th International Learning Analytics and …, 2026", "CORE A LAK");
  // "BEA@ACL2023", "FTL-IJCAI21": a workshop of the venue, whichever way the year is written
  none("BEA@ACL2023, 2023");
  none("BEA@ACL 2023, 2023");
  none("FTL-IJCAI21, 2021");
  assert.equal(resolver.resolve("BEA@ACL2023, 2023").secondary, "workshop");
});

test("real prints that missed a badge: a cut IEEE citation form, joint proceedings, a sponsor's typo, a glued year, a plural", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  const none = (s) => { const r = resolver.resolve(s); assert.deepEqual([r.ccf, r.core], [null, null], s); };
  // IEEE Xplore's "Name, YEAR. ACRONYM" form, cut on the acronym: the acronym (with or without its year) is the event's own
  eq("2003 International Symposium on Empirical Software Engineering, 2003. ISESE …, 2003", "CCF B ESEM · CORE A ESEM");
  eq("Embedded and Real-Time Computing Systems and Applications, 2009. RTCSA'09 …, 2009", "CORE B RTCSA");
  none("IEEE Global Telecommunications Conference Workshops, 2004. GlobeCom …, 2004");
  eq("25th International Conference on Software Engineering, 2003. Proceedings …, 2003", "CCF A ICSE · CORE A* ICSE");
  // joint proceedings and the digest of an EDA conference
  eq("2008 IEEE International Conference on Dependable Systems and Networks With …, 2008", "CCF B DSN · CORE A DSN");
  eq("1999 IEEE/ACM International Conference on Computer-Aided Design. Digest of …, 1999", "CCF B ICCAD · CORE A ICCAD");
  // "CFV" for the CVF; "2011IEEE" for "2011 IEEE"; "Applications" for "Application"; "… in Europe"
  eq("IEEE/CFV Conference on Computer Vision and Pattern Recognition, 2023", "CCF A CVPR · CORE A* CVPR");
  eq("2011IEEE 10th International Conference on Trust, Security and Privacy in …, 2011", "CCF C TrustCom · CORE B TrustCom");
  eq("International Conference on Smart Card Research and Advanced Applications, 22-41, 2017", "CORE C CARDIS");
  eq("Conference on Artificial Intelligence in Medicine in Europe, 152-157, 2003", "CORE B AIME");
  // CORE's SERA begins with its sponsor, ACIS, which is no sponsor to drop (it is part of ICIS's name): the print without it is an alias
  eq("International Conference on Software Engineering Research, Management and Applications, 2012", "CORE C SERA");
  eq("2012 10th ACIS International Conference on Software Engineering Research, Management and Applications (SERA 2012), 2012", "CORE C SERA");
  // a three-word journal name with an article number where the pages would be (the lines of ACM TOG, 4 real ones, had no badge: only a name of four words may be followed by words)
  eq("ACM Transactions on Graphics (Proc. of Siggraph'2022) 41 (4), Article No.: 137, 2022", "CCF A TOG");
  eq("ACM Transactions on Graphics 38 (4 : SIGGRAPH 2019), Article 28, 2019", "CCF A TOG");
  // Oxford's article numbers where the pages would be ("btac817"), the names journals had, the series of Springer after a title
  eq("Bioinformatics 39 (1), btac817, 2023", "CCF A Bioinformatics");
  eq("Briefings in bioinformatics 22 (6), bbab315, 2021", "CCF B Briefings in Bioinformatics");
  eq("Bioinformatics-Oxford 19 (2), 149-155, 2003", "CCF A Bioinformatics");
  eq("Computer networks and ISDN systems 25 (7), 761-778, 1993", "CCF B CN");
  eq("Graphical models and image processing 57 (6), 453-461, 1995", "CCF C GMOD");
  eq("IEEE Transactions on Robotics and Automation 12 (4), 532-542, 1996", "CCF B TR");
  eq("Frontiers of Computer Science in China 1 (2), 156-165, 2007", "CCF B FCS");
  eq("Selected areas in cryptography - Lecture Notes in Computer Science, 130-144, 2003", "CCF C SAC · CORE B SAC");
  eq("European Symposium on Algorithms - Lecture Notes in Computer Science, 2005", "CCF B ESA · CORE A ESA");
  none("Lecture Notes in Computer Science 1603, 117-146, 1999");
  none("Artificial Intelligence Review 23 (2), 187-205, 2005");
  // IEEE Xplore's inverted title cut among the sponsors: "Computer Vision and Pattern Recognition, 2006 IEEE Computer Society …" is the IEEE Computer Society Conference on it (a workshop says so in its title)
  eq("Computer Vision and Pattern Recognition, 2006 IEEE Computer Society …, 2006", "CCF A CVPR · CORE A* CVPR");
  eq("Computer Vision and Pattern Recognition, 1999. IEEE Computer Society …, 1999", "CCF A CVPR · CORE A* CVPR");
  eq("Data Engineering, 2008 IEEE 24th International …, 2008", "CCF A ICDE · CORE A* ICDE");
  none("Computer Vision and Pattern Recognition Workshops (CVPRW), 2017 IEEE …, 2017");
  none("Machine Learning, 2006 IEEE …, 2006");
  // "IEEE Transaction on …" (singular) is a typo owners type, not another journal
  eq("IEEE Transaction on Parallel and Distributed Systems, 2220-2232, 2015", "CCF A TPDS");
  eq("IEEE Transaction On Image Processing 22 (6), 2327-2342, 2013", "CCF A TIP");
  // the whole IEEE name HiPC had, not cut off (its cut is as much HPCC's); the realistic cut of SPLC; a string that shows only the sponsors; a periodical's line is not a conference's
  eq("2016 IEEE 23rd International Conference on High Performance Computing, 2016", "CCF C HiPC");
  none("2015 IEEE 17th International Conference on High Performance Computing …, 2015");
  eq("Proceedings of the 24th ACM Conference on Systems and Software Product …, 2020", "CORE B SPLC");
  none("Proceedings of the 23rd International Systems and Software …, 2019");
  none("Proceedings of the Twenty-Seventh IFIP/IEEE International Conference on …, 2019");
  eq("Proceedings of the Eleventh IEEE/ACM/IFIP International Conference on …, 2016", "CCF B CODES+ISSS");
  none("SIGSPATIAL Special 12 (3), 2019");          // (the newsletter)
  // two lists read a cut differently: the whole name is the better reading, not the venue that merely begins with the visible words — unless the whole name's event word is not the string's
  // (SEW is a workshop, the string says symposium; SCA is a symposium, the string says conference): then neither reading is more than a guess
  none("Proceedings of the 2019 IEEE International Symposium on Software Engineering …, 2019");
  none("Proceedings of the 2019 International Conference on Computer Animation …, 2019");
  // Springer's proceedings volumes numbered in Roman: the volume and its description are no part of the name — but "Systems I: Regular Papers" is a journal's own title
  eq("Algorithmic Foundations of Robotics X: Proceedings of the Tenth Workshop on …, 2013", "CORE C WAFR");
  eq("Algorithmic Foundations of Robotics IX: Selected Contributions of the Ninth …, 2010", "CORE C WAFR");
  eq("IEEE Transactions on Circuits and Systems I: Regular Papers 51 (2), 342-353, 2004", "CCF C TCASI");
  eq("IEEE Transactions on Circuits and Systems I: Fundamental Theory and …, 1992", "CCF C TCASI");
  none("IEEE Transactions on Circuits and Systems II: Express Briefs 53 (5), 339-343, 2006");
  // ... and in figures: a book of a conference's proceedings named like a journal is never the journal (a real line; "Machine Learning 12:", "Artificial Intelligence 3:" the same)
  eq("Artificial Life 14: Proceedings of the Fourteenth International Conference on the Synthesis and Simulation of Living Systems", "CORE C ALIFE");
  none("Machine Learning 12: Proceedings of the Twelfth International Conference");
  eq("Artificial life 14: proceedings of the fourteenth international conference on the synthesis and simulation of living systems, 2014", "CORE C ALIFE");
  // (only where the number is the edition the words after it name: otherwise it is the journal's volume, and the journal stays)
  eq("Bioinformatics 21: Proceedings of ISMB 2005", "CCF A Bioinformatics");
  eq("Computer Graphics Forum 26: The Best Papers of Eurographics 2007", "CCF B CGF");
  eq("Information and Computation 204: Selected papers from ICALP 2004", "CCF A IANDC");
  eq("Artificial life 23 (2), 2017", "CCF C Artificial Life");
  // Springer's books of an event titled by subject, then the event's acronym and year: no journal of that subject (before, 293 CCF journals took "<name> 7: Proceedings of …");
  // read as "Machine Learning (ECML-95)", whose acronym names the venue only where the title fits it
  for (const l of ["Machine Learning: ECML-95, 1995", "Machine Learning: ECML-98, 137-142, 1998", "Machine Learning–ECML-93, 1993", "Machine Learning (ECML-95), 1995", "MACHINE LEARNING: ECML-95"]) eq(l, "CCF B ECML-PKDD · CORE A ECML PKDD");
  none("Electron Cyclotron Emission: EC-15");
  // a journal track is the conference's track and the journal's own article: the journal's chip, never the conference's (a real line)
  eq("ACM Transactions on Reconfigurable Technology and Systems (FCCM Journal Track), 2024", "CCF B TRETS");
  eq("Machine Learning (ECML PKDD Journal Track), 2020", "CCF B Machine Learning");
  none("FCCM Journal Track, 2024");
  none("International Conference on Software Engineering (ICSE) Journal-First, 2020");
  // ... and never a journal that only the word "Journal" of the track phrase made: ASE the conference is no ASE the journal, ICCV no IJCV (an independent review's cases)
  none("International Conference on Automated Software Engineering (ASE) Journal-First, 2020");
  none("WWW 2021 Journal Track, 2021");
  none("IEEE/CVF International Conference on Computer Vision Journal Track, 2021");
  none("AAAI Conference on Artificial Intelligence (Journal Track), 2021");
  none("SIGGRAPH 2023 (Journal Tracks), 2023");
  for (const c of core.venues) {
    const bare = resolver.resolve(`${c.name}, 2021`);
    if (bare.ccf && bare.ccf.kind === "J") continue;          // (a name both lists use — CORE's Intelligent Data Analysis symposium, CCF's journal of that name — is the journal with or without the phrase)
    const v = resolver.resolve(`${c.name} (Journal Track), 2021`);
    assert.ok(!v || !v.ccf || v.ccf.kind !== "J", c.name + " (Journal Track): no journal of the conference's words");
  }
  for (const l of ["Bioinformatics: AAAI-05, 2005", "Algorithmica (AAAI-05), 2005"]) assert.notEqual((resolver.resolve(l).ccf || {}).abbr, "AAAI", l + ": a one-word title is too little to say AAAI fits it");
  eq("Journal of Machine Learning Research: JMLR 2019", "CCF A JMLR");
  eq("World Wide Web: WWW'19", "CCF B WWW");
  eq("BIOINFORMATICS-OXFORD- 18, S354-S363, 2002", "CCF A Bioinformatics");
  eq("International Workshop on Wearable and Implantable Body Sensor Networks (BSN'06)", "CORE C BSN");
  // a book of abstracts only at the end of the line: "SIGMETRICS '17 Abstracts: Proceedings of …" holds the main track
  eq("SIGMETRICS '17 Abstracts: Proceedings of the 2017 ACM SIGMETRICS / International Conference on Measurement and Modeling of Computer Systems", "CCF B SIGMETRICS · CORE A* SIGMETRICS");
  eq("ACM Transactions on Graphics 38 (4 : SIGGRAPH 2019), Article 28, 2019", "CCF A TOG");
  for (const j of ccf.venues.filter((v) => v.kind === "J" && v.name.split(" ").length <= 4)) {
    const v = resolver.resolve(`${j.name} 7: Proceedings of the Seventh International Conference, 2005`);
    assert.ok(!v || !v.ccf || v.ccf.kind !== "J", j.name + ": no journal (a conference of that name — ASE — may be)");
  }
  eq("Advances in Neural Information Processing Systems 14: Proceedings of the 2001 Conference, 2002", "CCF A NeurIPS · CORE A* NeurIPS");
  eq("2013 humaine association conference on affective computing and intelligent …, 2013", "CORE B ACII");
  // a sponsor's acronym beside the name of another event: ACM SIGIR's International Conference on the Theory of Information Retrieval (ICTIR) is no SIGIR — three words of subject, one of them not SIGIR's
  none("Proceedings of the 2019 ACM SIGIR International Conference on Theory of Information Retrieval, 2019");
  none("ICTIR 2019: ACM SIGIR International Conference on Theory of Information Retrieval, 2019");
  eq("Proceedings of the 42nd International ACM SIGIR Conference on Research and Development in Information Retrieval, 2019", "CCF A SIGIR · CORE A* SIGIR");
  eq("Proceedings of 1993 IEEE International Conference on Computer Design ICCD'93 …, 1993", "CCF B ICCD · CORE C ICCD");
  // a known name followed by words that go on with it is another event's name, not the venue with a subtitle (rule R5: a subtitle is set off by a colon, a dash, a comma, a full stop, a slash or a parenthesis)
  none("International Conference on Computer Graphics and Interactive Techniques in Australasia and South East Asia (GRAPHITE)");
  none("Annual International ACM SIGIR Conference on Research and Development in Information Retrieval in the Asia Pacific Region");
  none("Data mining and knowledge discovery handbook, 1049-1077, 2010");
  eq("FINANCIAL CRYPTOGRAPHY AND DATA SECURITY, FC 2018 10957, 19, 2018", "CCF C FC · CORE A FC");
  eq("IEEE Computer Society Conference on Computer Vision and Pattern Recognition/Proceedings - ", "CCF A CVPR · CORE A* CVPR");
  // a supplemental volume is no main proceedings; the Roman page numbers of the front matter are no part of the name
  none("IEEE/IFIP International Conference on Dependable Systems and Networks - Supplemental Volume (DSN-S)");
  eq("IEEE transactions on visualization and computer graphics 20 (4), vi, 2014", "CCF A TVCG");
  eq("Proceedings-Real-Time Systems Symposium 2016, ix, 2016", "CCF A RTSS · CORE A RTSS");
  // the parts of the IEEE's Systems, Man and Cybernetics journal: Part A is today's Systems, Part B today's Cybernetics
  eq("IEEE Transactions on Systems, Man, and Cybernetics-Part A: Systems and …, 2004", "CCF B TSMC");
  eq("IEEE Trans. Systems, Man, and Cybernetics, Part B: Cybernetics 35 (6), 1098-1107, 2005", "CCF B IEEE Transactions on Cybernetics");
  eq("IEEE Transactions on Systems, Man, and Cybernetics, Part B (Cybernetics) 40 …, 2009", "CCF B IEEE Transactions on Cybernetics");
  eq("IEEE Transactions on Systems, Man, and Cybernetics, Part B (Cybernetics) 40 (3), 1-9, 2010", "CCF B IEEE Transactions on Cybernetics");
  eq("IEEE Transactions on Systems, Man, and Cybernetics, Part B 40 (3), 2010", "CCF B IEEE Transactions on Cybernetics");
  none("IEEE Transactions on Systems, Man, and Cybernetics, Part C (Applications and Reviews) 40 (1), 2010");
  eq("IEEE Transactions on Systems, Man, and Cybernetics, Part A: Systems and Humans 37 (6), 2007", "CCF B TSMC");
  // the joint Web Intelligence / Intelligent Agent Technology event is WI's; the 2000 volume title is EKAW's
  eq("IEEE/WIC/ACM International Conference on Web Intelligence and Intelligent Agent Technology", "CORE B WI");
  eq("Knowledge Engineering and Knowledge Management Methods, Models, and Tools, 1-16, 2000", "CORE B EKAW");
  // a venue's name that goes on with "and" and more words, before an acronym in a parenthesis, is another event's name: IEEE's ICIP is not "Image Processing and Robotics" (a subtitle set off by a colon stays)
  none("2020 International Conference on Image Processing and Robotics (ICIP)");
  eq("2020 IEEE International Conference on Image Processing (ICIP), 2020", "CCF C ICIP · CORE B ICIP");
  eq("Proceedings of the 4th conference on Designing interactive systems: processes, practices, methods, and techniques (DIS), 2002", "CCF C DIS · CORE A DIS");
  eq("IEEE International Symposium on Personal, Indoor and Mobile Radio Communications (PIMRC)", "CORE B PIMRC");
  // the acronym ICCC is also the Computational Cybernetics conference; the sections of SIGGRAPH that are no papers are tracks
  none("IEEE 3rd International Conference on Computational Cybernetics, 2005. ICCC 2005.");
  eq("International Conference on Computational Creativity (ICCC), 2019", "CORE C ICCC");
  none("ACM SIGGRAPH 2004 Computer animation festival on - SIGGRAPH '04");
  none("ACM SIGGRAPH 2004 Art gallery");
  none("IEEE International Symposium on Mixed and Augmented Reality - Arts, Media, and Humanities (ISMAR-AMH)");
  eq("ACM SIGGRAPH 2019 Papers", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  // a volume's title in Springer's series is a book of proceedings: never the journal of that title, and not the venue whose name the title boils down to when it names another one (ECML)
  none("Machine Learning - Lecture Notes in Computer Science, 2005");
  none("Distributed Computing - Lecture Notes in Computer Science, 2005");
  none("Pattern Recognition - Lecture Notes in Computer Science, 2005");
  eq("Machine Learning: ECML 2005 - Lecture Notes in Computer Science, 2005", "CCF B ECML-PKDD · CORE A ECML PKDD");
  // (the host of a workshop is no other venue: the workshop's own name says it)
  eq("2009 ICSE Workshop on Modeling in Software Engineering, 1-6, 2009", "CORE C MISE");
  // an acronym that is an English word counts as the string's only in capitals ("Networking Conference (WCNC)" is WCNC); the acronym the string names for a conference of the other list, whose name stands there too, is
  // not the journal of this list that has the same words (Crossref prints the conference without its "Conference")
  eq("Networking Conference (WCNC)", "CCF C WCNC · CORE B WCNC");
  eq("IFIP Networking Conference, 2019", "CCF C Networking · CORE B Networking");
  eq("2023 International Wireless Communications and Mobile Computing (IWCMC)", "CORE B IWCMC");
  eq("Wireless Communications and Mobile Computing 2019 (3), 1-10, 2019", "CCF C WCMC");
  // the symposium's older title in the singular, and the symposium CORE calls a conference
  eq("Proceedings Second IEEE Symposium on Computer and Communications", "CCF C ISCC · CORE C ISCC");
  eq("19th International Symposium in Robot and Human Interactive Communication", "CORE B RO-MAN");
  // what publishers print: an ordinal with its hyphen written out, a space missing after "of", ACM's 2024 title of the SIGGRAPH proceedings, a volume's subtitle after the colon (not a book's: "Intelligent Data Analysis: An Introduction")
  eq("Proceedings of the TwentySecond International Conference on Principles of Knowledge Representation and Reasoning", "CCF B KR · CORE A* KR");
  eq("Proceedings of the12th ACM SIGPLAN/SIGOPS International Conference on Virtual Execution Environments", "CCF B VEE · CORE B VEE");
  eq("Special Interest Group on Computer Graphics and Interactive Techniques Conference", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  eq("Proceedings of the Special Interest Group on Computer Graphics and …, 2025", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  none("Special Interest Group on Computer Graphics and Interactive Techniques Conference Courses");
  eq("Proceedings of the 12th International Conference on Extending Database Technology: Advances in Database Technology", "CCF B EDBT · CORE B EDBT");
  none("Intelligent Data Analysis: An Introduction, 403-427, 2007");
  none("Data Mining and Knowledge Discovery: Handbook");
  // names CORE words with a typo or another last word (PIMRC, CIFEr, I3DG) and the 2024 name of VIS; the symposium on Information Visualization (1995-2006) is not in the lists
  eq("2009 IEEE 20th International Symposium on Personal, Indoor and Mobile Radio Communications", "CORE B PIMRC");
  eq("2011 IEEE Symposium on Computational Intelligence for Financial Engineering and Economics", "CORE C IEEE CIFEr");
  eq("Proceedings of the ACM SIGGRAPH Symposium on Interactive 3D Graphics and Games", "CCF B I3D · CORE B I3DG");
  eq("2024 IEEE Visualization and Visual Analytics (VIS)", "CCF A IEEE VIS · CORE A IEEE VIS");
  none("IEEE Symposium on Information Visualization, 199-206, 2004");
  eq("2009 13th international conference information visualisation, 592-597, 2009", "CORE C IV");
  // the sponsor SIGEVO is no part of FOGA's name; ACM's series form with the word before the dash cut off repeats the title
  eq("Proceedings of the 18th ACM/SIGEVO Conference on Foundations of Genetic Algorithms", "CORE A FOGA");
  eq("SIGGRAPH Asia 2018 Technical Papers on   - SIGGRAPH Asia '18", "CORE A* SiggraphA");
  none("ACM SIGGRAPH 2004 Computer animation festival on - SIGGRAPH '04");
  // an event that says "Joint" is not a venue whose names never do (the Japanese Joint Symposium on Parallel Processing); the years a venue was held jointly say so in the title
  eq("2020 IEEE international conference on joint cloud computing, 86-93, 2020", "CCF C JCC");
  none("9th Joint Symposium on Parallel Processing, 136-198, 1997");
  none("Joint Pattern Recognition Symposium");
  eq("Proceedings IEEE Joint International Conference on Requirements Engineering …, 2002", "CCF B RE · CORE A RE");
  eq("Proceedings of the 1998 ACM SIGMETRICS joint international conference on Measurement and modeling of computer systems", "CCF B SIGMETRICS · CORE A* SIGMETRICS");
  eq("Proceedings of the joint international conference on Measurement and …, 2004", "CCF B SIGMETRICS · CORE A* SIGMETRICS");
  eq("2019 IEEE/WIC/ACM International Joint Conferences on Web Intelligence and Intelligent Agent Technologies", "CORE B WI");
  // and the other way round: a string that does not say "Joint" is not a venue only whose names that do boil down to its words (KI 2010 is no IJCAI, which met in
  // odd years then; ICB was its own conference until 2019; UbiComp '13's adjunct volume is titled without the word, its main volume with it), and a cut start that
  // such a name shares is claimed by none ("… International Conference on Natural Language …" is IJCNLP's start as much as INLG's or ICON's) — unless the string
  // names the venue's acronym, or the venue has a name without the word (AAMAS's proceedings, InSITE)
  none("Annual conference on artificial intelligence, 400-409, 2010");
  none("2019 International Conference on Biometrics (ICB), 1-8, 2019");
  none("Proceedings of the 2013 ACM conference on Pervasive and ubiquitous computing …, 2013");
  none("Proceedings of the 4th International Conference on Artificial Intelligence …, 1998");
  none("Proceedings of the 13th International Conference on Natural Language …, 2020");
  none("Natural Language Processing");
  eq("Artificial Intelligence: IJCAI 2005", "CCF B IJCAI · CORE A* IJCAI");
  eq("IJCAI'15: Proceedings of the 24th International Conference on Artificial Intelligence, 2015", "CCF B IJCAI · CORE A* IJCAI");
  eq("Proceedings of the 20th International Conference on Autonomous Agents and MultiAgent Systems, 2021", "CCF B AAMAS · CORE A AAMAS");
  eq("UbiComp '13: Proceedings of the 2013 ACM international joint conference on Pervasive and ubiquitous computing, 2013", "CCF A UbiComp");
  eq("Proceedings 7th International Conference on Computer Communications and …, 1998", "CCF C ICCCN · CORE B ICCCN");
  eq("Proceedings of the Informing Science and IT Education Conference", "CORE C InSITE");
  // a cut "ACM SIGPLAN … on Principles and practice of …" is PPDP's as much as PPoPP's (CORE names PPDP without its sponsor; ACM's titles name it): each by its own event word
  eq("Proceedings of the 11th ACM SIGPLAN conference on Principles and practice of …, 2009", "CORE C PPDP");
  eq("Proceedings of the 12th ACM SIGPLAN symposium on Principles and practice of …, 2007", "CCF A PPoPP · CORE B PPoPP");
  // PODS's papers are issue 2 of each volume of Proceedings of the ACM on Management of Data from 2024 on; the other issues, and volume 1, are SIGMOD's
  eq("Proceedings of the ACM on Management of Data 2 (2), 1-16, 2024", "CCF B PODS · CORE A* PODS");
  eq("Proceedings of the ACM on Management of Data 4 (2 (PODS), 1-26, 2026", "CCF B PODS · CORE A* PODS");
  eq("Proceedings of the ACM on Management of Data 2 (1), 1-27, 2024", "CCF A SIGMOD · CORE A* SIGMOD");
  eq("Proceedings of the ACM on Management of Data 1 (2), 1-26, 2023", "CCF A SIGMOD · CORE A* SIGMOD");
  // a congress (a colloquium, a forum, a summit) is an event of its own kind: the BigData Congress is not IEEE BigData, CISP not ICISP; a venue that is a congress stays one
  none("2015 IEEE International Congress on Big Data, 2015");
  none("BigData Congress 2016");
  none("2010 3rd International Congress on Image and Signal Processing, 2010");
  eq("2018 IEEE Congress on Evolutionary Computation (CEC), 2018", "CCF C IEEE CEC · CORE B CEC");
  eq("2019 IEEE International Conference on Big Data (Big Data), 2019", "CCF C IEEE BigData · CORE B BigData");
  // a name that is one word without its sponsor is not met by an event of another shape without it (ICN, London's VIZ, Bucharest's COMM, VolVis); its own shape is
  // (ACM's title for MM, IEEE's ISM), and so is a line with no event word (IEEE Visualization's old proceedings)
  none("Seventh International Conference on Networking (icn 2008)");
  none("2008 International Conference Visualisation");
  none("2010 8th International Conference on Communications");
  none("Symposium on Volume Visualization");
  eq("Proceedings of the 15th international conference on Multimedia, 152-153, 2007", "CCF A ACM MM · CORE A* ACMMM");
  eq("International Symposium on Multimedia", "CORE C ISM");
  eq("Proceedings Visualization'93, 119-125, 1993", "CCF A IEEE VIS · CORE A IEEE VIS");
  eq("Annual Cryptology Conference, 241-260, 2014", "CCF A CRYPTO · CORE A* CRYPTO");
  eq("2019 IFIP Networking Conference (IFIP Networking), 2019", "CCF C Networking · CORE B Networking");
  // JMLR's Workshop and Conference Proceedings were conferences' proceedings; an IEEE region's conference is that region's; Perner's ICDM is not the IEEE's
  none("Journal of Machine Learning Research W&CP 28 (3), 2013");
  none("Journal of Machine Learning Research - Proceedings Track 15, 315-323, 2011");
  eq("Journal of Machine Learning Research 15 (1), 1929-1958, 2014", "CCF A JMLR");
  none("2008 IEEE Region 5 Conference");
  eq("2019 IEEE Region 10 Conference (TENCON), 2019", "CORE C Tencon");
  none("Industrial Conference on Data Mining (ICDM), 2010");
  // Proceedings of the ACM on Software Engineering is FSE's and ISSTA's journal, named in the issue; without it, no venue (ICSE least)
  none("Proceedings of the ACM on Software Engineering 1, 2024");
  eq("Proceedings of the ACM on Software Engineering 1 (FSE), 1-24, 2024", "CCF A FSE · CORE A* FSE");
  // an edition the venue cannot have held that year is another venue's (`edition`): Bangladesh's ICCIT is not IEEE's CIT, a 5th "… Conference on Pattern Recognition …" in 2016 not
  // ICPR (its 23rd), a 10th "… Conference on Machine Learning and …" in 2018 not ICMLA (its 17th); the venues' own editions keep theirs
  none("2015 18th International Conference on Computer and Information Technology (ICCIT), 2015");
  none("Proceedings of the 5th International Conference on Pattern Recognition …, 2016");
  none("Proceedings of the 2018 10th International Conference on Machine Learning and Computing, 2018");
  none("Proceedings of the 2026 9th International Conference on Software Engineering …");
  eq("2016 23rd International Conference on Pattern Recognition (ICPR), 2016", "CCF C ICPR · CORE B ICPR");
  eq("2018 17th IEEE International Conference on Machine Learning and Applications (ICMLA), 2018", "CORE C ICMLA");
  eq("2017 IEEE/ACM 39th International Conference on Software Engineering …, 2017", "CCF A ICSE · CORE A* ICSE");
  eq("Proceedings of the 28th International Conference on Computational Linguistics, 2020", "CCF B COLING · CORE B COLING");
  // the fourth review: SIGGRAPH as a sponsor (a symposium SIGGRAPH is not) and SIGGRAPH's programs; a workshop "@" a venue, spaced or not; "Journal of X" for SIAM's
  // "Journal on X" (but INFORMS's misprint names INFORMS); a line in another script; acronyms other events share (IEEE IAS, the cartographers' ICC, EURO ASIC, the Cybernetic
  // Intelligent Systems series, the AIS's ICIS, IEEE's ICCE-Berlin); another publisher's abbreviation — each with the venue's own form beside it
  none("Proceedings of the 2006 ACM SIGGRAPH symposium on Videogames, 2006");
  none("ACM SIGGRAPH 2018 Panels, 2018");
  eq("ACM SIGGRAPH 2004 Papers, 2004", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  eq("Proceedings of the ACM SIGCOMM 2008 conference on Data communication, 2008", "CCF A SIGCOMM · CORE A* SIGCOMM");
  none("TrustML @ ICLR 2022, 2022");
  none("NeurIPS 2022 @ SyntheticData4ML, 2022");
  eq("Proceedings of the Seventh ACM Conference on Learning @ Scale, 2020", "CORE B L@S");
  none("Journal of Computing 3 (2), 2011");
  eq("SIAM Journal on Computing 50 (3), 2021", "CCF A SICOMP");
  eq("INFORMS: Journal of Computing 10, 1998", "CCF B INFORMS");
  none("VI Пущинская школа-конференция молодых ученых, 2002");
  none("第38届中国控制会议 (CCC 2019), 2019");
  none("IAS '95. Conference Record of the 1995 IEEE Industry Applications Conference, 1995");
  none("ICC 2019 International Cartographic Conference, 2019");
  none("Euro ASIC Conference (EURO ASIC), 1991");
  none("IEEE 10th International Conference on Cybernetic Intelligent Systems (CIS), 2011");
  eq("2011 IEEE 5th International Conference on Cybernetics and Intelligent Systems (CIS), 2011", "CORE C CIS");
  none("International Conference on Information Systems, ICIS 2019, 2019");
  eq("2019 IEEE/ACIS 18th International Conference on Computer and Information Science (ICIS), 2019", "CORE C ICIS");
  none("IEEE ICCE-Berlin, 2015");
  none("IEEE TOS 12 (3), 2019");
  eq("ACM TOS 15 (2), 2019", "CCF A TOS");
  // a second volume of posters, panels, workshops or demos has no rank (`trackVolume`): SIGCSE TS, ITiCSE, ICER, SPLC — the first volume has; other venues' "Volume 2" too (ASPLOS)
  none("Proceedings of the 55th ACM Technical Symposium on Computer Science Education V. 2, 1-2, 2024");
  none("Proceedings of the 2025 ACM Conference on International Computing Education Research V.2, 2025");
  none("Proceedings of the 23rd International Systems and Software Product Line Conference - Volume B, 2019");
  eq("Proceedings of the 55th ACM Technical Symposium on Computer Science Education V. 1, 1-7, 2024", "CORE A SIGCSE");
  eq("Proceedings of the 23rd International Systems and Software Product Line Conference - Volume A, 2019", "CORE B SPLC");
  eq("Proceedings of the Twenty-First International Conference on Architectural Support for Programming Languages and Operating Systems, Volume 2, 2016", "CCF A ASPLOS · CORE A* ASPLOS");
  // acronyms of other events that the names of a ranked venue boil down to, and the predecessors of IPDPS
  none("2022 2nd International Conference on Artificial Intelligence (ICAI)");
  none("2020 International Conference on Artificial Intelligence and Education (ICAIE)");
  none("2021 IEEE 3rd International Conference on Circuits and Systems (ICCS)");
  eq("International Parallel Processing Symposium (IPPS)", "CCF B IPDPS · CORE A IPDPS");
  eq("International Conference on Parallel Processing (ICPP), 2019", "CCF B ICPP · CORE B ICPP");
  none("IEEE/ACM International Conference on Software Engineering: New Ideas and Emerging Results (ICSE-NIER)");
  // the state of an article after the name ("early access", "in press", "Online ahead of print") and "pp." before the pages are no part of a journal's name
  for (const tail of [", early access, 2023", ", in press, 2023", ", accepted, 2023", ", Online ahead of print", " - Early Access", ", pp. 1-18, 2023", " 45 (6), pp. 7090-7106, 2023", " (in press)"]) eq("IEEE Transactions on Pattern Analysis and Machine Intelligence" + tail, "CCF A TPAMI");
  eq("Bioinformatics, in press, 2021", "CCF A Bioinformatics");
  eq("International Symposium on Computer Architecture, Pages 1–10, 2019", "CCF A ISCA · CORE A* ISCA");
  eq("Design Automation Conference, pages 123-145, 2019", "CCF A DAC · CORE A* DAC");
  // review 13: an acronym in capitals set off after the title says the event even where the title's words are a journal's whole name (LNAI's "Machine Learning: ECML 2004")
  eq("Machine learning: ECML 2004, 217-228, 2004", "CCF B ECML-PKDD · CORE A ECML PKDD");
  eq("Data Mining and Knowledge Discovery: PAKDD 2005", "CCF C PAKDD · CORE B PAKDD");
  eq("Artificial Intelligence: IJCAI 2005", "CCF B IJCAI · CORE A* IJCAI");
  eq("The VLDB Journal 12 (3), 123-145, 2019", "CCF A VLDBJ");
  // ... an unranked event of the name the string says (a journal for I3D, HPG and SCA; ACM's SAC) is no ranked venue of nearly the same words
  none("Proceedings of the ACM on Computer Graphics and Interactive Techniques 5 (1), 1-17, 2022");
  none("Proceedings of the 2010 ACM Symposium on Applied Computing …, 2010");
  none("ACM Symposium on Applied Computing X: Proceedings of the Tenth …, 2010");
  none("Annual International ACM SIGIR Conference on Research and Development in Information Retrieval in the Asia Pacific Region (SIGIR-AP)");
  // ... the name of a venue followed by words that are set off — the event word, "of", "on" are part of the name: "… Security Symposium, San Diego, California"
  eq("Network and Distributed System Security Symposium, San Diego, California", "CCF A NDSS · CORE A* NDSS");
  eq("IEEE Real-Time Systems Symposium, Lisbon, Portugal", "CCF A RTSS · CORE A RTSS");
  eq("Design, Automation and Test in Europe Conference, Grenoble, France", "CCF B DATE · CORE A DATE");
  eq("International Conference on Field-programmable Logic and Applications/International Conference on Field Programmable Logic and Applications", "CCF C FPL · CORE B FPL");
  eq("2015 IEEE 17th International Conference on High Performance Computing and Communications, 2015 IEEE 7th International Symposium on Cyberspace Safety and Security, and 2015 IEEE 12th International Conference on Embedded Software and Systems", "CCF C HPCC · CORE C HPCC");
  // ... a cut whose whole-name reading has another event word than the string (a symposium for a conference) disagrees with the other list's reading of its start: neither is more than a guess
  none("Software Engineering, 2010 IEEE 32nd …, 2010");
  // ... a leading acronym of a name that ends with its event word ("… Australasian Computing Education Conference") is that event's, and a year in front of a parenthesis is no volume
  none("ACE '17: Proceedings of the Nineteenth Australasian Computing Education Conference, 31-40, 2017");
  none("2nd International Seminar on Guidance and Counseling 2019 (ISGC 2019)");
  eq("WWW '19: The World Wide Web Conference, 2019", "CCF A WWW · CORE A* WWW");
  eq("International Conference on Shape Modeling and Applications 2005 (SMI'05 …, 2005", "CCF C SMI");
  // ... an article number after an acronym is read like pages
  eq("CSCW, Article 12, 2017", "CCF A CSCW · CORE A CSCW");
  // the model checkers' SPIN is not the spin physicists'
  none("International Spin Physics Symposium (SPIN)");
  eq("International Symposium on Model Checking of Software (SPIN)", "CCF C SPIN");
  // (another event of the same words stays without)
  none("International Conference on Smart Card Research and Advanced Systems, 2017");
});

test("a string that spells the whole name of one of the venues that share its words is that venue: the ACM's International Conference on Supercomputing (ICS) and the ACM/IEEE Conference on Supercomputing (SC)", () => {
  const eq = (raw, want) => assert.equal(brief(raw), want, raw);
  // ... ICS says "international" and SC does not; the names boil down to the same words, the spelling does not
  eq("Proceedings of the 25th international conference on Supercomputing, 2011", "CCF B ICS · CORE A ICS");
  eq("International Conference on Supercomputing, 456-474, 1987", "CCF B ICS · CORE A ICS");
  eq("Proceedings of the conference on Supercomputing, 1990", "CCF A SC · CORE A SC");
  eq("Conference on Supercomputing", "CCF A SC · CORE A SC");
  eq("Proceedings - Supercomputing", "CCF A SC · CORE A SC");
  eq("Proceedings of the 2006 ACM/IEEE conference on Supercomputing, 2006", "CCF A SC · CORE A SC");
  // ... the Information Security Conference (ISC), not IFIP's; the International Conference on Electronic Commerce (ICEC), not ACM's Conference on Electronic Commerce (EC)
  eq("Information Security Conference", "CCF C ISC · CORE C ISC");
  eq("Proceedings of the 10th international conference on Electronic commerce", "CORE C ICEC");
  eq("Proceedings of the 10th ACM conference on Electronic commerce", "CORE A* EC");
});

test("real prints that missed a badge: MASCOTS with 'Telecommunications', PROFES under its name until 2011, Internetware's title printed twice by ACM", () => {
  const eq = (raw, want) => assert.equal(brief(raw), want, raw);
  eq("Proceedings. 10th IEEE International Symposium on Modeling, Analysis and Simulation of Computer and Telecommunications Systems", "CCF C MASCOTS · CORE B MASCOTS");
  eq("11th IEEE/ACM International Symposium on Modeling, Analysis and Simulation of Computer Telecommunications Systems, 2003. MASCOTS 2003", "CCF C MASCOTS · CORE B MASCOTS");
  eq("Proceedings of the 12th International Conference on Product Focused Software Development and Process Improvement, 2011", "CORE B PROFES");
  eq("Proceedings of the 6th Asia-Pacific Symposium on Internetware on Internetware, 2014", "CCF C Internetware");
});

test("the fourteenth review: an acronym after the title names the venue (AAAI, SDM), the name a string spells never beats an acronym it names, a shadow is the spelled name, the series acronym honours the shadows", () => {
  const eq = (raw, want) => assert.equal(brief(raw), want, raw), none = (raw) => assert.equal(brief(raw), "", raw);
  // ... the venue's own acronym after its name ("…, AAAI 2019") is not IJCAI's or ICDM's words
  eq("Proceedings of the AAAI Conference on Artificial Intelligence, AAAI 2019", "CCF A AAAI · CORE A* AAAI");
  eq("SIAM International Conference on Data Mining, SDM 2019", "CCF B SDM · CORE A SDM");
  eq("SIAM International Conference on Data Mining; SDM 2019", "CCF B SDM · CORE A SDM");
  eq("SIAM International Conference on Data Mining - SDM '19", "CCF B SDM · CORE A SDM");
  // ... the acronym the string names is the venue, and the name it spells does not override another venue's acronym
  eq("Conference on Supercomputing (ICS)", "CCF B ICS · CORE A ICS");
  eq("International Conference on Supercomputing (SC)", "CCF A SC · CORE A SC");
  none("Human-Computer Interaction (CHI)");
  none("Human-Computer Interaction (IUI)");
  eq("EC '09: Proceedings of the 10th ACM conference on Electronic commerce", "CORE A* EC");
  eq("Proceedings of the 19th annual international conference on Supercomputing - ICS '05", "CCF B ICS · CORE A ICS");
  eq("Proceedings of the 5th conference on Creativity & cognition - C&C '05", "CORE B C&C");
  // ... an unranked event is shadowed by the name the string spells, not by every string that boils down to its words: ACM's Conference on Computer Graphics … is SIGGRAPH, the ACM Proceedings of … is not
  eq("ACM Conference on Computer Graphics and Interactive Techniques (SIGGRAPH 2019)", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  eq("ACM International Conference on Computer Graphics and Interactive Techniques", "CCF A SIGGRAPH · CORE A* SIGGRAPH");
  none("Proceedings of the ACM on Computer Graphics and Interactive Techniques 5 (1), 1-17, 2022");
  // ... the subtitle rule: "Joint" is not the venue's, an industrial track is a track
  none("Joint Network and Distributed System Security Symposium, San Diego");
  none("Proceedings of the 18th ACM/IFIP/USENIX Middleware Conference: Industrial Track");
  // ... ISC is also the supercomputing conference of Germany, which the lists do not hold; a volume of a series is no journal
  none("Supercomputing: 29th International Conference, ISC 2014, Leipzig, Germany, June 22-26, 2014");
  none("Supercomputing - ISC 2014");
  eq("Information Security Conference", "CCF C ISC · CORE C ISC");
  none("Journal of Cryptology - Lecture Notes in Computer Science, 2005");
});

test("a ranked conference's official name with its own acronym added (after the title, in a parenthesis, in front) is that venue's badge or none, never another venue's", () => {
  const sq = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const bare = (a) => sq(String(a).replace(/^(?:IEEE|ACM|IFIP|USENIX|SIAM)[\s/_-]+/i, ""));
  const rows = [...ccf.venues.filter((v) => v.kind === "C").map((v) => ({ src: "ccf", abbr: v.abbr, name: v.name })), ...core.venues.map((v) => ({ src: "core", abbr: v.acronym, name: v.name }))];
  const forms = (n, a) => [`${n}, ${a} 2019`, `${n}; ${a} 2019`, `${n} - ${a} '19`, `${n} (${a})`, `${a} 2019: ${n}`, `${a}'19: ${n}`, `Proceedings of the ${n}, ${a} 2019`, `${n}, ${a}`];
  const wrong = [];
  for (const row of rows) {
    if (!row.abbr || row.abbr.length < 2 || row.abbr === "ACM SIGOPS ATC") continue;          // (that row's own abbreviation is a name, not an acronym: "ACM SIGOPS ATC'19:" reads as CORE's ATC)
    const n = row.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    for (const raw of forms(n, row.abbr)) {
      const r = resolver.resolve(raw);
      for (const [src, badge] of [["ccf", r.ccf], ["core", r.core]]) {
        if (!badge) continue;
        const own = bare(badge.abbr) === bare(row.abbr) || bare(badge.abbr).replace(/^(?:acm)/, "") === bare(row.abbr).replace(/^(?:acm)/, "") || (row.src === "ccf" && src === "core" && resolver.index.sameVenue(row.abbr, badge.abbr)) || (row.src === "core" && src === "ccf" && resolver.index.sameVenue(badge.abbr, row.abbr));
        if (!own) wrong.push(`${raw} → ${src} ${badge.abbr}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} strings carry another venue's badge`);
});

test("every ranked name cut after any word (with the cut mark) gets the badge of a venue whose own words begin like the cut, or none", () => {
  const sq = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const toks = (x) => venues.canonTokens(x.replace(/\([^()]*\)/g, " "), "noOrg");
  const entries = [];
  for (const side of Object.values(resolver.index.sources)) for (const list of Object.values(side)) entries.push(...list.all);
  const rows = [...ccf.venues.map((v) => ({ src: "ccf", abbr: v.abbr, name: v.name })), ...core.venues.map((v) => ({ src: "core", abbr: v.acronym, name: v.name }))];
  const wrong = [];
  for (const row of rows) {
    const words = row.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim().split(" ");
    for (let k = 2; k < words.length; k++) for (const pre of ["", "Proceedings of the "]) {
      const cut = words.slice(0, k).join(" "), raw = `${pre}${cut} …, 2019`, cutToks = toks(cut);
      if (cutToks.length < 2) continue;
      const r = resolver.resolve(raw);
      for (const [src, b] of [["ccf", r.ccf], ["core", r.core]]) {
        if (!b) continue;
        const own = sq(b.abbr) === sq(row.abbr) || (row.src === "ccf" && src === "core" && resolver.index.sameVenue(row.abbr, b.abbr)) || (row.src === "core" && src === "ccf" && resolver.index.sameVenue(b.abbr, row.abbr));
        if (!own && !entries.some((e) => e.abbr === b.abbr && e.extra.some((n) => { const t = toks(n); return cutToks.every((w, i) => t[i] === w); }))) wrong.push(`${raw} → ${src} ${b.abbr}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} cuts carry a badge that does not begin like them`);
});

test("two venues read as different by the lists: the whole name as spelled beats a reading that left out the sponsor or went against the event word; one acronym of two venues goes by the sponsor", () => {
  const nameOf = (raw, src) => { const r = resolver.resolve(raw)[src]; return r ? r.name : null; };
  // ... IFIP's SEC is CCF's row of that name (CORE's "Information Security Conference" needed the IFIP dropped), and "International Symposium on Neural Networks" is CORE's ISNN (CCF's IJCNN went against "symposium")
  assert.equal(nameOf("IFIP International Information Security Conference", "ccf"), "IFIP International Information Security Conference");
  assert.equal(nameOf("Proceedings of the 15th IFIP International Information Security Conference, 100-110, 2019", "ccf"), "IFIP International Information Security Conference");
  assert.equal(brief("International Symposium on Neural Networks"), "CORE C ISNN");
  assert.equal(brief("Proceedings of the 15th International Symposium on Neural Networks, 100-110, 2019"), "CORE C ISNN");
  // ... CCF has two rows with the acronym SEC: the sponsor the string names says which
  assert.equal(nameOf("IFIP SEC 2019", "ccf"), "IFIP International Information Security Conference");
  assert.equal(nameOf("IFIP SEC'19", "ccf"), "IFIP International Information Security Conference");
  assert.equal(nameOf("IEEE/ACM SEC 2019", "ccf"), "ACM/IEEE Symposium on Edge Computing");
  assert.equal(nameOf("2018 IEEE/ACM Symposium on Edge Computing (SEC), 300-312, 2018", "ccf"), "ACM/IEEE Symposium on Edge Computing");
  // ... and the first of two readings is still no reading when neither is stronger
  assert.equal(brief("Proceedings of the 2019 Conference on X"), "");
});

test("every ranked venue's own official name gets its own list's badge — except the six that cannot: the two journal-first 'Proceedings of the ACM on …', the ACL Anthology's publisher string, two names that are also a journal's and one that is another conference's", () => {
  const sq = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const rows = [...ccf.venues.map((v) => ({ src: "ccf", abbr: v.abbr, name: v.name, kind: v.kind })), ...core.venues.map((v) => ({ src: "core", abbr: v.acronym, name: v.name, kind: "C" }))];
  const missed = [], other = [];
  for (const row of rows) {
    const n = row.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    // (the edition in the made-up line is the one the venue held in 2019 where its numbering is known — aliases.js `edition` — and the 15th elsewhere)
    const ed = resolver.index.editions.get(`${row.src}|${venues.squash(row.abbr || row.name)}`), nth = ed ? Math.round(ed[1] + (2019 - ed[0]) / (ed[2] || 1)) : 15;
    for (const raw of row.kind === "J" ? [`${n} ${row.src === "ccf" ? volumeOf(row.abbr, 2019) : 12} (3), 100-110, 2019`] : [n, `Proceedings of the ${nth}th ${n}, 100-110, 2019`]) {
      const b = resolver.resolve(raw)[row.src];
      if (!b) missed.push(`${row.src}:${row.abbr}`);
      else if (sq(b.abbr) !== sq(row.abbr) && b.name !== row.name) other.push(`${raw} → ${b.abbr}`);
    }
  }
  assert.deepEqual(other, [], "another venue's badge for a venue's own name");
  // (PACM PL and PACMHCI: papers of POPL, CSCW … in their journal form; ACL: the Anthology's publisher is printed for ACL, NAACL, EMNLP …; IDA and FIE: also the journals of those titles; Inscrypt: also ICISC)
  assert.deepEqual([...new Set(missed)].sort(), ["ccf:Inscrypt", "ccf:PACM PL", "ccf:PACMHCI", "core:ACL", "core:FIE", "core:IDA"]);
});

test("partner rows (one venue under the two lists' names): the official name of either brings the other's row — also where only one list's name holds the track word (NOSSDAV, REFSQ, FSE are 'Workshop's to one list)", () => {
  const entries = [];
  for (const side of Object.values(resolver.index.sources)) for (const list of Object.values(side)) entries.push(...list.all);
  const seen = new Set(), missed = [];
  for (const e of entries) for (const q of resolver.index.partners.get(e) || []) {
    const key = [`${e.src}:${e.abbr}`, `${q.src}:${q.abbr}`].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    for (const [from, to] of [[e, q], [q, e]]) {
      const n = from.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
      const r = resolver.resolve(n);
      if (r[from.src] && !r[to.src]) missed.push(`${from.src}:${from.abbr}`);
    }
  }
  assert.ok(seen.size > 280, `${seen.size} partner pairs`);
  assert.deepEqual(missed, []);
  // the real strings of NOSSDAV and the old workshop REFSQ: CORE's name for the first and CCF's for the second leave "Workshop" out, and the workshop is the venue, not a track of it
  for (const s of ["Proceedings of the 33rd Workshop on Network and Operating System Support for Digital Audio and Video", "Proceedings of the 22nd International Workshop on Network and Operating System Support for Digital Audio and Video"])
    assert.equal(brief(s), "CCF B NOSSDAV · CORE B NOSSDAV");
  assert.equal(brief("International Workshop on Requirements Engineering: Foundation for Software Quality"), "CCF C REFSQ · CORE B REFSQ");
  // … but only where the string is the whole official name: a workshop at the venue stays a track, and a cut name or the name followed by "Workshop" is not that name
  assert.deepEqual([resolver.resolve("AISTATS Workshop on Causality").ccf, resolver.resolve("AISTATS Workshop on Causality").core], [null, null]);
  for (const s of ["REFSQ Workshops, 2019", "Requirements Engineering: Foundation for Software Quality Workshops, 2019"]) assert.equal(resolver.resolve(s).ccf, null, s);          // (CCF's name for REFSQ lacks "Workshop")
  assert.equal(resolver.resolve("NOSSDAV Workshops, 2019").core, null);          // (CORE's name for NOSSDAV lacks it)
});

test("a bare acronym with its year glued on (\"ASE'19\", \"ICLR2020\") is the event of that year, as \"ASE '19\" and \"ASE 2019\" are — not the journal or the other venue that has the same letters", () => {
  const eq = (raw, want) => assert.equal(brief(raw), want, raw);
  // (before: the glued year stayed inside the acronym, nothing said "event", and CCF's journals ASE, CSCW, TCC, RE, AAMAS, IM — or CORE's Creativity and Cognition for CC — won)
  eq("ASE'19", "CCF A ASE · CORE A* ASE");
  eq("CSCW'19", "CCF A CSCW · CORE A CSCW");
  eq("TCC'19", "CCF B TCC · CORE B TCC");
  eq("RE'19", "CCF B RE · CORE A RE");
  eq("CC'19", "CCF B CC · CORE B CC");
  eq("AAMAS'19", "CCF B AAMAS · CORE A AAMAS");
  eq("IM'19", "CCF C IM · CORE B IM");
  eq("C&C'19", "CORE B C&C");
  eq("NDSS'05", "CCF A NDSS · CORE A* NDSS");
  eq("CAD'24", "");          // (a conference of its own; CCF's B is the journal Computer-Aided Design)
  // the year written against the acronym without an apostrophe is the same: "ICLR2020 and arXiv preprint …" (the paper is an ICLR one that is also on arXiv), "NeurIPS24 Datasets Track"
  eq("ICLR2020 and arXiv preprint arXiv:1910.01663, 2019", "CCF A ICLR · CORE A* ICLR");
  eq("NeurIPS24 Datasets Track, 2024", "CCF A NeurIPS · CORE A* NeurIPS");
  eq("NeurIPS'21 and arXiv preprint arXiv:2102.12470, 2021", "CCF A NeurIPS · CORE A* NeurIPS");
  eq("C&C2019", "CORE B C&C");          // (not CCF's Compiler Construction: "CC")
  // an acute accent, a grave accent or a prime between the acronym and its year is the apostrophe (real prints: "NANOARCH´15", "NT+ME`24")
  for (const mark of ["\u00b4", "`", "\u2032", "\u02b9", "\u2019"]) { eq(`NDSS${mark}19`, "CCF A NDSS · CORE A* NDSS"); eq(`ASE${mark}19`, "CCF A ASE · CORE A* ASE"); }
  eq("SC18", "CCF A SC · CORE A SC");
  // a title-cased one-word venue with its year glued on is still the venue (Scholar re-cases some strings): the one-word rule keeps it
  eq("Ijcai15", "CCF B IJCAI · CORE A* IJCAI");
  eq("Nips2016", "CCF A NeurIPS · CORE A* NeurIPS");
  // every acronym of the lists: where the spaced form names a venue, the glued form names the same one (it may name more: "Mobisys'19" has the shape of an acronym with its year, "Mobisys '19" does not)
  const abbrs = new Set([...ccf.venues.filter((v) => v.kind === "C").map((v) => v.abbr), ...core.venues.map((v) => v.acronym)].filter((a) => a && a.length > 1 && !/\s/.test(a)));
  assert.ok(abbrs.size > 800);
  const differ = [];
  for (const a of abbrs) for (const mark of ["'", "\u2019"]) {
    const spaced = brief(`${a} ${mark}19`);
    if (spaced && brief(`${a}${mark}19`) !== spaced) differ.push(`${a}: ${spaced} vs ${brief(`${a}${mark}19`)}`);
  }
  assert.deepEqual(differ.slice(0, 10), []);
  // … and so does the year jammed on ("ICLR2020", "ICML24"): never another venue than "ICLR 2020" names (a journal for a conference, Creativity and Cognition for Compiler Construction)
  const jammed = [];
  for (const a of abbrs) {
    if (!/^[A-Za-z&]{3,10}$/.test(a) || !/[A-Z]/.test(a)) continue;
    const spaced = brief(`${a} 2019`);
    for (const g of [`${a}2019`, `${a}19`]) { const got = brief(g); if (got && spaced && got !== spaced) jammed.push(`${g}: ${got} vs ${spaced}`); }          // (a title-case word — "Middleware2019" — may name the venue where "Middleware 2019" names none: the digits glued on say more)
  }
  assert.deepEqual(jammed.slice(0, 10), []);
});

test("the workshops held at a venue are not the venue, also where its own name says Workshop (NOSSDAV, REFSQ, PKC, CHES, HotOS …): 'X Workshops', 'Workshop at X'", () => {
  const sq = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const rows = [...ccf.venues.filter((v) => v.kind === "C").map((v) => ({ src: "ccf", abbr: v.abbr, name: v.name })), ...core.venues.map((v) => ({ src: "core", abbr: v.acronym, name: v.name }))];
  const bad = []; let seen = 0;
  for (const row of rows) {
    const name = row.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    if (!/\bworkshop\b/i.test(name) || /\bworkshops\b/i.test(name) || !row.abbr) continue;          // (a name that says "Workshops" is its own plural: WETICE)
    seen++;
    for (const raw of [`${row.abbr} Workshops, 2019`, `Workshop at ${row.abbr}, 2019`, `Workshop at the ${name}, 2019`, `${name} Workshops, 2019`, `${row.abbr} 2019 Workshops`, `${row.abbr}'19 Workshops`, `Workshops at ${row.abbr} 2019`]) {
      const b = resolver.resolve(raw)[row.src];
      if (b && (sq(b.abbr) === sq(row.abbr) || b.name === row.name)) bad.push(`${row.src}:${row.abbr} ← ${raw}`);
    }
  }
  assert.ok(seen > 70, `${seen} rows say Workshop`);
  assert.deepEqual(bad.slice(0, 10), []);
  // … while the venue's own name, in plural or with its subject, is the venue
  assert.equal(brief("2005 Seventh IEEE Workshops on Applications of Computer Vision …, 2005"), "CORE A WACV");
  assert.equal(brief("15th workshop on hot topics in operating systems (HotOS XV), 2015"), "CCF B HotOS · CORE A HotOS");
  assert.equal(brief("IEEE Workshop on Automatic Speech Recognition and Understanding"), "CCF C ASRU · CORE C ASRU");
});

test("a two-letter acronym with a four-digit year jammed on (\"RE2019\", \"CC2019\") is that event, as \"RE 2019\" is — not the journal RE or CORE's C&C", () => {
  assert.equal(brief("RE2019"), "CCF B RE · CORE A RE");
  assert.equal(brief("CC2019"), "CCF B CC · CORE B CC");
  assert.equal(brief("IM2019"), "CCF C IM · CORE B IM");
  assert.equal(brief("SC2018"), "CCF A SC · CORE A SC");
  const abbrs = new Set([...ccf.venues.filter((v) => v.kind === "C").map((v) => v.abbr), ...core.venues.map((v) => v.acronym)].filter((a) => /^[A-Za-z]{2}$/.test(a || "") && /[A-Z]/.test(a)));
  assert.ok(abbrs.size > 10);
  const differ = [];
  for (const a of abbrs) { const spaced = brief(`${a} 2019`), jam = brief(`${a}2019`); if (jam && jam !== spaced) differ.push(`${a}2019: ${jam} vs ${spaced || "nothing"}`); }
  assert.deepEqual(differ, []);
});

test("an ambiguous acronym with a volume and an issue is judged without throwing (the resolver of these tests is strict)", () => {
  // (the sixteenth review: `foreign` asked an "ambiguous" decision for its words; in production the throw was caught and the paper stayed unranked)
  for (const raw of ["FSE24 Computing 12 (3)", "FSE-2024 Poster 4 (1), 7", "ESEC/FSE2019 12 (3), 100-110, 2019", "GI20 Security 12 (3)"]) assert.doesNotThrow(() => resolver.resolve(raw), raw);
});

test("an acronym with its year glued on, in front of the venue's own name (\"TCC2020 International Colloquium on …\", \"NOSSDAV2019: International Workshop on …\"), reads as with a space: the name's venue, never another", () => {
  assert.equal(brief("TCC2020 International Colloquium on Automata, Languages, and Programming, 276-287, 2006"), brief("TCC 2020 International Colloquium on Automata, Languages, and Programming, 276-287, 2006"));
  assert.equal(brief("TCC2020 International Colloquium on Automata, Languages, and Programming, 276-287, 2006"), "CCF B ICALP · CORE A* ICALP");
  assert.equal(brief("C&C2019: Creativity and Cognition"), "CORE B C&C");          // (the century is not part of the acronym: CCF's "CC" is Compiler Construction)
  assert.equal(brief("NOSSDAV2019 International Workshop on Network and Operating System Support for Digital Audio and Video"), "CCF B NOSSDAV · CORE B NOSSDAV");
  // every conference of both lists, its own acronym glued to a year (or an apostrophe and two digits, or followed by a colon) before its official name
  const rows = [...ccf.venues.filter((v) => v.kind === "C").map((v) => ({ abbr: v.abbr, name: v.name })), ...core.venues.map((v) => ({ abbr: v.acronym, name: v.name }))];
  const conflict = [], lost = new Set();
  for (const r of rows) {
    if (!/^[A-Za-z&]{3,10}$/.test(r.abbr || "") || !/[A-Z]/.test(r.abbr)) continue;
    const name = r.name.replace(/\s*\([^()]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    for (const [glued, spaced] of [[`${r.abbr}2019 ${name}`, `${r.abbr} 2019 ${name}`], [`${r.abbr}'19 ${name}`, `${r.abbr} '19 ${name}`], [`${r.abbr}2019: ${name}`, `${r.abbr} 2019: ${name}`]]) {
      const a = brief(glued), b = brief(spaced);
      if (a && b && a !== b) conflict.push(`${glued.slice(0, 60)} → ${a} vs ${b}`);
      if (!a && b) lost.add(r.abbr);
    }
  }
  assert.deepEqual(conflict.slice(0, 10), []);
  assert.deepEqual([...lost], ["USENIX"], "the spaced form names a venue where the glued one names none: only USENIX (its own name is also an organisation)");
});


test("seventeenth review: a title-cased acronym with a glued year is the event, an ampersand venue needs its own spelling, a glued year after a word is a year", () => {
  const got = (v) => { const r = resolver.resolve(v); return [r.ccf ? `${r.ccf.abbr}${r.ccf.kind === "J" ? "(J)" : ""}` : "-", r.core ? r.core.abbr : "-"].join(" | "); };
  // the conference, not the journal of the same acronym (CCF lists both)
  for (const [v, want] of [["Ase'19", "ASE | ASE"], ["Ase2019", "ASE | ASE"], ["Www2019", "WWW | WWW"], ["Cscw'19", "CSCW | CSCW"], ["Tcc'19", "TCC | TCC"], ["Aamas2019", "AAMAS | AAMAS"]]) assert.equal(got(v), want, v);
  // journal volumes keep the journal
  assert.equal(got("Tog38 (4)"), "TOG(J) | -");
  assert.equal(got("Tpami42 (3), 1-14, 2020"), "TPAMI(J) | -");
  // "CC" is Compiler Construction and "IM" Integrated Network Management, not C&C or I&M
  for (const v of ["Cc'19", "Cc2019", "CC19"]) assert.equal(got(v), "CC | CC", v);
  for (const v of ["Im2019", "IM19"]) assert.equal(got(v), "IM | IM", v);
  // long words with an accent or a prime before the year keep their chip
  assert.equal(got("Collaboratecom´19"), "CollaborateCom | CollaborateCom");
  assert.equal(got("Evoapplications´19"), "- | EvoApplications");
  // a word that is also an acronym, with its year glued on, is still a word
  for (const v of ["Fast2019", "Micro2019", "Crisis2020", "Data", "Data 5 (2), 45, 2020"]) assert.equal(got(v), "- | -", v);
  // a year glued on after a track word or "Asia" is read as a year: the track or the Asia edition, never the main venue
  assert.equal(got("SIGGRAPH Asia2019"), "- | SiggraphA");
  for (const v of ["CVPR Workshops2020", "ICCV Workshops2019", "EMNLP Findings2020", "ICSE Companion2019"]) assert.equal(got(v), "- | -", v);
});

test("a name that opens with its year is a meeting's proceedings, not a journal (from the audit of the reference-style snapshot)", () => {
  // IEEE titles its proceedings "2010 Internet of Things (IOT)", "2011 7th International Wireless Communications and Mobile Computing Conference";
  // CCF's IEEE Internet of Things Journal (2014–) and the journal Wireless Communications and Mobile Computing had taken them
  assert.equal(brief("2010 Internet of Things (IOT), 1-8, 2010"), "");
  assert.equal(brief("2011 7th international wireless communications and mobile computing …, 2011"), "CORE B IWCMC");
  assert.equal(brief("2011 7th international wireless communications and mobile computing conference, 2011"), "CORE B IWCMC");
  // a journal's own line keeps its badge, and so does a year-led name that says it is a journal
  assert.equal(brief("IEEE Internet of Things Journal 7 (5), 4021-4030, 2020"), "CCF C IOT");
  assert.equal(brief("Wireless Communications and Mobile Computing 2021, 2021"), "CCF C WCMC");
  assert.match(brief("2019 IEEE Transactions on Mobile Computing 18 (3), 1-10, 2019"), /^CCF A TMC/);
});

test("the person's own venue mappings fill gaps only, by the whole name, marked as theirs", () => {
  const ppopp = "ACM SIGPLAN Symposium on Principles & Practice of Parallel Programming";
  const mine = [
    { text: "Proceedings of the 2015 Symposium on Odd Things 3, 1-10, 2015", list: "ccf", name: ppopp },
    { text: "PPoPP 2019", list: "core", name: "National Conference of the American Association for Artificial Intelligence" },
    { text: "Konferenz der Dinge", list: "core", name: "No Such Row" }
  ];
  const r = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, mine, strict: true });
  const got = (v) => { const x = r.resolve(v); return [x.ccf ? `${x.ccf.abbr}:${x.ccf.rule}` : "-", x.core ? `${x.core.abbr}:${x.core.rule}` : "-"].join(" | "); };
  // the same venue in other editions: years, ordinals and "Proceedings of the" aside; the other list's row of the same venue comes along, marked too
  for (const v of ["Proceedings of the 2016 Symposium on Odd Things, 2016", "17th Symposium on Odd Things, 1-5, 2017", "Twenty-Fifth Symposium on Odd Things, 2019"]) assert.equal(got(v), "PPoPP:mine | PPoPP:mine", v);
  // nothing looser: another event word, a track, a cut name
  for (const v of ["Conference on Odd Things, 2016", "Symposium on Odd Things Workshops, 2016", "Symposium on Odd …, 2016"]) assert.equal(got(v), "- | -", v);
  // never over a rank the lists give, and never to a row the list does not have
  assert.equal(got("PPoPP 2019, 2019"), "PPoPP:acronym | PPoPP:acronym");
  assert.equal(got("Konferenz der Dinge, 2019"), "- | -");
  // without mappings the resolver is the bundled one
  assert.equal(brief("Proceedings of the 2016 Symposium on Odd Things, 2016"), "");
  assert.equal(venues.mineKey("Proceedings of the Twenty-Fifth Symposium on Odd Things 3, 1-10, 2016"), "symposium on odd things");
  assert.equal(venues.mineKey("Symposium on Odd Things (SOT), 2016"), "symposium on odd things", "an acronym in brackets is the same venue");
  assert.notEqual(venues.mineKey("Symposium on Odd Things (Short Papers), 2016"), "symposium on odd things", "words in brackets are not");
});

test("the venue mappings, from an independent review: the paper page's ranked line wins, cut lines are never mapped, a row is its name and its kind, a saved line is read like the page's", () => {
  const analysis = require("../src/lib/analysis.js");
  const ijcai = "International Joint Conference on Artificial Intelligence";
  const r = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, strict: true, mine: [
    { text: "Proceedings of the Twenty-Seventh International Joint Conference on …, 2018", list: "ccf", name: ijcai },
    { text: "2018 International Joint Conference on Things, 2018", list: "ccf", name: ijcai },
    { text: "Computational Visual Things, 2020", list: "ccf", name: "Computational Visual Media", kind: "J" },
    { text: "Constraint Modelling and Reformulation (ModRef’09), 132, 2009", list: "core", name: "International Conference on Principles and Practice of Constraint Programming" }
  ] });
  // a cut line is no key: neither the saved one nor any line that starts the same
  for (const v of ["International Joint Conference on …, 2016", "Proceedings of the 2019 International Joint Conference on …, 2019"]) { const x = r.resolve(v); assert.ok(!x.ccf && !x.core && !x.assignable, v); }
  // the paper page's own line, ranked by the lists' rules, goes before the person's mapping of the profile line
  const owner = { name: "A Author" };
  const a = analysis.analyzeRow({ authorsText: "A Author", venueText: "2018 International Joint Conference on Things, 2018", title: "T", year: 2018 },
    { owner, resolver: r, resolved: { venue: "2018 International Joint Conference on Neural Networks (IJCNN), 1-8, 2018", t: "t" } });
  assert.equal(a.venue.ccf.abbr, "IJCNN"); assert.notEqual(a.venue.ccf.rule, "mine");
  // without a ranked page line, the mapping stands
  const b = analysis.analyzeRow({ authorsText: "A Author", venueText: "2018 International Joint Conference on Things, 2018", title: "T", year: 2018 }, { owner, resolver: r });
  assert.equal(b.venue.ccf.rule, "mine");
  // the journal picked is the journal, not the conference of the same name
  const c = r.resolve("Computational Visual Things, 2021");
  assert.equal(c.ccf.kind, "J"); assert.equal(c.ccf.abbr, "CVMJ");
  // the saved text is cleaned as the page's line is ("’09"), and the edition in the bracket is the same venue
  for (const v of ["Constraint Modelling and Reformulation (ModRef’09), 132, 2009", "Constraint Modelling and Reformulation (ModRef 2010), 1-5, 2010"]) assert.equal(r.resolve(v).core && r.resolve(v).core.rule, "mine", v);
  // what can be assigned: a named line no list ranks, not a preprint, not a nameless one
  assert.equal(!!r.resolve("TMLR, 2024").assignable, true);
  for (const v of ["arXiv preprint arXiv:2101.00001, 2021", "Proceedings of the 12th, 2004", "CVPR Workshops, 2019", "PPoPP 2019, 2019"]) assert.equal(!!r.resolve(v).assignable, false, v);
});

test("the venue mappings, second review: a page line that is a track goes first, a saved line keeps its whole length, a stored cut text is no key", () => {
  const analysis = require("../src/lib/analysis.js");
  const ijcai = "International Joint Conference on Artificial Intelligence";
  const r = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, strict: true, mine: [
    { text: "Odd Things Meeting, 2018", list: "ccf", name: ijcai },
    { text: "Proceedings of the Twenty-Seventh International Joint Conference on …, 2018", list: "ccf", name: ijcai }
  ] });
  const owner = { name: "A Author" };
  for (const page of ["IJCAI Workshop on Odd Things, 2018", "Proceedings of the IJCAI 2018 Workshops, 2018", "Companion of The Web Conference 2018, 2018"]) {
    const a = analysis.analyzeRow({ authorsText: "A Author", venueText: "Odd Things Meeting, 2018", title: "T", year: 2018 }, { owner, resolver: r, resolved: { venue: page, t: "t" } });
    assert.ok(!a.venue.ccf && !a.venue.core, page);
  }
  assert.equal(r.resolve("International Joint Conference on, 2020").ccf, null, "a stored cut text is no key");
  const long = "Proceedings of the " + "Very Long Name ".repeat(25) + "Symposium, 2020";
  assert.equal(!!r.resolve(long).assignable, false, "a line longer than a mapping keeps is not offered");
  assert.equal(venues.MINE_TEXT, 300);
});

test("a line made only of sponsors and publishers cannot be mapped: it names no venue, and its mapping would take every such line", () => {
  const r = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, strict: true, mine: [{ text: "IEEE, 2020", list: "ccf", name: "International Joint Conference on Artificial Intelligence" }] });
  for (const v of ["IEEE, 2020", "ACM, 2011", "Springer-Verlag, 2006", "IEEE Press, 2013", "Elsevier 2, 383-466, 2006"]) { assert.equal(venues.mineKey(v), "", v); assert.equal(!!r.resolve(v).assignable, false, v); }
  assert.equal(r.resolve("IEEE 11, 357-371, 2013").ccf, null);
  for (const v of ["TMLR, 2024", "USENIX Annual Technical Conference (ATC'26), 2026", "EPFL Workshop Notes Volume, 2020"]) assert.notEqual(venues.mineKey(v), "", v);
  // the checker can say why: such a line is flagged `generic`; a line with a name is not
  assert.equal(!!r.resolve("Springer-Verlag, 2006").generic, true);
  assert.equal(!!r.resolve("TMLR, 2024").generic, false);
});

test("a fifth review, 2026-11-03: unranked events that share a ranked venue's words — by their whole name — get no chip; the venues themselves keep theirs", () => {
  for (const line of ["52nd Annual Technical Conference Proceedings, 2009", "Annual Technical Conference Proceedings, 2019", "Proceedings of the 2016 Virtual Reality International Conference, 1-4, 2016", "International Conference on Virtual Reality, 2019",
    "2019 9th International Conference on Virtual Reality (ICVR), 2019", "International Symposium on Computer Vision, 2019", "International Symposium on Computers in Education, 2019", "2014 IEEE REGION 10 SYMPOSIUM, 2014", "Symposium on Applied Computing, 2019", "Annual Information Security Symposium, 2019",
    // the Services Conference Federation's own events (Springer), not IEEE's ICWS and CLOUD; "Cognitive Computing" is not CORE's ICCC (Computational Creativity)
    "Web Services–ICWS 2018: 25th International Conference, Held as Part of the Services Conference Federation, SCF 2018, 2018", "Cloud Computing–CLOUD 2018: 11th International Conference, Held as Part of the Services Conference Federation, SCF 2018, 2018",
    "Blockchain–ICBC 2018: First International Conference, Held as Part of the Services Conference Federation, SCF 2018, 2018", "Cognitive Computing–ICCC 2018: Second International Conference, Held as Part of the Services Conference Federation, SCF 2018, 2018"]) {
    const r = resolver.resolve(line);
    assert.ok(!r.ccf && !r.core, line + " → " + JSON.stringify([r.ccf && r.ccf.abbr, r.core && r.core.abbr]));
  }
  for (const [line, abbr] of [["2019 USENIX Annual Technical Conference (USENIX ATC 19), 475-488, 2019", "USENIX"], ["Proceedings of the USENIX Annual Technical Conference, 2005", "USENIX"], ["IEEE Virtual Reality Conference, 2010", "VR"], ["2019 IEEE Conference on Virtual Reality and 3D User Interfaces (VR), 2019", "VR"],
    ["2018 IEEE International Conference on Web Services (ICWS), 2018", "ICWS"], ["2019 IEEE 12th International Conference on Cloud Computing (CLOUD), 2019", "CLOUD"], ["International Conference on Computational Creativity (ICCC), 2019", "ICCC"]]) {
    assert.equal((resolver.resolve(line).core || {}).abbr, abbr, line);
  }
});

test("a fifth review, completed (2026-11-03): another journal of the same name by its volume, DBLP's proceedings part, a series named by its title, and two MDPI and one Korean namesake", () => {
  const brief2 = (line) => { const r = resolver.resolve(line); return [r.ccf && `CCF ${r.ccf.tier} ${r.ccf.abbr}`, r.core && `CORE ${r.core.rank} ${r.core.abbr}`].filter(Boolean).join(" · "); };
  // SCIS printed volume 66 in 2023; volume 53 that year is the Chinese edition (中国科学：信息科学, a real line of two profiles)
  assert.equal(brief2("Science China: Information Sciences 53, 1645-1687, 2023"), "");
  assert.equal(brief2("Science China Information Sciences 66 (7), 1-15, 2023"), "CCF A SCIS");
  assert.equal(brief2("Journal of Computer Science and Technology 34 (5), 1-20, 2019"), "CCF B JCST");
  assert.equal(brief2("Journal of Computer Science and Technology 19 (1), 1-20, 2019"), "", "Argentina's journal of the same name");
  // "HCI (2)" is DBLP's label of HCI International's second volume, not the journal (a real line)
  assert.equal(brief2("HCI (2), 937-940, 1997"), "");
  assert.equal(brief2("IJCAI (1), 901-907, 1995"), "CCF B IJCAI · CORE A* IJCAI", "a conference's part stays");
  // Springer's series title names which FSE it is
  assert.equal(brief2("Fast Software Encryption: 23rd International Conference, FSE 2016, Bochum, Germany, 2016"), "CCF B FSE · CORE B FSE");
  // MDPI's "AI" and "IoT" are no Artificial Intelligence and no IEEE IoT-J; the Korean WISA is no Web Information Systems and Applications
  for (const line of ["AI 4 (1), 28-43, 2023", "IoT 3 (1), 109-130, 2022", "Information Security Applications: 20th International Conference, WISA 2019, Jeju Island, 2019"]) assert.equal(brief2(line), "", line);
});

test("a volume beside the papers' own is not the conference: ICSE's in practice, in society and education, an addendum, a PhD symposium, SIGGRAPH's programs", () => {
  const none = [
    "Proceedings of the ACM/IEEE 42nd International Conference on Software Engineering: Software Engineering in Practice, 81-90, 2020",
    "Proceedings of the ACM/IEEE 42nd International Conference on Software Engineering: Software Engineering in Society, 2020",
    "Proceedings of the ACM/IEEE 42nd International Conference on Software Engineering: Software Engineering Education and Training, 2020",
    "2025 IEEE/ACM 47th International Conference on Software Engineering: Software Engineering in Practice (ICSE-SEIP), 2025",
    "ICSE-SEIP, 2021", "ICSE-SEET, 2021", "Proceedings of the 2014 SIGMOD PhD symposium, 2014", "CHI 98 Conference Summary on Human Factors in Computing Systems, 1998",
    "Addendum to the proceedings on Object-oriented programming systems, languages, and applications (Addendum) - OOPSLA '92, 1992",
    "ACM SIGGRAPH 97 Visual Proceedings: The art and interdisciplinary programs of SIGGRAPH '97, 1997", "ACM SIGGRAPH 2012 Mobile, 1-1, 2012", "ACM SIGGRAPH 2018 Virtual, Augmented, and Mixed Reality, 1-2, 2018",
    "ACM SIGGRAPH 2011 Dailies, 2011", "SIGGRAPH Asia 2019 XR, 1-2, 2019", "Proceedings of the FPGA World Conference 2014, 1-6, 2014"
  ];
  for (const s of none) { const m = resolver.resolve(s); assert.ok(!m.ccf && !m.core, s); }
  for (const s of ["ACM SIGGRAPH 2006 Papers, 1-8, 2006", "SIGGRAPH 99, 1-8, 1999", "ACM SIGGRAPH 2024 Conference Papers, 1-11, 2024", "SIGGRAPH '22: Special Interest Group on Computer Graphics and Interactive Techniques Conference, 2022"]) assert.equal(resolver.resolve(s).core.name, resolver.resolve("ACM SIGGRAPH 2006 Papers, 2006").core.name, s);
  // (the conference whose own name this is keeps its rank)
  assert.ok(resolver.resolve("2009 22nd Conference on Software Engineering Education and Training, 12-15, 2009").core);
});

test("the two journals that are a conference's proceedings: CHES since 2018, Fast Software Encryption since 2017", () => {
  const read = (s) => { const m = resolver.resolve(s); return [m.ccf && m.ccf.abbr + " " + m.ccf.tier, m.core && m.core.abbr + " " + m.core.rank]; };
  assert.deepEqual(read("IACR Transactions on Cryptographic Hardware and Embedded Systems 2020 (2), 1-20, 2020"), ["CHES B", "CHES A"]);
  assert.deepEqual(read("IACR Transactions on Symmetric Cryptology 2019 (3), 1-20, 2019"), ["FSE B", "FSE B"]);          // (not the software engineering conference of the same letters)
  assert.deepEqual(read("Journal of Symmetric Cryptology, 2019"), [null, null]);
});

test("Springer's volume titles: the acronym is the venue's only when the subject is, whichever region the ordinal's event names", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  // another event with the letters of a listed one (the titles of the volumes, as Springer prints them)
  for (const s of [
    "Social Robotics: 14th International Conference, ICSR 2022, Florence, Italy, December 13–16, 2022, Proceedings, Part I", "Health Information Science: 13th International Conference, HIS 2024, Hong Kong, China, December 8–10, 2024, Proceedings",
    "Smart Multimedia: 4th International Conference, ICSM 2024, Los Angeles, California, USA, March 28–30, 2024, Revised Selected Papers", "Data Science: 6th International Conference, ICDS 2019, Ningbo, China, May 15–20, 2019, Revised Selected Papers",
    "Mathematical Morphology and Its Applications to Signal and Image Processing: 14th International Symposium, ISMM 2019, Saarbrücken, Germany, July 8-10, 2019, Proceedings",
    "Intelligent Systems and Pattern Recognition: Second International Conference, ISPR 2022, Hammamet, Tunisia, March 24–26, 2022, Revised Selected Papers",
    "Dynamics of Information Systems: 7th International Conference, DIS 2024, Kalamata, Greece, June 2–7, 2024, Revised Selected Papers", "Computational Intelligence in Security for Information Systems: 18th International Conference, CISIS 2025, Salamanca, Spain, October 16–17, 2025, Proceedings",
    "Computer Networks and Intelligent Computing: 5th International Conference on Information Processing, ICIP 2011, Bangalore, India, August 5-7, 2011. Proceedings", "Advances in Computer Systems Architecture: 11th Asia-Pacific Conference, ACSAC 2006, Shanghai, China, September 6-8, 2006. Proceedings",
    "Intelligent Cloud Computing: First International Conference, ICC 2014, Muscat, Oman, February 24-26, 2014, Revised Selected Papers", "Information Security and Cryptology - ICISC’99",
    "Computer Vision, Pattern Recognition, Image Processing, and Graphics: 6th National Conference, NCVPRIPG 2017, Mandi, India, December 16-19, 2017, Revised Selected Papers", "Computer Vision, Pattern Recognition, Image Processing, and Graphics",
    "Business Process Management: Blockchain and Robotic Process Automation Forum: BPM 2020 Blockchain and RPA Forum, Seville, Spain, September 13–18, 2020, Proceedings", "Advanced Information Systems Engineering: CAiSE Forum 2020, Grenoble, France, June 8–12, 2020, Proceedings"
  ]) assert.equal(read(s), "", s);
  for (const [s, abbr] of [
    ["Advances in Knowledge Discovery and Data Mining: 11th Pacific-Asia Conference, PAKDD 2007, Nanjing, China, May 22-25, 2007. Proceedings", "PAKDD"], ["Knowledge Discovery and Data Mining. Current Issues and New Applications: 4th Pacific-Asia Conference, PAKDD 2000 Kyoto, Japan, April 18–20, 2000 Proceedings", "PAKDD"],
    ["Pattern Recognition and Computer Vision: 8th Chinese Conference, PRCV 2025, Shanghai, China, October 15–18, 2025, Proceedings, Part X", "PRCV"], ["Natural Language Processing and Chinese Computing: 14th National CCF Conference, NLPCC 2025, Urumqi, China, August 7–9, 2025, Proceedings, Part III", "NLPCC"],
    ["Programming Languages and Systems: 5th Asian Symposium, APLAS 2007, Singapore, November 29-December 1, 2007. Proceedings", "APLAS"], ["Information Security and Privacy: 11th Australasian Conference, ACISP 2006, Melbourne, Australia, July 3-5, 2006. Proceedings", "ACISP"],
    ["Automated Reasoning: Third International Joint Conference, IJCAR 2006, Seattle, WA, USA, August 17-20, 2006. Proceedings", "IJCAR"], ["Mobile Ad-hoc and Sensor Networks: Second International Conference, MSN 2006, Hong Kong, China, December 13-15, 2006. Proceedings", "MSN"],
    ["Rewriting Techniques and Applications: 14th International Conference, RTA 2003 Valencia, Spain, June 9–11, 2003 Proceedings", "FSCD"], ["Reuse of Off-the-Shelf Components: 9th International Conference on Software Reuse, ICSR 2006 Turin, Italy, June 12-15, 2006 Proceedings", "ICSR"],
    ["Business Process Management: 18th International Conference, BPM 2020, Seville, Spain, September 13–18, 2020, Proceedings", "BPM"]
  ]) assert.equal(read(s), abbr, s);
  // the event's own words decide, not the title in front of them: another conference on the same subject, by its acronym
  for (const s of [
    "Information and Communications Security: First International Conference, ICIS '97 Beijing, China, November 11–14, 1997 Proceedings", "Computational Learning Theory: 4th European Conference, EuroCOLT’99 Nordkirchen, Germany, March 29–31, 1999 Proceedings",
    "Service-Oriented Computing: 15th Symposium and Summer School, SummerSOC 2021, Virtual Event, September 13–17, 2021, Proceedings", "Computing Education Research: 17th Annual ACM India Compute Conference, COMPUTE 2024, Gandhinagar, India, December 5–7, 2024, Proceedings",
    // …namesakes, whose acronym is a listed venue's
    "Parallel Computing Technologies: 18th International Conference, PaCT 2025, Almaty, Kazakhstan, October 6–10, 2025, Proceedings", "Big Data: 9th CCF Conference, BigData 2021, Guangzhou, China, January 8–10, 2022, Revised Selected Papers",
    "Information Security Education for Cyber Resilience: 14th IFIP WG 11.8 World Conference, WISE 2021, Virtual Event, June 22–24, 2021, Proceedings", "Intelligence Science III: 4th IFIP TC 12 International Conference, ICIS 2020, Durgapur, India, February 24–27, 2021, Revised Selected Papers",
    "Secure Data Management: 10th VLDB Workshop, SDM 2013, Trento, Italy, August 30, 2013, Proceedings", "Eco-friendly Computing and Communication Systems: International Conference, ICECCS 2012, Kochi, India, August 9-11, 2012. Proceedings",
    // …and a double acronym is one event's, unless the event is a joint one
    "Knowledge Discovery from Sensor Data: Second International Workshop, Sensor-KDD 2008, Las Vegas, NV, USA, August 24-27, 2008, Revised Selected Papers",
    "Big Data Innovations and Applications: 5th International Conference, Innovate-Data 2019, Istanbul, Turkey, August 26–28, 2019, Proceedings"
  ]) assert.equal(read(s), "", s);
  // the workshop a conference was, joint events, earlier acronyms, short acronyms whose words are the title's, no comma in front of the acronym
  assert.equal(resolver.resolve("Multi-Agent Systems: 22nd European Conference, EUMAS 2025, Bucharest, Romania, September 3–5, 2025, Proceedings").ccf, null, "EUMAS is CORE's; not CCF's AAMAS");
  for (const [s, abbr] of [
    ["Multi-Agent Systems: 22nd European Conference, EUMAS 2025, Bucharest, Romania, September 3–5, 2025, Proceedings", "EUMAS"], ["Computer Aided Verification: Fourth International Workshop, CAV '92 Montreal, Canada, June 29 – July 1, 1992 Proceedings", "CAV"], ["Selected Areas in Cryptography: 8th Annual International Workshop, SAC 2001 Toronto, Ontario, Canada, August 16–17, 2001 Revised Papers", "SAC"],
    ["Service-Oriented Computing: 7th International Joint Conference, ICSOC-ServiceWave 2009, Stockholm, Sweden, November 24-27, 2009. Proceedings", "ICSOC"], ["Web and Big Data: 9th International Joint Conference, APWeb-WAIM 2025, Shenyang, China, August 28–30, 2025, Proceedings, Part II", "APWeb"],
    ["Engineering Applications of Neural Networks: 24th International Conference, EAAAI/EANN 2023, León, Spain, June 14–17, 2023, Proceedings", "EANN"], ["Adaptive Hypermedia and Adaptive Web-Based Systems: 4th International Conference, AH 2006, Dublin, Ireland, June 21-23, 2006. Proceedings", "UMAP"],
    ["Privacy Enhancing Technologies: 6th International Workshop, PET 2006, Cambridge, UK, June 28-30, 2006, Revised Selected Papers", "PETS"], ["Unconventional Computation and Natural Computation: 22nd International Conference, UCNC 2025, Nice, France, September 1–5, 2025, Proceedings", "UC"],
    ["Conceptual Modeling: 44th International Conference, ER 2025, Poitiers, France, October 20–23, 2025, Proceedings", "ER"], ["Formal Methods: 26th International Symposium, FM 2024, Milan, Italy, September 9–13, 2024, Proceedings, Part I", "FM"],
    ["Network and Parallel Computing: IFIP International Conference, NPC 2007, Dalian, China, September 18-21, 2007. Proceedings", "NPC"], ["High Performance Computing and Communications: Second International Conference, HPCC 2006, Munich, Germany, September 13-15, 2006. Proceedings", "HPCC"],
    ["Computer Science Logic: 17th International Workshop CSL 2003, 12th Annual Conference of the EACSL, 8th Kurt Gödel Colloquium, KGC 2003, Vienna, Austria, August 25-30, 2003. Proceedings", "CSL"]
  ]) assert.equal(read(s), abbr, s);
  // namesakes among the IEEE's volumes, and a number glued to letters that is no year
  for (const s of ["ISPA 2005. Proceedings of the 4th International Symposium on Image and Signal Processing and Analysis, 2005.", "Proceedings Computer Animation '96", "Proceedings of Computer Animation 2002 (CA 2002)", "2022 IEEE 2nd International Conference on Computer Systems (ICCS)",
    "2012 13th Symposium on Computer Systems", "2020 IEEE Systems Security Symposium (SSS)", "2014 IEEE Symposium on Intelligent Embedded Systems (IES)", "FM8501: A Verified Microprocessor", "International Joint Conference: CISIS’15 and ICEUTE’15",
    "Advances in Computing and Information — ICCI '91: International Conference on Computing and Information Ottawa, Canada, May 27–29, 1991 Proceedings"]) assert.equal(read(s), "", s);
  for (const [s, abbr] of [["Proceedings of the sixth conference on Computer systems", "EuroSys"], ["Proceedings of the 2005 ACM SIGGRAPH/Eurographics symposium on Computer animation", "SCA"], ["Symposium on Computer Animation", "SCA"], ["CHI2019", "CHI"], ["ICIP98", "ICIP"]]) assert.equal(read(s), abbr, s);
  // workshops held at the conference stay tracks of it
  for (const s of ["Financial Cryptography and Data Security: FC 2019 International Workshops, VOTING and WTSC, St. Kitts, St. Kitts and Nevis, February 18–22, 2019, Revised Selected Papers", "Computer Safety, Reliability, and Security: SAFECOMP 2019 Workshops, ASSURE, DECSoS, SASSUR, STRIVE, and WAISE, Turku, Finland, September 10, 2019, Proceedings"])
    assert.ok(resolver.resolve(s).refused && !read(s), s);
});

test("a whole name and the acronym beside it with a year say the same venue: with a book's title in front, a motto, the acronym first", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  for (const [s, abbr] of [
    ["Theory of Cryptography: 4th Theory of Cryptography Conference, TCC 2007, Amsterdam, The Netherlands, February 21-24, 2007. Proceedings", "TCC"],
    ["Data Science: Foundations and Applications: 30th Pacific-Asia Conference on Knowledge Discovery and Data Mining, PAKDD 2026, Hong Kong, China, June 9–12, 2026, Proceedings, Part I", "PAKDD"],
    ["Seamless Interconnection for Universal Services. Global Telecommunications Conference. GLOBECOM'99. (Cat. No.99CH37042)", "GLOBECOM"],
    ["2000 IEEE International Conference on Communications. ICC 2000. Global Convergence Through Communications. Conference Record", "ICC"],
    ["IGARSS'97. 1997 IEEE International Geoscience and Remote Sensing Symposium Proceedings. Remote Sensing - A Scientific Vision for Sustainable Development", "IGARSS"],
    ["Proceedings IEEE INFOCOM 2000. Conference on Computer Communications. Nineteenth Annual Joint Conference of the IEEE Computer and Communications Societies (Cat. No.00CH37064)", "INFOCOM"],
    // Springer's titles: a colon in the title, commas in the event's subject, small words in its name, an acronym with a plus or small letters
    ["The Semantic Web: Research and Applications: 9th Extended Semantic Web Conference, ESWC 2012, Heraklion, Crete, Greece, May 27-31, 2012. Proceedings", "ESWC"],
    ["Hybrid Systems: Computation and Control: 9th International Workshop, HSCC 2006, Santa Barbara, CA, USA, March 29-31, 2006. Proceedings", "HSCC"],
    ["Advances in Applied Artificial Intelligence: 19th International Conference on Industrial, Engineering and Other Applications of Applied Intelligent Systems, IEA/AIE 2006, Annecy, France, June 27-30, 2006. Proceedings", "IEA/AIE"],
    ["Rules and Reasoning: 9th International Joint Conference, RuleML+RR 2025, Istanbul, Turkey, September 22–24, 2025, Proceedings", "RuleML+RR"], ["High Performance Computing – HiPC 2005: 12th International Conference, Goa, India, December 18-21, 2005. Proceedings", "HiPC"],
    ["Progress in Pattern Recognition, Image Analysis and Applications: 10th Iberoamerican Congress on Pattern Recognition, CIARP 2005, Havana, Cuba, November 15-18, 2005. Proceedings", "CIARP"],
    ["Machine Learning and Knowledge Extraction: 7th IFIP TC 5, TC 12, WG 8.4, WG 8.9, WG 12.9 International Cross-Domain Conference, CD-MAKE 2023, Benevento, Italy, August 29 – September 1, 2023, Proceedings", "CD-MAKE"],
    // names and acronyms a venue had
    ["IFIP International Conference on Digital Forensics, 1-10, 2015", "IFIP WG 11.9"], ["2012 IEEE RO-MAN: The 21st IEEE International Symposium on Robot and Human Interactive Communication", "RO-MAN"],
    ["Computer Security — ESORICS 98: 5th European Symposium on Research in Computer Security Louvain-la-Neuve, Belgium September 16–18, 1998 Proceedings", "ESORICS"],
    ["Application and Theory of Petri Nets 2002: 23rd International Conference, ICATPN 2002 Adelaide, Australia, June 24–30, 2002 Proceedings", "Petri Nets"], ["2016 IEEE 15th International Conference on Cognitive Informatics & Cognitive Computing (ICCI*CC)", "ICCI"],
    ["2013 XXXIX Latin American Computing Conference (CLEI)", "CLEI"], ["Proceedings Sixth International Conference on Real-Time Computing Systems and Applications. RTCSA'99 (Cat. No.PR00306)", "RTCSA"]
  ]) assert.equal(read(s), abbr, s);
  for (const s of ["International Conference on Digital Forensics", "IFIP International Conference on Digital Forensics and Security"]) assert.equal(read(s), "", s);
  // a workshop held with the conference names it whole as well, and namesakes have the acronym and most of the words
  for (const s of [
    "Understanding Human Activities Through 3D Sensors: Second International Workshop, UHA3DS 2016, Held in Conjunction with the 23rd International Conference on Pattern Recognition, ICPR 2016, Cancun, Mexico, December 4, 2016, Revised Selected Papers",
    "Enabling Real-Time Business Intelligence: 5th International Workshop, BIRTE 2011, Held at the 37th International Conference on Very Large Databases, VLDB 2011, Seattle, WA, USA, September 2, 2011, Revised Selected Papers",
    "Principles of Security and Trust: 8th International Conference, POST 2019, Held as Part of the European Joint Conferences on Theory and Practice of Software, ETAPS 2019, Prague, Czech Republic, April 6–11, 2019, Proceedings",
    "Big Data – BigData 2024: 13th International Conference, Held as Part of the Services Conference Federation, SCF 2024, Bangkok, Thailand, November 16-19, 2024, Proceedings", "Arabic Language Processing: From Theory to Practice: 7th International Conference, ICALP 2019, Nancy, France, October 16–17, 2019, Proceedings",
    "Computational Intelligence in Data Mining: Proceedings of the International Conference on CIDM 2017", "Intelligent Informatics: Proceedings of the International Symposium on Intelligent Informatics ISI’12 Held at August 4-5 2012, Chennai, India",
    "2018 10th International Conference on Electronics, Computers and Artificial Intelligence (ECAI)", "2020 International Conference on Image Processing and Robotics (ICIP)", "2016 7th International Conference on Information and Communication Systems (ICICS)"
  ]) assert.equal(read(s), "", s);
});

test("a year in front of nothing but an acronym is the year behind it; the earlier names of VTC, EuroSys, GWC, FLINS", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  for (const [s, abbr] of [
    ["2013 IEEE RO-MAN", "RO-MAN"], ["2011 RO-MAN", "RO-MAN"], ["Proceedings of 2013 ASP-DAC", "ASP-DAC"], ["2013 ASP-DAC, 1-6", "ASP-DAC"], ["2013 IEA/AIE", "IEA/AIE"], ["2013 IEEE/ACM CCGrid", "CCGRID"], ["2013 IEEE ICRA", "ICRA"],
    ["Gateway to 21st Century Communications Village. VTC 1999-Fall. IEEE VTS 50th Vehicular Technology Conference (Cat. No.99CH36324)", "VTC"], ["VTC Spring 2008 - IEEE Vehicular Technology Conference", "VTC"],
    ["1996 IEEE International Symposium on Circuits and Systems. Circuits and Systems Connecting the World. ISCAS 96", "ISCAS"], ["Proceedings Fourth International Enterprise Distributed Objects Computing Conference. EDOC2000", "EDOC"],
    ["Proceedings of the 2nd ACM SIGOPS/EuroSys European Conference on Computer Systems 2007", "EuroSys"], ["Proceedings of the 10th Global Wordnet Conference", "GWC"], ["Proceedings of the ASP-DAC Asia and South Pacific Design Automation Conference, 2003.", "ASP-DAC"],
    ["Conference on Uncertainty Modelling in Knowledge Engineering and Decision Making (FLINS 2016)", "FLINS"], ["Knowledge Discovery in Databases: PKDD 2005: 9th European Conference on Principles and Practice of Knowledge Discovery in Databases, Porto, Portugal, October 3-7, 2005. Proceedings", "ECML-PKDD"]
  ]) assert.equal(read(s), abbr, s);
  for (const s of ["2013 IEEE", "2013 USA", "2020 ICML Workshops", "2013 IEEE SENSORS", "Advanced Visual Interfaces. Supporting Big Data Applications: AVI 2016 Workshop, AVI-BDA 2016, Bari, Italy, June 7–10, 2016, Revised Selected Papers"]) assert.equal(read(s), "", s);
});

test("a book of proceedings is the event it names, not the venue its title sounds like; the two Artificial Life conferences", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  for (const [s, abbr] of [
    ["Artificial Intelligence in Education: Proceedings of the 16th IMCL Conference, Volume 1", ""],
    ["Foundations of Intelligent Systems: Proceedings of the Eighth International Conference on Intelligent Systems and Knowledge Engineering, Shenzhen, China, Nov 2013 (ISKE 2013)", ""],
    ["Fundamentals of Computation Theory: Proceedings of the 1981 International FCT-Conference, Szeged, Hungary August 24–28, 1981", "FCT"],
    ["Mathematical Foundations of Computer Science 1986: Proceedings of the 12th Symposium Bratislava, Czechoslovakia August 25–29, 1986", "MFCS"],
    ["Advanced Information Networking and Applications: Proceedings of the 33rd International Conference on Advanced Information Networking and Applications (AINA-2019)", "AINA"],
    ["The 2019 Conference on Artificial Life", "ALIFE"], ["ALIFE 2020: The 2020 Conference on Artificial Life", "ALIFE"], ["2011 IEEE Symposium on Artificial Life (ALIFE)", "IEEE Alife"],
    ["European Conference on Artificial Life", ""], ["Australian Conference on Artificial Life", ""],
    ["2025 IEEE Symposium on Computational Intelligence in Artificial Life and Cooperative Intelligent Systems (ALIFE-CIS)", ""],
    ["2023 35th International Teletraffic Congress (ITC-35)", ""], ["2024 Geoinformatics for Spatial-Infrastructure Development in Earth and Allied Sciences (GIS-IDEAS)", ""], ["Multi-Agent Systems", ""]
  ]) assert.equal(read(s), abbr, s);
});

test("what is printed around a whole name: dots for the edition, the name twice, the place, a book's title", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  for (const [s, abbr] of [
    // libraries print dots for the edition, and PubMed the name a second time
    ["Proceedings of the... AAAI Conference on Artificial Intelligence. AAAI Conference on Artificial Intelligence 33", "AAAI"], ["Proceedings of the ... International Conference on Very Large Data Bases", "VLDB"],
    ["Proceedings of the... International Conference on Machine Learning. International Conference on Machine Learning", "ICML"], ["... International Conference on Learning Representations 2019, 3162, 2019", "ICLR"],
    ["KDD: proceedings/International Conference on Knowledge Discovery & Data Mining. International Conference on Knowledge Discovery & Data Mining 2016, 855", "SIGKDD"],
    ["IEEE ... International Symposium on Parallel and Distributed Processing", "IPDPS"], ["Annual Computer Security Applications Conference/Proceedings of the annual Computer Security Applications Conference", "ACSAC"],
    // the place, up to a country of the list or a state
    ["International Conference on Machine Learning, Lille, France, 2015", "ICML"], ["European Conference on Computer Vision, Munich, Germany", "ECCV"], ["International Conference on Machine Learning, São Paulo, Brazil", "ICML"],
    ["Proceedings of the 34th International Conference on Machine Learning, Sydney, Australia, PMLR 70, 2017", "ICML"], ["International Conference on Learning Representations, New Orleans, Louisiana, USA", "ICLR"],
    // a book's title, then the edition and the whole name
    ["Advances in Digital Forensics VI: Sixth IFIP WG 11.9 International Conference on Digital Forensics, Hong Kong, China, January 4-6, 2010, Revised Selected Papers", "IFIP WG 11.9"],
    ["Data and Applications Security XXI: 21st Annual IFIP WG 11.3 Working Conference on Data and Applications Security, Redondo Beach, CA, USA, July 8-11, 2007. Proceedings", "DBSEC"],
    ["Machine Learning: ECML 2005: 16th European Conference on Machine Learning, Porto, Portugal, October 3-7, 2005. Proceedings", "ECML-PKDD"], ["Machine Learning: ECML-2004", "ECML-PKDD"],
    ["Conference record of the 33rd ACM SIGPLAN-SIGACT symposium on Principles of programming languages", "POPL"], ["Proceedings of the 14th ACM Conference on Embedded Networked Sensor Systems CD-ROM", "SenSys"],
    // names and acronyms of earlier years
    ["CCNC 2020", "IEEE CCNC"], ["2009 Third IEEE International Symposium on Theoretical Aspects of Software Engineering", "TASE"], ["Proceedings of the 1995 symposium on Interactive 3D graphics - SI3D '95", "I3D"],
    ["Proceedings of the 7th ACM international symposium on Modeling, analysis and simulation of wireless and mobile systems", "MSWiM"],
    ["Proceedings of the Annual conference of the ACM Special Interest Group on Data Communication on the applications, technologies, architectures, and protocols for computer communication", "SIGCOMM"]
  ]) assert.equal(read(s), abbr, s);
  for (const s of [
    "International Conference on Computer Vision, Image and Deep Learning, Zhuhai, China", "International Conference on Computer Graphics, Virtual Reality, Visualisation and Interaction in Africa",
    "International Conference on Computer Vision Theory and Applications, Lisbon, Portugal", "International Conference on Image Processing, Computer Vision, and Pattern Recognition, Las Vegas, USA", "International Conference on Data Mining, Las Vegas, USA",
    "International Conference on Machine Learning Workshop, Lille, France", "International Conference on Machine Learning, Lille, France, Workshop on Deep Learning", "Proceedings of the …, 2019",
    "Computational Learning Theory: 4th European Conference, EuroCOLT’99 Nordkirchen, Germany, March 29–31, 1999 Proceedings", "Proceedings Computer Animation 2001. Fourteenth Conference on Computer Animation (Cat. No.01TH8596)",
    "Computer Games: Third Workshop on Computer Games, CGW 2014, Held in Conjunction with the 21st European Conference on Artificial Intelligence, ECAI 2014, Prague, Czech Republic, August 18, 2014, Revised Selected Papers"
  ]) assert.equal(read(s), "", s);
  // a book of ECML is never the journal Machine Learning
  assert.equal(resolver.resolve("Machine Learning: ECML-2004").ccf.kind, "C");
});

test("namesakes in the publishers' titles: the services federation under its new name, ACE in India, ICDS on power systems", () => {
  for (const s of [
    "CLOUD Computing – CLOUD 2026: 19th International Conference, Held as Part of the Smart Computing Frontier, SCF 2026, Kuala Lumpur, Malaysia, August 22–25, 2026, Proceedings",
    "Services – SERVICES 2021: 17th World Congress, Held as Part of the Services Conference Federation, SCF 2021, Virtual Event, December 10–14, 2021, Proceedings",
    "Proceeding International Conference on Science (ICST)", "ACE '90. Proceedings of [XVI Annual Convention and Exhibition of the IEEE In India]", "Proceedings of Networks for Personal Communications - NPC'94",
    "ICDS '95. First International Conference on Digital Power System Simulators", "Proceedings of ICICS, 1997 International Conference on Information, Communications and Signal Processing. Theme: Trends in Information Systems Engineering and Wireless Multimedia Communications",
    "2017 14th International Symposium on Pervasive Systems, Algorithms and Networks & 2017 11th International Conference on Frontier of Computer Science and Technology & 2017 Third International Symposium of Creative Computing (ISPAN-FCST-ISCC)"
  ]) { const m = resolver.resolve(s); assert.deepEqual([m.ccf, m.core], [null, null], s); }
  assert.equal(resolver.resolve("2021 IEEE World Congress on Services (SERVICES)").core.abbr, "SERVICES");
  assert.equal(resolver.resolve("IEEE International Conference on Software Testing, Verification and Validation (ICST)").core.abbr, "ICST");
});

test("a whole name, a full stop and the year's theme or the venue's acronym; earlier acronyms in front of a volume", () => {
  const read = (s) => { const m = resolver.resolve(s); return (m.ccf && m.ccf.abbr) || (m.core && m.core.abbr) || ""; };
  for (const [s, abbr] of [
    ["2000 IEEE International Symposium on Circuits and Systems. Emerging Technologies for the 21st Century. Proceedings (IEEE Cat No.00CH36353)", "ISCAS"], ["1997 IEEE 47th Vehicular Technology Conference. Technology in Motion 1, 358-362, 1997", "VTC"],
    ["30th Annual Frontiers in Education Conference. Building on A Century of Progress in Engineering Education. Conference Proceedings (IEEE Cat. No.00CH37135)", "FIE"],
    ["1998 IEEE International Joint Conference on Neural Networks Proceedings. IEEE World Congress on Computational Intelligence (Cat. No.98CH36227)", "IJCNN"],
    ["2000 Eighth International Workshop on Quality of Service. IWQoS 2000 (Cat. No.00EX400)", "IWQoS"], ["Proceedings Sixth International Conference on Tools with Artificial Intelligence. TAI 94", "ICTAI"],
    ["Proceedings Fourth International Conference on Requirements Engineering. ICRE 2000. (Cat. No.98TB100219)", "RE"], ["2002 IEEE Wireless Communications and Networking Conference Record. WCNC 2002 (Cat. No.02TH8609)", "WCNC"],
    ["Proceedings of the fifth ACM symposium on Symbolic and algebraic computation - SYMSAC '86", "ISSAC"], ["FME 2003: Formal Methods, 855-874, 2003", "FM"],
    ["FME 2002:Formal Methods—Getting IT Right: International Symposium of Formal Methods Europe Copenhagen, Denmark, July 22–24, 2002 Proceedings", "FM"]
  ]) assert.equal(read(s), abbr, s);
  for (const s of [
    "Proceedings of the 29th International Conference on Computer Graphics and Interactive Techniques. Electronic Art and Animation Catalog.", "FME Transactions 31 (2), 2003", "AH 2004: Augmented Human",
    "Proceedings. 19th IEEE International Conference on Distributed Computing Systems. Workshops on Electronic Commerce and Web-based Applications. Middleware", "Fourth International Conference on Machine Learning. IMCL 2004",
    "2022 International Conference on Cloud Computing, Big Data Applications and Software Engineering (CBASE)"
  ]) assert.equal(read(s), "", s);
});

test("words of a name that are no track: a satellite in orbit, a book that is a companion, surveys and tutorials", () => {
  for (const s of [
    "13th Conference on Satellite Meteorology and Oceanography", "2020 IEEE International Conference on Communication, Networks and Satellite (Comnetsat)", "IEEE Communications Surveys & Tutorials 17 (1), 228-255, 2015", "Communications surveys and tutorials",
    "A new companion to digital humanities, 213-228, 2015", "2019 IEEE symposium series on computational intelligence (SSCI), 230-237, 2019", "2021 International Conference on Engineering and Emerging Technologies (ICEET)"
  ]) assert.equal(resolver.resolve(s).secondary, null, s);
  for (const [s, word] of [
    ["The Semantic Web: ESWC 2019 Satellite Events, Portorož, Slovenia, June 2–6, 2019, Revised Selected Papers", "satellite"], ["ACM SIGGRAPH 2018 Emerging Technologies, 1-2, 2018", "emerging technologies"], ["ACM SIGGRAPH Emerging Technologies", "emerging technologies"],
    ["Companion to the 23rd ACM SIGPLAN conference on Object-oriented programming systems languages and applications", "companion"], ["Special Interest Group on Computer Graphics and Interactive Techniques Conference Emerging Technologies", "emerging technologies"]
  ]) { const m = resolver.resolve(s); assert.deepEqual([m.ccf, m.core, m.secondary], [null, null, word], s); }
});

test("two conferences held as one: ACL's years with IJCNLP and COLING, IJCNLP's with AACL", () => {
  const read = (s) => { const m = resolver.resolve(s); return [m.ccf && m.ccf.abbr, m.core && m.core.abbr].filter(Boolean).join("+"); };
  for (const [s, abbr] of [
    ["Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing (Volume 1: Long Papers), 2021", "ACL+ACL"],
    ["Proceedings of the Joint Conference of the 47th Annual Meeting of the ACL and the 4th International Joint Conference on Natural Language Processing of the AFNLP: Volume 1-Volume 1", "ACL+ACL"],
    ["Proceedings of the Joint Conference of the 47th Annual Meeting of the ACL …, 2009", "ACL+ACL"], ["Proceedings of the 21st International Conference on Computational Linguistics and 44th Annual Meeting of the Association for Computational Linguistics", "ACL+ACL"],
    ["ACL-IJCNLP 2021", "ACL+ACL"], ["ACL/IJCNLP (1), 1-10, 2021", "ACL+ACL"], ["COLING-ACL 2006", "ACL+ACL"], ["LREC-COLING 2024", "COLING+LREC"], ["EMNLP-IJCNLP 2019", "EMNLP+EMNLP"], ["IJCNLP-AACL 2023", "IJCNLP"], ["IJCNLP 2017", "IJCNLP"],
    ["Proceedings of the 13th International Joint Conference on Natural Language Processing and the 3rd Conference of the Asia-Pacific Chapter of the Association for Computational Linguistics (Volume 1: Long Papers), 2023", "IJCNLP"],
    ["Proceedings of the 1st conference of the asia-pacific chapter of the …, 2020", "IJCNLP"], ["Proceedings 13th International Parallel Processing Symposium and 10th Symposium on Parallel and Distributed Processing. IPPS/SPDP 1999", "IPDPS+IPDPS"],
    // a track of the joint event is a track, and two conferences whose papers share a volume are no joint event: the volume does not say which of the two a paper is from
    ["Findings of the Association for Computational Linguistics: ACL-IJCNLP 2021", ""], ["Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing: System Demonstrations", ""],
    ["Smart Cities, Green Technologies, and Intelligent Transport Systems: 13th International Conference, SMARTGREENS 2024, and 10th International Conference, VEHITS 2024, Angers, France, May 2–4, 2024, Revised Selected Papers", ""],
    ["2010 7th International Conference on Ubiquitous Intelligence & Computing and 7th International Conference on Autonomic & Trusted Computing", ""]
  ]) assert.equal(read(s), abbr, s);
});

test("a longer name that begins as a listed one is another conference, behind a title too", () => {
  const read = (s) => { const m = resolver.resolve(s); return [m.ccf && m.ccf.abbr, m.core && m.core.abbr].filter(Boolean).join("+"); };
  for (const s of [
    "AIP Conference Proceedings: 3rd International Conference on Machine Learning, Image Processing, Network Security and Data Sciences, 2021", "Recent Advances: 4th International Conference on Computer Vision, Image and Deep Learning",
    "Journal of Physics: Conference Series: 3rd International Conference on Robotics and Automation, Control and Mechatronics", "International Conference on Computer Vision, Deep Learning, China",
    "International Conference on Computer Vision. Theory and Applications", "Asian Conference on Machine Learning / International Conference on Machine Learning",
    // and namesakes: ICBRA is not ISBRA (a symposium), AIE and AIFE are not AIED ("in Education")
    "2018 5th International Conference on Bioinformatics Research and Applications", "Proceedings of the 12th International Conference on Bioinformatics Research and Applications", "2022 3rd International Conference on Artificial Intelligence and Education",
    "Proceedings of the 2024 International Symposium on Artificial Intelligence for Education"
  ]) assert.equal(read(s), "", s);
  for (const [s, abbr] of [
    ["Bioinformatics Research and Applications: 14th International Symposium, ISBRA 2018, Beijing, China, June 8-11, 2018, Proceedings", "ISBRA"], ["International Conference on Artificial Intelligence in Education, 2024", "AIED"],
    ["KDD: proceedings/International Conference on Knowledge Discovery & Data Mining. International Conference on Knowledge Discovery & Data Mining 2016, 855", "SIGKDD+KDD"]
  ]) assert.equal(read(s), abbr, s);
});

test("SIGGRAPH's papers with the place, a prize or the name again after the year; its other programs stay out", () => {
  for (const s of ["SIGGRAPH '24: ACM SIGGRAPH 2024 Conference Papers", "SIGGRAPH 2023, Los Angeles, CA", "SIGGRAPH 2023, Oral", "SIGGRAPH 2023, Best Paper Award", "ACM SIGGRAPH 2024 Conference Papers"]) assert.equal((resolver.resolve(s).ccf || {}).abbr, "SIGGRAPH", s);
  for (const s of ["ACM SIGGRAPH 2012 Mobile", "ACM SIGGRAPH 2011 Dailies", "ACM SIGGRAPH 2003 Web Graphics", "ACM SIGGRAPH 2024 Real-Time Live!", "ACM SIGGRAPH 2020 Labs", "SIGGRAPH Asia 2015 Mobile Graphics and Interactive Applications"]) { const m = resolver.resolve(s); assert.deepEqual([m.ccf, m.core], [null, null], s); }
});

test("the older names of the language conferences, and a main volume that has its short papers with the long ones", () => {
  const read = (s) => { const m = resolver.resolve(s); return [m.ccf && (m.ccf.abbr || m.ccf.name), m.core && m.core.abbr].filter(Boolean).join("+"); };
  for (const [s, abbr] of [
    ["Proceedings of the 2019 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies, Volume 1 (Long and Short Papers)", "NAACL+NAACL"],
    ["Proceedings of the 2018 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies, Volume 2 (Short Papers)", ""], ["Proceedings of the COLING/ACL 2006 Interactive Presentation Sessions", ""],
    ["Proceedings of the 20th SIGNLL conference on computational natural language …, 2016", "CoNLL+CoNLL"], ["Proceedings of Human Language Technology Conference and Conference on …, 2005", "EMNLP+EMNLP"],
    ["Proceedings of the Human Language Technology Conference of the NAACL, Main Conference", "NAACL+NAACL"], ["Proceedings of the Human Language Technology Conference of the NAACL, Companion Volume: Short Papers", ""],
    ["35th Annual Meeting of the Association for Computational Linguistics and 8th Conference of the European Chapter of the Association for Computational Linguistics", "ACL+ACL"],
    ["American Journal of Computational Linguistics 6 (1), 1980", "Computational Linguistics"], ["Proceedings of the 7th SIGdial Workshop on Discourse and Dialogue", "SIGdial"]
  ]) assert.equal(read(s), abbr, s);
});

test("an older Springer title whose event is a workshop with a number of its own is that event (CHES, PKC, SPIN, EUROCRYPT until 1994); the workshops at a conference are not", () => {
  for (const [s, want] of [
    ["Cryptographic Hardware and Embedded Systems - CHES 2006: 8th International Workshop, Yokohama, Japan, October 10-13, 2006. Proceedings", "CCF B CHES · CORE A CHES"],
    ["Cryptographic Hardware and Embedded Systems — CHES 2001: Third International Workshop Paris, France, May 14–16, 2001 Proceedings", "CCF B CHES · CORE A CHES"],
    ["Public Key Cryptography – PKC 2008: 11th International Workshop on Practice and Theory in Public-Key Cryptography, Barcelona, Spain, March 9-12, 2008. Proceedings", "CCF B PKC · CORE B PKC"],
    ["Model Checking Software: 13th International SPIN Workshop, Vienna, Austria, March 30 - April 1, 2006. Proceedings", "CCF C SPIN"],
    ["Advances in Cryptology — EUROCRYPT ’88: Workshop on the Theory and Application of Cryptographic Techniques Davos, Switzerland, May 25–27, 1988 Proceedings", "CCF A EUROCRYPT · CORE A* EuroCrypt"],
  ]) assert.equal(brief(s), want, s);
  for (const s of [
    "Advances in Cryptology — AUSCRYPT '92: Workshop on the Theory and Application of Cryptographic Techniques Gold Coast, Queensland, Australia, December 13–16, 1992 Proceedings",
    "Artificial Neural Networks and Machine Learning – ICANN 2019: Workshop and Special Sessions: 28th International Conference on Artificial Neural Networks, Munich, Germany, September 17–19, 2019, Proceedings",
    "Computer Vision - ECCV 2012: Workshops and Demonstrations, Florence, Italy, October 7-13, 2012, Proceedings, Part I",
    "Computer Vision - ECCV 2012: First International Workshop at ECCV, Florence, Italy",
    "Distributed Computing – IWDC 2005: 7th International Workshop, Kharagpur, India, December 27-30, 2005. Proceedings",
    "Model Checking Software: 13th International SPIN Workshop on Tools, Vienna, Austria",
    "Computer Vision - ECCV 2012: First International Workshop, Held in Conjunction with ECCV 2012, Florence, Italy",
    "Computer Security–ESORICS 2019: 5th International Workshop on Security of Industrial Control Systems, 2019",
    "Databases: 5th International VLDB Workshop, Trondheim, Norway",
    "Cryptographic Hardware – CHES 2012: First International Workshop on Trust, held in conjunction with CHES 2012",
  ]) assert.equal(brief(s), "", s);
});

test("a journal's abbreviation with something in a parenthesis is the journal, also where the title is abbreviated or the parenthesis is a note that names a conference", () => {
  for (const [s, want] of [
    ["IEEE J. Sel. Areas Commun. (JSAC) 37 (6), 2019", "CCF A JSAC"], ["IEEE Trans. Pattern Anal. Mach. Intell. (TPAMI) 40 (4), 2018", "CCF A TPAMI"], ["Journal of AI Research (JAIR), 2019", "CCF B JAIR"],
    ["TPAMI (Major Revision), 2021", "CCF A TPAMI"], ["TKDE (under review), 2021", "CCF A TKDE"], ["TACL (presented at EMNLP), 2021", "CCF B TACL"], ["TPAMI (extension of ICCV 2019), 2021", "CCF A TPAMI"],
    ["IJCV (Best papers of ECCV 2018), 2020", "CCF A IJCV"], ["JMLR (extended version of ICML 2018 paper), 2020", "CCF A JMLR"], ["TPAMI (journal version of CVPR 2018), 2020", "CCF A TPAMI"],
    ["SP&E 40 (2), 137-166, 2010", "CCF B SPE"], ["SP & E, 1-14, 2010", "CCF B SPE"], ["IEEE S&P, 2019", "CCF A S&P · CORE A* SP"],
    ["IEEE Transactions On Systems, Man And Cybernetics Part B, Cybernetics", "CCF B IEEE Transactions on Cybernetics"],
  ]) { const m = resolver.resolve(s); assert.equal(brief(s) || (m.ccf ? m.ccf.name : ""), want, s); }
  // (the standard abbreviation of the title beside the journal's own)
  for (const [t, a] of [["IEEE Trans. Multimed.", "TMM"], ["ACM Trans. Archit. Code Optim.", "TACO"], ["J. Parallel Distrib. Comput.", "JPDC"], ["Softw. Test. Verif. Reliab.", "STVR"], ["Data Min. Knowl. Discov.", "DMKD"], ["Knowl. Inf. Syst.", "KAIS"],
    ["Trans. Assoc. Comput. Linguist.", "TACL"], ["ACM Trans. Comput. Healthcare", "HEALTH"], ["SIAM J. Comput.", "SICOMP"], ["ACM Trans. Priv. Secur.", "TOPS"]]) { const m = resolver.resolve(`${t} (${a}) 30 (4), 1-14, 2018`); assert.equal(m.ccf && m.ccf.abbr, a, t); }
});

test("a person's own mapping of a magazine that no list has still counts", () => {
  const tmm = ccf.venues.find((v) => v.abbr === "TMM"), line = "IEEE MultiMedia 12 (3), 45-60, 2019";
  const r = venues.createResolver({ ccf: ccf.venues, core: core.venues, aliases, strict: true, mine: [{ text: "IEEE MultiMedia", list: "ccf", name: tmm.name, kind: "J" }] });
  assert.equal(r.resolve(line).ccf.rule, "mine");
  assert.ok(resolver.resolve(line).assignable && !resolver.resolve(line).ccf);
});

test("IFIP's SEC is a row of both lists, not the other SEC; without the IFIP, 'Information Security and Privacy' is not it (the title of ACISP's volumes)", () => {
  for (const s of [
    "IFIP International Conference on ICT Systems Security and Privacy Protection, 2019",
    "IFIP International Information Security Conference, 100-110, 2010",
    "IFIP TC 11 International Information Security Conference, 2009",
    "IFIP Information Security & Privacy Conference",
    "ICT Systems Security and Privacy Protection: 29th IFIP TC 11 International Conference, SEC 2014, Marrakech, Morocco, June 2-4, 2014. Proceedings",
  ]) assert.equal(brief(s), "CCF C SEC · CORE B IFIP SEC", s);
  assert.equal(brief("2021 IEEE/ACM Symposium on Edge Computing (SEC), 178-191, 2021"), "CCF C SEC");
  for (const s of ["Information Security and Privacy", "Information Security and Privacy, 45-60, 2019", "International Conference on Information Security and Privacy, 2016", "Proceedings of the 5th International Conference on Information Security and Privacy, 2016", "International Conference on ICT Systems …, 2020"]) assert.doesNotMatch(brief(s), /SEC/, s);
  assert.equal(brief("IFIP Annual Conference on Data and Applications Security and Privacy, 2018"), "CORE B DBSEC");
  assert.equal(brief("Australasian Conference on Information Security and Privacy, 2019"), "CCF C ACISP");
  assert.equal(brief("Information Security and Privacy: 21st Australasian Conference, ACISP 2016, Melbourne, VIC, Australia, July 4-6, 2016, Proceedings, Part I"), "CCF C ACISP");
});

test("a journal, a magazine or a newsletter is not the conference of its name, in any form without an issue (PLOS ONE, IEEE Security & Privacy)", () => {
  const forms = (n) => [n, `${n}, 2015`, `${n} 12, 2017`, `${n}, 1-20, 2018`, `${n} 12 (3), 45-60, 2019`];
  for (const n of ["PLOS ONE", "PLoS ONE", "PLOS Biology", "PLOS Medicine", "PLOS Genetics", "IEEE Security & Privacy", "IEEE Security and Privacy", "IEEE Security Privacy", "Security & Privacy, IEEE", "IEEE Intelligent Systems", "Intelligent Systems, IEEE", "IEEE Cloud Computing",
    "IEEE MultiMedia", "IEEE Micro", "SIGSPATIAL Special", "ACM SIGMOD Record", "ACM SIGMOD Rec.", "SIGKDD Explor.", "ACM SIGCSE Inroads",
    "Artificial Intelligence and Law", "Computational & Applied Mathematics", "Computational and Applied Mathematics", "Language Resources and Evaluation",
    "Frontiers in Education", "Artificial Life and Robotics", "Machine Learning with Applications", "Computational Molecular Biology", "Health", "Region", "Journal on Internet of Things", "Services Transactions on Services Computing",
    "Expert Systems with Applications: X", "Journal of Diversity Management (JDM)", "Bulletin of Information Technology (BIT)", "JISA (Jurnal Informatika dan Sains)", "International Journal of Computer and Information System (IJCIS)"
  ]) for (const s of forms(n)) assert.equal(brief(s), "", s);
  // (a title that is nothing but a conference's acronym: the issue tells)
  for (const n of ["SPIN", "eScience", "Comma"]) assert.equal(brief(`${n} 12 (3), 45-60, 2019`), "", n);
  assert.equal(brief("OOPSLA 47 (10), 163-178, 2012"), "CCF A OOPSLA · CORE A OOPSLA", "a conference's papers in an issue of SIGPLAN Notices");
  for (const [s, want] of [["IEEE Symposium on Security and Privacy, 2019", "CCF A S&P · CORE A* SP"], ["IEEE Conference on Cloud Computing, 2015", "CCF C IEEE CLOUD · CORE B CLOUD"], ["International Conference on Artificial Intelligence and Law, 2015", "CORE C ICAIL"],
    ["Proceedings of the 10th Workshop on Programming Languages and Operating Systems, 2019", "CORE C PLOS"], ["ACM SIGSPATIAL 2019", "CCF C SIGSPATIAL · CORE A SIGSPATIAL"], ["SPIN 2019", "CCF C SPIN"], ["2015 IEEE Frontiers in Education Conference (FIE), 1-8, 2015", "CORE C FIE"], ["32nd Annual Frontiers in Education", "CORE C FIE"], ["Proceedings of the 15th Frontiers in Education, 100-110, 2005", "CORE C FIE"],
    ["Expert Systems with Applications 42 (3), 1-10, 2015", "CCF C ESWA"], ["IEEE Internet of Things Journal, 2020", "CCF C IOT"], ["ACM Transactions on Computing for Healthcare, 2021", "CCF C HEALTH"], ["PLOS Computational Biology, 2015", "CCF B PLOS Computational Biology"]]) assert.equal(brief(s), want, s);
});

test("the periodicals of the alias table are on neither list", () => {
  const listed = new Set([...ccf.venues, ...core.venues].map((v) => v.name.toLowerCase()));
  const all = aliases.flatMap((a) => [...(a.periodicals || []), ...(a.issued || [])]);
  assert.ok(all.length >= 9 && new Set(all).size === all.length);
  // (but for one: "Frontiers in Education" is CORE's name of the conference FIE, and since 2016 a journal with thousands of papers; the conference's lines say "Conference", "FIE" or "Annual")
  assert.deepEqual(all.filter((n) => listed.has(n.toLowerCase())), ["Frontiers in Education"]);
});

test("the names venues had, and the names under which they began, are the venue's (CORE's notes, the publishers' older titles, 2026-12-23)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  eq("Proceedings. 1991 IEEE Computer Society Symposium on Research in Security and Privacy, 1991", "CCF A S&P · CORE A* SP");
  eq("International Conference on Theorem Proving in Higher Order Logics, 50-65, 2005", "CORE B ITP");
  eq("European Conference on Digital Libraries, 1-12, 2005", "CORE B TPDL");
  eq("European Conference on Research and Advanced Technology for Digital Libraries, 1-10, 2005", "CORE B TPDL");
  eq("Knowledge-Based Software Engineering Conference, 1994", "CCF A ASE · CORE A* ASE");
  eq("Proceedings of the 10th ACM workshop on Multimedia and security, 1-10, 2008", "CCF C IH&MMSec · CORE C IH&MMSec");
  eq("IEEE Workshop on Local and Metropolitan Area Networks, 2004", "CORE C LANMAN");
  eq("2011 Ninth Working IEEE/IFIP Conference on Software Architecture", "CCF C WICSA · CORE A ICSA");
  eq("Digest of Papers. Twenty-Eighth Annual International Symposium on Fault-Tolerant Computing (Cat. No.98CB36224), 1998", "CCF B DSN · CORE A DSN");
  eq("2010 IEEE International Conference on Services Computing, 9-16, 2010", "CCF C SSE · CORE B IEEE SSE");
  // the years in which a conference was a workshop
  eq("International Workshop on Intelligent Virtual Agents, 1-10, 2001", "CORE B IVA");
  eq("International Workshop on Practical Aspects of Declarative Languages, 1-10, 1999", "CORE C PADL");
  eq("European Workshop on Genetic Programming, 1-10, 1998", "CORE B EUROGP");
  eq("International Workshop on Practice and Theory in Public Key Cryptosystems, 1-10, 2001", "CCF B PKC · CORE B PKC");
  eq("IACR International Conference on Practice and Theory of Public-Key Cryptography, 1-10, 2018", "CCF B PKC · CORE B PKC");
  eq("IVA Workshop on Gesture, 2012", "");
  // (the services federation's conference of that name, at Springer, is another)
  for (const s of ["International Conference on Services Computing, 1-8, 2019", "Services Computing – SCC 2018: 15th International Conference, Held as Part of the Services Conference Federation, SCF 2018",
    // events that only share words with a venue's earlier name
    "Joint Conference on Knowledge-Based Software Engineering, 2010", "Joint Pattern Recognition Symposium, 100-110, 2006", "IEEE International Symposium on Industrial Electronics, 2005", "International Conference on Information Networking (ICOIN), 2015",
    "International Workshop on Spoken Language Translation, 2005", "IEEE Symposium on Information Visualization, 2003", "Computational Intelligence and …, 2009", "IEEE Workshop on Services Computing Applications, 2010"]) eq(s, "");
});

test("the ACM's own titles: first years, mottoes and misprints, as Scholar prints them; a bare subject is not the event (2026-12-23)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  eq("Proceedings of the international conference on Web search and web data mining, 87-94, 2008", "CCF B WSDM · CORE A WSDM");
  eq("Proceedings of the 26th annual international ACM SIGIR conference on Research and development in informaion retrieval, 2003", "CCF A SIGIR · CORE A* SIGIR");
  eq("Proceedings of the thiry-fourth annual ACM symposium on Theory of computing, 380-388, 2002", "CCF A STOC · CORE A* STOC");
  eq("Proceedings of the 2nd annual international ACM SIGIR conference on Information storage and retrieval, 1979", "CCF A SIGIR · CORE A* SIGIR");
  eq("Proceedings of the SIGCHI conference on Human factors in computing systems Empowering people, 1990", "CCF A CHI · CORE A* CHI");
  eq("Proceedings of the 20th annual workshop on Microprogramming, 1987", "CCF A MICRO · CORE A* MICRO");
  eq("Proceedings of the ninth symposium on Data communications, 1985", "CCF A SIGCOMM · CORE A* SIGCOMM");
  eq("Proceedings of the international conference on Multimedia information retrieval, 2010", "CCF B ICMR · CORE B ICMR");
  // books, journals and fields of the same words
  for (const s of ["Multimedia Information Retrieval, 1-20, 2012", "Data Communications, 1985", "Information Storage and Retrieval 9 (11), 619-633, 1973", "Operating system principles, 1973", "Discrete algorithm, 1-10, 2006", "Microprogramming, 1-10, 1980"]) eq(s, "");
});

test("an acronym in the string's parenthesis that is not the venue's says another event; a slip in it, a former one or its sponsor's does not", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  for (const s of ["2021 IEEE 7th International Conference on Virtual Reality (ICVR), 1-5, 2021", "2026 8th International Conference on Cybernetics and Intelligent Systems (ICORIS)", "2019 International Symposium on Systems Engineering (ISSE), 1-8, 2019",
    "2022 5th International Conference on Computing and Informatics (ICCI), 1-5, 2022", "2025 Conference on AI x Software Engineering (AIxSE)", "2024 Asia-Pacific Conference on Software Engineering, Social Network Analysis and Intelligent Computing (SSAIC)"]) eq(s, "");
  eq("Proceedings Sixth Asia Pacific Software Engineering Conference (ASPEC'99) (Cat. No.PR00509)", "CCF C APSEC · CORE C APSEC");
  eq("Tenth ACM/IEEE International Conference on Formal Methods and Models for Codesign (MEMCODE2012)", "CCF C MEMOCODE · CORE C MEMOCODE");
  eq("2013 20th Working Conference on Reverse Engineering (WCRE), 1-10, 2013", "CCF B SANER · CORE A SANER");
  eq("2012 IEEE Conference on Computational Intelligence and Games (CIG), 1-8, 2012", "CORE C COG");
  eq("Proceedings of the 26th USENIX Conference on Security Symposium (SEC'17), 1-18, 2017", "CCF A USENIX Security · CORE A* USENIX-Security");
  eq("2017 IEEE World Haptics Conference (WHC), 107-112, 2017", "CCF C IEEE World Haptics Conference");
});

test("an acronym behind \"Conference on\" is the subject's; a list of subjects behind a venue's name is another event", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  for (const s of ["International Conference on AI and Software Engineering, 1-10, 2025", "International Conference on VR for Computer Vision, 2025", "2025 Conference on AI x Software Engineering, 1-5, 2025",
    "Asia-Pacific Conference on Software Engineering, Social Network Analysis and Intelligent Computing, 1-5, 2024"]) eq(s, "");
  eq("ICSE 2025 IEEE/ACM International Conference on Software Engineering", "CCF A ICSE · CORE A* ICSE");
  eq("2009 12th Euromicro Conference on Digital System Design, Architectures, Methods and Tools, 1-8, 2009", "CORE C DSD");
});

test("a name that counts only word for word, and one that was a venue's alone until another took it (aliases.js `literal`)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  eq("2009 35th Annual Conference of IEEE Industrial Electronics, 2867-2873, 2009", "CORE C IECON");
  eq("2008 IEEE International Symposium on Industrial Electronics, 1941-1947, 2008", "", "ISIE");
  eq("2012 19th International Conference on High Performance Computing, 1-10, 2012", "CCF C HiPC");
  eq("International Conference on High-Performance Computing, 1-10, 2007", "CCF C HiPC");
  // (ISC High Performance's name at Springer since 2015; a cut line may go on as HPCC's; without a year nothing tells)
  for (const s of ["International Conference on High Performance Computing, 86-105, 2023", "International Conference on High Performance Computing …, 2010", "International Conference on High Performance Computing", "High Performance Computing, 1-10, 2010"]) eq(s, "");
  eq("Intelligent Vehicle Symposium, 2002. IEEE, 647-651, 2002", "CORE B IEEE-IV");
});

test("a cut line keeps the venue whose official name has its subject before the word Workshop, also beside names it had (IH&MMSec)", () => {
  assert.equal(brief("Proceedings of the 2021 ACM Workshop on Information Hiding and Multimedia …, 2021"), "CCF C IH&MMSec · CORE C IH&MMSec");
  assert.equal(brief("IH&MMSec Workshop on Deep Learning, 2021"), "");
});

test("a sponsor in front of an acronym in small letters, a word the IEEE's records glue to 'on', and WALCOM's own workshops", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  eq("IEEE Globecom 2010", "CCF C GLOBECOM · CORE B GLOBECOM");
  eq("Proc. IEEE Icassp", "CCF B ICASSP");
  eq("ACM Mobicom, 2005", "CCF A MobiCom · CORE A* MOBICOM");
  for (const s of ["IEEE Micro, 2005", "IEEE Cloud, 2015", "IEEE Software, 2015", "IEEE Computer, 2005"]) eq(s, "");          // (magazines)
  eq("Seventh IEEE International Symposium onObject-Oriented Real-Time Distributed Computing, 2004", "CORE C ISORC");
  eq("International Conference and Workshops on Algorithms and Computation, 1-10, 2019", "CORE B WALCOM");
  eq("ISC 2021", "CCF C ISC · CORE C ISC");
});

test("namesakes at Springer: the conference of a listed venue's words that is another one gets no badge, the venue itself keeps its own (2026-12-23)", () => {
  const eq = (s, want) => assert.equal(brief(s), want, s);
  eq("International Conference on Web Services, 1-10, 2011", "CCF B ICWS · CORE A ICWS");
  eq("International Conference on Web Services, 1-10, 2021", "");          // (the services federation's, since 2018)
  eq("IEEE International Conference on Web Services, 1-10, 2021", "CCF B ICWS · CORE A ICWS");
  eq("IEEE International Conference on Cloud Computing, 1-10, 2011", "CCF C IEEE CLOUD · CORE B CLOUD");
  eq("2018 International Conference on Intelligent Systems (IS), 1-6, 2018", "CORE C IEEE IS");
  // (ISAAC's volume of 2000 and WALCOM's of today have that name, and Euro-Par's volumes the other)
  for (const s of ["International Conference on Algorithms and Computation, 1-10, 2000", "International Conference on Parallel and Distributed Computing, 1-10, 2017", "International Conference on Cloud Computing, 1-10, 2015", "Computer Vision Conference, 1-10, 2019", "International Conference on Security and Privacy, 1-10, 2021", "Intelligent Systems Conference, 1-10, 2021",
    "International Conference on Computing and Communication Networks (ICCCN), 1-10, 2021", "International Conference on Computational Intelligence …, 2015",
    "Entertainment Computing and Serious Games: International GI-Dagstuhl Seminar 15283, Dagstuhl Castle, Germany, July 5-10, 2015, Revised Selected Papers",
    "New Trends in Databases and Information Systems: 17th East European Conference on Advances in Databases and Information Systems"]) eq(s, "");
  eq("International Conference on Computational Intelligence in Music, Sound, Art …, 2018", "CORE C EvoMUSART");
  eq("2009 International Conference on Parallel and Distributed Computing …, 2009", "CORE C PDCAT");
});
