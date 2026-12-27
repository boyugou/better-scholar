#!/usr/bin/env node
// End-to-end test of Google Scholar's pages beside the profile: the real extension in Chromium on local stand-ins for a page of search results, with the source lines, the addresses
// and the citations Scholar really prints (seen on 2026-12-22), and for Scholar Metrics and a paper's own page (markup of 2026-12-23).
//
//   node test/e2e/results.mjs          (or: node scripts/check.mjs results)
//   node test/e2e/results.mjs --picture assets/search-results.png     no test: the README's picture, of made-up papers (PICTURE below)
//
// Needs Playwright and a Chromium build, as test/e2e/run.mjs does (see find-browser.mjs); without them it prints a notice and exits 0.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { pw, chromiumPath, inEnglish, ENGLISH_ARGS } = await import("./find-browser.mjs");
if (!pw || !chromiumPath) {
  console.log("e2e skipped: Playwright or a Chromium build was not found (set PLAYWRIGHT_PATH / CHROMIUM_PATH).");
  process.exit(0);
}

// ---- the page -------------------------------------------------------------------------------------------------------------------------------
// id, title, authors, "venue, year - publisher", address, Scholar's MLA line in three pieces (null: a request for it fails the test)
const N = "\u00a0", E = N + "…";
const RESULTS = [
  ["gnn1", "The graph neural network model", `F Scarselli, M Gori, AC Tsoi${E}`, `…${N}on neural networks, 2008 - persagen.com`, "https://persagen.com/files/misc/scarselli2009graph.pdf",
    ['Scarselli, Franco, et al. "The graph neural network model." ', "IEEE transactions on neural networks", " 20.1 (2008): 61-80."]],
  ["tidb", "TiDB: a Raft-based HTAP database", `D Huang, Q Liu, Q Cui, Z Fang, X Ma${E}`, `Proceedings of the${E}, 2020 - pages.cs.wisc.edu`, "https://pages.cs.wisc.edu/~yxy/cs764-f20/papers/tidb.pdf",
    ['Huang, Dongxu, et al. "TiDB: a Raft-based HTAP database." ', "Proceedings of the VLDB Endowment", " 13.12 (2020): 3072-3084."]],
  ["sigmod", "CockroachDB: The resilient geo-distributed SQL database", `R Taft, I Sharif, A Matei, N VanBenschoten${E}`, `Proceedings of the${E}, 2020 - dl.acm.org`, "https://dl.acm.org/doi/abs/10.1145/3318464.3386134", null],
  ["ndss", "HFL: Hybrid fuzzing on the linux kernel", "K Kim, DR Jeong, CH Kim, Y Jang, I Shin, B Lee", "NDSS, 2020 - lifeasageek.github.io", "https://lifeasageek.github.io/papers/kim-hfl.pdf", null],
  ["findings", "Towards reasoning in large language models: A survey", "J Huang, KCC Chang", `Findings of the association for${E}, 2023 - aclanthology.org`, "https://aclanthology.org/2023.findings-acl.67/", null],
  ["arxiv", "How powerful are graph neural networks?", "K Xu, W Hu, J Leskovec, S Jegelka", "arXiv preprint arXiv:1810.00826, 2018 - arxiv.org", "https://arxiv.org/abs/1810.00826", null],
  ["natrev", "Graph neural networks", `G Corso, H Stark, S Jegelka, T Jaakkola${E}`, `Nature Reviews${E}, 2024 - repository.example.edu`, "https://repository.example.edu/handle/1/294",
    ['Corso, Gabriele, et al. "Graph neural networks." ', "Nature Reviews Methods Primers", " 4.1 (2024): 17."]],
  // (the address says a publisher none of whose journals is on a list: a cut name, and no button)
  ["natmeth", "A method paper", "A Author, B Writer", `Nature${E}, 2021 - nature.com`, "https://www.nature.com/articles/s41586-021-03819-2", null],
  ["resnet", "Deep residual learning for image recognition", "K He, X Zhang, S Ren, J Sun", `Proceedings of the IEEE${E}, 2016 - openaccess.thecvf.com`, "http://openaccess.thecvf.com/content_cvpr_2016/html/He_Deep_Residual_Learning_CVPR_2016_paper.html", null],
  ["sensors", "A sensor paper with its whole venue", "A Author, B Writer", "Sensors, 2025 - mdpi.com", "https://www.mdpi.com/1424-8220/25/19/6025", ['Author, A., and B. Writer. "A sensor paper with its whole venue." ', "Sensors", " 25.19 (2025): 6025."]],
  // a result with no address: a citation Scholar found in another paper
  ["cite1", "Statistical learning theory", "V Vapnik", "1998 - Wiley", "", null]
];
// Two papers of one title, on a page of their own
const TWINS = [
  ["twin1", "Graph neural networks", `G Corso, H Stark, S Jegelka${E}`, `Nature Reviews${E}, 2024 - repository.example.edu`, "https://repository.example.edu/handle/1/294", ['Corso, Gabriele, et al. "Graph neural networks." ', "Nature Reviews Methods Primers", " 4.1 (2024): 17."]],
  ["twin2", "Graph neural networks", `N Haddad, S Virtanen${E}`, `IEEE Transactions on${E}, 2022 - example.edu`, "https://example.edu/papers/gnn.pdf", ['Haddad, Noor, et al. "Graph neural networks." ', "IEEE Transactions on Mobile Computing", " 21.4 (2022): 1201-1214."]]
];
// The README's picture: made-up papers and people at real venues, one for each way a rank is found and one of each kind of result without one
const PICTURE = [
  ["p1", "Joins that survive a slow disk", `E Lindqvist, M Okafor, T Brandt${E}`, `Proceedings of the${E}, 2020 - dl.acm.org`, "https://dl.acm.org/doi/abs/10.1145/3318464.9990001", null],
  ["p2", "Small models that read long documents", `R Castellanos, J Whitfield${E}`, `Proceedings of the 58th${E}, 2020 - aclanthology.org`, "https://aclanthology.org/2020.acl-main.9999/", null],
  ["p3", "Learning to route packets from ten examples", `N Haddad, S Virtanen, L Moreau${E}`, `IEEE Transactions on${E}, 2022 - example.edu`, "https://example.edu/papers/route.pdf",
    ['Haddad, Noor, et al. "Learning to route packets from ten examples." ', "IEEE Transactions on Mobile Computing", " 21.4 (2022): 1201-1214."]],
  ["p4", "Finding races in drivers without their source", "P Novak, A Silva", "NDSS, 2021 - ndss-symposium.org", "https://www.ndss-symposium.org/wp-content/uploads/races.pdf", null],
  ["p5", "Notes on caching in the browser", "K Aaltonen, D Mbeki", "arXiv preprint arXiv:2105.99999, 2021 - arxiv.org", "https://arxiv.org/abs/2105.99999", null]
];
const picture = process.argv.includes("--picture") ? path.resolve(process.argv[process.argv.indexOf("--picture") + 1] || "search-results.png") : null;
// One paper alone, as a search for its whole title shows it (seen on 2026-12-23): the source line is there twice, and only the one with the whole venue is seen
const ALONE = [["htap", "HTAP databases: What is new and what is next", "G Li, C Zhang", `Proceedings of the 2022 International Conference on${E}, 2022 - example.edu`, "https://example.edu/htap.pdf", null, "Proceedings of the 2022 International Conference on Management of Data, 2022"],
  ["cot", "Chain-of-thought prompting elicits reasoning in large language models", `J Wei, X Wang, D Schuurmans${E}`, `Advances in neural${E}, 2022 - example.edu`, "https://example.edu/cot.pdf", null, "Advances in neural information processing systems, 2022"],
  ["wacv", "A paper of a conference that one list has", `A Author, B Writer${E}`, `Proceedings of the IEEE${E}, 2021 - example.edu`, "https://example.edu/papers/wacv.pdf",
    ['Author, Ann, and B. Writer. "A paper of a conference that one list has." ', "Proceedings of the IEEE/CVF winter conference on applications of computer vision", ". 2021."]]];
// Entries without Scholar's id, as a paper that the person added to My library by hand may be: nothing can be asked about them
const NO_ID = [["", "A paper whose venue is cut", `A Author, B Writer${E}`, `Proceedings of the${E}, 2020 - example.edu`, "https://example.edu/papers/cut.pdf", null],
  ["", "A paper whose address tells the venue", `A Author, B Writer${E}`, `Proceedings of the${E}, 2020 - dl.acm.org`, "https://dl.acm.org/doi/abs/10.1145/3318464.9990002", null],
  ["", "A paper with its whole venue", "A Author, B Writer", "NDSS, 2020 - example.edu", "https://example.edu/papers/whole.pdf", null]];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const row = ([id, title, authors, rest, url, , whole]) => `<div class="gs_r gs_or gs_scl${whole ? " gs_fmar" : ""}" data-cid="${id}" data-did="${id}" data-lid="" data-aid="${id}" data-rp="0"><div class="gs_ri">
<h3 class="gs_rt" ontouchstart="">${url ? `<a id="${id}" href="${esc(url)}">${esc(title)}</a>` : `<span class="gs_ctu"><span class="gs_ct1">[BOOK]</span><span class="gs_ct2">[B]</span></span> <span id="${id}">${esc(title)}</span>`}</h3>
<div class="gs_a${whole ? " gs_fma_s" : ""}">${esc(authors)}${N}- ${esc(rest)}</div>${whole ? `<div class="gs_a gs_fma_p"><div class="gs_fmaa">${esc(authors)}</div>${esc(whole)}<span class="gs_pdot">•</span>example.edu</div>` : ""}<div class="gs_rs">A few lines of the abstract of the paper, as they are on the page.</div>
<div class="gs_fl gs_flb"><a href="javascript:void(0)" class="gs_or_sav gs_or_btn" role="button">Save</a> <a href="javascript:void(0)" class="gs_or_cit gs_or_btn gs_nph" role="button" aria-controls="gs_cit" aria-haspopup="true">Cite</a> <a href="/scholar?cites=1">Cited by 12345</a></div></div></div>`;
const mla = ([before, slanted, after], id) => `<div id="gs_citt"><table>${gbFirst ? `<tr><th scope="row" class="gs_cith">GB/T 7714</th><td><div tabindex="0" class="gs_citr">${esc(before.replace(/["”]/g, "").trim())}[J]. ${esc(slanted)}, 2020.</div></td></tr>` : ""}<tr><th scope="row" class="gs_cith">MLA</th><td><div tabindex="0" class="gs_citr">${esc(before)}<i>${esc(slanted)}</i>${esc(after)}</div></td></tr></table></div>${id ? `<div id="gs_citi"><a class="gs_citi" href="https://scholar.googleusercontent.com/scholar.bib?q=info:${id}:scholar.google.com/&amp;output=citation&amp;hl=en">BibTeX</a></div>` : ""}`;
let gbFirst = false;          // Scholar in Chinese: GB/T 7714, without anything slanted, stands before MLA
const page = (rows) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>graph neural networks - Google Scholar</title><style>
body{margin:0;font:13px/1.24 Arial,sans-serif;color:#222}#gs_ab{padding:12px 32px;color:#777;font-size:13px;border-bottom:1px solid #eee}#gs_res_ccl{padding:16px 32px;max-width:720px}
.gs_r{margin-bottom:22px}.gs_rt{font:400 17px/20px Arial;margin:0}.gs_rt a{color:#1a0dab;text-decoration:none}.gs_a{color:#006621;line-height:19px}.gs_fma_s.gs_a{display:none}@media(max-width:600px){.gs_fma_s.gs_a{display:block}.gs_fma_p{display:none}}.gs_fl a{color:#1a0dab;margin-right:12px;text-decoration:none}#gs_cit{position:fixed;right:0;top:0;width:380px;background:#fff}</style></head><body>
<div id="gs_ab"><div id="gs_ab_md"><div class="gs_ab_mdw">About 3,630,000 results (<b>0.05</b> sec)</div></div></div><div id="gs_res_ccl"><div id="gs_res_ccl_mid">${rows.map(row).join("\n")}</div></div><div id="gs_cit"></div>
<script>document.addEventListener("click", (e) => { const c = e.target.closest(".gs_or_cit"); if (!c) return; const id = c.closest("[data-cid]").dataset.cid;
fetch("/window?id=" + id).then((r) => r.text()).then((t) => { document.querySelector("#gs_cit").innerHTML = t; }); });</script></body></html>`;

// ---- Scholar Metrics and a paper's own page -------------------------------------------------------------------------------------------------------
const shell = (title, head, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{margin:0;font:13px/1.24 Arial,sans-serif;color:#222}td,th{padding:8px 16px;text-align:left}.gs_scl{clear:both}.gsc_oci_field{float:left;width:120px;color:#777}.gsc_oci_value{margin-left:136px;padding-bottom:12px}
.gsc_mlhd_list{list-style:none;padding:0}.gsc_mlhd_list li{display:inline-block;margin-right:16px}</style></head><body><div id="gs_top"><div id="gs_hdr" class="gs_hdr_src"><div id="gs_hdr_md">${head}</div></div><div id="gs_bdy"><div id="gs_bdy_ccl" role="main">${body}</div></div></div></body></html>`;
const VENUES = ["IEEE/CVF Conference on Computer Vision and Pattern Recognition", "Advanced Materials", "International Conference on Learning Representations", "IEEE/CVF International Conference on Computer Vision Workshops (ICCVW)", "IEEE International Conference on Image Processing (ICIP)", "Proceedings of the ACM on Programming Languages"];
const ranking = () => shell("Engineering &amp; Computer Science - Google Scholar Metrics", "<h1>Top publications</h1>", `<div class="gsc_mvt_table_wrapper"><table id="gsc_mvt_table" class="gsc_mp_table"><tbody><tr><th class="gsc_mvt_p"></th><th class="gsc_mvt_t">Publication</th><th class="gsc_mvt_n">h5-index</th><th class="gsc_mvt_n">h5-median</th></tr>${VENUES.map((v, i) =>
  `<tr><td class="gsc_mvt_p">${i + 1}.</td><td class="gsc_mvt_t">${v}</td><td class="gsc_mvt_n"><a href="/citations?view_op=list_hcore" class="gs_ibl gsc_mp_anchor">${450 - i}</a></td><td class="gsc_mvt_n"><span class="gs_ibl gsc_mp_anchor">702</span></td></tr>`).join("")}</tbody></table></div>`);
const hcore = () => shell("IEEE/CVF Conference on Computer Vision and Pattern Recognition - Google Scholar Metrics", '<h1 dir="ltr">IEEE/CVF Conference on Computer Vision and Pattern Recognition</h1>', `<div id="gsc_mp_desc"><div class="gsc_mp_desc_inner"><div id="gsc_mlhd_stats"><ul class="gsc_mlhd_list"><li>h5-index:<span>450</span></li><li>h5-median:<span>702</span></li></ul></div><div id="gsc_mlhd_tr"><ul class="gsc_mlhd_list"><li>#<b>1</b> Computer Vision</li></ul></div></div></div>
<table><tbody><tr><th>Title / Author</th><th>Cited by</th><th>Year</th></tr>${[["Deep Residual Learning for Image Recognition.", "K He, X Zhang, S Ren, J Sun", "CVPR, 770-778", "2016"], ["A paper without an award.", "A Author, B Writer, ...", "CVPR, 1-10", "2021"]].map(([t, a, v, y]) =>
  `<tr><td class="gsc_mpat_t"><div class="gsc_mpat_ttl"><a href="#" class="gsc_mp_anchor_lrge">${t}</a></div><div class="gs_gray">${a}</div><div class="gs_gray">${v}</div></td><td class="gsc_mpat_c"><a href="#" class="gs_ibl gsc_mp_anchor">1557</a></td><td class="gsc_mpat_y"><span class="gs_ibl gsc_mp_anchor gs_nta gs_nph">${y}</span></td></tr>`).join("")}</tbody></table>`);
const ARTICLES = {          // (the fields' names in German: the order tells the venue)
  resnet: ["Deep residual learning for image recognition", [["Autoren", "Kaiming He, Xiangyu Zhang, Shaoqing Ren, Jian Sun"], ["Publikationsdatum", "2016"], ["Konferenz", "Proceedings of the IEEE conference on computer vision and pattern recognition"], ["Seiten", "770-778"]]],
  popl: ["A paper of POPL", [["Autoren", "Ann Author"], ["Publikationsdatum", "2023/1/9"], ["Zeitschrift", "Proceedings of the ACM on Programming Languages"], ["Band", "7"], ["Ausgabe", "POPL"], ["Seiten", "1-29"], ["Verlag", "ACM"]]],
  thesis: ["A thesis", [["Autoren", "Ann Author"], ["Publikationsdatum", "1998"], ["Institution", "Stanford University"]]],
  publisher: ["Deep residual learning for image recognition", [["Autoren", "Kaiming He, Xiangyu Zhang, Shaoqing Ren, Jian Sun"], ["Publikationsdatum", "2016"], ["Verlag", "IEEE"]]],
  patent: ["A patent", [["Erfinder", "Ann Author"], ["Publikationsdatum", "2015/3/10"], ["Patentamt", "KR"], ["Patentnummer", "101234567"]]],
  bare: ["A paper without a venue", [["Autoren", "Ann Author"], ["Publikationsdatum", "2012"]]]
};
const article = (id) => { const [title, fields] = ARTICLES[id]; return shell("Artikel ansehen", "<h1>Artikel ansehen</h1>", `<div id="gsc_vcpb"><div id="gsc_oci_title"><a class="gsc_oci_title_link" href="#">${title}</a></div><div id="gsc_oci_table">${fields.map(([k, v]) => `<div class="gs_scl"><div class="gsc_oci_field">${k}</div><div class="gsc_oci_value">${v}</div></div>`).join("")}<div class="gs_scl"><div class="gsc_oci_field">Beschreibung</div><div class="gsc_oci_value" id="gsc_oci_descr">International Conference on Machine Learning is named in the abstract only.</div></div><div class="gs_scl"><div class="gsc_oci_field">Scholar-Artikel</div><div class="gsc_oci_value"><div class="gsc_oms_link"><a href="#">Another version</a></div><div>A Author - Advances in neural information processing systems, 2012</div></div></div></div></div>`); };

const asked = [];          // the citations the extension asked for
let answer = null;         // how the next request for one is answered instead: "captcha" | "error" | "slow"; "no links": Scholar's own window without its links to BibTeX
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (code, body) => { res.writeHead(code, { "content-type": "text/html; charset=utf-8" }); res.end(body); };
  const cite = (id, links = true) => { const r = [...RESULTS, ...TWINS, ...ALONE].find((x) => x[0] === id); return r && r[5] ? mla(r[5], links && id) : null; };
  if (u.pathname === "/window") return setTimeout(() => send(200, cite(u.searchParams.get("id"), answer !== "no links") || ""), /^(tidb|twin2)$/.test(u.searchParams.get("id")) ? 400 : 60);
  if (u.pathname === "/citations") {
    const view = u.searchParams.get("view_op");
    return send(200, view === "top_venues" ? ranking() : view === "list_hcore" ? hcore() : article(u.searchParams.get("citation_for_view")));
  }
  if (u.pathname !== "/scholar") return send(404, "");
  const info = /^info:([^:]+):scholar\.google\.com\/$/.exec(u.searchParams.get("q") || "");
  if (!info) return send(200, page(u.searchParams.get("q") === "none" ? [] : u.searchParams.get("q") === "twins" ? TWINS : u.searchParams.get("q") === "no id" ? NO_ID : u.searchParams.get("q") === "alone" ? ALONE : picture ? PICTURE : RESULTS));
  asked.push(info[1]);
  if (answer === "captcha") return send(429, "<form id=captcha-form></form>");
  if (answer === "error") return send(200, "<p>nothing here</p>");
  const body = cite(info[1]);
  if (answer === "slow") return setTimeout(() => send(200, body), 700);
  return body ? send(200, body) : send(500, "");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- the extension, for this address -------------------------------------------------------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rr-e2e-results-")), extDir = path.join(tmp, "ext");
fs.cpSync(path.join(repo, "src"), extDir, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
for (const [i, m] of ["/citations*", "/*", "/scholar?*"].entries()) manifest.content_scripts[i].matches = ["http://127.0.0.1" + m];
fs.writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify(manifest));

const t0 = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2)}  ${msg}`);
const ctx = await pw.chromium.launchPersistentContext(path.join(tmp, "profile"), {
  executablePath: chromiumPath, headless: !process.env.E2E_HEADED, viewport: picture ? { width: 720, height: 560 } : { width: 1100, height: 900 }, deviceScaleFactor: picture ? 2 : parseFloat(process.env.E2E_SCALE || "1"), ...inEnglish,
  ignoreDefaultArgs: ["--disable-back-forward-cache"],          // (as in a person's Chrome: Back brings a page to life again. Playwright switches that off)
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "--no-first-run", ...ENGLISH_ARGS, ...(process.env.CI ? ["--no-sandbox"] : [])]
});
let failed = false;
checks: try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker", { timeout: 60000 });
  for (let i = 0; i < 200 && !(await sw.evaluate(() => !!(globalThis.chrome && chrome.storage))); i++) await new Promise((r) => setTimeout(r, 50));
  const setPrefs = (prefs) => sw.evaluate((p) => chrome.storage.sync.set({ prefs: p }), prefs);
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  // (nothing but this server is asked for anything)
  const outside = [];
  p.on("request", (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith("chrome-extension:") && !r.url().startsWith("data:")) outside.push(r.url()); });
  const at = (id) => p.locator(`.gs_or[data-cid="${id}"]`);
  const chips = (id) => at(id).locator(".gs_a:not(.gs_fma_s) > .rr-chips > *").allTextContents();
  const until = async (id, want) => { for (let i = 0; ; i++) { const now = await chips(id); if (JSON.stringify(now) === JSON.stringify(want)) return; if (i > 100) assert.deepEqual(now, want, id); await p.waitForTimeout(100); } };
  const open = async (q = "gnn") => { await p.goto(`${origin}/scholar?q=${q}`); if (q === "gnn") await at("ndss").locator(".rr-chip").first().waitFor({ timeout: 20000 }); };

  if (picture) {
    await p.goto(`${origin}/scholar?q=picture`);
    await at("p4").locator(".rr-chip").first().waitFor({ timeout: 20000 });
    assert.deepEqual(await Promise.all(PICTURE.map(([id]) => chips(id))), [["CCF A"], ["CCF A"], ["Find rank"], ["CCF A"], []]);
    const bottom = await at("p5").evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom) + 14);
    await p.screenshot({ path: picture, clip: { x: 0, y: 0, width: 720, height: bottom } });
    console.log(`wrote ${path.relative(process.cwd(), picture)}`);
    break checks;
  }

  await open();
  assert.deepEqual(await chips("ndss"), ["CCF A"]);
  assert.deepEqual(await chips("sigmod"), ["CCF A"], "a cut name, and the address of a volume of SIGMOD");
  assert.deepEqual(await chips("resnet"), ["CCF A", "Best paper", "Test of time"], "a cut name, and the address of CVPR's own site; its awards are in the bundled list");
  for (const id of ["findings", "arxiv", "sensors", "cite1"]) assert.deepEqual(await chips(id), [], id);
  for (const id of ["gnn1", "tidb", "natrev"]) assert.deepEqual(await chips(id), ["Find rank"], id);
  assert.deepEqual(await chips("natmeth"), [], "the publisher has no listed journal: nothing to ask");
  assert.match(await at("sigmod").locator(".rr-chip").first().getAttribute("title"), /Matched by the paper's link/);
  assert.match(await at("ndss").locator(".rr-chip").first().getAttribute("title"), /Matched by acronym/);
  assert.deepEqual(asked, [], "nothing was asked for by itself");
  if (process.env.E2E_OUT) await p.screenshot({ path: path.join(process.env.E2E_OUT, "results.png") });
  ok("ranks by the line and by the paper's address; a cut name that neither tells gets a button; nothing is requested without a press");

  // the line of a result keeps its height: the chips do not push the page apart
  const heights = await p.locator(".gs_a").evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height));
  assert.ok(heights.every((x) => x <= 19 * 2 + 1 && x % 19 < 1.5), "whole lines of 19 px: " + heights);
  ok("the chips fit the line: no result is taller for them than its text");

  await at("gnn1").locator("button.rr-ask").focus();
  await p.keyboard.press("Enter");
  await until("gnn1", ["CCF B"]);
  assert.deepEqual(asked, ["gnn1"]);
  assert.match(await at("gnn1").locator(".rr-chip").getAttribute("title"), /Full name from Scholar's citation: IEEE transactions on neural networks 20 \(1\), 61-80, 2008/);
  assert.ok(await at("gnn1").evaluate((el) => el.contains(document.activeElement)), "the keyboard stays at the result");
  ok("Find rank reads that paper's citation, one request, and the tooltip has the whole name; the keyboard focus stays");

  await p.locator('[data-act="results-ask-all"]').waitFor();
  assert.equal(await p.locator('[data-act="results-ask-all"]').textContent(), "Find ranks (2)");
  await p.locator('[data-act="results-ask-all"]').press("Enter");
  await until("tidb", ["CCF A"]);
  await until("natrev", ["Not ranked"]);
  assert.deepEqual(asked, ["gnn1", "tidb", "natrev"]);
  assert.match(await at("natrev").locator(".rr-chip").getAttribute("title"), /Nature Reviews Methods Primers/);
  assert.deepEqual([await p.locator(".rr-results-bar").innerText(), await p.locator(".rr-results-msg").count()], ["Done.", 0], "nothing is left to ask, and it says so");
  assert.equal(await p.evaluate(() => document.activeElement.className), "rr-results-said", "the keyboard stays at the line");
  ok("the button above the results reads the rest; a venue on neither list says so");

  await open();
  assert.deepEqual([await chips("gnn1"), await chips("tidb"), await chips("natrev")], [["CCF B"], ["CCF A"], ["Not ranked"]]);
  assert.equal(asked.length, 3, "the same page again asks nothing");
  ok("what was read is kept while the tab is open");

  // two presses in a row: the second joins the first
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0;
  await open();
  await at("natrev").locator("button.rr-ask").click(); await at("gnn1").locator("button.rr-ask").click();
  await until("natrev", ["Not ranked"]); await until("gnn1", ["CCF B"]);
  assert.deepEqual(asked, ["natrev", "gnn1"]);
  ok("a second press waits for its turn");

  // Scholar's own window: read from the screen. Two presses in a row, the first answered last: each paper gets its own citation
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0;
  await open();
  await at("tidb").locator(".gs_or_cit").click(); await at("gnn1").locator(".gs_or_cit").click();
  await until("gnn1", ["CCF B"]); await until("tidb", ["CCF A"]);
  await at("sensors").locator(".gs_or_cit").click(); await p.waitForTimeout(500);
  assert.deepEqual(await chips("sensors"), [], "a line with its whole venue says nothing new");
  assert.deepEqual(asked, [], "no request of the extension's own");
  ok("the person's own Cite is read from the screen, each paper its own, without a request");

  // Scholar in Chinese: the window begins with GB/T 7714, which names no venue in italics
  await p.evaluate(() => sessionStorage.clear()); gbFirst = true;
  await open();
  await at("tidb").locator(".gs_or_cit").click(); await until("tidb", ["CCF A"]);
  await at("natrev").locator("button.rr-ask").click(); await until("natrev", ["Not ranked"]);
  assert.match(await at("natrev").locator(".rr-chip").getAttribute("title"), /Nature Reviews Methods Primers/);
  gbFirst = false; asked.length = 0;
  ok("the citation is the line MLA of the window, wherever it stands");

  // one paper alone: the whole venue is on the page, and the chips are on the line that is seen, in a narrow window too
  await open("alone"); await at("htap").locator(".gs_fma_p .rr-chip").waitFor();
  assert.deepEqual([await chips("htap"), await chips("cot")], [["CCF A"], ["CCF A"]]);
  await p.setViewportSize({ width: 560, height: 900 });
  assert.deepEqual(await at("cot").locator(".rr-chip").evaluateAll((all) => all.map((c) => c.checkVisibility())), [true, false]);
  await p.setViewportSize({ width: 1100, height: 900 });
  assert.deepEqual(asked, []);
  ok("a paper shown alone, spread out: ranked by its whole line, on the line that is seen");

  // two results of one title: the window still shows the first paper's citation when the second is pressed
  for (const how of [null, "no links"]) {
    await p.evaluate(() => sessionStorage.clear()); answer = how;
    await open("twins"); await at("twin1").locator("button.rr-ask").waitFor();
    await at("twin1").locator(".gs_or_cit").click(); await until("twin1", ["Not ranked"]);
    await at("twin2").locator(".gs_or_cit").click(); await until("twin2", ["CCF A"]);
  }
  answer = null;
  assert.deepEqual(asked, []);
  ok("two papers of one title: each gets its own citation, with and without the window's links");

  // Cancel, by the keyboard, and another press at once; the setting switched off
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0; answer = "slow";
  await open();
  const bar = await p.locator(".rr-results-bar").elementHandle(), focusedAct = () => p.evaluate(() => document.activeElement.getAttribute("data-act"));
  await p.locator('[data-act="results-ask-all"]').focus(); await p.keyboard.press("Enter");
  assert.equal(await p.locator('.rr-results-bar [role="status"]').textContent(), "Reading… 0 of 3");
  assert.equal(await focusedAct(), "results-cancel", "the keyboard goes to what took the button's place");
  await at("gnn1").locator("button.rr-ask[aria-disabled]").waitFor();
  for (let i = 0; i < 100 && !asked.length; i++) await p.waitForTimeout(20);
  await p.keyboard.press("Enter");
  assert.equal(await focusedAct(), "results-ask-all");
  assert.ok(await bar.evaluate((n) => n.isConnected), "one element all the while");
  answer = null;
  await at("natrev").locator("button.rr-ask").click(); await until("natrev", ["Not ranked"]);
  assert.deepEqual([asked, await chips("gnn1"), await chips("tidb")], [["gnn1", "natrev"], ["Find rank"], ["Find rank"]]);
  answer = "slow";
  await p.locator('[data-act="results-ask-all"]').click();
  for (let i = 0; i < 100 && asked.length < 3; i++) await p.waitForTimeout(20);
  await setPrefs({ results: { show: false } }); await until("ndss", []);
  await p.waitForTimeout(1000);
  assert.deepEqual(asked, ["gnn1", "natrev", "gnn1"], "switched off: nothing more is asked");
  answer = null; await setPrefs({}); await until("gnn1", ["Find rank"]);
  ok("Cancel ends the reading at once and the next press works; switched off, it stops; the keyboard and the line under the search box stay");

  // a CAPTCHA ends the run: nothing more is asked
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0; answer = "captcha";
  await open();
  await p.locator('[data-act="results-ask-all"]').click();
  await p.locator(".rr-results-msg").waitFor();
  assert.match(await p.locator(".rr-results-msg").textContent(), /CAPTCHA/);
  assert.equal(asked.length, 1);
  for (const id of ["gnn1", "tidb", "natrev"]) assert.deepEqual(await chips(id), ["Find rank"], id);
  answer = "error";
  await at("gnn1").locator("button.rr-ask").click();
  await p.locator(".rr-results-msg", { hasText: "could not be read" }).waitFor();
  // (without a network nobody asked for a CAPTCHA)
  answer = null; await p.evaluate(() => sessionStorage.clear()); await open();
  await p.context().setOffline(true);
  await at("gnn1").locator("button.rr-ask").click();
  await p.locator(".rr-results-msg", { hasText: "could not be read" }).waitFor();
  await p.context().setOffline(false);
  await at("gnn1").locator("button.rr-ask").click();
  await until("gnn1", ["CCF B"]);
  ok("a CAPTCHA, a page that is no citation or no network ends the run with a word, and the buttons are back");

  // both lists switched off while citations are read: no rank could be drawn, so nothing more is asked. One of them off: a paper that only the other ranks is answered "Not ranked", not by nothing
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0; answer = "slow"; await open();
  await p.locator('[data-act="results-ask-all"]').click();
  for (let i = 0; i < 100 && !asked.length; i++) await p.waitForTimeout(20);
  await setPrefs({ rows: { ccf: false, core: false } }); await until("ndss", []);
  await p.waitForTimeout(1000);
  assert.equal(asked.length, 1);
  answer = null; await setPrefs({ rows: { ccf: false } }); await until("gnn1", ["Find rank"]);
  await setPrefs({ rows: { core: false } }); await open("alone");
  await at("wacv").locator("button.rr-ask").focus(); await p.keyboard.press("Enter"); await until("wacv", ["Not ranked"]);
  assert.ok(await at("wacv").evaluate((el) => el.contains(document.activeElement)));
  await setPrefs({}); await until("wacv", ["CORE A"]); await open();
  ok("no list left to draw: the reading stops; a paper that only the list switched off ranks says Not ranked");

  // Back brings the page to life again as it was left (the browser's own cache of pages): it has the settings of now, and keeps what was read on the page after it
  await p.evaluate(() => addEventListener("pageshow", (e) => { globalThis.cameBack = e.persisted; }));
  await open("twins"); await at("twin2").locator("button.rr-ask").click(); await until("twin2", ["CCF A"]);
  await setPrefs({ rows: { prefer: "both" } });
  await p.evaluate(() => { setTimeout(() => history.back(), 0); });
  await p.waitForFunction(() => globalThis.cameBack === true);
  await until("sigmod", ["CCF A", "CORE A*"]); await setPrefs({}); await until("sigmod", ["CCF A"]);
  await at("tidb").locator("button.rr-ask").click(); await until("tidb", ["CCF A"]);
  assert.deepEqual(await p.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem("rr-cited"))).sort()), ["tidb", "twin2", "wacv"]);
  await p.evaluate(() => sessionStorage.clear());
  ok("a page that Back brings to life again has the settings of now and keeps what was read on the page after it");

  asked.length = 0; await open("no id"); await p.locator(".rr-chip").first().waitFor();
  const noId = () => p.locator(".gs_or").evaluateAll((els) => els.map((el) => [...el.querySelectorAll(".rr-chips > *")].map((c) => c.textContent)));
  assert.deepEqual(await noId(), [[], ["CCF A"], ["CCF A"]]);
  await p.locator(".gs_or_cit").first().click(); await p.waitForTimeout(300);
  assert.deepEqual([await noId(), asked, await p.locator(".rr-results-bar").count(), await p.evaluate(() => sessionStorage.getItem("rr-cited"))], [[[], ["CCF A"], ["CCF A"]], [], 0, null]);
  await open();
  ok("a paper without Scholar's id has the rank its line or its address tells, no button, and nothing is asked or kept for it");

  // the settings, live
  await setPrefs({ results: { ask: false } }); await until("tidb", []);
  assert.deepEqual(await chips("sigmod"), ["CCF A"]);
  await setPrefs({ rows: { prefer: "both" } }); await until("sigmod", ["CCF A", "CORE A*"]); await until("tidb", ["Find rank"]);
  await setPrefs({ rows: { ccf: false, core: false } }); await until("sigmod", []); await until("tidb", []);
  await setPrefs({ results: { show: false } }); await until("ndss", []);
  assert.equal(await p.locator(".rr-chips, .rr-results-bar").count(), 0);
  await setPrefs({ language: "zh_CN" }); await until("tidb", ["查等级"]);
  await setPrefs({}); await until("tidb", ["Find rank"]);
  ok("the settings work at once: the button, the lists, the whole part, the language");

  // Scholar Metrics and a paper's own page
  const chipsOf = (el) => el.locator(".rr-chips > *").allTextContents();
  await p.goto(`${origin}/citations?view_op=top_venues&hl=en&vq=eng`);
  await p.locator("td.gsc_mvt_t .rr-chip").first().waitFor({ timeout: 20000 });
  const table = () => p.locator("td.gsc_mvt_t").evaluateAll((all) => all.map((td) => [...td.querySelectorAll(":scope > .rr-chips > *")].map((c) => c.textContent).join("+")));
  assert.deepEqual(await table(), ["CCF A", "", "CCF A", "", "CCF C", "CCF C"]);
  if (process.env.E2E_OUT) await p.screenshot({ path: path.join(process.env.E2E_OUT, "metrics.png") });
  await setPrefs({ rows: { prefer: "both" } });
  for (let i = 0; i < 50 && (await table())[0] !== "CCF A+CORE A*"; i++) await p.waitForTimeout(100);
  assert.deepEqual(await table(), ["CCF A+CORE A*", "", "CCF A+CORE A*", "", "CCF C+CORE B", "CCF C"]);
  await setPrefs({ results: { pages: false } });
  for (let i = 0; i < 50 && await p.locator(".rr-chips").count(); i++) await p.waitForTimeout(100);
  assert.equal(await p.locator(".rr-chips").count(), 0);
  assert.equal(await p.locator("td.gsc_mvt_t").first().evaluate((td) => td.childNodes.length), 1, "the page as it was");
  await setPrefs({}); await p.locator("td.gsc_mvt_t .rr-chip").first().waitFor();
  await p.goto(`${origin}/citations?view_op=list_hcore&venue=x`);
  await p.locator(".rr-venue .rr-chip").waitFor({ timeout: 20000 });
  assert.deepEqual(await chipsOf(p.locator(".gsc_mlhd_list").first()), ["CCF A"]);
  assert.deepEqual([await chipsOf(p.locator("td.gsc_mpat_t").nth(0)), await chipsOf(p.locator("td.gsc_mpat_t").nth(1))], [["Best paper", "Test of time"], []]);
  await setPrefs({ results: { pages: false } });
  for (let i = 0; i < 50 && await p.locator(".rr-chips, .rr-venue").count(); i++) await p.waitForTimeout(100);
  assert.equal(await p.locator(".rr-chips, .rr-venue").count(), 0, "nothing stays in the list");
  await setPrefs({}); await p.locator(".rr-venue .rr-chip").waitFor();
  for (const [id, where, want] of [["resnet", "#gsc_oci_table .gs_scl:nth-child(3) .gsc_oci_value", ["CCF A", "Best paper", "Test of time"]], ["popl", "#gsc_oci_table .gs_scl:nth-child(3) .gsc_oci_value", ["CCF A"]],
    ["publisher", "#gsc_oci_title", ["Best paper", "Test of time"]]]) {
    await p.goto(`${origin}/citations?view_op=view_citation&citation_for_view=${id}`);
    await p.locator(`${where} .rr-chip`).first().waitFor({ timeout: 20000 });
    assert.deepEqual(await chipsOf(p.locator("body")), want, id);
    if (process.env.E2E_OUT && id === "resnet") await p.screenshot({ path: path.join(process.env.E2E_OUT, "article.png") });
  }
  for (const id of ["thesis", "bare", "patent"]) {
    await p.goto(`${origin}/citations?view_op=view_citation&citation_for_view=${id}`); await p.waitForTimeout(800);
    assert.equal(await p.locator(".rr-chips").count(), 0, id);
  }
  ok("Scholar Metrics: the rank after each venue, beside a venue's h5-index, and the awards of its papers; a paper's own page in any language; one switch takes them away");

  // the toolbar popup over these pages: their switches, which work at once
  const popup = await ctx.newPage(), extId = new URL(sw.url()).host;
  popup.on("pageerror", (e) => errors.push(String(e)));
  const overPage = async (address) => {
    await p.goto(origin + address); await p.locator(".rr-chips").first().waitFor({ timeout: 20000 });
    await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
    const tab = await popup.evaluate(async (at) => (await chrome.tabs.query({})).map((x) => x.id).reduce(async (found, id) => (await found) || await chrome.tabs.sendMessage(id, { type: "rr:call", method: "summary" }).then((r) => (r && r.page === at ? id : null), () => null), null),
      address.startsWith("/scholar") ? "results" : "pages");
    assert.ok(tab != null, "the page answers the popup");
    await popup.goto(`chrome-extension://${extId}/popup/popup.html?tab=${tab}`); await popup.locator(".sw").first().waitFor();
    return popup.locator(".opt").evaluateAll((all) => all.map((o) => [o.textContent, o.querySelector("input").checked, o.querySelector("input").disabled]));
  };
  assert.deepEqual(await overPage("/scholar?q=graph&hl=en"), [["Chips on search results", true, false], ["“Find rank” button where the name is cut", true, false]]);
  if (process.env.E2E_OUT) await popup.screenshot({ path: path.join(process.env.E2E_OUT, "popup-results.png") });
  await popup.locator('.sw[data-pref="results.show"]').click();
  for (let i = 0; i < 50 && await p.locator(".rr-chips, .rr-results-bar").count(); i++) await p.waitForTimeout(100);
  assert.equal(await p.locator(".rr-chips, .rr-results-bar").count(), 0);
  assert.equal(await popup.locator('.sw[data-pref="results.ask"]').isDisabled(), true, "no button without chips");
  await popup.locator('.sw[data-pref="results.show"]').click(); await p.locator(".rr-chips").first().waitFor();
  // (two switches in the same moment: both changes are kept)
  await popup.evaluate(() => { for (const k of ["results.ask", "results.show"]) document.querySelector(`.sw[data-pref="${k}"]`).click(); });
  for (let i = 0; i < 50 && await p.locator(".rr-chips, .rr-results-bar").count(); i++) await p.waitForTimeout(100);
  assert.deepEqual(await sw.evaluate(async () => (await chrome.storage.sync.get("prefs")).prefs.results), { ask: false, show: false });
  await setPrefs({}); await p.locator(".rr-chips").first().waitFor();
  assert.deepEqual(await overPage("/citations?view_op=top_venues&hl=en&vq=eng"), [["Chips in Scholar Metrics and on a paper's page", true, false]]);
  await popup.close();
  ok("the toolbar popup has the switches of these pages");

  await open("none");
  await p.waitForTimeout(300);
  assert.equal(await p.locator(".rr-chips, .rr-results-bar").count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, [], "no other site is asked for anything");
  ok("a page without results stays as it is; no error on any page, and no other site was asked");

  // the extension is updated under an open page: a press asks nothing and says why (last: in this test browser the extension stays off after it)
  await p.evaluate(() => sessionStorage.clear()); asked.length = 0;
  await open(); await at("gnn1").locator("button.rr-ask").waitFor();
  await sw.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 50); });
  await p.waitForTimeout(1000);
  await at("gnn1").locator("button.rr-ask").click();
  await p.locator(".rr-results-msg", { hasText: "updated while this page was open" }).waitFor();
  assert.deepEqual([asked, await chips("gnn1"), await p.locator(".rr-results-bar button:visible").count()], [[], ["Find rank"], 0]);
  ok("updated under an open page: a press asks nothing and says why");
  console.log(`results page: ${step} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} catch (e) {
  failed = true;
  console.error("\nE2E FAILED\n" + (e.stack || e));
} finally {
  await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
