#!/usr/bin/env node
// Is the bundled rank data still what the official sources publish?
//
//   node scripts/check-data-fresh.mjs
//
// Reads the two source addresses and checksums the data was built from (data/ccf-2026.json, data/core-2026.json),
// downloads both files again, and looks for a newer edition:
//   CCF   the PDF behind the catalogue's page: same file (sha-256)? and is the page still offering that very file, not a new one
//   CORE  the ICORE export: same file (sha-256), or else the same names, acronyms and ranks of the conferences the extension uses (the portal rewrites rows
//         it does not use: that is no reason to fail)? and does the portal's list of editions hold a newer one than the bundled one
// It only reads (two downloads and two pages); it changes nothing.
//
// Exit status: 0 current · 1 out of date, or a source that says the file is gone (404, 410: moved or removed; what changed and the commands to run are
// printed) · 2 a source could not be reached or would not answer (no answer, a 5xx, a 403 or other refusal — bot checks answer so —, a challenge page instead of
// the file: no verdict — the weekly workflow fails on it too, so that a check that can no longer reach its sources is noticed).
// The CCF's site has refused every automated request since 2026-11-23 (HTTP 403, not worked around), and a run that fails each week for that hides the one that
// fails for a change. So its refusal is a warning until GRACE days after CCF_SEEN, the day the catalogue was last seen to be the bundled one; then the run fails
// until somebody has opened the page in a browser and written the new day here.
// Run on a schedule by .github/workflows/data-fresh.yml.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coreChanges, parseCore } from "./core/parse-core.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f) => JSON.parse(readFileSync(join(repo, "data", f), "utf8"));
const ccf = data("ccf-2026.json").meta, { meta: core, venues: coreVenues } = data("core-2026.json");
const CCF_SEEN = "2026-11-16", GRACE = 120;
const problems = [], unreachable = [], notes = [], refused = [];

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
class Refused extends Error {}      // (a 401 or a 403)
class Gone extends Error {}       // the source says the file is gone (404, 410): a finding. A 403 or another refusal is a block, not a removal: no verdict
async function get(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120000), headers: { "user-agent": "rank-data-check/1.0 (compares two public files)" } });
      if (res.status === 404 || res.status === 410) throw new Gone(`${url}: HTTP ${res.status}`);
      if (res.status === 401 || res.status === 403) throw new Refused(`${url}: HTTP ${res.status}`);          // (asked once: a refusal is an answer)
      if (!res.ok) throw new Error("HTTP " + res.status);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e instanceof Gone || e instanceof Refused) throw e;
      last = e; await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  throw new Error(`${url}: ${last && last.message}`);
}
const report = (what, e) => (e instanceof Gone ? problems : unreachable).push(`${what}: ${e.message}`);


// ---- CCF
try {
  const pdf = await get(ccf.pdfUrl);
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") unreachable.push(`CCF file: ${ccf.pdfUrl} answered, but not with a PDF (a challenge or an error page?): no verdict`);
  else if (sha(pdf) !== ccf.pdfSha256) problems.push(`CCF: the file at ${ccf.pdfUrl} has changed (sha-256 ${sha(pdf)}, the data was built from ${ccf.pdfSha256}). Re-extract it: see "Regenerate" under CCF in data/README.md.`);
  else notes.push("CCF: the catalogue file is the one the data was built from.");
} catch (e) { if (e instanceof Refused) refused.push(`CCF file: ${e.message}`); else report("CCF file", e); }
try {
  const page = (await get(ccf.indexPage)).toString("utf8");
  const links = [...page.matchAll(/<a[^>]*href="([^"]*download\?ID=[^"]+)"[^>]*title="([^"]*)"/g)].filter((m) => /推荐国际学术会议和期刊目录/.test(m[2]));
  if (!links.length) problems.push(`CCF: ${ccf.indexPage} no longer links a catalogue file (the page changed): check by hand.`);
  else if (!links.some((m) => m[1] === ccf.pdfUrl)) problems.push(`CCF: ${ccf.indexPage} now offers ${links.map((m) => `“${m[2]}” (${m[1]})`).join(", ")}, not the file the data was built from: a new edition, probably.`);
  else if (links.some((m) => m[1] !== ccf.pdfUrl)) problems.push(`CCF: ${ccf.indexPage} offers another catalogue file next to the one the data was built from (${links.filter((m) => m[1] !== ccf.pdfUrl).map((m) => `“${m[2]}” (${m[1]})`).join(", ")}): a new edition, probably.`);
  else notes.push(`CCF: ${ccf.indexPage} still offers that file (“${links.find((m) => m[1] === ccf.pdfUrl)[2]}”) and no other.`);
} catch (e) { if (e instanceof Refused) refused.push(`CCF page: ${e.message}`); else report("CCF page", e); }

// ---- CORE
try {
  const csv = await get(core.exportUrl);
  if (/^\s*<(!doctype|html)/i.test(csv.subarray(0, 200).toString("utf8"))) unreachable.push(`CORE export: ${core.exportUrl} answered with a web page, not the export (a challenge or an error page?): no verdict`);
  else if (sha(csv) !== core.csvSha256) {
    const { venues } = parseCore(csv.toString("utf8")), changes = coreChanges(coreVenues, venues);
    if (!venues.length) unreachable.push(`CORE export: ${core.exportUrl} answered with something that holds no ranked conference (${csv.length} bytes): no verdict`);
    else if (changes.length) problems.push([`CORE: the ${core.edition} export changed ${changes.length} of the ranks the extension uses. Rebuild: see "CORE" in data/README.md.`, ...changes.slice(0, 20), ...(changes.length > 20 ? [`… and ${changes.length - 20} more`] : [])].join("\n       "));
    else notes.push(`CORE: the ${core.edition} export is another file now (sha-256 ${sha(csv)}), but the ${venues.length} conferences the extension uses have the same names, acronyms and ranks in it.`);
  } else notes.push(`CORE: the ${core.edition} export is the one the data was built from.`);
} catch (e) { report("CORE export", e); }
try {
  const page = (await get(core.portal)).toString("utf8");
  const editions = [...page.matchAll(/<option[^>]*value="((?:I?CORE|ERA)\d{4})"/g)].map((m) => m[1]);
  const year = (s) => parseInt(s.replace(/\D/g, ""), 10);
  const newer = editions.filter((e) => year(e) > year(core.edition));
  if (!editions.length) problems.push(`CORE: ${core.portal} lists no editions any more (the page changed): check by hand.`);
  else if (newer.length) problems.push(`CORE: ${core.portal} lists ${newer.join(", ")}, newer than the bundled ${core.edition}: a new edition.`);
  else notes.push(`CORE: no edition newer than ${core.edition} is listed (${editions.join(", ")}).`);
} catch (e) { report("CORE portal", e); }

if (refused.length) {
  const days = Math.floor((Date.now() - Date.parse(CCF_SEEN)) / 86400000);
  if (days > GRACE) unreachable.push(...refused, `CCF: last compared ${days} days ago (${CCF_SEEN}). Open ${ccf.indexPage} in a browser: is “${ccf.edition}” still the catalogue it offers? Then write today's date into CCF_SEEN in scripts/check-data-fresh.mjs.`);
  else {
    for (const r of refused) console.log("--   " + r);
    console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : "--   "}CCF: the site refuses this check. Last compared ${days} days ago (${CCF_SEEN}); from ${GRACE} days on this run fails until somebody has looked.`);
  }
}
for (const n of notes) console.log("ok   " + n);
for (const u of unreachable) console.log("??   " + u);
for (const p of problems) console.log("OLD  " + p);
if (problems.length) { console.log("\nThe bundled rank data is out of date."); process.exit(1); }
if (unreachable.length) { console.log("\nNo verdict: a source could not be reached."); process.exit(2); }
console.log(refused.length ? "\nThe bundled ICORE data is current; the CCF's could not be compared today." : "\nThe bundled rank data is current.");
