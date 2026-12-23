// Scholar's other pages under /citations: the rankings of Scholar Metrics (by field, by language and by a search), the papers behind a venue's h5-index, and a paper's own page. Each names its venues
// whole, so the chips of a profile's rows follow them there. Nothing is requested, and nothing else on the page is touched.
(async function () {
  "use strict";
  const B = globalThis.RolesRanks;
  const view = new URLSearchParams(location.search).get("view_op");
  if (!["top_venues", "search_venues", "list_hcore", "view_citation"].includes(view) || !B || !B.pages || !B.data || !B.data.ccf || !B.data.core) return;
  const { h } = B.dom, $$ = (s, r = document) => [...r.querySelectorAll(s)];
  if (!document.querySelector("#gsc_mvt_table, #gsc_oci_table, .gsc_mpat_t")) return;
  B.store.tellPopup("pages");
  await B.dom.useLanguage();
  let prefs = await B.store.loadPrefs(), mine = await B.store.loadMine();
  B.dom.setLabels(prefs.labels);

  let resolver = null, awards = null;
  function build() {
    resolver = B.venues.createResolver({ ccf: B.data.ccf.venues, core: B.data.core.venues, aliases: B.aliases, mine });
    awards = awards || (B.awards && B.data.awards ? B.awards.createIndex(B.data.awards) : null);
  }
  const text = (el) => { if (!el) return ""; const c = el.cloneNode(true); c.querySelectorAll(".rr-chips").forEach((n) => n.remove()); return c.textContent.replace(/\s+/g, " ").trim(); };
  const NONE = { ccf: null, core: null };
  const marksOf = (title, line, authors, year) => B.marks.merge(B.marks.detect({ title, venue: [line] }, {}), awards ? awards.lookup({ title, authorsText: authors, year: +year || null }) : []);
  const put = (el, venue, marks) => B.chips.place(el, prefs.results.pages ? B.chips.paperChips(prefs, venue, marks) : []);

  // a ranking: the name of each venue
  const ranking = () => { for (const td of $$("td.gsc_mvt_t")) put(td, B.pages.namedVenue(text(td), resolver), []); };

  // the papers behind a venue's h5-index: the venue's rank beside its h5-index, and the papers' awards
  function hcore() {
    const list = document.querySelector(".gsc_mlhd_list"), name = text(document.querySelector("#gs_hdr_md h1"));
    if (list && name) {
      list.querySelector(":scope > .rr-venue")?.remove();
      const li = h("li", { class: "rr-venue" });
      if (put(li, B.pages.namedVenue(name, resolver), [])) list.append(li);
    }
    for (const td of $$("td.gsc_mpat_t")) {
      const [authors, line] = $$(":scope > .gs_gray", td), year = text(td.parentElement.querySelector(".gsc_mpat_y"));
      if (line) put(line, NONE, marksOf(text(td.querySelector(".gsc_mpat_ttl")), text(line), text(authors), year));
    }
  }

  // a paper's own page: its journal or conference. Where that has no rank it may be the publisher, so the awards follow the title.
  function article() {
    // (the plain texts: the description, the citations and the list of the paper's other versions, which has venues of its own, are made of elements)
    const fields = $$("#gsc_oci_table > .gs_scl > .gsc_oci_value").filter((v) => v.id !== "gsc_oci_descr" && !v.querySelector("a, div")), title = document.querySelector("#gsc_oci_title");
    const { at, line, year } = B.pages.articleVenue(fields.map(text));
    const venue = at < 0 ? NONE : resolver.resolve(line), marks = marksOf(text(title), line, text(fields[0]), year), ranked = at >= 0 && put(fields[at], venue, []);
    put(title, NONE, ranked ? [] : marks);
    if (ranked) put(fields[at], venue, marks);
  }

  function draw() {
    if (!prefs.results.pages) { $$(".rr-chips").forEach((n) => B.chips.place(n.parentElement, [])); $$(".rr-venue").forEach((n) => n.remove()); return; }
    if (!resolver) build();
    if (view === "view_citation") article(); else if (view === "list_hcore") hcore(); else ranking();
  }
  B.store.onPrefsChanged(async (next) => {
    const language = next.language !== prefs.language;
    prefs = next;
    if (language) await B.dom.useLanguage(); else { B.dom.applyColors(prefs.colors); B.dom.applyChips(prefs.chips, prefs.colors); }
    B.dom.setLabels(prefs.labels);
    draw();
  });
  B.store.onMineChanged((next) => { mine = next; if (resolver) { build(); draw(); } });
  requestIdleCallback(draw, { timeout: 500 });
})();
