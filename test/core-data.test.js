"use strict";
// The ICORE export: how it is read (scripts/core/parse-core.mjs), and when the weekly freshness check calls the bundled ranks out of date.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const load = () => import("../scripts/core/parse-core.mjs");
const EXPORT = [
  '10," Conference on Things, and Others",CTO,ICORE2026,A*,Yes,4601,4602,',
  '11,Second Conference,SEC,ICORE2026,B,Yes,4603,,',
  '12,"The ""Quoted"" Workshop",TQW,ICORE2026,C,No,4604,,',
  '13,A National One,ANO,ICORE2026,National: USA,Yes,4605,,',
  "14,Not Ranked,NR,ICORE2026,Unranked,Yes,46,,"
].join("\r\n") + "\r\n";

test("the ICORE export: letter ranks only, quoted fields read, best rank first", async () => {
  const { parseCore } = await load();
  const { rows, venues } = parseCore(EXPORT);
  assert.equal(rows, 5);
  assert.deepEqual(venues, [
    { acronym: "CTO", name: "Conference on Things, and Others", rank: "A*", for: "4601" },
    { acronym: "SEC", name: "Second Conference", rank: "B", for: "4603" },
    { acronym: "TQW", name: 'The "Quoted" Workshop', rank: "C", for: "4604" }
  ]);
  assert.deepEqual(parseCore("").venues, []);
});

test("the ICORE export: another file with the same ranks is no change; a moved, new, renamed or dropped conference is", async () => {
  const { parseCore, coreChanges } = await load();
  const before = parseCore(EXPORT).venues;
  // (the portal rewrote a row the extension does not use, and a field-of-research code: other bytes, the same ranks)
  assert.deepEqual(coreChanges(before, parseCore(EXPORT.replace("National: USA", "Unranked").replace("4603", "4699")).venues), []);
  assert.deepEqual(coreChanges(before, parseCore(EXPORT.replace("ICORE2026,B", "ICORE2026,A")).venues), ["SEC (Second Conference): B, now A"]);
  assert.deepEqual(coreChanges(before, parseCore(EXPORT.replace("Second Conference", "Second Conference Renamed")).venues),
    ["SEC (Second Conference Renamed): new or renamed, B", "SEC (Second Conference): no longer in the list under this name (was B)"]);
  assert.equal(coreChanges(before, []).length, 3);
});

test("the bundled CORE data has no two rows of one acronym and name (the freshness check tells rows apart by them)", () => {
  const { venues } = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "core-2026.json"), "utf8"));
  assert.equal(new Set(venues.map((v) => v.acronym + "\u0001" + v.name)).size, venues.length);
});
