// What changed on a profile since an earlier visit: the citation counts of its papers, kept day by day, and the comparison with an earlier day.
//
// Pure (no DOM, no chrome.*): the record goes in and out of chrome.storage.local through content/store.js, and only for the profiles the person asked to track.
//
// The record of a profile:
//   { v: 1, name, days: [day, …], papers: { <paper id>: [day, citations, day, citations, …] }, last: { day, papers, citations, h } }
// A day is a whole number, the days since 1970-01-01 of the person's own calendar. `days` are the days the whole list was seen. A paper has a point only where its
// count differs from the point before, so its count on any day is that of the last point up to that day, and its first point is the day it was first seen.
// Everything else — what was gained, which papers are new, an earlier h-index — is worked out from these points; `last` repeats the newest totals for a list of
// profiles that should not have to read every paper.
(function (root, factory) {
  const node = typeof require === "function" && typeof module === "object";
  const api = factory(node ? require("./metrics.js") : root.RolesRanks.metrics);
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).history = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (metrics) {
  "use strict";

  const DAY = 86400000;
  // The periods the panel can compare with: the last visit on an earlier day, or the last visit at least so many days ago
  const PERIODS = { visit: 1, month: 30, year: 365 };
  // Every day of the last five weeks is kept, then one a week for a year, then one a month (and the first day for good), so that a record stays small
  const DAILY = 35, WEEKLY = 365;

  const count = (n) => Number.isInteger(n) && n >= 0;
  const isDay = (n) => Number.isInteger(n) && n > 0 && n < 100000;

  // The person's calendar day of a moment, and a Date (at midnight UTC: format it with timeZone "UTC") for a day
  const dayOf = (date) => Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / DAY);
  const dateOf = (day) => new Date(day * DAY);

  // A stored record made safe to use: null when it is none. What is not well formed is left out (a series that does not go forward in time, a count below zero).
  function normalize(raw) {
    if (!raw || typeof raw !== "object" || raw.v !== 1 || !Array.isArray(raw.days)) return null;
    const days = [...new Set(raw.days.filter(isDay))].sort((a, b) => a - b);
    const papers = Object.create(null);
    for (const [id, s] of Object.entries(raw.papers && typeof raw.papers === "object" ? raw.papers : {})) {
      if (!Array.isArray(s) || !s.length || s.length % 2) continue;
      let fine = true;
      for (let i = 0; i < s.length && fine; i += 2) fine = isDay(s[i]) && count(s[i + 1]) && (i === 0 || s[i] > s[i - 2]);
      if (fine) papers[id] = s.slice();
    }
    const l = raw.last, last = l && isDay(l.day) && count(l.papers) && count(l.citations) && count(l.h) ? { day: l.day, papers: l.papers, citations: l.citations, h: l.h } : null;
    return { v: 1, name: typeof raw.name === "string" ? raw.name.slice(0, 200) : "", days, papers, last };
  }

  // The count of a series on a day; null before the paper was first seen
  function valueAt(series, day) {
    let v = null;
    for (let i = 0; i < series.length && series[i] <= day; i += 2) v = series[i + 1];
    return v;
  }

  // The days a record keeps, of the days it has
  function keptDays(days, today) {
    const kept = [];
    let slot = null;
    days.forEach((d, i) => {
      const age = today - d;
      if (i === 0 || i === days.length - 1 || age <= DAILY) { kept.push(d); slot = null; return; }
      // (the latest day of each week or month stands for it: the days come in order, so a later one of the same slot takes its place)
      const s = age <= WEEKLY ? "w" + Math.floor(d / 7) : "m" + Math.floor(d / 30);
      if (s === slot) kept[kept.length - 1] = d; else kept.push(d);
      slot = s;
    });
    return kept;
  }

  // A point of a day that goes moves to the next day that stays: the counts on the days that stay do not change
  function thin(rec, today) {
    const days = keptDays(rec.days, today);
    if (days.length === rec.days.length) return rec;
    const papers = Object.create(null);
    for (const [id, s] of Object.entries(rec.papers)) {
      const out = [];
      let k = 0;
      for (let i = 0; i < s.length; i += 2) {
        while (k < days.length - 1 && days[k] < s[i]) k++;
        const d = Math.max(days[k], s[i]);
        if (out.length && out[out.length - 2] === d) out[out.length - 1] = s[i + 1]; else out.push(d, s[i + 1]);
      }
      papers[id] = squeeze(out);
    }
    return { ...rec, days, papers };
  }
  // (two points in a row of one count are one)
  const squeeze = (s) => { const out = []; for (let i = 0; i < s.length; i += 2) if (!out.length || out[out.length - 1] !== s[i + 1]) out.push(s[i], s[i + 1]); return out; };

  // The record with what the page shows today: `rows` is the whole list, [{ id, citations }]. A second look on the same day replaces the first. A paper that is not
  // on the page keeps its points (Scholar drops a paper and brings it back: it is not new then).
  function record(prev, { name, day, rows }) {
    const old = normalize(prev) || { v: 1, name: "", days: [], papers: Object.create(null), last: null };
    const lastDay = old.days[old.days.length - 1];
    if (lastDay > day) return old;          // (the clock went back: nothing is written over a later day)
    const papers = Object.assign(Object.create(null), old.papers);
    const seen = rows.filter((r) => r.id && count(r.citations));
    for (const r of seen) {
      const s = (papers[r.id] || []).slice();
      if (s.length && s[s.length - 2] === day) s.splice(-2);
      if (!s.length || s[s.length - 1] !== r.citations) s.push(day, r.citations);
      papers[r.id] = s;
    }
    const counts = seen.map((r) => r.citations);
    return thin({
      v: 1, name: name || old.name, days: lastDay === day ? old.days : [...old.days, day], papers,
      last: { day, papers: seen.length, citations: counts.reduce((a, b) => a + b, 0), h: metrics.hIndex(counts) }
    }, day);
  }

  // Two records of one profile made into one (this device's and one read from a file): the days of both, and on each day the counts of the record that has it — on a day
  // both have, those of `mine`. Either may be missing; null when both are. Every day of `mine` stays. Of `other`, a day after tomorrow is left out, because nothing could be
  // written until it has passed (see `record`); tomorrow may be right, as it is today already further east.
  function combine(mine, other, today) {
    const here = normalize(mine), there = normalize(other);
    if (!here && !there) return null;
    // (each thinned first: a file may hold any number of days, and the work below is papers × days)
    const recs = [here, there && { ...there, days: there.days.filter((d) => d <= today + 1) }].filter(Boolean).map((r) => thin(r, today));
    const has = recs.map((r) => new Set(r.days)), papers = Object.create(null);
    const days = [...new Set(recs.flatMap((r) => r.days))].sort((a, b) => a - b), end = days[days.length - 1];
    const holds = recs.map((r, i) => days.map((d) => has[i].has(d)));
    for (const id of new Set(recs.flatMap((r) => Object.keys(r.papers)))) {
      const series = recs.map((r) => r.papers[id] || []), next = recs.map(() => 0), out = [];
      for (let k = 0; k < days.length; k++) {
        let v = null;          // (the first record that has the day and has seen the paper by then)
        for (let i = 0; i < series.length; i++) {
          while (next[i] < series[i].length && series[i][next[i]] <= days[k]) next[i] += 2;
          if (v === null && holds[i][k] && next[i]) v = series[i][next[i] - 1];
        }
        if (v !== null && (!out.length || out[out.length - 1] !== v)) out.push(days[k], v);
      }
      if (out.length) papers[id] = out;
    }
    const newest = recs.find((r) => r.last && r.last.day === end);
    return thin({ v: 1, name: (recs.find((r) => r.name) || recs[0]).name, days, papers, last: newest ? newest.last : days.length ? totalsOn(papers, end) : null }, today);
  }
  // (the last totals worked out from the points, for a record whose own were of a day left out)
  function totalsOn(papers, day) {
    const counts = Object.values(papers).map((s) => valueAt(s, day)).filter((n) => n !== null);
    return { day, papers: counts.length, citations: counts.reduce((a, b) => a + b, 0), h: metrics.hIndex(counts) };
  }

  // The file the records are saved to and read from: { "better-scholar-tracked": 1, profiles: { <profile id>: record } }
  const FILE = "better-scholar-tracked";
  const toFile = (profiles) => JSON.stringify({ [FILE]: 1, profiles });
  // → [[id, record], …] of the text of such a file (a profile tracked but not yet seen whole has no day, and is one of them); null when it is no such file
  function fromFile(text) {
    let raw = null;
    try { raw = JSON.parse(text); } catch (e) { return null; }
    if (!raw || typeof raw !== "object" || raw[FILE] !== 1 || !raw.profiles || typeof raw.profiles !== "object") return null;
    return Object.entries(raw.profiles).filter(([id]) => /^[\w-]{1,64}$/.test(id)).map(([id, r]) => [id, normalize(r)]).filter(([, r]) => r);
  }

  // The day each period compares with, for the periods that have one: { visit: day, month: day, … }. Two periods that would compare with the same day are one (the
  // first), and a profile first seen today has none.
  const dayBack = (rec, day) => rec.days.filter((d) => d <= day).pop();
  function baselines(rec, today) {
    const out = {}, used = new Set();
    for (const [period, back] of Object.entries(PERIODS)) {
      const day = dayBack(rec, today - back);
      if (day !== undefined && !used.has(day)) { out[period] = day; used.add(day); }
    }
    return out;
  }
  // The period to show when the person chose `wanted`: that one, or the one offered in its place because it compares with the same day, or the longest there is
  function periodFor(rec, today, wanted) {
    const bases = baselines(rec, today), offered = Object.keys(bases);
    if (offered.includes(wanted)) return wanted;
    const day = dayBack(rec, today - (PERIODS[wanted] || 1));
    return offered.find((p) => bases[p] === day) || offered[offered.length - 1] || null;
  }

  // Each paper of the page against the record's day `base`: Map id → { was, now } (`was` null: not there then, a new paper). A paper taken off the profile is no change.
  function compare(rec, rows, base) {
    const papers = new Map();
    for (const r of rows) {
      if (!r.id || !count(r.citations)) continue;
      const s = rec.papers[r.id];
      papers.set(r.id, { was: s ? valueAt(s, base) : null, now: r.citations });
    }
    return papers;
  }
  // Two entries of one paper (a profile that lists it twice) are one: their counts add up, and it is new only when both are
  const merge = (a, b) => (!a ? b : { was: a.was === null && b.was === null ? null : (a.was || 0) + (b.was || 0), now: a.now + b.now });
  const isFresh = (c) => c.was === null;
  const delta = (c) => (c.was === null ? 0 : c.now - c.was);
  // The sums over some papers: the citations gained by those that were there, how many changed, how many are new, and their h-index then and now
  function totals(changes) {
    const there = changes.filter((c) => !isFresh(c));
    return {
      citations: there.reduce((n, c) => n + delta(c), 0), changed: there.filter(delta).length, fresh: changes.length - there.length,
      h: { from: metrics.hIndex(there.map((c) => c.was)), to: metrics.hIndex(changes.map((c) => c.now)) }
    };
  }

  return { PERIODS, dayOf, dateOf, normalize, valueAt, record, combine, toFile, fromFile, baselines, periodFor, compare, merge, isFresh, delta, totals };
});
