// One result of a Google Scholar search: its source line ("authors - venue, year - publisher"), the address of the paper and, when it was read, Scholar's own citation
// of it, put together into the venue's rank.
//
// Scholar cuts the venue of a result after a few words. A cut line gives no rank by itself: of the real titles in test/fixtures/real-titles.txt, cut where a result's line is,
// a quarter to a half of the ranks lib/venues.js then finds are another venue's ("International Conference on Computer Vision …" is also the start of VISAPP's name). So a cut
// line counts only through the paper's address (lib/links.js) or the citation, which has the whole name.
//
// Pure (no DOM, no chrome.*).
(function (root, factory) {
  const node = typeof require === "function" && typeof module === "object";
  const api = factory(node ? require("./metrics.js") : root.RolesRanks.metrics);
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).results = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (metrics) {
  "use strict";

  // "F Scarselli, M Gori… - … on neural networks, 2008 - ieeexplore.ieee.org" → { authors, venue, year, publisher, cut }
  // The authors are before the first " - " and the publisher or the site after the last one; a venue may hold one of its own ("ICC 2019 - 2019 IEEE International …").
  // A result with no publisher (a citation Scholar found in another paper) ends in the year.
  function parseSource(text) {
    const parts = String(text == null ? "" : text).slice(0, 2000).replace(/[\u00a0\s]+/g, " ").trim().split(" - ");
    const authors = parts.shift().trim();
    const publisher = parts.length > 1 || (parts.length && !/(?:^|\s)(?:1[5-9]|20)\d{2}$/.test(parts[0])) ? parts.pop().trim() : "";
    const middle = parts.join(" - ").trim();
    const y = /(?:^|,?\s)((?:1[5-9]|20)\d{2})$/.exec(middle);
    const venue = (y ? middle.slice(0, y.index) : middle).replace(/[\s,]+$/, "").trim();
    return { authors, venue, year: y ? +y[1] : null, publisher, cut: /…|\.\.\./.test(venue) };
  }

  const line = (venue, year) => (venue && year ? `${venue}, ${year}` : venue);

  // The venue in Scholar's citation of a paper (the MLA line of the window "Cite" opens), from its three pieces: the text before the slanted words, the slanted words and the
  // text after them. As a line of a profile, volume and issue included ("IEEE transactions on neural networks 20 (1), 61-80, 2008"). "" where the slanted words are not a venue:
  // a book's citation has the title in italics and none in quotation marks before it.
  function citedVenue(before, slanted, after) {
    const venue = String(slanted || "").replace(/\s+/g, " ").trim().replace(/[.,]$/, "");
    if (!venue || !/["”»」]\s*$/.test(String(before || "").trim())) return "";
    const rest = String(after || "").slice(0, 1000).replace(/\s+/g, " ").trim();
    // (the year in parentheses, "15.1 (2014): 1929-1958."; else the last one that is no page: "… 2016.")
    const year = (/\(((?:1[89]|20)\d{2})\)/.exec(rest) || [])[1] || (rest.replace(/:\s*[\w-]+\s*\.?$/, "").match(/\b(?:1[89]|20)\d{2}\b/g) || []).pop() || "";
    const v = /^(\d+)(?:\.([\w./-]+))?\s*\(/.exec(rest), pages = /:\s*([A-Za-z]?\d+(?:-[A-Za-z]?\d+)?)\s*\.?$/.exec(rest);
    return [venue + (v ? ` ${v[1]}${v[2] ? ` (${v[2]})` : ""}` : ""), pages ? pages[1] : "", year].filter(Boolean).join(", ");
  }

  // Is this citation the one of the paper with that title? (The window "Cite" opens keeps the last paper's citation until the next one is there.) The title is in quotation marks
  // before the slanted words, or it is the slanted words themselves (a book). A result's own title may be cut ("Attention is all …"): then what is left of it must be there.
  const bare = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
  function citesTitle(before, slanted, title) {
    const quoted = /["“«„]([^]*)["”»“]\s*$/.exec(String(before || "").trim()), is = bare(quoted ? quoted[1] : slanted);
    const parts = String(title || "").split(/…|\.\.\./).map(bare).filter(Boolean);
    if (!is || !parts.length) return false;
    if (parts.length === 1 && !/…|\.\.\./.test(title)) return is === parts[0];
    return parts.every((p) => is.includes(p));
  }

  const ranked = (m) => !!(m && (m.ccf || m.core));
  const sameVenue = (a, b) => ["ccf", "core"].some((k) => a[k] && b[k] && a[k].name === b[k].name) || !["ccf", "core"].some((k) => a[k] && b[k]);

  // source: parseSource(); link: lib/links.js find() of the paper's address; cited: citedVenue(), null while the citation was not read.
  // → { ccf, core, secondary, refused …: as lib/venues.js resolves a line, by: "line" | "link" | "cited" | "", open: the citation could still tell the venue }
  function decide(source, link, cited, resolver) {
    const none = { ccf: null, core: null, secondary: null, refused: false };
    // (a citation without a venue says nothing against a line that has it whole)
    if (cited === "" && !source.cut && source.venue) return { ...decide(source, link, null, resolver), open: false };
    // (a citation that was read has the whole name: nothing else is needed. The address still speaks where it knows the volume to be a workshop's)
    if (cited != null) {
      const m = cited ? resolver.resolve(cited) : none;
      if (link && link.track) return { ...none, by: "link", open: false };
      if (ranked(m)) return { ...m, by: "cited", open: false };
      return { ...(ranked(link) && !m.secondary && !m.refused ? link : m), by: ranked(link) && !m.secondary && !m.refused ? "link" : "cited", open: false };
    }
    if (link && link.track) return { ...none, by: "link", open: false };
    // (a cut name, and the address is that of a journal on neither list: nothing more to know)
    if (link && link.unlisted && source.cut) return { ...none, by: "link", open: false };
    // (a cut line of a preprint: neither)
    if (source.cut && metrics.isPreprint(source.venue)) return { ...none, by: "line", open: false };
    const m = source.cut || !source.venue ? null : resolver.resolve(line(source.venue, source.year));
    if (ranked(link)) {
      // (the two disagree, or the line names a workshop: no rank, and the citation may settle it)
      if (m && (m.secondary || m.refused)) return { ...m, by: "line", open: false };
      if (ranked(m) && !sameVenue(m, link)) return { ...none, by: "", open: true };
      return { ...none, ...link, by: "link", open: false };
    }
    if (m) return { ...m, by: "line", open: false };
    return { ...none, by: "", open: source.cut };
  }

  return { parseSource, citedVenue, citesTitle, decide };
});
