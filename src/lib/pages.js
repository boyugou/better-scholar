// Scholar's pages that print a venue whole and by itself: the rankings of Scholar Metrics and the page of one paper.
//
// Pure (no DOM, no chrome.*).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).pages = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // The venue of a paper's own page as a line of a profile ("Advances in neural information processing systems 25, 2012"). values: what the page's table of fields holds, top to
  // bottom, without the description. The fields' names are in the language of the page, so the order tells them apart, which is the same in every language: the authors, the date, then the journal,
  // the conference or the book, its volume, its issue, the pages, the publisher. at: the venue's place in the list, -1 for none. A page without one has its publisher there, or a patent's office and number ("KR", "101234567"): neither is a venue, though a list
  // may have its letters. PUBLISHER: the publishers that have a listed conference's acronym and publish others too; last on the page, such a word may be either, so it says nothing.
  const DATE = /^((?:1[5-9]|20)\d{2})(?:\/\d{1,2}){0,2}$/, NUMBER = /^\d{1,4}$/, ISSUE = /^\d{1,3}(?:[-–]\d{1,3})?$/;
  const PUBLISHER = /^(?:AAAI|ACL|Eurographics|GI|ICST(?: \(.*\))?|ISCA(?: Archive)?|ESA|UIC|ISI|CIS)$/i;
  const isPatent = (office, number = "") => /^[A-Z]{2}$/.test(office) && number.replace(/\D/g, "").length > 4 && !/^\d{1,5}(?:[-–]\d{1,5})?$/.test(number);
  function articleVenue(values) {
    const all = (values || []).map((v) => String(v == null ? "" : v).slice(0, 1000).replace(/\s+/g, " ").trim());
    const dated = all.findIndex((v, i) => i > 0 && i < 3 && DATE.test(v)), year = dated > 0 ? DATE.exec(all[dated])[1] : "";
    const at = all.findIndex((v, i) => i > 0 && i > dated && i < 4 && /\p{L}{2}/u.test(v) && !/^\d+ \p{L}+$/u.test(v));          // ("12 pages")
    if (at < 0 || isPatent(all[at], all[at + 1]) || (at === all.length - 1 && PUBLISHER.test(all[at]))) return { at: -1, line: "", year };
    const [volume = "", issue = ""] = all.slice(at + 1);
    // (the ACM's journals of a conference's papers have the conference for an issue: "Proceedings of the ACM on Programming Languages", 7, "POPL" — the publisher may stand there too)
    const named = /^Proceedings of the ACM on\b/i.test(all[at]) && /^[A-Z][A-Za-z0-9 ]{2,14}$/.test(issue) && !/^ACM\b/.test(issue);
    const numbers = NUMBER.test(volume) ? ` ${volume}${ISSUE.test(issue) || named ? ` (${issue})` : ""}` : "";
    return { at, line: all[at] + numbers + (year ? `, ${year}` : ""), year };
  }

  // The rank of a venue that a page names as such ("Neural Information Processing Systems" in a ranking), not as the place of a paper. The two agree, but for the ACM's journals of conference papers:
  // a paper of the Proceedings of the ACM on Programming Languages is POPL's or OOPSLA's, which its issue says, and the journal has a row of its own.
  // (and Scholar Metrics has a name of its own for CHI, which elsewhere could be the journal Human-Computer Interaction)
  const OWN_NAME = { "Computer Human Interaction (CHI)": "CHI Conference on Human Factors in Computing Systems" };
  function namedVenue(name, resolver) {
    const m = resolver.resolve(Object.hasOwn(OWN_NAME, name) ? OWN_NAME[name] : name);
    return m.ccf || m.core || m.secondary || m.refused ? m : resolver.rows(name, null, "name", "J") || m;
  }

  return { articleVenue, namedVenue };
});
