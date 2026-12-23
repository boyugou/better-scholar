// lib/analysis.js: a paper whose printed author line holds the owner's initials twice ("J Lee, A Smith, J Lee"). The line alone cannot say which entry is the
// owner, so no role is given; the paper's own page prints the full names, and "Read full lists" settles it.
const test = require("node:test");
const assert = require("node:assert/strict");
const analysis = require("../src/lib/analysis.js");

const resolver = { resolve: () => ({ ccf: null, core: null }) };
const owner = { name: "Jiwon Lee" };
const row = (authorsText, authors, title = "A Study of Things") => analysis.analyzeRow({ title, authorsText, venueText: "" },
  { owner, resolver, resolved: authors ? { authors, t: analysis.titleSig(title) } : null });

test("initials that fit two authors at places of different roles: no role, and the paper's page is worth reading", () => {
  const a = row("J Lee, A Smith, J Lee");
  assert.deepEqual([a.status, a.role, a.ambiguous], ["found", "middle", true]);
  assert.equal(analysis.isHighlighted(a, { first: true, last: true }), false, "a role that is not certain is not coloured");
  assert.equal(analysis.needsDetail(a), true);
});

test("the full names of the paper's page say which one is the owner", () => {
  const last = row("J Lee, A Smith, J Lee", "Jaehoon Lee, Adam Smith, Jiwon Lee");
  assert.deepEqual([last.role, last.index, last.ambiguous, last.fromDetail], ["last", 2, false, true]);
  const first = row("J Lee, A Smith, J Lee", "Jiwon Lee, Adam Smith, Jaehoon Lee");
  assert.deepEqual([first.role, first.index, first.ambiguous], ["first", 0, false]);
  assert.equal(analysis.needsDetail(last), false);
});

test("a page that prints the same initials settles nothing, and is not asked again", () => {
  const a = row("J Lee, A Smith, J Lee", "J Lee, A Smith, J Lee");
  assert.deepEqual([a.role, a.ambiguous, a.fromDetail], ["middle", true, true]);
  assert.equal(analysis.needsDetail(a), false, "read once: the button does not offer the paper for ever");
});

test("details saved for another title are not used", () => {
  const a = analysis.analyzeRow({ title: "Another Paper", authorsText: "J Lee, A Smith, J Lee", venueText: "" },
    { owner, resolver, resolved: { authors: "Jiwon Lee, Adam Smith, Jaehoon Lee", t: analysis.titleSig("A Study of Things") } });
  assert.deepEqual([a.role, a.ambiguous, a.fromDetail], ["middle", true, false]);
});

test("needsDetail is a plain yes or no: one certain entry, or an owner who is not in a whole list, needs no page", () => {
  assert.equal(analysis.needsDetail(row("J Lee, A Smith, B Chen")), false);
  assert.equal(analysis.needsDetail(row("A Smith, B Chen")), false);
  assert.equal(analysis.needsDetail({ status: "found", fromDetail: false }), false);
});
