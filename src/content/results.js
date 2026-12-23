// Google Scholar's result pages (a search, "Cited by", "Related articles", "All versions", "My library"): the venue's rank and the paper's award after each result's source
// line, drawn as on a profile. lib/results.js decides what a result's line, its address and Scholar's citation of it say together.
//
// Nothing is asked of any site by itself. Where Scholar cut the venue's name and the address does not tell it, a "Find rank" button offers to read the citation: the
// same page of Scholar that its own "Cite" opens, one request for each press. The line under the search box offers to read all of them, about one a second. When the person
// opens "Cite" themselves, the citation on the screen is read and no request is needed.
(async function () {
  "use strict";
  const B = globalThis.RolesRanks;
  if (!B || !B.results || !B.data || !B.data.ccf || !B.data.core || !/^\/scholar\/?$/.test(location.pathname)) return;
  const { h, t, sleep } = B.dom;
  const rowsOnPage = () => [...document.querySelectorAll(".gs_r.gs_or[data-cid]")].filter((el) => el.querySelector(".gs_a"));
  if (!document.querySelector("#gs_res_ccl")) return;
  B.store.tellPopup("results");
  await B.dom.useLanguage();
  let prefs = await B.store.loadPrefs();
  B.dom.setLabels(prefs.labels);

  // built when the first result is drawn: a page with the setting off costs nothing
  let resolver = null, links = null, awards = null;
  let mine = await B.store.loadMine();
  function build() {
    resolver = B.venues.createResolver({ ccf: B.data.ccf.venues, core: B.data.core.venues, aliases: B.aliases, mine });
    links = B.links.createIndex(B.data.links, resolver, { ccf: B.data.ccf.venues, core: B.data.core.venues });
    awards = awards || (B.awards && B.data.awards ? B.awards.createIndex(B.data.awards) : null);
  }

  // What the citations read in this tab said, by Scholar's id of the paper ("" where one names no venue): kept until the tab is closed, so that a page
  // gone back to asks nothing again
  const KEY = "rr-cited";
  const kept = () => { try { const v = JSON.parse(sessionStorage.getItem(KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const cited = kept();
  function keep(id, venue) {
    Object.assign(cited, kept(), { [id]: venue });          // (a page that Back brought to life again does not know what was read on the pages after it)
    try { sessionStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(cited).slice(-400)))); } catch (e) { /* no storage: this page only */ }
  }
  const citedOf = (id) => (id && Object.hasOwn(cited, id) && typeof cited[id] === "string" ? cited[id] : null);

  // ---- a result ---------------------------------------------------------------------------------------------------------------------------
  // A search for one paper's whole title gives that paper alone, spread out. Its line is there twice, and the width of the window decides which one is seen: the short one (.gs_fma_s) and one with
  // the whole venue (.gs_fma_p), where the authors have a box of their own and a dot stands before the site ("Advances in neural information processing systems, 2022•proceedings.neurips.cc").
  // The whole one is read, and the chips follow both.
  const clean = (n) => { const c = n.cloneNode(true); c.querySelectorAll(".rr-chips, .gs_ctc, .gs_ctu").forEach((x) => x.remove()); return c; };
  const words = (n) => n.textContent.replace(/\s+/g, " ").trim();
  function sourceText(lines) {
    const whole = lines.find((l) => l.querySelector(":scope > .gs_fmaa"));
    if (!whole) return words(clean(lines[0]));
    const c = clean(whole), authors = c.querySelector(".gs_fmaa");
    authors.remove();
    c.querySelectorAll(".gs_pdot").forEach((dot) => dot.replaceWith(" - "));
    return `${words(authors)} - ${words(c)}`;
  }
  function readResult(el) {
    const lines = [...el.querySelectorAll(".gs_a")], link = el.querySelector(".gs_rt a"), title = link || el.querySelector(".gs_rt");
    return { el, lines, id: el.getAttribute("data-cid"), title: title ? words(clean(title)) : "", href: link ? link.href : "", source: B.results.parseSource(sourceText(lines)) };
  }
  const states = new WeakMap();          // element → { r, busy }
  const stateOf = (el) => { let s = states.get(el); if (!s) states.set(el, (s = { r: readResult(el), busy: false })); return s; };

  // `asked`: the line and the address do not tell the venue, and the citation was read
  function judge(r) {
    const said = citedOf(r.id), link = links.find(r.href);
    const venue = B.results.decide(r.source, link, said, resolver);
    const asked = said !== null && B.results.decide(r.source, link, null, resolver).open;
    const marks = B.marks.merge(r.source.cut ? [] : B.marks.detect({ title: r.title, venue: [r.source.venue] }, {}), awards ? awards.lookup({ title: r.title, authorsText: r.source.authors, year: r.source.year }) : []);
    return { venue, marks, said, asked };
  }

  const ranks = () => prefs.rows.ccf || prefs.rows.core;          // (is there a rank to draw at all?)
  const mayAsk = () => !!(prefs.results.show && prefs.results.ask && ranks());
  function draw(el) {
    const s = stateOf(el), { r } = s;
    const focused = r.lines.findIndex((l) => l.querySelector(":scope > .rr-chips:focus-within"));
    for (const l of r.lines) B.chips.place(l, []);
    el.removeAttribute("data-rr-open");
    if (!prefs.results.show) return;
    const said = judge(r), open = said.venue.open && mayAsk() && !!r.id;
    if (open) el.setAttribute("data-rr-open", "");
    const groups = r.lines.map((l) => B.chips.place(l, chipsOf(s, said, open)));
    // (the button that had the keyboard is a new element, or it is gone for its answer: the focus goes to what took its place)
    const group = groups[focused];
    if (group) { const next = group.querySelector("button.rr-ask") || group; if (next === group) group.setAttribute("tabindex", "-1"); next.focus({ preventScroll: true }); }
  }
  function chipsOf({ r, busy }, { venue, marks, said, asked }, open) {
    const el = r.el, chips = B.chips.paperChips(prefs, venue, marks, venue.by === "cited" && said ? t("ruleCited", [said]) : "");
    if (open) {
      chips.unshift(h("button", { type: "button", class: "rr-chip rr-ask", dir: "auto", title: t("resultsAskTip"), "aria-label": `${t("resultsAsk")} ${r.title}`, "aria-disabled": busy ? "true" : null, onClick: (e) => { e.preventDefault(); ask([el]); } }, busy ? "…" : t("resultsAsk")));
    } else if (asked && ranks() && !B.prefs.chipLists(prefs, venue).shown.length) {
      // (asked for, so answered: also when the answer is that no list has it, or only the one that is switched off)
      chips.unshift(h("span", { class: "rr-chip rr-unranked", dir: "auto", title: said ? t("ruleCited", [said]) : t("resultsNoVenue") }, t("tipUnranked")));
    }
    return chips;
  }

  // ---- Scholar's citation of a paper -------------------------------------------------------------------------------------------------------
  // The window's line "MLA": the venue is the slanted part after the title in quotation marks. → { before, slanted, after }, null without that line.
  // (It is not always the first: in Chinese GB/T 7714 stands before it, in Russian ГОСТ, and those have nothing slanted. Its name is the same in every language.)
  function mla(root) {
    const row = root && [...root.querySelectorAll("tr")].find((tr) => /^\s*MLA\b/.test((tr.querySelector(".gs_cith") || tr).textContent));
    const cell = row && row.querySelector(".gs_citr"), slanted = cell && cell.querySelector("i");
    if (!cell) return null;
    if (!slanted) return { before: cell.textContent, slanted: "", after: "" };
    const upTo = document.createRange();
    upTo.setStart(cell, 0); upTo.setEndBefore(slanted);
    const before = upTo.toString();
    return { before, slanted: slanted.textContent, after: cell.textContent.slice(before.length + slanted.textContent.length) };
  }
  const venueOf = (c) => B.results.citedVenue(c.before, c.slanted, c.after);
  const PACE = () => (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? 30 : 1000 + Math.random() * 600);
  async function fetchCitation(id, signal) {
    const url = new URL("/scholar", location.origin);
    url.search = new URLSearchParams({ q: `info:${id}:scholar.google.com/`, output: "cite", scirp: "0", hl: "en" });
    const res = await fetch(url.href, { credentials: "include", signal });
    const stop = (code) => Object.assign(new Error(code), { code });
    if ([403, 429, 503].includes(res.status) || /\/sorry\//.test(res.url) || (res.redirected && new URL(res.url).origin !== location.origin)) throw stop("captcha");
    if (!res.ok) throw stop("unreadable");
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (doc.querySelector("#captcha-form, #gs_captcha_ccl, form[action*='sorry'], #recaptcha")) throw stop("captcha");
    const c = mla(doc);
    if (!c) throw stop("unreadable");
    return venueOf(c);
  }

  // One citation after another, about one a second; what is pressed meanwhile joins the queue. The first refusal ends the run, and so do Cancel and the setting switched off.
  // run: { queue, done, total, abort } while citations are read; last: when the last one was asked for; message: what is said when none is read, { text, trouble }
  let run = null, message = null, last = 0;
  const trouble = (text) => { message = { text, trouble: true }; };
  // (updated or removed under the page: this script can read, but not know the settings of now)
  const updated = () => trouble(`${t("extUpdated")} ${t("reloadPage")}`);
  const pause = (ms, signal) => new Promise((go) => { const id = setTimeout(go, ms); signal.addEventListener("abort", () => { clearTimeout(id); go(); }, { once: true }); });
  async function ask(els) {
    if (B.dom.orphaned()) { updated(); bar(); return; }
    const more = els.filter((el) => !stateOf(el).busy);
    if (!more.length) return;
    for (const el of more) { stateOf(el).busy = true; draw(el); }
    if (run) { run.queue.push(...more); run.total += more.length; bar(); return; }
    const now = run = { queue: more, done: 0, total: more.length, abort: new AbortController() }, { signal } = now.abort;
    message = null;
    bar();
    while (now.queue.length && !B.dom.orphaned()) {
      const el = now.queue[0], s = stateOf(el);
      if (citedOf(s.r.id) === null) {
        // (counted from the last request, whichever run it was of: Cancel and another press ask no faster)
        const wait = last + PACE() - Date.now();
        if (wait > 0) await pause(wait, signal);
        if (signal.aborted) return;
        last = Date.now();
        try { const venue = await fetchCitation(s.r.id, signal); if (signal.aborted) return; keep(s.r.id, venue); } catch (e) {
          if (signal.aborted) return;
          // (a block page on another site fails the request itself: a TypeError, as does a computer without a network. Either way nothing more is asked.)
          trouble(e.code === "unreadable" || (!e.code && !navigator.onLine) ? t("resultsUnreadable") : t("resolveCaptcha"));
          break;
        }
      }
      now.queue.shift();
      now.done++;
      s.busy = false;
      draw(el); bar();
    }
    if (B.dom.orphaned()) updated(); else if (!message && now.total > 1) message = { text: t("resolveDone") };          // (the line stays with that word: it may have the keyboard, and a screen reader hears it)
    end(now);
  }
  // The run is over at once, so that the next press begins a new one and does not join this
  function end(now) {
    if (!now || run !== now) return;
    run = null;
    now.abort.abort();
    for (const el of now.queue) { stateOf(el).busy = false; draw(el); }
    bar();
  }

  // The person's own "Cite": the window shows the citation a moment after the press. It is taken only when it is this paper's: the window keeps the last paper's until then,
  // and two presses in a row may be answered in any order. Its links to BibTeX and the like have the paper's id ("…/scholar.bib?q=info:RicBYz6B2dYJ:scholar.google.com/…");
  // without them it is told by the title, and by the text being another than at the press (two results may have the same title).
  const windowText = () => { const w = document.querySelector("#gs_cit"); return w ? w.textContent : ""; };
  function windowId() {
    for (const a of document.querySelectorAll('#gs_cit a[href*="info"]')) { const m = /[?&]q=info(?::|%3A)([\w-]+)(?::|%3A)/i.exec(a.getAttribute("href")); if (m) return m[1]; }
    return null;
  }
  document.addEventListener("click", async (e) => {
    const cite = e.target && e.target.closest && e.target.closest(".gs_or_cit"), el = cite && cite.closest(".gs_r.gs_or[data-cid]");
    if (!el || !prefs.results.show || !resolver) return;
    const { r } = stateOf(el), before = windowText();
    if (!r.id) return;
    for (let i = 0; i < 50 && citedOf(r.id) === null; i++) {
      await sleep(100);
      const c = mla(document.querySelector("#gs_cit")), id = windowId();
      if (!c || (id !== null ? id !== r.id : windowText() === before || !B.results.citesTitle(c.before, c.slanted, r.title))) continue;
      keep(r.id, venueOf(c)); draw(el); bar();
    }
  }, true);

  // ---- the line under the search box ("About 3,630,000 results"): read every cut name of the page ------------------------------------------------
  // One element that stays while it is shown: its text changes and its buttons come and go, so that a screen reader hears the text and the keyboard is not lost
  let line = null;          // { root, said, all, stop }
  function bar() {
    const host = document.querySelector("#gs_ab_md .gs_ab_mdw") || document.querySelector("#gs_ab_md");
    const open = [...document.querySelectorAll(".gs_r.gs_or[data-rr-open]")];
    // (one cut name has its own button)
    if (!host || !prefs.results.show || !(run ? run.total > 1 : open.length > 1 || message)) { if (line) line.root.remove(); line = null; return; }
    if (!line) {
      const said = h("span", { class: "rr-results-said", role: "status" });
      const all = h("button", { type: "button", "data-act": "results-ask-all", onClick: () => ask([...document.querySelectorAll(".gs_r.gs_or[data-rr-open]")]) });
      const stop = h("button", { type: "button", "data-act": "results-cancel", onClick: () => end(run) });
      line = { said, all, stop, root: h("span", { class: "rr-results-bar" }, said, " ", all, stop) };
      host.append(line.root);
    }
    const { said, all, stop } = line, focused = document.activeElement === all || document.activeElement === stop;
    const text = run ? t("resultsReading", [String(run.done), String(run.total)]) : message ? message.text : "";
    if (said.textContent !== text) said.textContent = text;
    said.classList.toggle("rr-results-msg", !run && !!message && !!message.trouble);
    all.textContent = t("resultsAskAll", [String(open.length)]); all.title = t("resultsAskAllTip"); stop.textContent = t("cancel");
    all.hidden = !!run || open.length < 2 || B.dom.orphaned(); stop.hidden = !run;
    if (focused) { const to = [stop, all].find((b) => !b.hidden); if (to) to.focus({ preventScroll: true }); else { said.setAttribute("tabindex", "-1"); said.focus({ preventScroll: true }); } }
  }

  function refresh() {
    if (prefs.results.show && !resolver) build();
    if (!resolver) return;
    for (const el of rowsOnPage()) draw(el);
    bar();
  }
  B.store.onPrefsChanged(async (next) => {
    const language = next.language !== prefs.language;
    prefs = next;
    if (!mayAsk()) end(run);          // (switched off, or no list is on whose rank could be drawn: nothing more is asked)
    if (language) await B.dom.useLanguage(); else { B.dom.applyColors(prefs.colors); B.dom.applyChips(prefs.chips, prefs.colors); }
    B.dom.setLabels(prefs.labels);
    message = null;
    refresh();
  });
  B.store.onMineChanged((next) => { mine = next; if (resolver) { build(); refresh(); } });
  // (the lists' index takes some 25 ms, on a slow machine a quarter of a second: done when the browser has nothing else to do, and the drawing after it by itself)
  requestIdleCallback(() => { if (prefs.results.show && !resolver) build(); requestIdleCallback(refresh, { timeout: 300 }); }, { timeout: 500 });
})();
