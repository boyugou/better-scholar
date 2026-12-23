// Scholar Metrics and a paper's own page (lib/pages.js). test/fixtures/metrics.json holds the 1,017 names that Scholar Metrics printed on 2026-12-23 in 24 fields of Engineering & Computer Science and 31 other lists,
// each with its reviewed reading. After a change of the matcher: review the diff, then npm run test:update.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const pages = require("../src/lib/pages.js");
const venues = require("../src/lib/venues.js");
const ccf = require("../src/data/ccf.js").venues, core = require("../src/data/core.js").venues;
const resolver = venues.createResolver({ ccf, core, aliases: require("../src/data/aliases.js"), strict: true });
const FILE = path.join(__dirname, "fixtures", "metrics.json");
const ranks = (m) => [m.ccf && `CCF ${m.ccf.tier} ${m.ccf.abbr || m.ccf.name}`, m.core && `CORE ${m.core.rank} ${m.core.abbr || m.core.name}`].filter(Boolean).join(" · ");

test("a paper's own page: the venue is found by the order of the fields, whatever the language of their names", () => {
  const read = (...values) => { const a = pages.articleVenue(values); return [a.at, a.line]; };
  assert.deepEqual(read("Alex Krizhevsky, Ilya Sutskever, Geoffrey E Hinton", "2012", "Advances in neural information processing systems", "25", "Cited by 204933"), [2, "Advances in neural information processing systems 25, 2012"]);
  assert.deepEqual(read("A Author", "2008/12/9", "IEEE transactions on neural networks", "20", "1", "61-80", "IEEE"), [2, "IEEE transactions on neural networks 20 (1), 2008"]);
  assert.deepEqual(read("A Author", "2020/6", "Proceedings of the 58th Annual Meeting of the Association for Computational Linguistics", "1-10"), [2, "Proceedings of the 58th Annual Meeting of the Association for Computational Linguistics, 2020"]);
  assert.deepEqual(read("A Author", "2023/1/9", "Proceedings of the ACM on Programming Languages", "7", "POPL", "1-29", "ACM"), [2, "Proceedings of the ACM on Programming Languages 7 (POPL), 2023"]);
  assert.deepEqual(read("A Author", "2023/1/9", "Proceedings of the ACM on Programming Languages", "7", "ACM"), [2, "Proceedings of the ACM on Programming Languages 7, 2023"], "the publisher is no issue");
  assert.deepEqual(read("A Author", "Bioinformatics", "21", "3-4"), [1, "Bioinformatics 21 (3-4)"], "without a date");
  assert.deepEqual(read("A Author", "1998", "12 pages"), [-1, ""]);
  for (const v of [[], null, ["A Author"], ["A Author", "2012"], ["A Author", "2012", "Cited by 12"].slice(0, 2)]) assert.equal(pages.articleVenue(v).at, -1);
  assert.equal(ranks(resolver.resolve(pages.articleVenue(["A Author", "2023/1/9", "Proceedings of the ACM on Programming Languages", "7", "POPL", "1-29", "ACM"]).line)), "CCF A POPL · CORE A* POPL");
});

test("a page with no journal or conference has its publisher in that place, a patent its office: neither gives a rank", () => {
  for (const p of ["Springer", "Springer Berlin Heidelberg", "Springer International Publishing", "Springer Nature Switzerland", "Springer science & business media", "IEEE", "IEEE Computer Society", "IEEE Press", "ACM", "Association for Computing Machinery", "ACM Press",
    "Elsevier", "Elsevier BV", "Wiley", "John Wiley & Sons", "MIT Press", "The MIT Press", "Cambridge University Press", "Oxford University Press", "Morgan Kaufmann", "AAAI Press", "USENIX Association", "Association for Computational Linguistics", "PMLR", "Curran Associates, Inc.",
    "Now Publishers, Inc.", "IOS Press", "SIAM", "Society for Industrial and Applied Mathematics", "Internet Society", "Schloss Dagstuhl-Leibniz-Zentrum für Informatik", "CRC Press", "Taylor & Francis", "Packt Publishing Ltd", "O'Reilly Media, Inc.", "Prentice Hall", "Addison-Wesley",
    "Stanford University", "University of California, Berkeley", "Massachusetts Institute of Technology", "US", "arXiv", "Cited by 204933",
    "ISCA", "ISCA Archive", "ESA", "UIC", "ISI", "CIS", "AAAI", "ACL", "Eurographics", "ICST"
  ]) { const { line } = pages.articleVenue(["A Author", "2012", p]), m = resolver.resolve(line); assert.deepEqual([m.ccf, m.core], [null, null], p); }
  const read = (...values) => ranks(resolver.resolve(pages.articleVenue(["A Author", "2015/3/10", ...values]).line));
  for (const v of [["KR", "101234567"], ["KR", "10-2012-0012345"], ["IE", "20150012A1", "13/456"], ["1-10", "ISCA"]]) assert.equal(read(...v), "", v.join());
  // (the conferences of those letters, where the page says more or the letters are nobody else's)
  for (const [v, want] of [[["KR", "552-561"], "CCF B KR · CORE A* KR"], [["KR"], "CCF B KR · CORE A* KR"], [["ISCA", "1-12", "IEEE"], "CCF A ISCA · CORE A* ISCA"], [["AAAI", "33", "01", "8018-8025"], "CCF A AAAI · CORE A* AAAI"], [["NeurIPS"], "CCF A NeurIPS · CORE A* NeurIPS"]]) assert.equal(read(...v), want, v.join());
});

test("Scholar Metrics' names read as reviewed", () => {
  const rows = JSON.parse(fs.readFileSync(FILE, "utf8")), read = (name) => ranks(pages.namedVenue(name, resolver));
  if (process.env.UPDATE_SNAPSHOTS) { fs.writeFileSync(FILE, "[\n" + rows.map(([n]) => " " + JSON.stringify([n, read(n)])).join(",\n") + "\n]\n"); return; }
  assert.equal(rows.length, 1017);
  const changed = rows.filter(([n, was]) => read(n) !== was).map(([n, was]) => `${n}\n  was: ${was}\n  now: ${read(n)}`);
  assert.equal(changed.length, 0, "readings changed (review, then npm run test:update):\n" + changed.join("\n"));
  const of = Object.fromEntries(rows);
  assert.equal(of["Proceedings of the ACM on Programming Languages"], "CCF C PACM PL", "the journal itself, where it is named and no paper is placed in it");
  assert.equal(ranks(resolver.resolve("Proceedings of the ACM on Programming Languages 7, 2023")), "", "a paper of it is POPL's or OOPSLA's: without the issue nothing is said");
  assert.deepEqual([of["Language Resources and Evaluation"], of["International Conference on Language Resources and Evaluation (LREC)"]], ["", "CORE B LREC"], "the journal beside the conference");
  assert.deepEqual([of["PLOS ONE"], of["Computational & Applied Mathematics"]], ["", ""], "journals, not the workshop PLOS and the congress ICCAM");
});
