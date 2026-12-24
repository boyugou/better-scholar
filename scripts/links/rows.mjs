// The numbers of a volume's papers as data/links-2026.json writes them: the rows without a gap in ascending order, each as the distance of its first number from the last number before
// it, and after a colon how many more follow it: [100, 101, 102, 110] is "100:2,8".
export function writeRows(numbers) {
  const rows = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) { const r = rows.at(-1); if (r && n === r[1] + 1) r[1] = n; else rows.push([n, n]); }
  return writeRanges(rows);
}
export function writeRanges(rows) {
  let last = 0;
  return rows.map(([from, to]) => { const s = from - last + (to > from ? ":" + (to - from) : ""); last = to; return s; }).join(",");
}
export function readRows(text) {
  let last = 0;
  return text.split(",").filter(Boolean).map((s) => { const [gap, more = 0] = s.split(":").map(Number), from = last + gap; last = from + more; return [from, last]; });
}
