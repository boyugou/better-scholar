// The chips drawn on a paper's venue line: venue rank (CCF / CORE) and award / talk level. Shared by the
// Scholar page and the settings page's preview, so what you configure is exactly what you get.
(function () {
  "use strict";
  const B = (globalThis.RolesRanks = globalThis.RolesRanks || {});
  const { h, t } = B.dom;

  // outline ramp: strongest = top tier. CCF and CORE share shades so "A" looks the same in both.
  const SHADE = { ccf: { A: 1, B: 3, C: 4 }, core: { "A*": 1, A: 2, B: 3, C: 4 } };
  const RULE_TEXT = { name: "ruleName", acronym: "ruleAcronym", prefix: "rulePrefix", mine: "ruleMine", link: "ruleLink" };

  const ruleText = (info) => t(RULE_TEXT[info.rule] || "ruleName");

  const tierOf = (kind, info) => (kind === "ccf" ? info.tier : info.rank);
  const sourceName = (kind) => (kind === "ccf" ? t("srcCcf") : t("srcCore"));
  const venueLine = (kind, info) => `${sourceName(kind)} ${tierOf(kind, info)} · ${info.name}${info.abbr ? " (" + info.abbr + ")" : ""}`;

  // kind: "ccf" | "core"; info: the venue match ({ tier } or { rank }, name, abbr, rule); edition: the list's label
  // `also`: the other list's match, when it ranks the venue too and the chip stands for both (the settings prefer this list): the tooltip names that rank as well
  // `note`: one more line of the tooltip (on a search result: the whole name that Scholar's citation gave)
  function tierChip(kind, info, edition, also, note) {
    const tier = tierOf(kind, info);
    const lines = [
      venueLine(kind, info),
      ...(also ? [venueLine(also.kind, also.info)] : []),
      ruleText(info),
      ...(note ? [note] : []),
      edition + " — " + t("tipToday")
    ];
    // (a rank from the person's own venue mapping is drawn as such: a dashed outline and a dotted tier, in every look — never passed off as the list's)
    return h("span", { class: "rr-chip rr-chip-rank rr-chip-t" + (SHADE[kind][tier] || 4) + (info.rule === "mine" ? " rr-chip-mine" : ""), dir: "ltr", title: lines.join("\n"), "data-kind": kind, "data-tier": tier, ...(also ? { "data-also": also.kind } : {}) },
      h("span", { class: "rr-k" }, sourceName(kind)), " ", h("b", {}, tier),
      info.rule === "mine" ? h("span", { class: "rr-sr" }, " — " + ruleText(info)) : null);          // (a screen reader hears whose rank it is, as a copy says it)
  }

  // Chip text: the kind in the interface language. A named category keeps the name it was given.
  const MARK_TEXT = {
    best: "mkBest", "best-student": "mkBestStudent", outstanding: "mkOutstanding", distinguished: "mkDistinguished",
    "runner-up": "mkRunnerUp", tot: "mkTot", finalist: "mkFinalist", oral: "markOral", spotlight: "markSpotlight", highlight: "markHighlight"
  };
  // `standard`: the words as the language has them, not the person's own names (for what a machine reads: the exports)
  const markLabel = (mark, standard) => (MARK_TEXT[mark.kind] ? (standard ? B.dom.tDefault : t)(MARK_TEXT[mark.kind]) : mark.label);

  // A paper's standing: an award from the bundled list, or what the author wrote ("Oral", "Best Paper Award"…).
  function markChip(mark) {
    const name = markLabel(mark);
    const lines = [name];
    if (mark.source === "list") {
      lines.push(t("tipMarkList", [mark.awardLabel || name, mark.venue + " " + mark.year]));
      if (mark.declared) lines.push(t("tipMarkAuthor", [mark.declared]));
      for (const o of mark.also || []) lines.push(t("tipMarkList", [o.awardLabel || name, o.venue + " " + o.year]));          // (the same kind at another venue: one chip, both named)
    } else lines.push(t("tipMarkAuthor", [mark.text]));
    return h("span", { class: "rr-chip rr-chip-mark rr-chip-mark-" + mark.group, dir: "auto", "data-mark": mark.kind, "data-group": mark.group, "data-source": mark.source,
      ...(MARK_TEXT[mark.kind] ? { "data-rr-label": MARK_TEXT[mark.kind] } : {}), title: lines.join("\n") }, name);
  }

  // A tracked profile (lib/history.js): the chip of a paper that was not there on the day the page is compared with, and the change of a paper's citation count, drawn
  // under the count. `since`: that day, in words.
  const newChip = (since) => h("span", { class: "rr-chip rr-chip-new", dir: "auto", title: t("changesSince", [since]) }, t("chipNew"));
  const signed = (n) => (n < 0 ? "\u2212" : n > 0 ? "+" : "") + B.dom.number(Math.abs(n));          // ("−2": the minus sign, as wide as the plus)
  const deltaMark = (delta, since) => h("span", { class: "rr-delta" + (delta < 0 ? " rr-delta-down" : ""), dir: "ltr", title: t("changesSince", [since]) }, signed(delta));

  // A row's chips: a paper's awards of one kind at two venues are one chip (the same words twice say nothing), whose tooltip names both.
  function markChips(marks) {
    const out = [], first = new Map();
    for (const m of marks) {
      const at = m.source === "list" ? first.get(m.kind) : null;
      if (at) at.also = [...(at.also || []), m];
      else { const c = { ...m }; if (m.source === "list") first.set(m.kind, c); out.push(c); }
    }
    return out.map(markChip);
  }

  // The chips of a paper that the settings ask for: the ranks of its venue (as lib/venues.js resolves it) and its awards and talks
  function paperChips(prefs, venue, marks, note) {
    const { shown, hidden } = B.prefs.chipLists(prefs, venue);
    return [...shown.map((k) => tierChip(k, venue[k], B.data[k].meta.label, hidden.length ? { kind: hidden[0], info: venue[hidden[0]] } : null, note)), ...markChips(B.prefs.chipMarks(prefs, marks))];
  }

  // The chips at the end of an element, in place of those that are there. They stay together (they wrap to the next line as one) and start at the text's edge there: a real space before them, no margin.
  // Returns what holds them, null for none.
  function place(host, chips) {
    host.querySelectorAll(":scope > .rr-chips").forEach((n) => { const before = n.previousSibling; if (before && before.rrSpace) before.remove(); n.remove(); });
    if (!chips.length) return null;
    const space = document.createTextNode(" "), group = h("span", { class: "rr-chips" }, chips.flatMap((c, i) => (i ? [" ", c] : [c])));
    space.rrSpace = true;
    host.append(space, group);
    return group;
  }

  // The kind's name in the interface language, for counts ("Best paper 5 · Honorable mention 47")
  const kindName = (kind) => t(kind === "best-category" ? "mkCategory" : MARK_TEXT[kind] || "mkBest");

  B.chips = { tierChip, paperChips, place, ruleText, markChip, markChips, markLabel, kindName, newChip, deltaMark, signed };
})();
