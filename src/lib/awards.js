// Paper awards from the bundled, curated list (data/awards-2026.json): match a Scholar row to an
// award-winning paper by its full title and the first author's surname. Pure, no DOM.
//
// Precision first: the title must be identical once case, accents and punctuation are ignored,
// AND the award's first author must be among the row's authors, AND the row's year must fit the award's
// (a conference's award: that year or the next; a test-of-time award: the paper is not younger than it; an award whose page names the
// paper's own year — a test-of-time award or its honorable mention — that year).
// A near title, a similar surname or a shared venue is never enough. The list only knows the paper awards of the venues and years it covers
// (best papers of the main conferences, test-of-time awards); a paper that is not on it simply has no mark.
(function (root, factory) {
  const api = factory(
    typeof require === "function" && typeof module === "object" ? require("./names.js") : root.RolesRanks.names
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).awards = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (names) {
  "use strict";

  // A little LaTeX survives in some official titles — "Understanding Dataset Difficulty with $\mathcal{V}$-Usable Information" —
  // while Scholar prints "V-usable": the markup around a letter is dropped.
  // (an accent command — \tilde O(mn) is Scholar's "Õ(mn)" — leaves its letter: the command word goes)
  const untex = (s) => s.replace(/\\(?:widetilde|tilde|widehat|hat|overline|bar|vec|ddot|dot|check|breve)(?![A-Za-z])\s*/g, "").replace(/\\(?:mathcal|mathbf|mathrm|mathit|mathbb|textbf|textit|textrm|text|emph)\s*\{([^{}]*)\}/g, "$1").replace(/\\(?:neq?|infty)(?![A-Za-z])/g, "").replace(/\$/g, "");          // (a symbol Scholar prints as "∞" or "≠": the key drops it too)

  // "Deep Residual Learning for Image Recognition" → "deepresiduallearningforimagerecognition"
  function titleKey(s) {
    return untex(String(s == null ? "" : s))
      .normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/ß/g, "ss").replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").replace(/œ/g, "oe").replace(/æ/g, "ae")
      .replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "");
  }

  // "Kaiming He" and "K He" both → "he"; "Luis von Ahn" and "L von Ahn" both → "ahn".
  const surnameKey = (name) => names.nameParts(name || "").last || "";

  // How the list's award names map onto the marker kinds (see marks.js).
  const KIND = { best: "best", outstanding: "outstanding", distinguished: "distinguished", "runner-up": "runner-up", student: "best-student", category: "best-category", tot: "tot" };

  // The list as it is bundled (scripts/build-data.mjs): one text, a line for each award, in the order of the title keys —
  //   titleKey ⇥ surnameKey ⇥ venue ⇥ year ⇥ award ⇥ printed name of the award [⇥ year of the paper]
  // the venue and the printed name as places in the tables `venues` and `labels`. A profile asks for some hundred titles of twelve thousand: a text is loaded at once and searched where
  // it is, while an array for each award and a map over them cost more time and memory, on every profile page, than all the rest of the matching.
  // A character beyond Latin-1 (a Greek letter in a title) is written ~03c9~: one such character in a text makes the engine keep every character of it in two bytes.
  // (`~` is in no key: a title key is letters and digits.)
  const narrow = (s) => s.replace(/[^\x00-\xff]/g, (c) => "~" + c.charCodeAt(0).toString(16).padStart(4, "0") + "~");
  const widen = (s) => s.replace(/~([0-9a-f]{4})~/g, (all, x) => String.fromCharCode(parseInt(x, 16)));
  // items: [[titleKey, surnameKey, venue, year, award, printedAwardName?, paperYear?], …]
  function pack(items) {
    const venues = [], labels = [], places = [new Map(), new Map()];
    const place = (table, at, v) => { if (!at.has(v)) { at.set(v, table.length); table.push(v); } return at.get(v); };
    const lines = items.map(([k, s, v, y, a, l, py]) => [narrow(k), [narrow(k), narrow(s), place(venues, places[0], v), y, a, place(labels, places[1], l || ""), ...(py ? [py] : [])].join("\t")]);
    lines.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));          // (by code units, as the search compares; awards of one title stay in the order of the list)
    return { venues, labels, lines: lines.map((x) => x[1]).join("\n") };
  }
  const readLine = (data, line) => { const [k, s, v, y, a, l, py] = line.split("\t"); return [widen(k), widen(s), data.venues[v], +y, a, data.labels[l], ...(py ? [+py] : [])]; };
  const unpack = (data) => (data.lines ? data.lines.split("\n").map((x) => readLine(data, x)) : []);

  // data: the bundled list, or an array of items
  function createIndex(data) {
    const list = Array.isArray(data) || !data ? pack(data || []) : data, text = list.lines;
    // the awards of one title: the first line whose title is not before `key` (halving the text, each time from the start of the line in the middle), and those after it with the same title
    function find(key) {
      let lo = 0, hi = text.length;          // (both at the start of a line, or at the end of the text)
      while (lo < hi) {
        const at = text.lastIndexOf("\n", ((lo + hi) >> 1) - 1) + 1, from = at < lo ? lo : at;
        if (text.slice(from, text.indexOf("\t", from)) < key) { const next = text.indexOf("\n", from); lo = next < 0 ? text.length : next + 1; } else hi = from;
      }
      const out = [];
      while (key && text.startsWith(key + "\t", lo)) {
        const end = text.indexOf("\n", lo), [, s, v, y, a, l, py] = readLine(list, text.slice(lo, end < 0 ? text.length : end));
        if (KIND[a]) out.push({ s, v, y, a, l, py: py || 0 });
        if (end < 0) break;
        lo = end + 1;
      }
      return out;
    }
    // A row's year is the year of its publication: the award of a conference is for a paper of that year's event (one more for the proceedings that come out after it), and a test-of-time
    // award is for a paper that is older than the award. A row of another year is another publication of the same title — the journal version of a conference's best paper.
    // (an award whose page names the paper's year is for that publication, not for a reprint of the title years later — MapReduce's CACM version of 2008 —, and
    // so is the honorable mention of a test-of-time award: "Test-of-Time Award Runner-up … WSDM 2011" is for a paper of 2011, not of the award's year)
    const yearFits = (h, year) => (h.py ? Math.abs(year - h.py) <= 1 : h.a === "tot" ? year <= h.y : Math.abs(year - h.y) <= 1);
    // fields: { title, authorsText, year? } — authorsText is the list view's text, or a paper page's full list; year: the row's own (none: no check)
    function lookup({ title, authorsText, year }) {
      const hits = find(narrow(titleKey(title)));
      if (!hits.length) return [];
      const authors = new Set(names.parseAuthors(authorsText || "").tokens.map((t) => surnameKey(t.name)));
      const out = [];
      for (const h of hits) {
        if (!authors.has(h.s)) continue;
        if (Number.isFinite(year) && !yearFits(h, year)) continue;
        out.push({ kind: KIND[h.a], venue: h.v, year: h.y, awardLabel: h.l, ...(h.py ? { paperYear: h.py } : {}) });
      }
      return out;
    }
    return { lookup };
  }

  return { titleKey, surnameKey, KIND, pack, unpack, createIndex };
});
