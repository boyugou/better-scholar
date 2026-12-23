// Google Scholar profile page adapter: everything that knows Scholar's DOM lives here.
(function () {
  "use strict";
  const B = (globalThis.RolesRanks = globalThis.RolesRanks || {});
  const $ = (s, r = document) => r.querySelector(s);
  const { sleep } = B.dom;

  const isProfile = () => !!$("#gsc_prf_in") && !!$("#gsc_a_b");

  function profileId() {
    const m = /[?&]user=([^&#]+)/.exec(location.search);
    return m ? decodeURIComponent(m[1]) : "";
  }
  // Is the list on this page the profile's own list of papers, from its first one? (Scholar's address can ask for a later part of it — cstart — or for another list in the
  // same table: the papers in a profile's trash, for its owner.)
  function wholeList() {
    const q = new URLSearchParams(location.search), view = q.get("view_op");
    return (!view || view === "list_works") && !parseInt(q.get("cstart"), 10);
  }
  const ownerName = () => (($("#gsc_prf_in") || {}).textContent || "").trim();
  const tbody = () => $("#gsc_a_b");
  // (the message of a profile with no articles — "There are no articles in this profile." — is a row of the table too, and no paper)
  const rowElements = () => Array.from(document.querySelectorAll("#gsc_a_b tr.gsc_a_tr")).filter((tr) => !tr.querySelector("td.gsc_a_e"));
  const showMoreButton = () => $("#gsc_bpf_more");

  // Text of an element without anything this extension appended to it. Scholar's DOM puts a no-break space
  // before the "…" that truncates a venue; it is read as the plain space it stands for.
  function cleanText(el) {
    if (!el) return "";
    let text;
    if (!el.querySelector(".rr-chips, .rr-name, .rr-delta")) text = el.textContent || "";
    else {
      const c = el.cloneNode(true);
      c.querySelectorAll(".rr-chips").forEach((n) => {
        const before = n.previousSibling;
        if (before && before.nodeType === 3 && before.textContent === " ") before.remove();      // (the space put before the chips)
        n.remove();
      });
      c.querySelectorAll(".rr-delta").forEach((n) => n.remove());
      text = c.textContent || "";
    }
    return text.replace(/\u00a0/g, " ");
  }

  function readRow(tr) {
    const grays = tr.querySelectorAll("td.gsc_a_t .gs_gray");
    const link = tr.querySelector("a.gsc_a_at");
    const num = (el) => {
      const n = parseInt(cleanText(el).replace(/[^0-9]/g, ""), 10);          // (without the change this extension writes under the count)
      return Number.isFinite(n) ? n : 0;
    };
    const y = parseInt((((tr.querySelector("td.gsc_a_y") || {}).textContent) || "").trim(), 10);
    const href = link ? link.getAttribute("href") || "" : "";
    // (the id is the link's one citation_for_view value: a link that names two is no row of this profile, and its id is empty — the page that is fetched and the id it is saved under cannot differ)
    let id = "";
    try { const ids = new URL(href, location.href).searchParams.getAll("citation_for_view"); if (ids.length === 1) id = ids[0]; } catch (e) { /* no link */ }
    return {
      tr,
      id,
      title: link ? link.textContent.trim() : "",
      href,
      authorsEl: grays[0] || null,
      venueEl: grays[1] || null,
      authorsText: cleanText(grays[0]),
      venueText: cleanText(grays[1]),
      citations: num(tr.querySelector("td.gsc_a_c")),
      year: Number.isFinite(y) ? y : null
    };
  }

  // Sidebar below the list (narrow window) or beside it (wide window)?
  function layout() {
    const side = $(".gsc_rsb");
    const table = $("#gsc_a_tw") || $("#gsc_a_t");
    if (side && table && side.getBoundingClientRect().top <= table.getBoundingClientRect().top + 10) return "side";
    return table ? "above" : "float";
  }

  // Put `panel` where it will be seen: top of the right sidebar on wide layouts,
  // above the paper list on narrow ones, floating as a last resort.
  function place(panel) {
    const mode = layout();
    const side = $(".gsc_rsb");
    const table = $("#gsc_a_tw") || $("#gsc_a_t");
    panel.classList.toggle("rr-wide", mode === "above");
    panel.classList.toggle("rr-float", mode === "float");
    if (mode === "side") {
      if (panel.parentNode !== side || side.firstChild !== panel) side.insertBefore(panel, side.firstChild);
    } else if (mode === "above") {
      if (panel.nextSibling !== table) table.parentNode.insertBefore(panel, table);
    } else if (panel.parentNode !== document.body) document.body.append(panel);
    return mode;
  }

  // Wait (at most `ms`, and until `signal` aborts) for `test()` to hold; says whether it does.
  async function waitUntil(test, ms, signal) {
    const t0 = Date.now();
    while (!test() && Date.now() - t0 < ms && !(signal && signal.aborted)) await sleep(100);
    return test();
  }

  // Milliseconds: between presses (plus up to `jitter`), how long a press may take to bring rows, how long to wait for the button to
  // come back after a batch. Overridable (`timing`) so that the loader can be tested without waiting nine seconds.
  // One automatic run at a time per browser: tabs of the same Scholar origin share localStorage, so a run takes a short-lived lock before each press
  // (several visible windows would otherwise press in parallel). A lock nobody renews for twelve seconds is stale (a press may wait nine for its rows, and the lock is renewed once per press).
  const LOCK = "rr-load-lock", me = Math.random().toString(36).slice(2);
  const lockFree = () => { try { const l = JSON.parse(localStorage.getItem(LOCK) || "null"); return !l || l.id === me || Date.now() - l.t > 12000; } catch (e) { return true; } };
  const takeLock = () => { try { localStorage.setItem(LOCK, JSON.stringify({ id: me, t: Date.now() })); } catch (e) { /* no storage: no lock */ } };
  const dropLock = () => { try { const l = JSON.parse(localStorage.getItem(LOCK) || "null"); if (l && l.id === me) localStorage.removeItem(LOCK); } catch (e) { /* gone */ } };

  const TIMING = { pause: 600, jitter: 400, rowTimeout: 9000, regrace: 1500 };

  // Press "Show more" until Scholar has nothing left: the same request a click of yours makes, one at a time and about a second
  // apart. Says why it stopped — "done" (the button is gone, or stays disabled), "cancelled", or "stalled" (a press brought no rows
  // within nine seconds, `maxStalls` times in a row: Scholar is slow, limiting requests or asking for a CAPTCHA, and is not pressed again).
  // `startDelay` waits before the first press (Scholar's own script has to be ready for it). `foregroundOnly` presses only while the tab
  // is the one being looked at, so profiles opened in many tabs at once do not all press together.
  async function loadAll({ onProgress, signal, maxStalls = 2, startDelay = 0, foregroundOnly = false, timing } = {}) {
    const T = Object.assign({}, TIMING, timing);
    // (an orphaned content script — the extension was updated, disabled or removed — stops pressing)
    const aborted = () => !!(signal && signal.aborted) || B.dom.orphaned();
    const foreground = () => !foregroundOnly || !document.hidden;
    if (startDelay) await waitUntil(() => false, startDelay, signal);
    let stalls = 0;
    for (let i = 0; i < 400 && !aborted(); i++) {
      if (!foreground()) { await waitUntil(foreground, Infinity, signal); if (aborted()) break; }
      if (foregroundOnly) { await waitUntil(lockFree, Infinity, signal); if (aborted()) break; takeLock(); }
      let btn = showMoreButton();
      // just after a batch Scholar may still be re-enabling the button: give it a moment before calling the list complete
      // (a press of the person's own still in flight is not the end either: its rows are waited for as long as those of a press made here)
      if (stalls === 0 && awaiting()) await waitUntil(() => !awaiting(), T.rowTimeout, signal);
      btn = showMoreButton();
      if (btn && btn.disabled) { await waitUntil(() => { const b = showMoreButton(); return !b || !b.disabled; }, T.regrace, signal); btn = showMoreButton(); }
      if (!btn || btn.disabled) { if (stalls > 0 || awaiting()) { if (foregroundOnly) dropLock(); return "stalled"; } break; }
      if (aborted()) break;          // (cancelled while it waited for the button)
      const before = rowElements().length;
      btn.click();
      await waitUntil(() => rowElements().length > before, T.rowTimeout, signal);
      if (aborted()) break;
      if (rowElements().length <= before) { if (++stalls >= maxStalls) { if (foregroundOnly) dropLock(); return "stalled"; } }
      else { stalls = 0; if (onProgress) onProgress(rowElements().length); }
      await sleep(T.pause + Math.random() * T.jitter);
    }
    if (foregroundOnly) dropLock();
    return aborted() ? "cancelled" : "done";
  }

  // A press of "Show more" — the person's or the loader's — that has brought no rows yet. The button is off meanwhile, as it is at the end of the list: without this the
  // part of the list on the page would be taken for all of it. `watchPresses` is called once, before anything presses.
  let pressedAt = -1;          // the number of rows there were at the last press
  const awaiting = () => pressedAt >= 0 && rowElements().length <= pressedAt;
  function watchPresses() {
    document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#gsc_bpf_more") && canLoadMore()) pressedAt = rowElements().length; }, true);
  }

  const canLoadMore = () => { const b = showMoreButton(); return !!b && !b.disabled; };

  B.scholar = { isProfile, profileId, wholeList, ownerName, tbody, rowElements, readRow, cleanText, layout, place, loadAll, canLoadMore, watchPresses, awaiting };
})();
