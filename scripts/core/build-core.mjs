#!/usr/bin/env node
// Convert the ICORE conference-ranking export into data/core-2026.json.
//
//   curl -s -o core.csv 'https://portal.core.edu.au/conf-ranks/?search=&by=all&source=ICORE2026&sort=atitle&page=1&do=Export'
//   node scripts/core/build-core.mjs core.csv
//
// (the export's columns, and which of its ranks are kept: parse-core.mjs)
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { KEPT_RANKS, parseCore } from "./parse-core.mjs";

const input = process.argv[2];
if (!input) {
  console.error("usage: build-core.mjs <core.csv>");
  process.exit(1);
}
const raw = readFileSync(input);
const { rows, venues } = parseCore(raw.toString("utf8"));

const counts = { total: venues.length };
for (const r of KEPT_RANKS) counts[r] = venues.filter((v) => v.rank === r).length;

const out = {
  meta: {
    title: "ICORE 2026 conference rankings (CORE, Australasian Computing Research and Education Association)",
    edition: "ICORE2026",
    portal: "https://portal.core.edu.au/conf-ranks/",
    exportUrl: "https://portal.core.edu.au/conf-ranks/?search=&by=all&source=ICORE2026&sort=atitle&page=1&do=Export",
    csvSha256: createHash("sha256").update(raw).digest("hex"),
    csvRows: rows,
    keptRanks: KEPT_RANKS,
    counts
  },
  venues
};
const dest = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "core-2026.json");
const body = [
  "{",
  ' "meta": ' + JSON.stringify(out.meta, null, 1).replace(/\n/g, "\n "),
  ' ,"venues": [',
  ...venues.map((v, i) => "  " + JSON.stringify(v) + (i < venues.length - 1 ? "," : "")),
  " ]",
  "}"
].join("\n");
writeFileSync(dest, body + "\n");
console.log(`wrote ${dest}`, counts);
