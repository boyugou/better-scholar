// The ICORE conference-ranking export, read: shared by build-core.mjs (which writes data/core-2026.json from it) and
// check-data-fresh.mjs (which asks whether the ranks the extension uses are still the published ones).
//
// The export has no header row; columns are
//   id, title, acronym, source, rank, <Yes|No flag>, FoR1, FoR2, FoR3
// Only the letter ranks A*, A, B, C are kept (the portal also lists "National: …", "Unranked", "Australasian …", … which carry no
// international tier).

export const KEPT_RANKS = ["A*", "A", "B", "C"];

// Minimal RFC-4180 parser (quoted fields, "" escapes, embedded commas/newlines).
export function parseCsv(src) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// → { rows: how many lines the export has, venues: [{ acronym, name, rank, for }] in the order the data file keeps }
export function parseCore(text) {
  const rows = parseCsv(text), order = Object.fromEntries(KEPT_RANKS.map((r, i) => [r, i]));
  const venues = rows
    .filter((r) => r.length >= 5 && KEPT_RANKS.includes(r[4].trim()))
    .map((r) => ({
      acronym: r[2].trim(),
      name: r[1].trim().replace(/\s+/g, " "),
      rank: r[4].trim(),
      for: r[6] ? r[6].trim() : ""
    }))
    .sort((a, b) => order[a.rank] - order[b.rank] || a.acronym.localeCompare(b.acronym) || a.name.localeCompare(b.name));
  return { rows: rows.length, venues };
}

// What changed between two lists of venues, in words, one line a venue ([] when every name, acronym and rank is the same). The field-of-research
// code is not compared: nothing in the extension reads it.
export function coreChanges(before, after) {
  const key = (v) => v.acronym + "\u0001" + v.name, label = (v) => (v.acronym ? `${v.acronym} (${v.name})` : v.name);
  const old = new Map(before.map((v) => [key(v), v])), now = new Map(after.map((v) => [key(v), v]));
  const lines = [];
  for (const [k, v] of now) {
    const was = old.get(k);
    if (!was) lines.push(`${label(v)}: new or renamed, ${v.rank}`);
    else if (was.rank !== v.rank) lines.push(`${label(v)}: ${was.rank}, now ${v.rank}`);
  }
  for (const [k, v] of old) if (!now.has(k)) lines.push(`${label(v)}: no longer in the list under this name (was ${v.rank})`);
  return lines;
}
