"use strict";
// The record of a tracked profile (lib/history.js): what is kept, what is compared, and what must not read as news.
const test = require("node:test");
const assert = require("node:assert/strict");
const history = require("../src/lib/history.js");

const rows = (o) => Object.entries(o).map(([id, citations]) => ({ id, citations }));
const visit = (rec, day, o, name = "A Author") => history.record(rec, { name, day, rows: rows(o) });
const totals = (rec, page, base) => history.totals([...history.compare(rec, page, base).values()]);
const plain = (o) => JSON.parse(JSON.stringify(o));

test("a point is kept only where a count changes, and a second look on a day replaces the first", () => {
  let rec = visit(null, 100, { a: 5, b: 0 });
  rec = visit(rec, 101, { a: 5, b: 0 });
  rec = visit(rec, 103, { a: 7, b: 0 });
  assert.deepEqual(plain(rec.papers), { a: [100, 5, 103, 7], b: [100, 0] });
  assert.deepEqual(rec.days, [100, 101, 103]);
  assert.deepEqual(rec.last, { day: 103, papers: 2, citations: 7, h: 1 });
  rec = visit(rec, 103, { a: 8, b: 1 });
  assert.deepEqual(plain(rec.papers), { a: [100, 5, 103, 8], b: [100, 0, 103, 1] });
  rec = visit(rec, 103, { a: 5, b: 1 });
  assert.deepEqual(plain(rec.papers), { a: [100, 5], b: [100, 0, 103, 1] }, "back to the count before: no point");
  assert.deepEqual(rec.days, [100, 101, 103]);
});

test("the count on a day is that of the last point up to it, and none before the paper was seen", () => {
  assert.equal(history.valueAt([100, 5, 103, 7], 99), null);
  assert.equal(history.valueAt([100, 5, 103, 7], 100), 5);
  assert.equal(history.valueAt([100, 5, 103, 7], 102), 5);
  assert.equal(history.valueAt([100, 5, 103, 7], 200), 7);
});

test("a visit compares with the last earlier day: opening the page again the same day keeps the changes", () => {
  let rec = visit(null, 100, { a: 5, b: 2 });
  assert.deepEqual(history.baselines(rec, 100), {}, "the first day has nothing to compare with");
  rec = visit(rec, 110, { a: 9, b: 2, c: 0 });
  assert.deepEqual(history.baselines(rec, 110), { visit: 100 });
  const page = rows({ a: 9, b: 2, c: 0 });
  assert.deepEqual([...history.compare(rec, page, 100)], [["a", { was: 5, now: 9 }], ["b", { was: 2, now: 2 }], ["c", { was: null, now: 0 }]]);
  const d = totals(rec, page, 100);
  assert.deepEqual([d.citations, d.changed, d.fresh], [4, 1, 1]);
  rec = visit(rec, 110, { a: 9, b: 2, c: 0 });
  assert.deepEqual(totals(rec, page, history.baselines(rec, 110).visit).citations, 4);
});

test("the citations of a new paper are no gain, a count that fell is a change of its own, and the sum is that of the rows", () => {
  const rec = visit(null, 100, { a: 10, b: 10 });
  const page = rows({ a: 13, b: 8, n: 500 }), d = totals(rec, page, 100);
  assert.deepEqual([d.citations, d.changed, d.fresh], [1, 2, 1]);
  assert.equal([...history.compare(rec, page, 100).values()].reduce((n, c) => n + history.delta(c), 0), d.citations);
});

test("a paper that went and came back is not new", () => {
  let rec = visit(null, 100, { a: 10, b: 4 });
  rec = visit(rec, 105, { a: 10 });
  assert.deepEqual(history.compare(rec, rows({ a: 10, b: 6 }), 105).get("b"), { was: 4, now: 6 });
  assert.equal(totals(rec, rows({ a: 10, b: 6 }), 105).fresh, 0);
});

test("the h-index then and now is of the papers on the page: a paper taken off the profile is no change of it", () => {
  const rec = visit(null, 100, { a: 3, b: 3, c: 2, gone: 3 });
  assert.deepEqual(totals(rec, rows({ a: 3, b: 3, c: 3 }), 100).h, { from: 2, to: 3 });
});

test("two entries of one paper count as one: their citations add up in the h-index then and now, and the pair is new only when both are", () => {
  const rec = visit(null, 100, { a: 5, b: 5, c: 5, d: 3, d2: 2, e: 2 });
  const c = history.compare(rec, rows({ a: 6, b: 6, c: 6, d: 4, d2: 2, e: 6, e2: 1, f: 0, f2: 1 }), 100);
  assert.deepEqual(history.totals([...c.values()]).h, { from: 3, to: 4 }, "each entry by itself");
  const merged = [c.get("a"), c.get("b"), c.get("c"), history.merge(c.get("d"), c.get("d2")), history.merge(c.get("e"), c.get("e2")), history.merge(c.get("f"), c.get("f2"))];
  assert.deepEqual(merged.slice(3), [{ was: 5, now: 6 }, { was: 2, now: 7 }, { was: null, now: 1 }]);
  assert.deepEqual(history.totals(merged), { citations: 3 + 1 + 5, changed: 5, fresh: 1, h: { from: 4, to: 5 } });
  assert.deepEqual(history.merge(null, { was: 1, now: 2 }), { was: 1, now: 2 }, "the first of a group");
});

test("the chosen period stands for as long as it says something of its own; else the one that compares with the same day, or the longest there is", () => {
  let rec = visit(visit(null, 20000, { a: 1 }), 20399, { a: 2 });
  assert.deepEqual(history.baselines(rec, 20400), { visit: 20399, month: 20000 }, "a year ago is the same visit as a month ago");
  assert.equal(history.periodFor(rec, 20400, "year"), "month", "the year-old counts, not yesterday's");
  assert.equal(history.periodFor(rec, 20400, "visit"), "visit");
  assert.equal(history.periodFor(rec, 20030, "year"), "visit", "nothing a year old: the oldest there is");
  rec = visit(visit(null, 1000, { a: 1 }), 1040, { a: 2 });
  assert.equal(history.periodFor(rec, 1041, "year"), "month");
  assert.equal(history.periodFor(rec, 1500, "month"), "visit", "a month ago is the last visit");
  assert.equal(history.periodFor(visit(null, 5, { a: 1 }), 5, "month"), null);
});

test("a longer period compares with the last visit at least that long ago, and is not offered when it would say the same", () => {
  let rec = visit(null, 1000, { a: 1 });
  rec = visit(rec, 1010, { a: 2 });
  assert.deepEqual(history.baselines(rec, 1015), { visit: 1010 });
  assert.deepEqual(history.baselines(rec, 1029), { visit: 1010 }, "29 days are no 30");
  assert.deepEqual(history.baselines(rec, 1030), { visit: 1010, month: 1000 });
  rec = visit(rec, 1036, { a: 3 });
  assert.deepEqual(history.baselines(rec, 1036), { visit: 1010, month: 1000 });
  assert.deepEqual(history.baselines(rec, 1400), { visit: 1036, year: 1010 }, "a month ago is the last visit: offered once");
  rec = visit(rec, 1399, { a: 9 });
  assert.deepEqual(history.baselines(rec, 1400), { visit: 1399, month: 1036, year: 1010 });
});

test("a clock that went back writes nothing over a later day", () => {
  const rec = visit(null, 200, { a: 5 });
  assert.deepEqual(plain(visit(rec, 150, { a: 1 })), plain(rec));
});

test("five years of daily visits stay small, and the days that stay keep their counts", () => {
  let rec = null;
  const truth = new Map();
  for (let day = 10000; day < 10000 + 5 * 365; day++) {
    const n = Math.floor((day - 10000) / 3);
    truth.set(day, n);
    rec = visit(rec, day, { a: n, b: 7 });
  }
  const today = 10000 + 5 * 365 - 1;
  assert.ok(rec.days.length < 150, rec.days.length + " days");
  assert.equal(rec.days[0], 10000, "the first day stays");
  assert.equal(rec.days[rec.days.length - 1], today);
  for (let back = 0; back <= 35; back++) assert.ok(rec.days.includes(today - back), "every day of five weeks: " + back);
  for (const d of rec.days) assert.equal(history.valueAt(rec.papers.a, d), truth.get(d), "day " + d);
  assert.deepEqual(plain(rec.papers.b), [10000, 7]);
  assert.ok(rec.papers.a.length <= 2 * rec.days.length);
  const { month, year } = history.baselines(rec, today);
  assert.ok(today - month >= 30 && today - month <= 31, "a month ago: " + (today - month));
  assert.ok(today - year >= 365 && today - year <= 365 + 31, "a year ago: " + (today - year));
});

test("a stored record that is damaged is read without what is wrong, and no record is none", () => {
  for (const bad of [null, undefined, 3, "x", {}, { v: 2, days: [] }, { v: 1 }]) assert.equal(history.normalize(bad), null);
  const rec = history.normalize({ v: 1, name: 5, days: [5, "x", 3, 3, -1], papers: { ok: [3, 1, 5, 2], odd: [3], back: [5, 1, 3, 2], neg: [3, -1], str: "no" }, last: { day: 3 } });
  assert.deepEqual(plain(rec), { v: 1, name: "", days: [3, 5], papers: { ok: [3, 1, 5, 2] }, last: null });
  // (ids are data: one that is a name of Object.prototype is a paper like any other)
  const odd = history.record(null, { name: "", day: 9, rows: [{ id: "constructor", citations: 1 }, { id: "__proto__", citations: 2 }] });
  assert.equal(totals(history.normalize(odd), rows({ toString: 4 }), 9).fresh, 1);
  assert.equal(history.valueAt(odd.papers.constructor, 9), 1);
});

test("rows with no id or no count are left out", () => {
  const rec = history.record(null, { name: "", day: 9, rows: [{ id: "", citations: 3 }, { id: "a", citations: NaN }, { id: "b", citations: 2 }] });
  assert.deepEqual(plain(rec.papers), { b: [9, 2] });
  assert.equal(rec.last.papers, 1);
});

test("a day is the person's own calendar day", () => {
  const at = new Date(2026, 11, 22, 0, 5), late = new Date(2026, 11, 22, 23, 55), next = new Date(2026, 11, 23, 0, 5);
  assert.equal(history.dayOf(at), history.dayOf(late));
  assert.equal(history.dayOf(next), history.dayOf(at) + 1);
  assert.equal(history.dateOf(history.dayOf(at)).toISOString().slice(0, 10), "2026-12-22");
});

test("two records of one profile become one: the days of both, each with its own counts; on a day both have, this device's", () => {
  let mine = visit(null, 100, { a: 5, b: 1 }, "Mine");
  mine = visit(visit(mine, 110, { a: 9, b: 1 }, "Mine"), 120, { a: 12, b: 2, c: 0 }, "Mine");
  let other = visit(null, 90, { a: 3 }, "Other");
  other = visit(visit(other, 110, { a: 8, b: 1 }, "Other"), 115, { a: 10, b: 1 }, "Other");
  const both = history.combine(mine, other, 130);
  assert.deepEqual(both.days, [90, 100, 110, 115, 120]);
  assert.deepEqual(plain(both.papers), { a: [90, 3, 100, 5, 110, 9, 115, 10, 120, 12], b: [100, 1, 120, 2], c: [120, 0] });
  assert.equal(both.name, "Mine");
  assert.deepEqual(both.last, mine.last);
  assert.deepEqual(totals(both, rows({ a: 12, b: 2, c: 0 }), 90), { citations: 9, changed: 1, fresh: 2, h: { from: 1, to: 2 } }, "the older day of the other record can be compared with");
  // the same file read twice, or a record with itself, changes nothing
  assert.deepEqual(plain(history.combine(both, other, 130)), plain(both));
  assert.deepEqual(plain(history.combine(mine, mine, 130)), plain(mine));
  // one of them alone
  assert.deepEqual(plain(history.combine(null, other, 130)), plain(other));
  assert.deepEqual(plain(history.combine(mine, null, 130)), plain(mine));
  assert.equal(history.combine(null, null, 130), null);
  // a newer file: its last visit is the last one
  assert.deepEqual(history.combine(other, mine, 130).last, mine.last);
});

test("a day that has not come is not taken from a file: every later visit would be refused for it", () => {
  const other = visit(visit(null, 90, { a: 3 }), 99999, { a: 900 });
  const got = history.combine(null, other, 130);
  assert.deepEqual([got.days, plain(got.papers), got.last], [[90], { a: [90, 3] }, { day: 90, papers: 1, citations: 3, h: 1 }], "the last totals are those of the last day that stays");
  assert.deepEqual(visit(got, 131, { a: 4 }).days, [90, 131]);
  assert.deepEqual(plain(history.combine(null, visit(null, 99999, { a: 1 }), 130)), { v: 1, name: "A Author", days: [], papers: {}, last: null }, "tracked, with no visit yet");
  // it is tomorrow already further east: a file saved there today is not refused here
  assert.deepEqual(history.combine(null, visit(null, 131, { a: 1 }), 130).days, [131]);
});

test("no day of this device is lost to a file, not even one after today (a visit recorded further east)", () => {
  const mine = visit(visit(null, 100, { a: 1 }), 113, { a: 5 }), got = history.combine(mine, visit(null, 90, { a: 0 }), 109);
  assert.deepEqual([got.days, plain(got.papers), got.last], [[90, 100, 113], { a: [90, 0, 100, 1, 113, 5] }, mine.last]);
});

test("a file with any number of days and papers is read in little time", () => {
  const days = Array.from({ length: 20000 }, (_, i) => i + 1), papers = Object.fromEntries(Array.from({ length: 14000 }, (_, i) => ["p" + i, [1, 1]]));
  const from = Date.now(), got = history.combine(visit(null, 20000, { p1: 4 }), { v: 1, name: "", days: [...days, 90000, 99999], papers, last: null }, 20001);
  assert.ok(got.days.length < 1000 && got.days[got.days.length - 1] === 20000, got.days.length + " days");
  assert.equal(history.valueAt(got.papers.p1, 20000), 4);
  assert.ok(Date.now() - from < 20000, Date.now() - from + " ms (half a minute when every day was compared before the thinning)");
});

test("a long record from a file is thinned like one made here", () => {
  let other = null;
  for (let d = 1000; d < 1900; d++) other = { v: 1, name: "", days: [...((other && other.days) || []), d], papers: { a: [1000, 1] }, last: null };
  const got = history.combine(null, other, 1899);
  assert.ok(got.days.length < 110, got.days.length + " days");
  assert.deepEqual([got.days[0], got.days[got.days.length - 1]], [1000, 1899]);
});

test("the file of the records: what is saved reads back, and anything else is no such file", () => {
  const a = visit(null, 100, { x: 5 }, "A Author"), text = history.toFile({ AAAAAAAAAAAJ: a, "b-_9": visit(null, 7, { constructor: 1 }) });
  assert.deepEqual(plain(history.fromFile(text)), [["AAAAAAAAAAAJ", plain(a)], ["b-_9", plain(visit(null, 7, { constructor: 1 }))]]);
  for (const bad of ["", "{", "null", "[]", "{}", '{"panel":{}}', '{"better-scholar-tracked":2,"profiles":{}}', '{"better-scholar-tracked":1}', '{"better-scholar-tracked":1,"profiles":7}']) assert.equal(history.fromFile(bad), null, bad);
  assert.deepEqual(history.fromFile(JSON.stringify({ "better-scholar-tracked": 1, profiles: { "a:b": a, "": a, ok: { v: 2 }, no: 7 } })), [], "an id that is none, a record that is none");
  // tracked, and never yet seen whole: a record like the others
  const bare = { v: 1, name: "New", days: [], papers: {}, last: null };
  assert.deepEqual(plain(history.fromFile(history.toFile({ NEW: bare }))), [["NEW", bare]]);
  assert.deepEqual(plain(history.combine(null, bare, 130)), bare);
  assert.deepEqual(plain(history.combine(a, bare, 130)), plain(a));
});
