"use strict";
// Google Scholar's result pages: the source line, the paper's address and Scholar's citation put together (lib/results.js, lib/links.js, data/links.js).
// test/fixtures/results.json holds real results (searches of 2026-12-22 on nine subjects, and two papers shown alone on 2026-12-23, without their addresses): the source line without the authors, the address (without what follows the
// part that names the volume) and the reviewed reading.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const results = require("../src/lib/results.js");
const links = require("../src/lib/links.js");
const venues = require("../src/lib/venues.js");
const ccf = require("../src/data/ccf.js").venues, core = require("../src/data/core.js").venues;

const resolver = venues.createResolver({ ccf, core, aliases: require("../src/data/aliases.js"), strict: true });
const table = require("../src/data/links.js");
const index = links.createIndex(table, resolver, { ccf, core });
const FILE = path.join(__dirname, "fixtures", "results.json");
const ranks = (m) => [m.ccf && `CCF ${m.ccf.tier} ${m.ccf.abbr || m.ccf.name}`, m.core && `CORE ${m.core.rank} ${m.core.abbr}`].filter(Boolean).join(" · ");
const at = (url) => { const m = index.find(url); return m && (m.track ? "track" : m.unlisted ? "unlisted" : ranks(m)); };

test("the source line of a result: authors, venue, year, publisher, and whether the venue is cut", () => {
  const read = (s) => { const r = results.parseSource(s); return [r.authors, r.venue, r.year, r.publisher, r.cut]; };
  assert.deepEqual(read("F Scarselli, M Gori, AC Tsoi\u00a0…\u00a0- …\u00a0on neural networks, 2008 - ieeexplore.ieee.org"), ["F Scarselli, M Gori, AC Tsoi …", "… on neural networks", 2008, "ieeexplore.ieee.org", true]);
  assert.deepEqual(read("K Kim, DR Jeong - NDSS, 2020 - lifeasageek.github.io"), ["K Kim, DR Jeong", "NDSS", 2020, "lifeasageek.github.io", false]);
  assert.deepEqual(read("V Vapnik - 1998 - Wiley"), ["V Vapnik", "", 1998, "Wiley", false]);
  assert.deepEqual(read("A Author - ICC 2019 - 2019 IEEE International\u00a0…, 2019 - ieeexplore.ieee.org"), ["A Author", "ICC 2019 - 2019 IEEE International …", 2019, "ieeexplore.ieee.org", true], "a venue with a dash of its own");
  assert.deepEqual(read("A Author - Journal of Things, 1987"), ["A Author", "Journal of Things", 1987, "", false], "a citation Scholar found in another paper has no publisher");
  assert.deepEqual(read("A Author - people.seas.harvard.edu"), ["A Author", "", null, "people.seas.harvard.edu", false]);
  assert.deepEqual(read("A Author"), ["A Author", "", null, "", false]);
  assert.deepEqual(read(null), ["", "", null, "", false]);
});

test("Scholar's citation as a venue line: volume, issue, pages and year; a book has no venue", () => {
  assert.equal(results.citedVenue('Scarselli, Franco, et al. "The graph neural network model." ', "IEEE transactions on neural networks", " 20.1 (2008): 61-80."), "IEEE transactions on neural networks 20 (1), 61-80, 2008");
  assert.equal(results.citedVenue('He, Kaiming, et al. "Deep residual learning for image recognition." ', "Proceedings of the IEEE conference on computer vision and pattern recognition", ". 2016."), "Proceedings of the IEEE conference on computer vision and pattern recognition, 2016");
  assert.equal(results.citedVenue('Carion, Nicolas, et al. "End-to-end object detection with transformers." ', "European conference on computer vision", ". Cham: Springer International Publishing, 2020."), "European conference on computer vision, 2020");
  assert.equal(results.citedVenue('Corso, Gabriele, et al. "Graph neural networks." ', "Nature Reviews Methods Primers", " 4.1 (2024): 17."), "Nature Reviews Methods Primers 4 (1), 17, 2024");
  assert.equal(results.citedVenue("Vapnik, Vladimir. ", "The nature of statistical learning theory", ". Springer science & business media, 2013."), "");
  assert.equal(results.citedVenue('A. "T." ', "", ""), "");
});

test("a citation is taken from Scholar's window only for the paper whose title it has", () => {
  const before = 'Xu, Keyulu, et al. "How powerful are graph neural networks?." ';
  assert.ok(results.citesTitle(before, "arXiv preprint arXiv:1810.00826", "How powerful are graph neural networks?"));
  assert.ok(!results.citesTitle(before, "arXiv preprint arXiv:1810.00826", "Graph neural networks"), "a title that only lies in the other");
  assert.ok(results.citesTitle(before, "x", "How powerful are graph neural …"), "a title that the result cuts");
  assert.ok(results.citesTitle("Vapnik, Vladimir. ", "The nature of statistical learning theory", "The Nature of Statistical Learning Theory"), "a book: its title is what is slanted");
  assert.ok(results.citesTitle('Author, A. "On the \'best\' of things." ', "Venue", "On the “best” of things"), "quotation marks in the title");
  for (const t of ["", null, "…"]) assert.ok(!results.citesTitle(before, "x", t));
});

test("a cut name gives no rank by itself; the address or the citation does; where they disagree nothing is guessed", () => {
  const decide = (line, url, cited = null) => { const d = results.decide(results.parseSource("A Author - " + line), index.find(url || ""), cited, resolver); return [ranks(d), d.by, d.open]; };
  assert.deepEqual(decide("International Conference on Computer Vision\u00a0…, 2020 - Springer"), ["", "", true], "also the start of another conference's name");
  assert.deepEqual(decide("Proceedings of the\u00a0…, 2020 - dl.acm.org", "https://dl.acm.org/doi/abs/10.1145/3318464.3386134"), ["CCF A SIGMOD · CORE A* SIGMOD", "link", false]);
  assert.deepEqual(decide("NDSS, 2020 - x.org"), ["CCF A NDSS · CORE A* NDSS", "line", false]);
  assert.deepEqual(decide("NDSS, 2020 - dl.acm.org", "https://dl.acm.org/doi/abs/10.1145/3318464.3386134"), ["", "", true], "the line and the address name two venues");
  assert.deepEqual(decide("ICML 2020 Workshop on Graphs, 2020 - x.org", "https://proceedings.mlr.press/v119/x20a.html").slice(0, 2), ["", "line"], "the line says that it is a workshop");
  assert.deepEqual(decide("arXiv preprint arXiv\u00a0…, 2020 - arxiv.org"), ["", "line", false], "a preprint is nothing to ask about");
  assert.deepEqual(decide("Nature Reviews\u00a0…, 2024 - nature.com", "", "Nature Reviews Methods Primers 4 (1), 17, 2024"), ["", "cited", false]);
  assert.deepEqual(decide("…\u00a0on neural networks, 2008 - ieeexplore.ieee.org", "", "IEEE transactions on neural networks 20 (1), 61-80, 2008").slice(1), ["cited", false]);
  assert.match(decide("…\u00a0on neural networks, 2008 - ieeexplore.ieee.org", "", "IEEE transactions on neural networks 20 (1), 61-80, 2008")[0], /^CCF B/);
  assert.deepEqual(decide("Proceedings of the\u00a0…, 2020 - x.org", "", ""), ["", "cited", false], "a citation without a venue is an answer too");
  assert.deepEqual(decide("NDSS, 2020 - x.org", "", ""), ["CCF A NDSS · CORE A* NDSS", "line", false], "but it takes nothing from a line that has its venue whole");
  assert.deepEqual(decide("Sensors, 2025 - x.org", "", ""), ["", "line", false]);
});

test("PoPETs has a rank at each of its publishers, two of which have no other listed venue", () => {
  for (const url of ["https://www.degruyter.com/document/doi/10.1515/popets-2016-0015/html", "https://sciendo.com/article/10.2478/popets-2019-0001", "https://doi.org/10.56553/popets-2022-0046", "https://petsymposium.org/popets/2023/popets-2023-0001.php"]) assert.equal(at(url), "CCF C PETS · CORE A PETS", url);
  assert.equal(at("https://www.degruyter.com/document/doi/10.1515/bmt-2016-0015/html"), "unlisted");
});

test("the packed table: numbers with their venue, rows of numbers, and the numbers that ISBNs and ISSNs make", () => {
  const rows = [[3318464, 5], [28395, 2], [28396, 2], [3447582, 0], [978, 40]];
  assert.deepEqual([...links.unpack(links.pack(rows))], rows.slice().sort((a, b) => a[0] - b[0]));
  assert.deepEqual([...links.unpack("")], []);
  const papers = [[0, 0, 700], [100, 104, 1], [105, 200, 2], [201, 201, 1], [9000000, 9000120, 3], [9000122, 9000122, 700], [11900000, 11900001, 2]], back = links.unpackRows(links.packRows(papers));
  assert.deepEqual(back.from.map((f, i) => [f, back.to[i], back.venue[i]]), papers);
  assert.deepEqual(links.unpackRows(""), { from: [], to: [], venue: [] });
  assert.throws(() => links.packRows([[5, 9, 1], [9, 12, 2]]), /out of order/);
  // (a paper's own number says its venue, the numbers beside it say nothing)
  const place = (abbr) => table.venues.findIndex(([a]) => a >= 0 && ccf[a].abbr === abbr) + 1, unknown = table.venues.findIndex(([a]) => a === -2) + 1, small = links.createIndex({ ...table, ieee: links.packRows([[0, 99, unknown], [100, 104, place("SIGMOD")], [106, 106, place("AI")], [107, 110, 0], [120, 1e9, unknown]]), acmPapers: links.packRows([[3447582, 3447582, place("AI")]]) }, resolver, { ccf, core });
  const say = (u) => { const m = small.find(u); return m && (m.unlisted ? "unlisted" : m.track ? "track" : ranks(m)); };
  assert.deepEqual([99, 100, 104, 105, 106, 107, 119, 120, 12000000].map((n) => say(`https://ieeexplore.ieee.org/abstract/document/${n}/`)), [null, "CCF A SIGMOD · CORE A* SIGMOD", "CCF A SIGMOD · CORE A* SIGMOD", "unlisted", "CCF A AI", "track", "unlisted", null, null],
    "all the IEEE's papers were read: a number in no row is of no listed venue, and of the numbers that were not read nothing is known");
  assert.equal(links.createIndex({ ...table, ieee: "" }, resolver, { ccf, core }).find("https://ieeexplore.ieee.org/document/100/"), null, "without the table nothing is known");
  // (volumes that the IEEE's site has too, under the ACM's DOIs: ICSE 2016 and 2018, ASE, SC and DAC 2016)
  assert.deepEqual([8453172, 7886905, 7582770, 7877082, 7544250].map((n) => at(`https://ieeexplore.ieee.org/document/${n}/`)), [null, null, null, null, null], "the button stays");
  assert.deepEqual([say("https://dl.acm.org/doi/abs/10.1145/3447582"), say("https://dl.acm.org/doi/abs/10.1145/3447583")], ["CCF A AI", null]);
  assert.equal(links.bookNumber("978-3-030-58452-8"), 9783030584528);
  assert.equal(links.bookNumber("11681878"), 11681878);
  assert.ok(links.bookNumber("3-540-45748-X") > 1e14 && links.bookNumber("3-540-45748-X") !== links.bookNumber("3-540-45748-8"));
  assert.equal(links.bookNumber("nonsense"), 0);
  assert.equal(links.issnNumber("0004-3702"), links.issnNumber("00043702"));
  assert.equal(links.issnNumber("0004-37"), 0);
});

test("addresses: the publishers' own numbers, and sites that name the venue in the path", () => {
  const acl = "CCF A ACL · CORE A* ACL", nips = "CCF A NeurIPS · CORE A* NeurIPS";
  assert.equal(at("https://aclanthology.org/2023.acl-long.830/"), acl);
  assert.equal(at("https://www.aclanthology.org/P19-1001.pdf"), acl);
  assert.equal(at("https://aclanthology.org/2023.findings-acl.67/"), "track");
  assert.equal(at("https://aclanthology.org/P11-3001/"), "track", "the student session is not ACL's main volume");
  assert.equal(at("https://aclanthology.org/N19-2001/"), "track", "NAACL's industry papers");
  assert.equal(at("https://aclanthology.org/W14-5001/"), null, "a joint session of two");
  assert.equal(at("https://proceedings.mlr.press/v80/pham18a.html"), "CCF A ICML · CORE A* ICML");
  assert.equal(at("https://proceedings.neurips.cc/paper_files/paper/2021/hash/abc-Abstract.html"), nips);
  assert.equal(at("https://papers.nips.cc/paper/7181-attention-is-all-you-need"), nips);
  // (the Datasets and Benchmarks track is of the conference's own proceedings, as lib/venues.js reads its name on a profile)
  assert.equal(at("https://datasets-benchmarks-proceedings.neurips.cc/paper/2021/hash/abc.html"), nips);
  assert.equal(at("https://proceedings.neurips.cc/paper_files/paper/2022/hash/abc-Abstract-Datasets_and_Benchmarks.html"), nips);
  assert.equal(at("https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1005510"), "CCF B PLOS Computational Biology");
  assert.equal(at("https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0130140"), "unlisted");
  assert.equal(at("https://doi.org/10.1371/journal.pcbi.1005510"), "CCF B PLOS Computational Biology");
  assert.equal(at("https://doi.org/10.1371/journal.pone.0130140"), "unlisted", "PLOS ONE is another journal of the same publisher");
  assert.equal(at("https://aclanthology.org/2025.findings-ijcnlp.5/"), "track", "a volume of Findings, whatever its title");
  assert.equal(at("https://aclanthology.org/J80-1001/"), "CCF B Computational Linguistics", "the journal under its first name");
  assert.equal(at("http://openaccess.thecvf.com/content_cvpr_2016/html/He_Deep_CVPR_2016_paper.html"), "CCF A CVPR · CORE A* CVPR");
  assert.equal(at("https://openaccess.thecvf.com/content/CVPR2021W/NTIRE/html/x.html"), "track");
  assert.equal(at("https://openaccess.thecvf.com/content_cvpr_2018_workshops/w1/html/x.html"), "track");
  assert.equal(at("https://www.usenix.org/conference/osdi16/technical-sessions/presentation/abadi"), "CCF A OSDI · CORE A* OSDI");
  assert.equal(at("https://www.usenix.org/conference/hotcloud10/spark"), null);
  assert.equal(at("https://ojs.aaai.org/index.php/AAAI/article/view/6319"), "CCF A AAAI · CORE A* AAAI");
  assert.equal(at("https://dl.acm.org/doi/abs/10.1145/28395.28419"), "CCF A STOC · CORE A* STOC");
  assert.equal(at("https://dl.acm.org/doi/pdf/10.1145/3318464.3386134"), "CCF A SIGMOD · CORE A* SIGMOD");
  assert.equal(at("https://www.sciencedirect.com/science/article/pii/S0004370218305988"), "CCF A AI");
  assert.equal(at("https://doi.org/10.1016/S0004-3702(97)00043-X"), "CCF A AI");
  for (const u of ["", "not an address", "ftp://dl.acm.org/doi/10.1145/28395.28419", "https://arxiv.org/abs/1810.00826", "https://dl.acm.org/doi/10.1145/99999999999.1", "https://example.org/%E0%A4%A", "https://aclanthology.org.example.com/P19-1001/", "https://notusenix.org/conference/osdi16/presentation/x"]) assert.equal(at(u), null, u);
});

test("a journal of Springer's or Elsevier's that is not in the table is on neither list: its cut name offers no button; the table has the listed journals", () => {
  assert.equal(at("https://link.springer.com/article/10.1007/s11432-025-4665-8"), "CCF A SCIS");
  assert.equal(at("https://www.sciencedirect.com/science/article/pii/S0164121219302444"), "CCF B JSS");
  assert.equal(at("https://journals.sagepub.com/doi/abs/10.3233/JCS-200108"), "CCF B JCS");
  for (const u of ["https://link.springer.com/article/10.1186/s43067-023-00123-z", "https://www.sciencedirect.com/science/article/pii/S1568494625003"]) assert.equal(at(u), "unlisted", u);
  // (the numbers of Elsevier's papers before 1995 have no S; an ISSN's last sign is computed, so other digits are no ISSN)
  assert.equal(at("https://www.sciencedirect.com/science/article/pii/0004370281900242"), "CCF A AI");
  assert.equal(at("https://doi.org/10.1016/0004-3702(81)90024-2"), "CCF A AI");
  assert.equal(at("https://www.tandfonline.com/doi/abs/10.1080/10447318.2020.1741118"), "CCF B IJHCI");
  assert.equal(at("https://www.tandfonline.com/doi/abs/10.1080/07421222.2001.11045669"), "unlisted");
  assert.equal(at("https://www.sciencedirect.com/science/article/pii/S0004370318305988"), null);
  // (journals by the numbers other publishers and other years give their papers)
  for (const [url, want] of [["https://academic.oup.com/bioinformatics/article/25/14/1754/225615", "CCF A Bioinformatics"], ["https://academic.oup.com/comjnl/article-lookup/doi/10.1093/comjnl/7.4.308", "CCF B The Computer Journal"],
    ["https://academic.oup.com/nar/article/25/17/3389/1061651", null], ["https://epubs.siam.org/doi/abs/10.1137/S0097539795293172", "CCF A SICOMP"], ["https://epubs.siam.org/doi/10.1137/0221003", "CCF A SICOMP"],
    ["https://epubs.siam.org/doi/abs/10.1137/S0036142901389049", "unlisted"], ["https://epubs.siam.org/doi/abs/10.1137/0136001", null], ["https://bmcbioinformatics.biomedcentral.com/articles/10.1186/1471-2105-10-421", "CCF C BMC Bioinformatics"],
    ["https://www.tandfonline.com/doi/abs/10.1080/01449290500330331", "CCF C BIT"], ["https://onlinelibrary.wiley.com/doi/abs/10.1111/1467-8659.00236", "CCF B CGF"], ["https://onlinelibrary.wiley.com/doi/full/10.1111/cgf.13210", "CCF B CGF"],
    ["https://onlinelibrary.wiley.com/doi/abs/10.1002/(SICI)1097-024X(199904)29:4%3C341::AID-SPE1%3E3.0.CO;2-1", "CCF B SPE"], ["https://link.springer.com/article/10.1023/B:VISI.0000029664.99615.94", "CCF A IJCV"],
    ["https://link.springer.com/article/10.1007/s002360050048", "CCF C ACTA"], ["https://www.sciencedirect.com/science/article/pii/0376507579900503", "CCF B CN"], ["https://journals.sagepub.com/doi/full/10.1177/0926227X251330212", "CCF B JCS"],
    ["https://journals.sagepub.com/doi/abs/10.1177/0278364913491297", "unlisted"],
    // (publishers without a listed journal, by the prefix of their DOIs, by their site, by the ISSN in the path; and the few listed journals that were or are with one of them)
    ...["https://www.nature.com/articles/s43586-024-00294-7", "https://www.nature.com/articles/nature14539", "https://www.science.org/doi/abs/10.1126/science.aaa8415", "https://www.pnas.org/doi/abs/10.1073/pnas.1611835114",
      "https://www.cell.com/cell/fulltext/S0092-8674(20)30820-6", "https://www.thelancet.com/article/S0140-6736(20)30183-5/fulltext", "https://www.mdpi.com/1424-8220/20/1/1", "https://www.frontiersin.org/articles/10.3389/fpsyg.2020.00001/full",
      "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0118432", "https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.120.145301", "https://iopscience.iop.org/article/10.1088/1742-6596/1/1/1/meta",
      "https://jamanetwork.com/journals/jama/article-abstract/2675024", "https://www.bmj.com/content/372/bmj.n71.abstract", "https://pubsonline.informs.org/doi/abs/10.1287/opre.2018.1234", "https://www.hindawi.com/journals/cin/2020/1/"].map((u) => [u, "unlisted"]),
    ["https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1004263", "CCF B PLOS Computational Biology"], ["https://pubsonline.informs.org/doi/abs/10.1287/ijoc.10.4.384", "CCF B INFORMS"],
    ["https://www.hindawi.com/journals/scn/2020/5429630/", "CCF C SCN"], ["https://jamia.bmj.com/doi/10.1136/jamia.1994.95153435", "CCF B JAMIA"], ["https://www.nature.com/articles/3000266", "unlisted"], ["https://doi.org/10.1038/sj.ejis.3000266", null],
    ["https://direct.mit.edu/neco/article-abstract/9/8/1735/6109", "CCF B Neural Computation"], ["https://direct.mit.edu/doi/abs/10.1162/neco.1997.9.8.1735", "CCF B Neural Computation"], ["https://direct.mit.edu/books/monograph/1", null],
    ["https://www.tandfonline.com/doi/abs/10.2753/MIS0742-1222280209", "unlisted"],
    // (Elsevier's own form of the address; a journal's former ISSN and its new name; a code of letters that two of Elsevier's journals have)
    ["https://linkinghub.elsevier.com/retrieve/pii/S1567832614000046", "CCF C JLAMP"], ["https://www.cambridge.org/core/journals/natural-language-processing/article/abs/x/A", "CCF C NLE"], ["https://doi.org/10.1016/j.jss.2008.11.366", null],
    // (the ACM's older volumes, whose titles end in "- SCG '87"; second and adjunct volumes; ACL 2011's short papers and ICPR 2024's competitions, which have their conference's title)
    ["https://dl.acm.org/doi/abs/10.1145/41958.41980", "CCF B SoCG · CORE A* SoCG"], ["https://dl.acm.org/doi/abs/10.1145/860435.860440", "CCF A SIGIR · CORE A* SIGIR"], ["https://dl.acm.org/doi/abs/10.1145/1810295.1810300", "track"],
    ["https://dl.acm.org/doi/abs/10.1145/2800835.2800900", "track"], ["https://aclanthology.org/P11-2031/", "track"], ["https://link.springer.com/chapter/10.1007/978-3-031-80139-6_3", "track"], ["https://dl.acm.org/doi/abs/10.1145/2309996.2310000", "unlisted"],
    // (volumes by their ISBN, papers by numbers that say nothing of their journal)
    ["https://epubs.siam.org/doi/10.1137/1.9781611977073.5", "CCF A SODA · CORE A* SODA"], ["https://epubs.siam.org/doi/abs/10.1137/1.9781611972740.43", "CCF B SDM · CORE A SDM"], ["https://link.springer.com/article/10.1023/A:1010933404324", "CCF B Machine Learning"],
    ["https://link.springer.com/article/10.1007/BF00994018", "CCF B Machine Learning"], ["https://epubs.siam.org/doi/abs/10.1137/100790537", "CCF A SICOMP"], ["https://epubs.siam.org/doi/abs/10.1137/070704277", null],
    // (the journal's or the conference's own site)
    ["https://www.cambridge.org/core/journals/journal-of-functional-programming/article/x/ABC", "CCF B JFP"], ["https://www.cambridge.org/core/journals/robotica/article/abs/x/ABC", "unlisted"], ["https://www.cambridge.org/core/books/machine-learning/ABC", null],
    ["https://content.iospress.com/articles/journal-of-computer-security/jcs200094", "CCF B JCS"], ["https://pubs.aip.org/asa/jasa/article-abstract/28/2/168/737238/x", "CCF B JASA"], ["https://pubs.aip.org/asa/poma/article/28/2/168/737238/x", null],
    ["https://www.ndss-symposium.org/ndss-paper/auto-draft-416/", null], ["https://www.cidrdb.org/cidr2021/papers/cidr2021_paper17.pdf", "CCF B CIDR · CORE A CIDR"],
    ["https://cdn.aaai.org/KDD/1996/KDD96-037.pdf", "CCF A SIGKDD · CORE A* KDD"], ["https://cdn.aaai.org/AAAI/2005/AAAI05-123.pdf", "CCF A AAAI · CORE A* AAAI"], ["https://cdn.aaai.org/AAAI/2005/IAAI05-123.pdf", null],
    ["https://www.usenix.org/system/files/osdi20-zhang.pdf", "CCF A OSDI · CORE A* OSDI"], ["https://www.usenix.org/system/files/sec20summer_fang_prepub.pdf", "CCF A USENIX Security · CORE A* USENIX-Security"], ["https://www.usenix.org/system/files/hotcloud20_paper_x.pdf", null],
    ["https://www.usenix.org/legacy/event/osdi04/tech/full_papers/dean/dean.pdf", "CCF A OSDI · CORE A* OSDI"], ["https://static.usenix.org/event/usenix05/tech/freenix/full_papers/x.pdf", null]]) assert.equal(at(url), want, url);
  // (EDBT's own site says what is no paper)
  assert.equal(at("https://openproceedings.org/2022/conf/edbt/paper-65.pdf"), "CCF B EDBT · CORE B EDBT");
  assert.equal(at("https://openproceedings.org/2022/conf/edbt/tutorial-1.pdf"), "track");
  // (a chapter of a book that is not in the table may be a conference's all the same, and other publishers' codes are not all known)
  for (const u of ["https://link.springer.com/chapter/10.1007/978-981-16-6054-2_3", "https://onlinelibrary.wiley.com/doi/10.1002/xyz.1234"]) assert.equal(at(u), null, u);
  const read = (l, u) => results.decide(results.parseSource("A Author\u00a0- " + l), index.find(u), null, resolver);
  assert.equal(read("Journal of Electrical Systems and Information\u00a0…, 2023 - Springer", "https://link.springer.com/article/10.1186/s43067-023-00123-z").open, false);
  assert.equal(read("Applied Soft\u00a0…, 2025 - Elsevier", "https://www.sciencedirect.com/science/article/pii/S1568494625003").open, false);
  // (a whole name on the line is read whatever the address says)
  assert.equal(ranks(read("Artificial Intelligence, 2019 - Elsevier", "https://www.sciencedirect.com/science/article/pii/S1568494625003")), "CCF A AI");
  // JMLR, and the Proceedings of the ACM on …, have no address of these kinds
  const known = new Set([...links.unpack(table.issn).values(), ...links.unpack(table.springerJournals).values()].filter(Boolean).map((i) => table.venues[i - 1][0]));
  assert.deepEqual([...new Set(ccf.filter((v, i) => v.kind === "J" && !ccf.some((w, k) => known.has(k) && w.name === v.name)).map((v) => v.abbr))].sort(), ["JMLR", "PACM PL", "PACMHCI"]);
});

// Springer's records give every paper the name of its conference, so Scholar prints the papers of a forum's, a challenge's or the workshops' volume as the conference's own: only the address tells them apart.
test("a paper of a volume beside a conference is not the conference's, though Scholar prints the conference's name; a volume whose title says nothing is known by its chapters", () => {
  const read = (l, u) => { const d = results.decide(results.parseSource("A Author\u00a0- " + l), index.find(u), null, resolver); return [ranks(d) || "", d.open]; };
  const paper = (isbn) => `https://link.springer.com/chapter/10.1007/${isbn}_5`;
  for (const [line, isbn] of [["International conference on business process …, 2022 - Springer", "978-3-031-16171-1"], ["International Conference on Business Process Management, 2022 - Springer", "978-3-031-16171-1"],
    ["International Conference on Advanced Information Systems Engineering, 2020 - Springer", "978-3-030-58135-0"], ["International Conference on Conceptual Modeling, 2022 - Springer", "978-3-031-22036-4"],
    ["Joint European Conference on Machine Learning and Knowledge Discovery in Databases, 2023 - Springer", "978-3-031-74630-7"]]) {
    assert.equal(at(paper(isbn)), "track", line);
    assert.deepEqual(read(line, paper(isbn)), ["", false], line);
  }
  // (the main volumes beside them)
  assert.equal(at(paper("978-3-031-43415-0")), "CCF B ECML-PKDD · CORE A ECML PKDD");
  assert.equal(at(paper("978-3-030-54249-8")), "CORE C DIAGRAMS");
  assert.equal(at(paper("978-3-031-04826-5")), "CORE C WorldCIST");
  assert.equal(at(paper("978-981-99-8111-3")), "track", "WorldS4, whose records say WorldCIST");
  // (volumes that say Workshops because that is what the listed venue is)
  assert.equal(at(paper("978-3-030-73973-7")), "CORE B SSPR");
  assert.equal(at(paper("978-3-319-67113-0")), "CORE C FMICS");
});

test("every venue of the table is a row of a list, and every site of lib/links.js names a venue the matcher ranks", () => {
  let nowhere = 0, unknown = 0;          // (one row for volumes of no listed venue, one for numbers of which nothing is known)
  for (const [a, b] of table.venues) { assert.ok(a >= 0 || b >= 0 || (a === -1 && b === -1 && nowhere++ === 0) || (a === -2 && b === -2 && unknown++ === 0)); assert.ok(a < ccf.length && b < core.length); }
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "links.js"), "utf8"), block = src.slice(src.indexOf("const NEURIPS"), src.indexOf("const lower"));
  const names = [...block.matchAll(/(?:: |= )"([^"]{12,})"/g)].map((m) => m[1]);
  assert.ok(names.length > 30, "the scan finds the names: " + names.length);
  for (const n of names) { const m = resolver.resolve(n); assert.ok(m.ccf || m.core, n + " is not ranked: the site's address would say nothing"); }
});

test("real results read as reviewed", () => {
  const rows = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const read = ([line, url]) => { const d = results.decide(results.parseSource("A Author, B Writer\u00a0…\u00a0- " + line), index.find(url), null, resolver); return ranks(d) ? `${ranks(d)} (${d.by})` : d.open ? "ask" : ""; };
  if (process.env.UPDATE_SNAPSHOTS) { fs.writeFileSync(FILE, "[\n" + rows.map((r) => " " + JSON.stringify([r[0], r[1], read(r)])).join(",\n") + "\n]\n"); return; }
  assert.ok(rows.length > 80);
  const changed = rows.filter((r) => read(r) !== r[2]).map((r) => `${r[0]}\n  was: ${r[2]}\n  now: ${read(r)}`);
  assert.equal(changed.length, 0, "readings changed (review, then npm run test:update):\n" + changed.join("\n"));
});
