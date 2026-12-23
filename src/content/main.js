// Content-script entry: wires the Scholar page, the analysis libraries and the panel.
// Runs on Google Scholar profile pages only (the manifest matches /citations*, and
// isProfile() double-checks — author-search and citation pages are left alone).
(async function () {
  "use strict";
  const B = globalThis.RolesRanks;
  if (!B || !B.scholar || !B.data || !B.data.ccf || !B.data.core || !B.scholar.isProfile()) return;
  // (the toolbar popup may ask before the calls are there — the settings and the first rows are read first: until then it is told so, and asks again)
  let calling = false;
  const starting = (msg, _sender, send) => { if (calling || !msg || msg.type !== "rr:call") return false; send({ ok: false, error: "starting" }); return false; };
  try { chrome.runtime.onMessage.addListener(starting); } catch (e) { /* no extension context */ }

  const { venues, analysis, metrics, history, marks, names, formats, chips: chip } = B;
  const { h, t, copyText, frame } = B.dom;
  const td = B.dom.tDefault;                       // (the exports keep the language's own words, not the names the person gave things on the screen)
  await B.dom.useLanguage();

  const profileId = B.scholar.profileId();
  const headerName = B.scholar.ownerName();
  let prefs = await B.store.loadPrefs();          // what to show: written by the settings page
  B.dom.setLabels(prefs.labels);
  const ui = await B.store.loadUi();              // { collapsed, source }: written here
  let variants = await B.store.loadVariants(profileId);
  const resolvedCache = await B.store.loadResolved();
  let track = await B.store.loadTrack(profileId);          // the record of the profile's citation counts (lib/history.js): null when the person does not track it

  // (the person's own venue mappings fill the lines no rule ranks, marked as theirs: rule "mine"; a change on the settings page builds the resolver again)
  const makeResolver = (mine) => venues.createResolver({ ccf: B.data.ccf.venues, core: B.data.core.venues, aliases: B.aliases, mine });
  let resolver = makeResolver(await B.store.loadMine());
  // venue names/acronyms the dataset knows, so "(Interspeech 2022 Oral)" in a title reads as a marker
  const venueWords = new Set([...B.data.ccf.venues.map((v) => v.abbr), ...B.data.core.venues.map((v) => v.acronym)].filter(Boolean).map((w) => w.toLowerCase()));
  const venueWord = (w) => venueWords.has(w);
  // award-winning papers (bundled list); optional — without it only the authors' own words count
  const awards = B.awards && B.data.awards ? B.awards.createIndex(B.data.awards.items) : null;
  const edition = { ccf: B.data.ccf.meta.label, core: B.data.core.meta.label };

  const state = {
    rows: [],                                   // { raw, a: analysis, highlighted }
    selection: null,                            // matrix cell / row / column filter
    venueKey: null,                             // a venue of the panel's venue list: only its papers are shown
    markGroup: null,                            // 'award' | 'oral' | 'spotlight' | 'highlight' filter
    change: null,                               // 'citations' | 'fresh': the papers whose count changed, or that are new, on a tracked profile
    trackFailed: false,                         // Chrome refused to keep the record of a tracked profile
    filters: { onlyHighlighted: false, yearStart: null, yearEnd: null, query: "", minCitations: null, impact: null },     // impact: null | "h" | "i10" — the highlighted papers behind that number
    barYear: null,                                // a year bar pressed: the highlighted papers of that year, what the bar counts (the From / To range lists every paper)
    searchCursor: -1,
    venuesExpanded: false,
    loadingAll: false,
    complete: false,                            // the whole list is here (see listComplete)
    loadMessage: "",                           // why loading the rest of the list stopped, when it was not asked to
    resolving: null,                            // { done, total }
    resolveMessage: "",
    updated: false                              // the extension was updated (or reloaded, or switched off) under this page: this script is cut off from it
  };
  let loadAbort = null, loadOrigin = "", resolveAbort = null, loadAfterRead = "";       // loadOrigin: "auto" (the setting started it) or "manual" (Load all)

  // What the rows say about the owner's spelling (see names.suggestVariants): the profile name in the other order is used at
  // once when it finds the owner and the name as printed hardly does; other rearrangements ("SY Philip") are only offered.
  let hints = { auto: [], suggestions: [] };
  // (once the page has chosen the profile name's other order — "Li Wei" printed "W Li" — the name as printed finds only its identical self: "L Wei" is somebody else's)
  // (a header in another script with its Latin form in brackets — "张伟 (Wei Zhang)", "唐杰 (Tang Jie)" — is matched by its Latin form, which the other order is read for
  // as for any Latin header, and by the name as written, as one more spelling)
  const headerLatin = names.bracketName(B.scholar.ownerName());
  const matchName = headerLatin || headerName, scriptName = headerLatin ? [headerName] : [];
  const owner = () => ({ name: matchName, alternates: [...scriptName, ...variants, ...hints.auto.map((v) => v.name)], exactName: hints.auto.length > 0 });
  // true when the automatic spellings changed (the rows must then be analysed again)
  function updateHints() {
    const next = names.suggestVariants(state.rows.map((r) => ((analysis.detailOf(resolvedCache[r.raw.id], r.raw.title) || {}).authors) || r.raw.authorsText), { name: matchName, alternates: [...scriptName, ...variants] });
    const key = (x) => x.auto.map((v) => v.name).join("|");
    const changed = key(next) !== key(hints);
    hints = next;
    return changed;
  }
  const canResolve = (r) => !r.dupHidden && analysis.needsDetail(r.a) && r.raw.id && r.raw.href;
  const analyzeRaw = (raw) => analysis.analyzeRow(raw, { owner: owner(), resolver, resolved: resolvedCache[raw.id], venueWord, awards });
  // the ranking the panel's table uses (null when both lists are switched off)
  const currentSource = () => B.prefs.source(prefs, ui);
  // Is the whole list here? Only when the page offered nothing more at the start, our loader ran to its end ("done"), or rows came that the loader did not ask for and
  // Scholar's button stayed off (checkComplete): after a cancel or a stall the button can be disabled just because a request is still in flight, which says nothing.
  const listComplete = () => state.complete && !state.loadingAll && !B.scholar.canLoadMore() && !B.scholar.awaiting();
  // Nothing on the profile is on a list that is switched on (a biologist's, say) and nothing more is coming: the tier columns and the switch between the lists
  // would be empty, so the table is by role only (the model says so in `noRanks`; the lists that are on stay in `sources`, for the note)
  function noRanks(list) {
    const on = B.prefs.sources(prefs);
    return on.length > 0 && list.length > 0 && listComplete() && !on.some((s) => list.some((p) => p.venue && p.venue[s]));
  }

  // ---- rows ---------------------------------------------------------------

  function ingest() {
    const known = new Set(state.rows.map((r) => r.raw.tr));
    let added = false;
    for (const tr of B.scholar.rowElements()) {
      if (known.has(tr)) continue;
      const raw = B.scholar.readRow(tr);
      state.rows.push({ raw, a: analyzeRaw(raw), highlighted: false });
      added = true;
    }
    const before = state.rows.length;
    state.rows = state.rows.filter((r) => r.raw.tr.isConnected);
    const removed = state.rows.length !== before;          // (the owner deleting an article of the profile: Scholar takes its row away)
    if (added && updateHints()) reanalyze();
    if (added || removed) awardsOnce();
    return added || removed;
  }

  // ---- duplicates: with the setting on, an entry that repeats another is hidden and the most cited one shows the total -------------

  // (with what tells two publications of one title apart, and which entry should stay: the year, the venues the lists know, a preprint, the owner shown)
  const dupEntry = (r) => {
    const v = r.a.venue || {};
    return { key: r.dupKey !== undefined ? r.dupKey : (r.dupKey = B.duplicates.key(r.raw.title, r.raw.authorsText)), citations: r.raw.citations, year: r.a.year,
      venues: [v.ccf && v.ccf.abbr, v.ccf && v.ccf.name, v.core && v.core.abbr, v.core && v.core.name].filter(Boolean).map((x) => x.toLowerCase()),
      preprint: metrics.isPreprint(r.raw.venueText), found: r.a.status === "found" };
  };
  const live = () => state.rows.filter((r) => !r.dupHidden);
  function applyMerge() {
    const on = prefs.mergeDuplicates;
    const plan = on ? B.duplicates.plan(state.rows.map(dupEntry)) : null;
    state.rows.forEach((r, i) => {
      r.dupHidden = !!plan && !plan.keep[i];
      r.dupInto = plan ? plan.into[i] : i;
      r.shown = plan ? plan.citations[i] : r.raw.citations;
      r.raw.tr.classList.toggle("rr-dup", r.dupHidden);
      const link = r.raw.tr.querySelector("td.gsc_a_c a");
      if (!link) return;
      const merged = plan ? plan.merged[i] : 1;
      if (merged > 1) {
        link.textContent = String(plan.citations[i]);
        link.title = t("mergedTip", [String(merged)]);
        link.classList.add("rr-merged");
      } else if (link.classList.contains("rr-merged")) {                                // no longer merged: Scholar's own number and no tooltip
        link.textContent = String(r.raw.citations || "");
        link.removeAttribute("title");
        link.classList.remove("rr-merged");
      }
    });
    awardsOnce();          // (a row now hidden as a duplicate gives its award to the one that stays)
  }

  // (one award of the list marks one row: a title listed twice, a paper and its reprint, gets it on one of them — marks.listedOnce)
  function awardsOnce() {
    const kept = marks.listedOnce(state.rows.map((r) => ({ title: r.raw.title, year: r.raw.year, venue: r.raw.venueText, abbrs: [r.a.venue && r.a.venue.ccf && r.a.venue.ccf.abbr, r.a.venue && r.a.venue.core && r.a.venue.core.abbr], hidden: !!r.dupHidden, into: r.dupInto, marks: r.a.allMarks || (r.a.allMarks = r.a.marks) })), B.awards ? B.awards.titleKey : undefined);
    state.rows.forEach((r, i) => { const cur = r.a.marks; if (!(cur && cur.length === kept[i].length && cur.every((m, j) => m === kept[i][j]))) r.a.marks = kept[i]; });
  }
  const reanalyze = () => { state.rows.forEach((r) => { r.a = analyzeRaw(r.raw); }); awardsOnce(); };
  // the spelling list or the author lists changed: look again at what the rows say, then analyse every row
  const rehint = () => { updateHints(); reanalyze(); };

  // ---- a tracked profile: what changed since an earlier visit (lib/history.js) ---------------------------------

  const today = history.dayOf(new Date());          // (the day the page was opened: a tab left open past midnight is still that visit)
  const canTrack = !!profileId && B.scholar.wholeList();
  const paperId = (r) => (r.raw.id.startsWith(profileId + ":") ? r.raw.id.slice(profileId.length + 1) : r.raw.id);
  const trackRows = () => state.rows.map((r) => ({ id: paperId(r), citations: r.raw.citations }));
  let untracked = null;          // the record of a profile whose star was just taken off: putting it back on this page brings the record back

  // The changes of each row (`row.change`: { was, now }; an entry hidden as a duplicate adds its own to the one that stays, as its citations are added) and of the profile, against the day of
  // the chosen period: null when the profile is not tracked or was first seen today
  let changes = null;
  function findChanges() {
    for (const r of state.rows) r.change = null;
    changes = null;
    const bases = track && canTrack ? history.baselines(track, today) : {}, periods = Object.keys(bases);
    if (!periods.length) return;
    const period = history.periodFor(track, today, ui.period);
    const d = history.compare(track, trackRows(), bases[period]);
    for (const r of state.rows) {
      const c = d.get(paperId(r));
      if (!c) continue;
      const to = r.dupHidden ? state.rows[r.dupInto] : r;
      to.change = history.merge(to.change, c);
    }
    changes = { period, periods, since: B.dom.dayText(bases[period]), ...tally(live()) };
  }
  const tally = (rows) => history.totals(rows.map((r) => r.change).filter(Boolean));
  // What the panel says of them: with a filter on, the changes of the papers it leaves, as the table and the awards rows count (`whole` keeps the rows there are without it: the panel does not move)
  function changesShown() {
    if (!changes || !prefs.panel.filters.follow || !scopeFiltering()) return changes;
    return { ...changes, ...tally(counted()), whole: changes };
  }
  const changePasses = (r) => !!r.change && (state.change === "fresh" ? history.isFresh(r.change) : history.delta(r.change) !== 0);

  // The visit is written into the record once the whole list is here: a moment after, as Scholar may still be enabling its "Show more" button when the page opens (a
  // part of the list kept as the whole would make every other paper new the next time). Rows that come or go later are written again: a day has one entry.
  let recordTimer = 0, recordedRows = -1;
  const canRecord = () => !!track && canTrack && listComplete() && state.rows.length > 0 && state.rows.length !== recordedRows && !layoutBroken();
  function recordVisit() {
    clearTimeout(recordTimer);
    if (!canRecord()) return;
    recordTimer = setTimeout(async () => {
      if (!canRecord() || B.dom.orphaned()) return;
      const rows = trackRows();
      if (track.last && track.last.citations > 0 && !rows.some((r) => r.citations)) return;          // (not one count on a page that had some: Scholar did not show them, nobody lost them)
      recordedRows = rows.length;
      const written = await B.store.updateTrack(profileId, (rec) => history.record(rec, { name: headerName, day: today, rows }));
      if (written === false) { state.trackFailed = true; refresh(); }
    }, 1500);
  }
  // (written or removed in this tab or another, or on the settings page)
  B.store.onTrackChanged((id, rec) => { if (id !== profileId) return; track = rec; if (rec) untracked = null; else recordedRows = -1; scheduleRefresh(); });

  // ---- decoration ---------------------------------------------------------

  const ROLE_NAME = { first: "copyFirst", cofirst: "copyCofirst", second: "copySecond", last: "copyLast" };   // "First author", …

  // "First author · position 1 of 8": the tooltip on the marked name (or on the author line when no name is marked).
  function roleTip(a) {
    const pos = a.index + 1;
    const total = a.authorCount + (a.truncated ? "+" : "");
    return `${t(ROLE_NAME[a.role])} · ${t("tipPosition", [String(pos), String(total)])}${a.fromDetail ? " · " + t("tipFromPage") : ""}`;
  }

  // Wrap the owner's name in the authors line (Range-free: rebuild the text node) and carry the role in a tooltip.
  function markName(row) {
    const el = row.raw.authorsEl;
    if (!el) return;
    if (el.dataset.rrOrig !== undefined) { el.textContent = el.dataset.rrOrig; delete el.dataset.rrOrig; }
    if (el.dataset.rrTip !== undefined) { el.removeAttribute("title"); delete el.dataset.rrTip; }
    if (!row.highlighted) return;
    const tip = roleTip(row.a);
    const tipOnLine = () => { el.title = tip; el.dataset.rrTip = ""; };
    if (!prefs.rows.name) return tipOnLine();
    const text = el.textContent;
    let tokens = row.a.tokens;
    if (row.a.fromDetail) {
      // The detail page gives the index. Only mark a visible name if both lists align.
      const visible = names.parseAuthors(text);
      if (row.a.truncated || visible.truncated || visible.tokens.length !== tokens.length ||
          !visible.tokens.every((token, i) => names.matchesAuthor(token.name, { name: tokens[i].name }))) return tipOnLine();
      tokens = visible.tokens;
    }
    let cursor = 0, pos = -1;
    tokens.forEach((tok, i) => {
      const at = text.indexOf(tok.name, cursor);
      if (at >= 0) { if (i === row.a.index) pos = at; cursor = at + tok.name.length; }
    });
    if (pos < 0) return tipOnLine();
    const nameLen = tokens[row.a.index].name.length;
    el.dataset.rrOrig = text;
    el.replaceChildren(text.slice(0, pos), h("span", { class: "rr-name rr-name-" + row.a.role, title: tip }, text.slice(pos, pos + nameLen)), text.slice(pos + nameLen));
  }

  // What decorate() draws on a row, as a string: when it is the same as last time nothing is touched (a long list is decorated once, not once per batch)
  let namesSig = "";                                                                        // (the person's own names, as set at the last refresh: the chips' words are among them)
  function decorKey(row) {
    const a = row.a, v = a.venue || {};
    return [namesSig, analysis.isHighlighted(a, prefs.roles), a.role, a.index, a.tokens ? a.tokens.length : 0, a.fromDetail, prefs.rows.name, prefs.rows.ccf && v.ccf ? v.ccf.tier + v.ccf.name : "", prefs.rows.core && v.core ? v.core.rank + v.core.name : "", prefs.rows.prefer,
      B.prefs.chipMarks(prefs, a.marks).map((m) => m.kind + m.source + (m.venue || "") + (m.year || "") + (m.text || "")).join(","), prefs.roles.first, prefs.roles.cofirst, prefs.roles.second, prefs.roles.last,
      prefs.rows.changes && row.change ? history.delta(row.change) + (history.isFresh(row.change) ? "n" : "") + changes.since : "",
      row.raw.authorsEl ? row.raw.authorsEl.isConnected : 0, row.raw.venueEl ? row.raw.venueEl.querySelector(":scope > .rr-chips") !== null : 0].join("|");
  }

  function decorate(row) {
    const key = decorKey(row);
    if (row.decorKey === key) return;
    row.decorKey = key;
    const { tr, venueEl } = row.raw;
    const a = row.a;
    row.highlighted = analysis.isHighlighted(a, prefs.roles);
    const change = prefs.rows.changes && row.change;
    const cited = tr.querySelector("td.gsc_a_c");
    if (cited) {
      cited.querySelectorAll(":scope > .rr-delta").forEach((n) => n.remove());
      if (change && history.delta(change)) cited.append(chip.deltaMark(history.delta(change), changes.since));
    }
    for (const r of analysis.ROLE_KEYS) tr.classList.toggle("rr-r-" + r, row.highlighted && a.role === r);
    if (venueEl) {
      venueEl.querySelectorAll(":scope > .rr-chips").forEach((n) => {
        const before = n.previousSibling;
        if (before && before.rrSpace) before.remove();                                       // (the space put before the chips)
        n.remove();
      });
      const chips = [], { shown, hidden } = B.prefs.chipLists(prefs, a.venue);
      for (const k of shown) chips.push(chip.tierChip(k, a.venue[k], edition[k], hidden.length ? { kind: hidden[0], info: a.venue[hidden[0]] } : null));
      chips.push(...chip.markChips(B.prefs.chipMarks(prefs, a.marks)));
      if (change && history.isFresh(change)) chips.push(chip.newChip(changes.since));
      if (chips.length) {
        // the chips of a row stay together (they wrap to the next line as one) and start at the text's edge there: a real space before them, no margin
        const space = document.createTextNode(" ");
        space.rrSpace = true;
        venueEl.append(space, h("span", { class: "rr-chips" }, chips.flatMap((c, i) => (i ? [" ", c] : [c]))));
      }
    }
    markName(row);
  }

  // The search box's query, compiled once per query (and per set of marks that count)
  let compiled = { key: null, matcher: null, query: null, prefs: null };
  function matcher() {
    if (compiled.matcher && compiled.query === state.filters.query && compiled.prefs === prefs) return compiled.matcher;          // (asked for every row, several times a refresh)
    const lists = B.prefs.lists(prefs);
    const key = state.filters.query + "\u0000" + B.prefs.MARK_GROUPS.map((g) => (B.prefs.markShown(prefs, g) ? 1 : 0)).join("") + (lists.ccf ? "c" : "-") + (lists.core ? "c" : "-");
    if (compiled.key !== key) compiled = { key, matcher: analysis.queryMatcher(state.filters.query, (row) => B.prefs.visibleMarks(prefs, row.a.marks), lists) };
    compiled.query = state.filters.query; compiled.prefs = prefs;
    return compiled.matcher;
  }

  // The impact filter (the h-index and i10 buttons of the panel) shows the highlighted papers behind the number: at least h citations, h being the h-index of the
  // highlighted papers the other filters let through, as the button says — not counting a pick (a table cell, an awards row): a pick lists papers of that set, so that a cell's
  // count is what its click lists, and picking one never moves the minimum and with it the counts; at least 10 for i10. 0: no such filter. (While the button is pressed its
  // number is this minimum — the citation totals follow a pick while the button is up (they say what they count: "Last, CCF A"), and show the minimum while it is pressed;
  // a venue narrows it as a year does, and each row of the venue list counts what its own click lists: venueRows.)
  // (an h-index of 0 means no highlighted paper has a citation: the filter then shows nothing, so the minimum is one citation, which none of them has)
const impactMin = (source) => (state.filters.impact === "h" ? Math.max(1, metrics.citationMetrics(scoped(source, { skipImpact: true, skipPicks: state.filters.impact === "h" })).highlighted.h) : state.filters.impact === "i10" ? 10 : 0);

  // Do the filters let this row through? `skip`: choices to leave out — `venue` (the venue list is not narrowed by its own choice), `selection` (the table's cell, for the table's
  // own counts), `marks` (an awards row, for the awards counts).
  function passes(row, source, min, skip = {}) {
    const f = state.filters, a = row.a;
    if (f.yearStart != null || f.yearEnd != null) {
      if (a.year == null) return false;                                                // (a paper with no year is in no range, as for `year:` and `age:`)
      if (f.yearStart != null && a.year < f.yearStart) return false;
      if (f.yearEnd != null && a.year > f.yearEnd) return false;
    }
    if (f.query && !matcher().test(row)) return false;
    if (f.minCitations != null && row.shown < f.minCitations) return false;
    if (min && !(row.highlighted && row.shown >= min)) return false;
    // (an awards or talks row counts the papers that may be the person's — not one whose complete author list lacks the name: the list it opens holds the same)
    if (!skip.marks && state.markGroup && (a.status === "absent" || !marks.inGroup({ marks: B.prefs.panelMarks(prefs, a.marks) }, state.markGroup))) return false;
    if (!skip.marks && state.change && !changePasses(row)) return false;                // (a pick like an awards row: it lists papers and narrows no count)
    if (!skip.venue && state.venueKey && metrics.venueKey(a.venue, B.prefs.lists(prefs), B.prefs.winner(prefs)) !== state.venueKey) return false;
    if (!skip.selection && state.selection && !metrics.inSelection({ status: a.status, role: a.role, venue: a.venue }, state.selection, source)) return false;
    return true;
  }

  // Do the filters keep this row out of the list? (the same `skip` as `passes`)
  const barYear = () => state.barYear != null && state.filters.yearStart === state.barYear && state.filters.yearEnd === state.barYear;          // (the range still the bar's own year)
  const hides = (row, source, min, skip) => (state.filters.onlyHighlighted && !row.highlighted) || ((state.venueKey || barYear()) && !row.highlighted) || !passes(row, source, min, skip);

  function applyFilters() {
    const source = currentSource(), min = impactMin(source);
    for (const row of live()) row.raw.tr.classList.toggle("rr-hide", !!hides(row, source, min));
  }

  // ---- panel model --------------------------------------------------------

  const paperOf = (r) => ({
    status: r.a.status, role: r.a.role, venue: r.a.venue, venueText: r.a.venueText, pageVenueText: r.a.pageVenueText,
    citations: r.shown, year: r.a.year, highlighted: r.highlighted
  });
  function papers() {
    return live().map(paperOf);
  }

  // Papers per award / talk group among the papers that are the profile owner's (a paper the owner is not
  // on, per its full author list, is not counted) — only the groups whose count row the settings page has switched on.
  // The award kinds behind the "Awards" count (only when that row is switched on)
  // (`filtered`: of the rows the filters leave, as the panel counts; false: of every row, as the toolbar popup and the page calls count)
  const markRows = (filtered) => (filtered ? counted() : live()).filter((r) => r.a.status !== "absent").map((r) => ({ marks: B.prefs.panelMarks(prefs, r.a.marks) }));
  function markKinds(filtered = true) {
    return prefs.panel.marks.award ? marks.summarizeKinds(markRows(filtered)) : {};
  }

  function markCounts(filtered = true) {
    return marks.summarize(markRows(filtered), prefs.panel.marks.grouping);
  }

  // Most rows without an author line means Scholar's markup moved under us.
  const layoutBroken = () => state.rows.length >= 5 && state.rows.filter((r) => !r.raw.authorsText.trim()).length / state.rows.length >= 0.5;

  // is any filter narrowing the list (a matrix cell, a group, a venue, "only highlighted", a year range, or a search query)?
  const filtering = () => !!(state.selection || state.markGroup || state.change || state.venueKey || state.filters.onlyHighlighted || state.filters.yearStart != null || state.filters.yearEnd != null || state.filters.query || state.filters.minCitations != null || state.filters.impact);

  // The numbers of the highlighted papers (citations, h-index, i10) and the venue list follow all the filters — the year range, an awards row, a matrix cell and a venue narrow what is
  // counted; the venue list is not narrowed by its own choice. (The table, the awards and talks counts and the copied summary count by `counted()` below; the year bars stay whole:
  // the range is chosen against them.)
  function scoped(source, { skipVenue = false, skipImpact = false, skipPicks = false } = {}) {
    const min = skipImpact ? 0 : impactMin(source);
    return live().filter((r) => passes(r, source, min, { venue: skipVenue, selection: skipPicks, marks: skipPicks })).map(paperOf);
  }

  // A filter that narrows the counts, as against a pick made in a count (the table's cell, an awards row: they list papers, and the counts stay whole under them, so that picking
  // one never empties the list it is picked from, and what is copied is what the panel shows): the venue, "Only highlighted", the years, the search words, the least
  // citations, the papers behind the h-index
  const scopeFiltering = () => !!(state.venueKey || state.filters.onlyHighlighted || state.filters.yearStart != null || state.filters.yearEnd != null || state.filters.query || state.filters.minCitations != null || state.filters.impact);
  // The rows the table, the awards and talks counts and the panel's copy summary count: the rows those filters leave (with the counts following the filters, a setting), else every row
  function counted() {
    if (!prefs.panel.filters.follow || !scopeFiltering()) return live();
    const source = currentSource(), min = impactMin(source), skip = { selection: true, marks: true };
    return live().filter((r) => !hides(r, source, min, skip));
  }
  // The table's summary: of the rows counted, with the rows (roles) of the whole list so that the table does not change its shape under a filter
  function tableSummary(whole, source) {
    if (!prefs.panel.filters.follow || !scopeFiltering()) return whole;
    return metrics.summarize(counted().map(paperOf), source, { keep: whole.rows.map((r) => r.role) });
  }

  // The quick filters that find something on this profile (a button for a rank nobody here has, or for a kind of mark no paper carries, would only list nothing). Known only once the
  // whole list is here (before, a button that finds nothing yet is not a button that never will); null until then. Worked out again when a row's analysis, its citations or the settings change.
  let finds = { prefs: null, as: [], shown: [], value: null };
  function pillFinds() {
    if (!listComplete()) return null;
    const rows = live();
    if (finds.prefs !== prefs || finds.as.length !== rows.length || rows.some((r, i) => r.a !== finds.as[i] || r.shown !== finds.shown[i])) {
      const lists = B.prefs.lists(prefs), value = {};
      for (const id of B.prefs.pills(prefs)) {
        const m = analysis.queryMatcher(B.prefs.pillWords(prefs, id), (row) => B.prefs.visibleMarks(prefs, row.a.marks), lists);
        value[id] = rows.some((r) => m.test(r));
      }
      finds = { prefs, as: rows.map((r) => r.a), shown: rows.map((r) => r.shown), value };
    }
    return finds.value;
  }

  // The venue list: the venues of the papers the other filters let through, most papers first, and always the chosen venue (a pressed row, so that the
  // filter can be undone) even when the other filters leave it out of the first few
  // The papers the venue list counts: those the other filters let through; under the h-index button, of each venue the papers behind the h-index of that venue's papers —
  // what a click on its row lists (the venue narrows the h-index as a year does)
  function venueRows(source) {
    if (state.filters.impact !== "h") return scoped(source, { skipVenue: true });
    const lists = B.prefs.lists(prefs), winner = B.prefs.winner(prefs), byKey = new Map();
    for (const r of live()) {
      if (!passes(r, source, 0, { venue: true, selection: true, marks: true })) continue;
      const k = metrics.venueKey(r.a.venue, lists, winner);
      if (k) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); }
    }
    return [...byKey.values()].flatMap((rs) => {
      const h = Math.max(1, metrics.citationMetrics(rs.map(paperOf)).highlighted.h);
      return rs.filter((r) => r.highlighted && r.shown >= h && passes(r, source, 0, { venue: true })).map(paperOf);
    });
  }
  function venueList(source) {
    const max = state.venuesExpanded ? 24 : 6;
    const list = metrics.topVenues(venueRows(source), max, B.prefs.lists(prefs), B.prefs.winner(prefs));
    if (state.venueKey && !list.some((v) => v.key === state.venueKey)) {
      const mine = metrics.topVenues(scoped(source), 99, B.prefs.lists(prefs), B.prefs.winner(prefs)).find((v) => v.key === state.venueKey);
      list.push({ key: state.venueKey, count: mine ? mine.count : 0, name: mine ? mine.name : state.venueKey, ccf: mine ? mine.ccf : null, core: mine ? mine.core : null });
    }
    return list;
  }

  function model() {
    const list = papers();
    const source = currentSource();
    const bare = noRanks(list);
    const yearBars = metrics.yearBars(list);
    const whole = metrics.summarize(list, bare ? null : source);          // (the coverage numbers are about the whole profile)
    const summary = tableSummary(whole, bare ? null : source);
    const allVenues = metrics.topVenues(venueRows(source), 99, B.prefs.lists(prefs), B.prefs.winner(prefs));
    return {
      ownerName: headerName, edition, prefs, ui, sources: B.prefs.sources(prefs), source, summary, hasHidden: whole.hidden > 0, noRanks: bare, pillFinds: pillFinds(),
      selection: state.selection, filters: state.filters, barYear: barYear(),
      searchMatch: matcher().empty ? null : { count: shownRows().length, cursor: state.searchCursor, errors: matcher().errors, problems: matcher().problems },
      filterBar: filtering() ? { shown: shownRows().length, total: live().length, impact: state.filters.impact ? { kind: state.filters.impact, min: impactMin(source) } : null } : null,
      marks: markCounts(), marksWhole: markCounts(false), markKinds: markKinds(), markGroup: state.markGroup,
      years: Array.from(new Set(list.map((p) => p.year).filter((y) => y != null))).sort((a, b) => b - a),
      metrics: { highlighted: metrics.citationMetrics(scoped(source, { skipImpact: true, skipPicks: state.filters.impact === "h" })).highlighted, all: metrics.citationMetrics(list).all },
      byYear: yearBars.bars, byYearOlder: yearBars.older,
      topVenues: venueList(source), venueKey: state.venueKey,
      track: { can: canTrack, on: !!track, stopped: !track && !!untracked, failed: state.trackFailed, saved: !!track && track.days.includes(today), changes: changesShown(), pick: state.change },
      venuesHasMore: allVenues.length > 6, venuesExpanded: state.venuesExpanded,
      coverage: {
        loaded: list.length, canLoadMore: B.scholar.canLoadMore(), complete: listComplete(), loadingAll: state.loadingAll, loadMessage: state.loadMessage,
        repeats: prefs.mergeDuplicates ? 0 : B.duplicates.plan(state.rows.map(dupEntry)).keep.filter((k) => !k).length,
        ambiguous: state.rows.filter((r) => r.a.ambiguous && canResolve(r)).length,
        hidden: whole.hidden, absent: whole.absent, resolving: state.resolving, resolveMessage: state.resolveMessage, layoutBroken: layoutBroken(), updated: state.updated,
        unmatched: metrics.unmatchedVenues(list), mapped: source ? mappedCount(tableRows(true), [source]) : 0
      },
      variants, nameHints: hints
    };
  }

  // ---- panel + callbacks ---------------------------------------------------

  const copyLabels = () => ({
    first: t("copyFirst"), cofirst: t("copyCofirst"), second: t("copySecond"), last: t("copyLast"), middle: t("copyMiddle")
  });

  const MARK_KEY = { award: "markAward", oral: "markOral", spotlight: "markSpotlight", highlight: "markHighlight", "spotlight+highlight": "markSpotlightHighlight", "oral+spotlight+highlight": "markTalks" };
  // the punctuation of the interface language, for the copied summary ("：", "（…）", "，" in Chinese and Japanese)
  // (English writes these in lower case inside a sentence; other languages keep their own case — a German noun stays capitalised)
  const lowerEn = (s) => (/^en/i.test(B.dom.langTag()) ? s.toLowerCase() : s);
  const punct = () => { const cjk = /^(?:zh|ja)/i.test(B.dom.langTag()); return { colon: B.dom.colon(), paren: cjk ? ["（", "）"] : [" (", ")"], comma: B.dom.comma() }; };
  const marksLine = (counts) => {
    const parts = marks.rows(prefs.panel.marks.grouping).filter((g) => counts[g]).map((g) => td(MARK_KEY[g]) + " " + counts[g]), p = punct();
    return parts.length ? td("marksTitle") + p.colon + parts.join(p.comma) + p.paren[0] + td("marksAsWritten") + p.paren[1] : "";
  };

  // ---- what the page shows, as records and as text --------------------------------------------------------------------------------------------
  // The papers the page shows now (the filters count) as plain records: what every copy button, the toolbar popup and the page-event calls are made from
  // (the shape is described at the top of lib/formats.js).
  // (what the filters let through, decided now — not read from the rows' class, which the next frame's refresh sets: rows that just arrived, or a tab in the back, would pass unfiltered)
  const shownRows = (filtered = true) => { if (!filtered) return live(); const source = currentSource(), min = impactMin(source); return live().filter((r) => !hides(r, source, min)); };
  const markLabels = (a) => B.prefs.visibleMarks(prefs, a.marks).map((m) => B.chips.markLabel(m, true) + (m.source === "list" && m.venue ? ` (${m.venue} ${m.year})` : ""));
  const KIND = { C: "conference", J: "journal" };
  function paperRecords(filtered = true) {
    const shown = B.prefs.lists(prefs);
    return shownRows(filtered).map((r) => {
      const a = r.a, v = a.venue || {}, resolved = analysis.detailOf(resolvedCache[r.raw.id], r.raw.title);
      return {
        id: r.raw.id, title: r.raw.title,
        authors: (resolved && resolved.authors) || r.raw.authorsText,                // (the whole list once "Read full lists" has read it)
        me: a.status === "found" && a.tokens && a.tokens[a.index] ? a.tokens[a.index].name : "",           // (the owner's name as the author line prints it)
        // (the profile's line, with its volume, issue and pages; the paper page's bare venue only where Scholar cut that line)
        venue: (/…|\.\.\./.test(r.raw.venueText || "") && resolved && resolved.venue) || r.raw.venueText || (resolved && resolved.venue) || "",
        ...(resolved && resolved.pages ? { pages: resolved.pages } : {}),          // (the paper page's own page range, when "Read full lists" read one)
        year: a.year, citations: r.shown, role: a.role, status: a.status, highlighted: r.highlighted,
        // (the kind of venue the lists know types the reference whether or not their ranks are shown — "Advances in neural information processing systems 36, 46595-46623"
        // has a journal's shape and is a conference's proceedings; the search's type: follows the lists that are on, as its ccf: and core: do)
        type: KIND[(v.ccf && v.ccf.kind) || (v.core && v.core.kind)] || null,
        rank: { ccf: shown.ccf && v.ccf ? { tier: v.ccf.tier, name: v.ccf.name, ...(v.ccf.rule === "mine" ? { mine: true } : {}) } : null,
          core: shown.core && v.core ? { rank: v.core.rank, name: v.core.name, ...(v.core.rule === "mine" ? { mine: true } : {}) } : null },          // (mine: the person's own mapping, not the list's)
        marks: markLabels(a),
        url: (() => { try { const u = new URL(r.raw.href, location.origin); return r.raw.href && u.origin === location.origin && /^https?:$/.test(u.protocol) ? u.href : ""; } catch (e) { return ""; } })()          // (a link of the page's own origin: a script's link is no part of an export)
      };
    });
  }

  const tableLabels = () => ({ year: t("tsvYear"), title: t("tsvTitle"), authors: t("tsvAuthors"), role: t("tsvRole"), venue: t("tsvVenue"), ccf: t("srcCcf"), core: t("srcCore"),
    awards: t("tsvAwards"), citations: t("tsvCitations"), hidden: td("roleHidden"), roles: copyLabels() });

  // The summary of the papers by role and rank, from the list the panel counts. `source`: the ranking it uses (default: the panel's own; "none": by role only).
  // `filtered`: of the papers the filters leave, as the panel's table counts them (the panel's own buttons); otherwise of every paper (the toolbar popup, the page calls)
  function summaryOf(source, filtered = false) {
    const list = papers(), fallback = noRanks(list) ? null : currentSource();
    const src = source === undefined ? fallback : source === "none" ? null : B.prefs.lists(prefs)[source] ? source : fallback;           // (a list that nothing draws is not used)
    const whole = metrics.summarize(list, src);
    return { summary: filtered ? tableSummary(whole, src) : whole, src };
  }
  // What a summary of the papers the filters leave counts, in the words of the filter bar and the language's own words: "Showing 25 of 100 papers · 2021–…" ("" when every paper is counted)
  function scopeLine() {
    if (!prefs.panel.filters.follow || !scopeFiltering()) return "";
    const source = currentSource();
    const parts = panel.filterParts({ source, selection: null, markGroup: null, venueKey: state.venueKey, filters: state.filters, barYear: barYear(),
      filterBar: { impact: state.filters.impact ? { kind: state.filters.impact, min: impactMin(source) } : null } }, true, td);
    return td("filterShowing", [String(counted().length), String(live().length)]) + (parts.length ? " · " + parts.join(" · ") : "");
  }
  // What a copied summary says about where it is from, so that it can be filed or sent on: the profile's own link (nothing else of the address) and the day, when the setting is on; and,
  // when the list is not all here, that it is not (the count is of what is loaded)
  // How many papers have a rank from the person's own venue mappings (rule "mine"), not from a list's rule — in the lists given, among the rows a table counts
  // (the papers the filters leave, when the counts follow them): a number counts what it names
  const tableRows = (filtered) => (filtered && prefs.panel.filters.follow && scopeFiltering() ? counted() : live());
  const mappedCount = (rows, lists) => rows.filter((r) => lists.some((l) => r.a.venue && r.a.venue[l] && r.a.venue[l].rule === "mine")).length;
  function copyNotes(src = null, filtered = false) {
    const notes = [];
    const id = new URLSearchParams(location.search).get("user"), d = new Date();
    if (prefs.panel.copy.source && id) notes.push(td("copySource", [`${location.origin}/citations?user=${encodeURIComponent(id)} · ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`]));
    if (!listComplete()) notes.push(td("copyNotLoaded", [String(live().length)]));
    const mapped = src ? mappedCount(tableRows(filtered), [src]) : 0;
    if (mapped) notes.push(tdn("coverMapped", mapped));
    return notes;
  }
  // the summary's own words in the interface language (the person's names for the roles; the language's words for the rest)
  const tdn = (key, n) => B.dom.tDefault(n === 1 && B.dom.tDefault(key + "One") !== key + "One" ? key + "One" : key, [String(n)]);
  const unseenWords = { hidden: (n) => tdn("coverHidden", n), absent: (n) => tdn("coverAbsent", n) };
  const summaryWords = (filtered, src) => ({ label: copyLabels(), header: td("tsvRole"), total: td("tsvTotal"), notRanked: td("tipUnranked"), scope: filtered ? scopeLine() : "", notes: copyNotes(src, filtered), unseen: unseenWords });

  // The text of one copy button; the button's name is the format (lib/prefs.js COPY_BUTTONS). `source`: the ranking the summary and the table use
  // (default: the panel's own; "none": by role only).
  function exportText(kind, { source, filtered = false } = {}) {
    const ctx = { ccfOn: B.prefs.lists(prefs).ccf, coreOn: B.prefs.lists(prefs).core, prefer: B.prefs.winner(prefs) };
    if (kind === "summary" || kind === "table" || kind === "image") {          // (the picture carries the summary's text beside it)
      const { summary, src } = summaryOf(source, filtered);
      return kind === "table"
        ? formats.summaryTsv(summary, summaryWords(filtered, src))
        : formats.summaryText(summary, { owner: headerName, label: copyLabels(), notRanked: lowerEn(td("tipUnranked")), words: { ...punct(), title: (s) => { const p = punct(), n = live().length; return `${td(s ? "summaryTitle" : "summaryTitleRoles")}${s ? p.paren[0] + s + p.paren[1] : ""} · ${tdn("coverLoaded", n)}`; },
            unranked: { title: td("tipUnranked"), preprint: lowerEn(td("unrankedPreprints")), secondary: lowerEn(td("unrankedSecondary")), other: lowerEn(td("unrankedOther")) }, unseen: unseenWords }, extra: [marksLine(markCounts(filtered))].filter(Boolean),
          edition: src ? `${edition[src]} — ${t("tipToday")}` : "", scope: filtered ? scopeLine() : "", notes: copyNotes(src, filtered) });
    }
    const records = paperRecords();
    switch (kind) {
      case "papers": return formats.papersTsv(records, { labels: tableLabels(), ...ctx });
      case "csv": return formats.papersCsv(records, { labels: tableLabels(), ...ctx });
      case "bibtex": return formats.bibtex(records, ctx);
      case "markdown": return formats.markdown(records, ctx);
      case "apa": return formats.apa(records);
      case "ieee": return formats.ieee(records);
      case "acm": return formats.acm(records);
      case "gbt": return formats.gbt(records);
      default: return formats.json({ owner: headerName, source: currentSource(), complete: listComplete(), papers: records });          // "json" (a call's format is checked before it gets here)
    }
  }

  // The panel's table as a picture ("Copy as image"): the numbers the table counts, the role names and colours the page shows, and the notes a copied summary
  // carries (what it counted, the roles not seen, the list's edition, ranks from the person's own mappings)
  const ROLE_DEFAULT = { first: "#1a73e8", cofirst: "#a142f4", second: "#f9ab00", last: "#1e8e3e", middle: "#9aa0a6" };
  const roleColor = (role) => getComputedStyle(document.documentElement).getPropertyValue("--rr-c-" + role).trim() || ROLE_DEFAULT[role] || "#9aa0a6";
  function tableImage({ source, filtered = false } = {}) {
    const { summary, src } = summaryOf(source, filtered), p = punct();
    const ROLE = { first: "roleFirst", cofirst: "roleCofirst", second: "roleSecond", last: "roleLast", middle: "roleMiddle" };
    const cells = (r) => summary.columns.map((c) => r[c] || 0);
    return B.image.tablePng({
      title: t(src ? "summaryTitle" : "summaryTitleRoles") + (src ? p.paren[0] + src.toUpperCase() + p.paren[1] : ""),
      owner: [headerName, tdn("coverLoaded", live().length)].filter(Boolean).join(" · "),
      columns: summary.columns.map((c) => (c === metrics.NONE ? "–" : c)),
      totalHead: t("colTotal"),
      rows: summary.rows.map((r) => ({ label: t(ROLE[r.role] || r.role), color: roleColor(r.role), cells: cells(r), total: r.total })),
      totals: { label: t("colTotal"), cells: cells(summary.totals), total: summary.totals.total },          // (the panel's one word for the total, row and column)
      notes: [filtered ? scopeLine() : "", summary.hidden ? unseenWords.hidden(summary.hidden) : "", summary.absent ? unseenWords.absent(summary.absent) : "",
        ...copyNotes(src, filtered), src ? `${edition[src]} — ${td("tipToday")}` : ""],
      dir: B.dom.dir(), lang: B.dom.langTag()
    });
  }

  // The second flavour of a copy button, for a word processor: a real table for the table and the papers, real italics for APA; "" for the others (their text is the whole of it)
  function exportHtml(kind, { source, filtered = false } = {}) {
    if (kind === "table") { const s = summaryOf(source, filtered); return formats.summaryHtml(s.summary, summaryWords(filtered, s.src)); }
    if (kind === "papers") return formats.papersHtml(paperRecords(), { labels: tableLabels(), ccfOn: B.prefs.lists(prefs).ccf, coreOn: B.prefs.lists(prefs).core, markMe: !!prefs.rows.name });
    // (the owner's name in bold, as the papers table and the page's author line mark it: the "your name" setting)
    if (kind === "apa") return formats.apaHtml(paperRecords(), { markMe: !!prefs.rows.name });
    if (kind === "ieee") return formats.ieeeHtml(paperRecords(), { markMe: !!prefs.rows.name });
    if (kind === "acm") return formats.acmHtml(paperRecords(), { markMe: !!prefs.rows.name });
    if (kind === "gbt") return formats.gbtHtml(paperRecords(), { markMe: !!prefs.rows.name });
    return "";
  }

  // A copy button pressed: the text goes to the clipboard, or (CSV) to a file; what there is to say is said on the button
  async function deliver(kind) {
    if (kind !== "summary" && kind !== "table" && kind !== "image" && !shownRows().length) { panel.flash(kind, "empty"); return; }          // (the filters leave no paper: nothing to put on the clipboard)
    const text = exportText(kind, { filtered: true });                                // (the panel's buttons copy what the panel counts)
    if (kind === "image") {
      let blob = null;
      try { blob = await tableImage({ filtered: true }); } catch (e) { /* no canvas: said on the button */ }
      if (blob && await B.dom.copyImage(blob, text)) panel.flash(kind); else panel.flash(kind, "failed");
      return;
    }
    if (kind === "csv") {
      const safe = (headerName || "scholar").trim().replace(/[/\\?%*:|"<>]/g, "").replace(/\s+/g, "_");
      B.dom.downloadFile((safe || "scholar") + "-papers.csv", text);
      panel.flash(kind);
    } else if (await copyText(text, exportHtml(kind, { filtered: true }))) panel.flash(kind);
    else panel.flash(kind, "failed");          // (the clipboard refused: the button says so, as for the picture)
  }

  function clearFocusedRow() {
    document.querySelectorAll("tr.gsc_a_tr.rr-row-focused").forEach((tr) => tr.classList.remove("rr-row-focused"));
  }

  function stepSearchMatch(direction) {
    const visible = live().filter((r) => !r.raw.tr.classList.contains("rr-hide"));
    if (!visible.length) return;
    if (state.searchCursor < 0) {
      state.searchCursor = direction > 0 ? 0 : visible.length - 1;
    } else {
      state.searchCursor = (state.searchCursor + direction + visible.length) % visible.length;
    }
    clearFocusedRow();
    const target = visible[state.searchCursor];
    if (target && target.raw.tr) {
      target.raw.tr.classList.add("rr-row-focused");
      target.raw.tr.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    }
    panel.update(model());
  }

  function clearAllFilters() {
    state.selection = null; state.markGroup = null; state.change = null; state.venueKey = null; state.barYear = null;
    Object.assign(state.filters, { onlyHighlighted: false, yearStart: null, yearEnd: null, query: "", minCitations: null, impact: null });
    state.searchCursor = -1; clearFocusedRow();
    refresh();
  }

  // Chrome updates an extension while its pages are open: the script of a page opened before keeps running, cut off from the extension (its settings do not
  // reach it, its Settings button opens nothing). Found out when the person comes back to the tab or presses Settings, and said at the top of the panel.
  const checkOrphan = () => { if (!state.updated && B.dom.orphaned()) { state.updated = true; refresh(); } };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkOrphan(); });

  const panel = B.panel.create({
    onCollapse() { ui.collapsed = !ui.collapsed; B.store.saveUi(ui); refresh(); },
    onSource(src) { ui.source = src; if (state.selection && state.selection.tier) state.selection = null; B.store.saveUi(ui); refresh(); },          // (a role alone holds in either ranking)
    // a content script cannot open the options page itself; the service worker does it on request
    onSettings() { if (B.dom.orphaned()) { checkOrphan(); return; } try { chrome.runtime.sendMessage({ type: "rr:options" }); } catch (e) { checkOrphan(); } },
    // a venue of the unranked list, explained on the settings page (its "Check a venue", with the text in it)
    async onCheckVenue(text) { await B.store.askVenue(text); this.onSettings(); },
    onSelect(sel) {
      const same = state.selection && state.selection.role === sel.role && state.selection.tier === sel.tier;
      state.selection = same || (sel.role === undefined && sel.tier === undefined) ? null : sel;
      state.searchCursor = -1; clearFocusedRow();
      refresh();
    },
    // every filter off at once (the panel's bar says how many papers are shown and offers this)
    onClearFilters() { clearAllFilters(); },
    onVenue(k) { state.venueKey = state.venueKey === k ? null : k; state.searchCursor = -1; clearFocusedRow(); refresh(); },
    onToggleVenues() { state.venuesExpanded = !state.venuesExpanded; refresh(); },
    onMarkGroup(g) { state.markGroup = state.markGroup === g ? null : g; state.searchCursor = -1; clearFocusedRow(); refresh(); },
    onChange(kind) { state.change = state.change === kind ? null : kind; state.searchCursor = -1; clearFocusedRow(); refresh(); },
    onPeriod(period) { ui.period = period; B.store.saveUi(ui); refresh(); },
    onFormats() { ui.formats = !ui.formats; B.store.saveUi(ui); refresh(); },
    // the star: a record of the profile's citation counts begins, or is deleted (and comes back when the star is put back on this page)
    async onTrack() {
      if (B.dom.orphaned()) { checkOrphan(); return; }
      state.trackFailed = false;
      if (track) {
        untracked = track; track = null; recordedRows = -1;
        refresh();
        await B.store.removeTrack(profileId);
      } else {
        track = untracked || { v: 1, name: headerName, days: [], papers: {}, last: null };
        untracked = null; recordedRows = -1;
        const kept = await B.store.saveTrack(profileId, track);
        if (!kept) { track = null; state.trackFailed = true; }
        refresh();
      }
    },
    onOnly(on) { state.filters.onlyHighlighted = on; state.searchCursor = -1; clearFocusedRow(); refresh(); },
    onImpact(kind) { state.filters.impact = state.filters.impact === kind ? null : kind; state.searchCursor = -1; clearFocusedRow(); refresh(); },
    onQuery(q) {
      // (with no search box, a word no pressed button stands for — what is left of your own filter's words after a built-in button took one — would filter unseen)
      state.filters.query = prefs.panel.filters.search ? (q || "").trim() : B.prefs.quickOnly(prefs, (q || "").trim());
      state.searchCursor = -1; clearFocusedRow();
      refresh();
    },
    onSearchNext(dir) { stepSearchMatch(dir); },
    onYear(start, end, { bar = false } = {}) {
      state.filters.yearStart = start === "" ? null : parseInt(start, 10);
      state.filters.yearEnd = end === "" ? null : parseInt(end, 10);
      state.barYear = bar && state.filters.yearStart != null ? state.filters.yearStart : null;
      state.searchCursor = -1; clearFocusedRow();
      refresh();
    },
    onCopy(kind) { return deliver(kind); },
    onLoadAll() { return startLoad("manual"); },
    onCancelLoad() { if (loadAbort) loadAbort.abort(); },
    onCopyUnmatched() { return copyText(metrics.unmatchedVenues(papers()).map((u) => `${u.count}× ${u.venue}`).join("\n")); },
    async onResolve() {
      if (state.resolving) return;
      const items = state.rows
        .filter(canResolve)
        .sort((x, y) => y.a.citations - x.a.citations)
        .map((r) => ({ id: r.raw.id, href: r.raw.href, title: r.raw.title, authorsText: r.raw.authorsText, year: r.raw.year }));
      if (!items.length) return;
      resolveAbort = new AbortController();
      // (what this run read is stored as it goes, ten papers at a time: a page closed in the middle keeps what it read)
      let fresh = {};
      const store = () => { const f = fresh; fresh = {}; if (Object.keys(f).length) B.store.saveResolved(f); };
      freshResolved = () => { fresh = {}; };
      state.resolving = { done: 0, total: items.length };
      state.resolveMessage = "";
      refresh();
      const res = await B.detail.resolveAll(items, resolvedCache, {
        signal: resolveAbort.signal, semantic: () => prefs.semanticScholar,
        onProgress: (done, total) => { state.resolving = { done, total }; },
        onResult: (id, entry) => {
          fresh[id] = entry;
          if (Object.keys(fresh).length >= 10) store();
          const row = state.rows.find((r) => r.raw.id === id);
          if (row) { row.a = analyzeRaw(row.raw); awardsOnce(); }
          scheduleRefresh();
        }
      });
      store();
      freshResolved = () => {};
      state.resolving = null;
      resolveAbort = null;
      if (loadAfterRead) { const o = loadAfterRead; loadAfterRead = ""; setTimeout(() => startLoad(o), 0); }
      state.resolveMessage = res.stopped === "captcha" ? t("resolveCaptcha") : res.stopped === "unreadable" ? t("resolveUnreadable") : res.stopped === "cancelled" ? "" : res.semanticKey ? t("resolveDone") + " " + t("resolveSemanticKey") : res.semanticLimited ? t("resolveDone") + " " + t("resolveSemanticBusy") : t("resolveDone");
      rehint();
      refresh();
    },
    onCancelResolve() { if (resolveAbort) resolveAbort.abort(); },
    onAddVariant(v) {
      v = String(v == null ? "" : v).trim().slice(0, 80);              // (a name is not longer: eight spellings of forty profiles must fit the 8 KB of a synced item)
      if (!v || variants.includes(v)) return;
      variants = [...variants, v].slice(-8);        // at most eight: a ninth replaces the oldest, so adding one always does something
      B.store.saveVariants(profileId, variants);
      rehint();
      refresh();
    },
    onRemoveVariant(v) {
      variants = variants.filter((x) => x !== v);
      B.store.saveVariants(profileId, variants);
      rehint();
      refresh();
    }
  });

  // The rest of the paper list, through Scholar's own "Show more" button (scholar.loadAll): started by itself when the settings say so
  // ("auto" — after a moment, and at the first sign of trouble it gives up) or by the panel's Load all ("manual").
  async function startLoad(origin) {
    if (state.resolving) { loadAfterRead = origin; return; }          // (not while Read full lists runs: Scholar would get both at once — it starts when the read ends)
    if (state.loadingAll || !B.scholar.canLoadMore()) return;
    state.loadingAll = true;
    state.loadMessage = "";
    loadOrigin = origin;
    loadAbort = new AbortController();
    refresh();
    let stopped = "done";
    try {
      stopped = await B.scholar.loadAll({
        signal: loadAbort.signal, startDelay: origin === "auto" ? 1200 : 0, maxStalls: origin === "auto" ? 1 : 2, foregroundOnly: origin === "auto",
        onProgress: () => { ingest(); scheduleRefresh(); }
      });
    } catch (e) {
      stopped = "stalled";                       // Scholar's page is not what it was: say so like any other stop
    } finally {
      state.loadingAll = false;
      loadAbort = null;
      loadOrigin = "";
      ingest();
      state.loadMessage = stopped === "stalled" ? t("loadStalled", [String(state.rows.length)]) : "";
      if (stopped === "done") state.complete = true;
      refresh();
    }
  }

  function refresh() {
    namesSig = JSON.stringify(prefs.labels);
    applyMerge();
    findChanges();
    for (const row of state.rows) decorate(row);
    pruneFilters();                                                                      // (a filter whose control the settings took away: after decorate, the year chart is drawn from the papers that are highlighted now)
    // a venue filter whose venue cannot be in the panel's list any more (the roles, the merge, the lists or the venue list changed) has no control left to undo it
    // (checked once the rows know whether they are highlighted: after decorate, before the filters are applied)
    if (state.venueKey && !(prefs.panel.venues.show && metrics.topVenues(papers(), 9999, B.prefs.lists(prefs), B.prefs.winner(prefs)).some((v) => v.key === state.venueKey))) state.venueKey = null;
    // a pick on the papers whose author list lacks the profile's name, or whose list is cut, with no such paper any more (a spelling was added, the lists were read) has no line to undo it
    if (state.selection && (state.selection.role === "absent" || state.selection.role === "hidden") && (!live().some((r) => r.a.status === state.selection.role) || (state.selection.role === "absent" && layoutBroken()))) state.selection = null;
    // with no tier columns left (nothing on the profile is ranked) a selection on a tier has no control to undo it
    if (state.selection && state.selection.tier && noRanks(papers())) state.selection = state.selection.role ? { role: state.selection.role, tier: undefined } : null;
    applyFilters();
    panel.el.hidden = !prefs.panel.show;
    if (prefs.panel.show) panel.update(model());
    recordVisit();
  }
  // Scholar's own blocks the settings ask to hide (a class on <html>, styled in styles.css)
  const prefsHide = (p) => { for (const k of B.prefs.HIDE_PARTS) document.documentElement.classList.toggle("rr-hide-" + k, !!p.hide[k]); };
  prefsHide(prefs);
  B.dom.applyColors(prefs.colors); B.dom.applyRowStyle(prefs.rows.style); B.dom.applyChips(prefs.chips, prefs.colors);
  const scheduleRefresh = frame(refresh);

  // A filter whose control the settings took away must not keep hiding rows (nothing could undo it): when the settings change, the filters left without a
  // control are cleared. (A matrix cell, an awards row, a venue, the search words, "only highlighted", a year, the h-index or i10 papers: each has its own switch.)
  function pruneFilters() {
    const p = prefs.panel, f = state.filters, sel = state.selection;
    if (!p.show) { state.selection = null; state.markGroup = null; state.change = null; state.venueKey = null; Object.assign(f, { onlyHighlighted: false, yearStart: null, yearEnd: null, query: "", minCitations: null, impact: null }); return; }
    if (sel && !(sel.role === "absent" ? p.status.show && p.status.absent : p.table.show && (sel.tier !== "none" || p.table.unranked) && (sel.role !== "middle" || p.table.other) && (sel.role !== "hidden" || p.table.hidden))) state.selection = null;
    if (state.markGroup && !(p.marks.show && marks.rows(p.marks.grouping).includes(state.markGroup) && marks.members(state.markGroup).some((g) => p.marks[g]))) state.markGroup = null;
    if (state.change && !(p.changes.show && live().some(changePasses))) state.change = null;          // (its row is gone: the part is off, the star is, or the period has no such paper)
    if (!p.venues.show) state.venueKey = null;
    if (!(p.filters.show && p.filters.search)) {                                                                                  // (no search box: only the words of the quick filters stay, a button can take them off)
      f.query = p.filters.show ? B.prefs.quickOnly(prefs, f.query) : "";          // (in lower case: the buttons read the words as the operators are written; the values of one operator that are quick filters stay)
    }
    if (!p.filters.bar) f.minCitations = null;                                                                                    // (only the filter bar says it is on, and clears it)
    if (!(p.filters.show && p.filters.only) || !Object.values(prefs.roles).some(Boolean)) f.onlyHighlighted = false;          // (with nothing highlighted the filter would hide every row)
    const range = p.filters.show && p.filters.years;
    // (the year bars can only choose one year, and only while the chart is drawn (two bars at least) with a bar for that year)
    const bar = p.years.show && state.barYear != null && f.yearStart === state.barYear && f.yearStart === f.yearEnd && (() => { const bars = metrics.yearBars(papers()).bars; return bars.length >= 2 && bars.some((b) => b.year === f.yearStart); })();
    if (!range && !bar) { f.yearStart = null; f.yearEnd = null; }
    if (f.impact && !(p.metrics.show && p.metrics[f.impact] && Object.values(prefs.roles).some(Boolean))) f.impact = null;          // (the h-index and i10 buttons are not drawn while no position is highlighted)
  }

  // The person's venue mappings changed (the settings page, in any tab): every row is read again
  // The stored paper details were cleared (the settings page): this page forgets them too, and does not write them back
  let freshResolved = () => {};
  B.store.onResolvedCleared(() => { for (const k of Object.keys(resolvedCache)) delete resolvedCache[k]; freshResolved(); reanalyze(); refresh(); });          // (the rows go back to the cut lines: "hidden" again, with Read full lists offered)

  B.store.onMineChanged((mine) => { resolver = makeResolver(mine); reanalyze(); refresh(); });

  // The settings page saved something (in this or any other tab): show it at once.
  B.store.onPrefsChanged((next) => {
    if (next.language !== prefs.language || next.scholarLanguage !== prefs.scholarLanguage) { location.reload(); return; }      // the panel's words (or Scholar's) are changed at once by a fresh load
    prefsHide(next);
    B.dom.applyColors(next.colors); B.dom.applyRowStyle(next.rows.style); B.dom.applyChips(next.chips, next.colors);
    B.dom.setLabels(next.labels);
    const before = currentSource();
    const wasAuto = prefs.autoLoad;
    prefs = next;
    if (currentSource() !== before && state.selection && state.selection.tier) state.selection = null;                        // its tier belonged to the other ranking (a role alone holds in either)
    refresh();                                                                      // (which also clears the filters left without a control)
    if (prefs.autoLoad && !wasAuto && !state.loadingAll) startLoad("auto");                                          // switched on: load the rest of the list now (a run of Load all that is going on does it already)
    else if (!prefs.autoLoad) { if (loadOrigin === "auto" && loadAbort) loadAbort.abort(); if (loadAfterRead === "auto") loadAfterRead = ""; }          // switched off: stop what it began, and what waited for a read to end
  });

  // ---- boot ---------------------------------------------------------------

  B.scholar.watchPresses();
  ingest();
  state.complete = !B.scholar.canLoadMore();                                          // (a profile of up to a hundred papers: Scholar's button is disabled from the start)
  B.scholar.place(panel.el);
  refresh();

  const tbody = B.scholar.tbody();
  // Rows came that our loader did not ask for (the person pressed Scholar's own "Show more", or a cancelled request was answered): once Scholar has had the moment it
  // needs to enable its button again and the button is still off, the whole list is here
  let completeTimer = 0;
  // (a press of the button — the person's or the loader's — starts a request: what a pending check was going to read is stale until that request is answered)
  document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#gsc_bpf_more")) clearTimeout(completeTimer); }, true);
  const checkComplete = () => {
    clearTimeout(completeTimer);
    completeTimer = setTimeout(() => { if (!state.loadingAll && !state.complete && !B.scholar.canLoadMore()) { state.complete = true; refresh(); } }, 1800);
  };
  // The rows come, go, or the whole body of the table is swapped for another (a re-render): the body being watched is looked for again whenever the table's own children change.
  const onRows = () => { if (ingest()) { scheduleRefresh(); checkComplete(); } };
  let watchedBody = null, rowObserver = null;
  const watchBody = () => {
    const body = B.scholar.tbody();
    if (!body || body === watchedBody) return;
    watchedBody = body;
    if (rowObserver) rowObserver.disconnect();
    rowObserver = new MutationObserver(onRows);
    rowObserver.observe(body, { childList: true });
  };
  if (tbody) {
    watchBody();
    if (tbody.parentElement) new MutationObserver(() => { watchBody(); onRows(); }).observe(tbody.parentElement, { childList: true });
  }
  // (a window that becomes narrow or wide moves the panel above / beside the list; its sections are arranged for that layout, so they are drawn again)
  window.addEventListener("resize", frame(() => {
    const was = panel.el.classList.contains("rr-wide");
    B.scholar.place(panel.el);
    if (panel.el.classList.contains("rr-wide") !== was) refresh();
  }));

  // "/" focuses the search box; Escape clears the filters when nothing else has taken it: not a menu or the search box (which handle their own), nor anything of Scholar's
  // own (its menus and dialogs keep the key), so only a key pressed on the page itself or in the panel counts.
  window.addEventListener("keydown", (e) => {
    if (!e.isTrusted || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;          // (a key that a page script makes does nothing, as a click it makes does nothing)
    // (a key typed into a field of a shadow tree — another extension's widget on the page — is retargeted to the tree's host: the field itself is the first of its path)
    const target = (e.composedPath && e.composedPath()[0]) || e.target;
    const el = target instanceof Element ? target : document.body;
    // (typing: a field that takes text — a switch, a box to tick or a button takes no letters, and "/" or Escape there do what they do on the page)
    const typing = /^(?:textarea|select)$/i.test(el.tagName) || (/^input$/i.test(el.tagName) && !/^(?:checkbox|radio|button|submit|reset|range|color|file|image)$/i.test(el.type)) || el.isContentEditable;
    if (e.key === "/" && !typing) {
      if (!prefs.panel.show || !prefs.panel.filters.show || !prefs.panel.filters.search || !prefs.panel.filters.key) return;          // (a character key that does something can be switched off)
      e.preventDefault();
      if (ui.collapsed) { ui.collapsed = false; B.store.saveUi(ui); refresh(); }
      panel.focusSearch();
    } else if (e.key === "Escape" && !typing && (el === document.body || el === document.documentElement || panel.el.contains(el) || el.closest("tr.gsc_a_tr")) && filtering()) {
      e.preventDefault();
      clearAllFilters();
    }
  });

  if (prefs.autoLoad) startLoad("auto");

  // ---- the calls (lib/agent.js has the list and what each takes) ----------------------------------------------------------------------------------
  // Made by the toolbar popup (the extension's own messages) and by scripts on the page (page events): content/bridge.js carries both, after checking the parameters.
  const VERSION = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return ""; } })();     // (unreadable once the extension was reloaded under an open page)
  const filterState = () => ({ shown: shownRows().length, total: live().length, filters: { ...state.filters }, errors: matcher().errors });
  const methods = {
    ping: () => ({ version: VERSION, owner: headerName, loaded: live().length, complete: listComplete() }),
    summary: ({ filtered = false } = {}) => {
      const list = papers(), source = currentSource();
      const rows = filtered && prefs.panel.filters.follow && scopeFiltering() ? counted().map(paperOf) : list;          // (the papers the tables are of)
      const table = (src) => { const whole = metrics.summarize(list, src); return rows === list ? whole : metrics.summarize(rows, src, { keep: whole.rows.map((r) => r.role) }); };
      return {
        owner: headerName, loaded: list.length, complete: listComplete(), counted: rows.length, shown: shownRows().length, loadingAll: state.loadingAll, layoutBroken: layoutBroken(), edition,
        noRanks: noRanks(list), mapped: { ccf: mappedCount(tableRows(filtered), ["ccf"]), core: mappedCount(tableRows(filtered), ["core"]) },
        summaries: { ccf: table("ccf"), core: table("core"), none: table(null) },
        marks: markCounts(rows !== list),
        metrics: { highlighted: metrics.citationMetrics(scoped(source, { skipImpact: true, skipPicks: state.filters.impact === "h" })).highlighted, all: metrics.citationMetrics(list).all }
      };
    },
    papers: ({ filtered = true } = {}) => ({ owner: headerName, total: live().length, complete: listComplete(), papers: paperRecords(filtered) }),
    export: async ({ format, source, html, filtered }) => {
      const rich = html ? exportHtml(format, { source, filtered }) : "", text = exportText(format, { source, filtered });          // (the text first: the picture is of the same rows)
      const png = format === "image" ? await B.image.dataUrl(await tableImage({ source, filtered })) : "";
      return { format, text, ...(rich ? { html: rich } : {}), ...(png ? { png } : {}) };          // (a format with no HTML has no html key; the picture as a data: address)
    },
    filter: (p) => {
      // (a filter with no control left to undo it would hide rows for good)
      if (!prefs.panel.show) throw new Error("the panel is off in the settings, so nothing could undo a filter");
      const f = state.filters, asked = {};
      if ("query" in p) asked.query = f.query = p.query.trim().replace(/\s+/g, " ");
      for (const k of ["onlyHighlighted", "yearStart", "yearEnd", "minCitations", "impact"]) if (k in p) asked[k] = f[k] = p[k];
      // (a range a call sets is a range — every paper of it, as From and To list them —; with no From and To to show it, one year is the bar's own pick: the bar shows it and undoes it)
      if ("yearStart" in p || "yearEnd" in p) state.barYear = !(prefs.panel.filters.show && prefs.panel.filters.years) && f.yearStart != null && f.yearStart === f.yearEnd ? f.yearStart : null;
      if (!Object.values(prefs.roles).some(Boolean)) f.onlyHighlighted = false;           // nothing is highlighted: the filter would hide every row
      state.searchCursor = -1; clearFocusedRow();
      pruneFilters();                                                                      // (what the settings leave without a control is not applied, and said so)
      const ignored = Object.keys(asked).filter((k) => asked[k] && (k === "query" ? String(state.filters[k]).toLowerCase() !== asked[k].toLowerCase() : state.filters[k] !== asked[k]));          // (a search word the box would not keep in capitals but keeps in lower case is not left out)
      refresh();
      return { ...filterState(), ignored };
    },
    clearFilters: () => { clearAllFilters(); return filterState(); }
  };
  B.bridge.install(methods);
  calling = true;
  try { chrome.runtime.onMessage.removeListener(starting); } catch (e) { /* gone */ }
})();
