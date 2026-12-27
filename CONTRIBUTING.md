# Contributing

Thanks for helping. The extension has no runtime dependencies and no build step; everything below
runs with Node ≥ 20, on macOS, Linux and Windows (a checkout keeps LF line ends everywhere: `.gitattributes`). The end-to-end
test, the saved-page check and the accessibility audit also need Playwright and a Chromium build (Playwright's own; branded Chrome
137 and later ignores `--load-extension`). CI runs everything on Linux (`test.yml`) and the checks that measure the page — the
overflow audits, axe, the demo, the panel in 30 languages — on Windows too, on its own fonts (`windows.yml`).

```bash
npm test                              # the unit tests (names, venues, marks, awards, metrics, formats, query, prefs, agent, i18n, package checks)
npm run test:e2e                      # the end-to-end checks: the real extension in Chromium against a local Scholar stand-in
                                      # (E2E_PART=1 to 4 are its independent parts: run them at the same time to wait about a third as long)
npm run check                         # the checks that the changes since origin/main touch, side by side as far as the machine has room (see "Working on it for a long time")
npm run check:all                     # everything CI runs on Linux, the same way; exit 0 when all pass
node test/e2e/results.mjs             # Scholar's result pages, Scholar Metrics and a paper's own page, a few seconds
npm run build:demo                    # dist/demo/: the settings page as a static folder for the website (see docs/ARCHITECTURE.md, The web demo)
npm run test:demo                     # the web demo's checks: that folder in a plain Chromium page, no extension
npm run test:update                   # rewrite the venue snapshot, after reviewing its diff (see below)
npm run data                          # rebuild src/data/{ccf,core,awards,links}.js from data/*.json
npm run numbers                       # rewrite the "By the numbers" blocks of README.md and README.zh-CN.md (counted from the code and the data; a test fails when they are stale)
npm run check:profile -- page.html    # the extension on a real saved Scholar page (see below)
node scripts/axe-audit.mjs            # axe-core over the panel, the settings page and the popup (see below)
npm run diff:matcher                  # what a change to the matcher does to 75,000 real titles (LOST / MOVED / GAIN against a commit)
node scripts/review-matcher.mjs missed   # real lines without a rank that hold a listed conference's whole name; `doubtful`: ranks by an acronym whose line says other words (two lists to read, see below)
node scripts/journal-names.mjs         # the names of all journals known to Crossref that are read as a conference or as another journal (first: `pull`, half an hour)
node scripts/bench-matcher.mjs        # how fast the matcher is: its index (built on every profile page) and a venue line (read once per paper)
npm run audit:overflow                # does anything on the settings page run out of its box or scroll sideways? 30 languages × 7 widths (the two narrowest are the website's frame on a phone) × light/dark (`--long-names spaced|cjk|wide` stress-tests the names; the one known limit, reported and not counted: a chip keeps its name on one line, so a chip named with 30 characters is cut in a preview of 330 px or less); CI runs all 30 at 1360 / 700 / 330 px in light, and `--long-names spaced` in six languages at 700 / 330 px
npm run check:claims                  # every quote in store/chrome/claims.md still exists in the code it names
```

## Working on it for a long time

Several people or sessions may work on this repository at once, on one machine, for months. These habits keep that cheap:

- **Finished work goes to `main`.** A piece of work is done on the branch `next` (or on a branch of its own), and once the checks below pass it is pushed and `main` moves to it: nothing stays on one
  machine for weeks. A push to `main` runs CI and publishes nothing. A change gets an entry under `## Unreleased` at the top of `CHANGELOG.md`. The version, the zip and
  `store/chrome/package-check.md` change only when a release is made, never for a single fix.
- **A second session works in its own worktree** (`git worktree add ../better-scholar-<subject> -b <subject> next`), so that two never write the same files, and merges into
  `next` when its work is done. `dist/`, `.cache/` and the test copies of the extension belong to one worktree.
- **`npm run check` runs what a change touches and no more.** It compares the working tree with `origin/main`; `npm run check -- --list` says which checks it would run and
  why, `node scripts/check.mjs <name>` runs one. Checks that open a browser take one of a few places that every worktree and session on the machine shares: four on a quiet machine, two on
  a busy one, one on an overloaded one, all at a low priority. A browser that is starved of time misses its limits, so a failure under load says so: run that
  check again alone before looking for a bug.
- **Before a push, `npm run check:all -- --ci-browser`.** CI pins its Playwright (the end-to-end parts run on a Chromium of 2026, the audits, the demo and the result pages on 131), and another Chromium than yours behaves differently in places (all four end-to-end parts once failed there and passed
  here). The option installs that version under `.cache/` the first time and runs the browser checks on it.

## The one principle: precision over recall

A missing badge is fine; a wrong one is not. The venue matcher has no fuzzy or substring fallback, every
result carries the rule that produced it, and ambiguity means no badge. If a change makes it guess more,
it is the wrong change.

## Reporting a venue or a role

Open an issue from the panel's **Report** link (it pre-fills the venue strings) or use the issue
templates. The venue text exactly as Scholar prints it is what matters; please leave names and profile
links out.

## Fixing the matcher with real strings

1. Add the strings Scholar really printed to a corpus in `test/fixtures/venues.json` (venue strings only).
2. Fix the matcher or add a curated alias in `src/data/aliases.js` (every alias must point at a real
   dataset row — tested).
3. `npm test` will fail on the venue snapshot. **Read the diff** — every changed line is a badge that
   appeared, moved or vanished — and only then run `npm run test:update`.
4. Add a targeted regression test in `test/venues.test.js` for the bug you fixed.

```mermaid
flowchart LR
  A["A real venue line,<br/>wrong or without a chip"] --> B["Add it to<br/>test/fixtures/venues.json"]
  B --> C["Fix the matcher,<br/>or add an alias"]
  C --> D["npm test:<br/>read the snapshot diff"]
  D -- "a change is wrong" --> C
  D -- "every change is right" --> E["npm run test:update"]
  E --> F["npm run diff:matcher<br/>(the real-title differential)"]
  F --> G["A regression test<br/>for the bug"]
```

### Looking for wrong badges nobody has reported

The snapshot only says what the matcher did, not that it was right — a reviewed snapshot once held an AAAI paper under
IJCAI's badge. Questions that found real mistakes, each a few lines of Node against `src/lib/venues.js` and the corpus
keys of `test/fixtures/venues.expected.json`: *which acronym does the string open with or put in a parenthesis, and is it the
badge's?* · *how many of the string's words are outside the venue's names?* · *do CCF and CORE name different venues?* ·
*is the same name printed another way (case, dashes, dots, "Proceedings of the", another year or page range) answered the same?* ·
*does every official name of both lists, put into the forms Scholar prints it in (with a volume, "(ACRONYM)", "ACRONYM '19:",
a track word after it), come out as itself or as nothing — never as another venue?* · *with its own acronym added after the
title ("…, AAAI 2019"), in a parenthesis or in front, is it still that venue or nothing?* · *cut after any word, does it get a
venue that begins like the cut, or nothing?* (the last three are unit tests over every name; an oracle for them has to accept
the other list's spelling of the same acronym — SIGKDD / KDD, MSWiM / MSWIM, ACM MM / ACMMM — or it drowns in false alarms).
Anything that changes a badge goes through steps 3 and 4 above.

Three independent sources of real publisher strings found most of the later mistakes (all public and free; send no e-mail
address, never go round a bot check — DBLP's Anubis page is one):

- **OpenAlex** conference sources (`/sources?filter=type:conference`, about 12,000, with the alternate titles of each): the
  titles of one source are one venue, so a title that reads as another venue, or as none while the rest of its source does,
  is a mistake or a gap; and *which titles get a badge although they hold words that are not the badge's venue's own?* found
  a regional conference read as the main one, a book read as a journal and a section of SIGGRAPH read as the papers.
- **Crossref** `/works?filter=type:proceedings-article&sample=100` (twelve thousand random container titles, 14 % ranked) and
  `?query.container-title=<official name>` per ranked venue (the closest titles of each, in every spelling the publishers use):
  *is the title close to the venue's name but unbadged, or badged as another venue?*
- **The real corpus itself**: *which unbadged lines begin with, or contain, a ranked venue's whole official name?* and *which
  mention a ranked acronym in capitals?* — most are right (another journal, a workshop), the rest are the gaps (an article
  number where the pages would be, a former name, a series suffix).

Every rule added after such a finding had a side effect somewhere else at least once (a series strip that made a journal's
title a badge, an extension rule that refused a name CORE words differently): run the snapshot diff, the old-versus-new
differential and a generated sweep of every official name in several forms before the commit, and ask an independent
reviewer to read the diff.

**To find what to work on**, `node scripts/review-matcher.mjs missed` lists the real lines without a rank that hold a listed
conference's whole name, and `doubtful` the ranks that rest on an acronym while the line's other words are not the venue's.
Most entries are right as they are; the errors are among them, the largest groups first.

**The differential is a script.** `test/fixtures/real-titles.txt` holds 50,000+ more real titles from the two public
sources above (one per line, no expected answer) and `npm run diff:matcher [<commit>]` (`scripts/diff-matcher.mjs`)
resolves those, the conference names of `test/fixtures/springer-conferences.json` and the 22,000+ corpus lines with the matcher of that commit (default `HEAD`) and with the working tree:
*LOST* (a badge gone), *MOVED* (another venue's badge) and, with `--gains`, *GAIN*. Each LOST and MOVED line is a wrong
badge removed on purpose or a regression; the unit tests never see the second kind. `npm run pull:titles`
(`scripts/pull-real-titles.mjs`) refreshes the file from Crossref and OpenAlex, resumably, into the git-ignored
`.cache/real-titles/`.

## Changing the reference styles

APA, IEEE, GB/T 7714 and BibTeX share one reading of Scholar's venue line (`formats.venueParts`, `entryType`, the periodical / document /
publisher rules). `test/formats-snapshot.test.js` keeps a reviewed snapshot of that reading for every line of the venue corpus
(`test/fixtures/formats.expected.json`, as the GB/T line of an invented paper, which shows the type code and every field). A change to
`src/lib/formats.js` fails it with the exact lines it changes: read each one, then `npm run test:update`. Five rounds of review on
2026-10-22 showed that each rule meant for a few lines moves others; the snapshot is how you see them.

## Adding a setting

The settings are one table, `SETTINGS` in `src/lib/prefs.js`. Defaults, validation (`normalize`), patches
(`apply`: the presets, the configuration editor, *Import file*) and the guide for AI agents (`lib/agent.js`) are
all derived from it, so a setting is added in one place:

1. **A row in `SETTINGS`**: `bool(path, default, doc)`, `choice(path, values, default, doc)`, `color(path, doc)`
   or `language(path, none, doc)`. The path is where the value lives in the stored record (`panel.years` is
   `{ panel: { years } }`); the doc is the line the agent guide shows. Put it next to its group: the groups
   `roles`, `ranks`, `marks`, `hide`, `panel` and `copy` (`ROLES`, `PANEL_PARTS`, `COPY_BUTTONS` …) are read from
   the table, so a new `panel.<part>` or `copy.<format>` row joins its group by itself.
2. **Its effect**: read `prefs.<path>` where it acts (`content/main.js`, `content/panel.js`, the popup). A new
   panel part needs its section hidden in `panel.update()`; a new copy format needs its text in
   `lib/formats.js`, its case in `exportText()` (`content/main.js`) and its label in `COPY_LABEL`
   (`content/dom.js`).
3. **Its control on the settings page** (`src/options/options.js`), carrying `data-pref="<path>"`:
   `option()` for a switch, `segmented()` for a choice, `languageSelect()` for a language. The end-to-end check
   "every setting has its control on the settings page" (in `test/e2e/run.mjs`) fails when a setting has no
   control or a control names no setting.
4. **Its words in every language**: the label and the hint go into all 30 `src/_locales/*/messages.json`.
   `test/i18n.test.js` fails when a folder lacks a key of the English one, and `test/extension.test.js` when the
   code asks for a string English lacks or English holds a string nothing uses.
5. **The preview**, when it changes what a page draws: `renderPreview()` and `panelModel()` in `options.js` run the
   real panel and chips.
6. **An end-to-end check** of what it does, and a decision on the presets (`PRESETS`: a preset changes only what
   it names; `test/prefs.test.js` keeps every preset a valid patch).

A setting that sends anything over the network must be off by default, no preset may switch it on, and
`PRIVACY.md` must say what it sends and where.

## When Scholar changes its markup

The panel shows a layout warning when most rows have no author line. To see exactly what broke, save a
profile page (Chrome: File → Save Page As → "Webpage, HTML Only") and run

```bash
npm run check:profile -- page.html [--owner "Name"] [--shot out.png]
```

It loads the unmodified extension in Chromium, serves that file offline as a Scholar profile, and
checks that every selector in `src/content/scholar.js` still exists and that the row tints, rank chips
and award marks it drew equal the pure libraries' result for an independent reading of the same HTML.
Nothing is fetched or sent.

To check the live site instead, paste `scripts/check-scholar-markup.js` into the DevTools console of a real
profile page and of a paper's own page ("View article"): it counts every Scholar class and id the extension
reads or hides (rows, author and venue lines, the *Show more* button, the sidebar blocks, the paper page's
field table) and names the ones that are gone. A test keeps that list equal to what the source uses.

## Data

The rank lists are generated from `data/*.json` (see `data/README.md` for provenance and how the CCF
PDF is extracted). Edit those, never `src/data/ccf.js` / `core.js` / `awards.js` by hand — a test fails
when they are stale. `data/awards-2026.json` entries need an official source URL and a quoted snippet
that contains the title (`scripts/awards/merge-raw.mjs` checks this).

Rank data is checked against its official sources every Monday (`.github/workflows/data-fresh.yml`, which runs
`node scripts/check-data-fresh.mjs`). The run fails with exit 1 when the CCF catalogue or the ICORE export changed,
is gone, or a newer edition is offered — then regenerate the data as `data/README.md` describes — and with exit 2
when a source could not be reached or refused the check (no verdict: look again later, or by hand). The CCF's site refuses
automated requests: the run warns, and fails when nobody has looked at its page for 120 days (`data/README.md`).

### Look at the screens

Every automated check can be green on a broken layout: a label cut into single letters overflows nothing, a comparison sign mirrored in a
right-to-left line is only text, a bar that pushes the table down by 30 px is no failure of any assertion. After any change to a style, a label or
a layout, `npm run test:e2e` and look at the pictures it writes (the folder is printed at the end: `panel-all.png`, `popup.png`, `narrow.png`,
`showcase.png`, the `lang-*.png` of five languages, `settings-ar.png`), then take the state you changed in a few languages (the Arabic panel is the
right-to-left test, Hungarian and Finnish the long words, Chinese and Japanese the lines with no spaces) and at a narrow width. Measure positions in the page's coordinates
(`getBoundingClientRect().top + scrollY`: a click may scroll). The end-to-end run also asks that no button's words wrap, that a copy button
keeps its place while it says *Copied*, that a filter leaves the search box where it was and that the section links are one Tab stop; add
the check for a defect you fix, so that it is found by a run and not by a person.

### Accessibility audit

`node scripts/axe-audit.mjs` runs axe-core 4.10's default rules (fetched once from cdnjs into the git-ignored
`.cache/`, never a dependency) over the panel on the local Scholar stand-in — light, with the system in dark mode,
filtered with the unranked-venue list open, every part on, the narrow-window layout, and in Arabic, Japanese, Thai
and German — the settings page (light and dark) and the toolbar popup (no profile tab). It exits 1 on any violation.
CI runs it (in the demo job, half a minute), and so does `npm run check:all`; run it by itself after a change to
the markup or the colours of the panel, the settings page or the popup. A unit test (`test/extension.test.js`) keeps the faint text colours at a contrast of 4.5:1 or more.

### The website

The project site (30 languages) lives on the orphan branch `site` (source) and `gh-pages` (the built pages; GitHub Pages serves them). Work on it in
a worktree: `git worktree add ../scholar-roles-and-ranks-site site`. There: `npm run verify` builds and checks, `npm run deploy` builds, checks and
pushes `gh-pages` (no CI involved). Its build reads this repository (`EXT_DIR`, by default `../google-scholar-highlighter`): the hero picture is
`store/chrome/images/screenshot-1.jpg` (`npm run store:images`), and the *Try it* section is the settings page itself, built into the site by
`node scripts/build-demo.mjs --out <site>/_site/demo` (see [The web demo](docs/ARCHITECTURE.md#the-web-demo)). Its privacy page is a copy of
`PRIVACY.md` (`npm run sync-privacy` there after changing it here).

### The addresses of papers

`data/links-2026.json` says which volume a paper's address names, so that a search result whose venue Scholar cut still gets its rank without a request
([Search results](docs/ARCHITECTURE.md#search-results)). To renew it (once a year is enough: a volume that is not in it only means a *Find rank* button):

1. `node scripts/journal-names.mjs pull` reads Crossref's list of journals (their ISSNs), then `node scripts/links/pull.mjs` reads the volumes from Crossref's public API into the git-ignored `.cache/links/`: one request at a time, no key and no address of yours. The seven million papers of the IEEE take about eleven hours the first time; later only the months since the last run are read.
   It goes on where it was stopped, and it counts every year of a source against Crossref's own total: a line that says `SHORT` means *run it again*. The ACL Anthology's venue pages and PMLR's front page are read with `node scripts/page-cache.mjs <address>`.
2. `node scripts/links/build.mjs --odd` lists the titles that say more than their venue's name. Read them: a companion volume that does not say so goes into `NOT` in that file, a
   word that marks one into `SECONDARY` in `src/lib/venues.js`.
   `node scripts/links/build.mjs --chapters` lists the volumes that only the records of their chapters place at a listed conference: `beside` it, `known` by it, or `left` out for you to decide (`KNOWN_BY_CHAPTERS`, `OF_ANOTHER` in that file).
   `node scripts/links/names.mjs` compares each conference name in those records with the ranks of its volumes: a name under `missed` wants an alias, one under `other` has another venue's rank and may want a `shadow`. With `--write` it renews `test/fixtures/springer-conferences.json`; read what `npm run test:update` then puts there.
3. `node scripts/links/build.mjs`, `npm run data`, then `node scripts/links/check.mjs`: it measures the table on random papers that were not used to build it and lists every one where
   the address and the paper's own venue disagree.

### Adding an award source

1. Find the organisation's *own* page (the conference series, society or steering committee; never a
   news item, Wikipedia or an aggregator) that lists winners with the paper's title and authors. A page
   behind a bot check or a CAPTCHA is skipped, not worked around; record it in `docs/ROADMAP.md`.
2. Save the page (`node scripts/page-cache.mjs <https-url>` keeps a copy in the git-ignored `.cache/pages/` and prints its path; a page already saved is not fetched again), then add a reader to `scripts/awards/tot.mjs` and register its mode in the dispatch and
   `PAGES` tables. A PDF is first turned into text with `swift scripts/awards/pdf-text.swift file.pdf > file.txt`
   (macOS PDFKit); the reader takes that text. Readers refuse what they do not recognise: a heading that
   names the year, authors that are all person names, a line that is a title and not an author list.
3. Run `node scripts/awards/tot.mjs <mode> <saved-file> <page-address> > raw.json` and read every entry
   against the page. The command also drops any entry whose conference the page never mentions.
4. Add a synthetic-page test in `test/awards-sources.test.js`, the page's host to
   `test/fixtures/award-source-hosts.json`, then `node scripts/awards/merge-raw.mjs raw.json --write`,
   `npm run data` and `node scripts/awards/coverage.mjs` (its output is the *Entries* row of `data/README.md`).
5. A title the page misprints goes in `data/exclusions.json` under `correct`; update `data/README.md`,
   `README.md` and `README.zh-CN.md` (the award count), the changelog and the version, and run `npm test` and
   `npm run test:e2e`.

## Chrome first

Features, APIs and UI are designed for Chrome; Edge and other Chromium browsers should simply work.
Safari lives in `contrib/safari` as a best-effort wrapper and must never constrain the Chrome code.

## Conventions

- `src/lib/` is pure (no DOM, no `chrome.*`) so it stays unit-testable in Node.
- Everything the extension adds to Scholar's DOM is prefixed `rr-` (ids, classes, `data-rr-*`); the shared
  namespace is `globalThis.RolesRanks`.
- User-visible strings live in `src/_locales/<language>/messages.json`, one folder for each of the 30 languages
  listed in `src/lib/i18n.js`. Every folder has exactly the English keys with the same placeholders (English
  may add `…One` singular forms); `test/i18n.test.js` checks it. `README.md` and `README.zh-CN.md` say the same
  thing in the same structure.
- Plain, descriptive names — no coined words.

## Releasing

1. Raise the version in `src/manifest.json`, turn `## Unreleased` in `CHANGELOG.md` into the version's entry (`## <version> — <date>`), run `npm run agents:doc` and `npm run check:all`.
2. Push the commit, then the tag: `git tag v<version> && git push origin v<version>`.
3. `.github/workflows/release.yml` tests, builds the zip (`scripts/package-chrome.sh`) and attaches it, with its SHA-256, to a **draft** release. The text is the
   changelog's entry with the install steps over it (`scripts/release-notes.mjs`, which refuses a tag that is not the manifest's version).
4. Read the draft on GitHub and publish it. Nothing is public before that.
5. For the Chrome Web Store, build the same commit here and run `node scripts/package-record.mjs --write`: it checks the zip against `src/` and writes the record in
   `store/chrome/package-check.md`. The owner uploads the zip into the existing item and submits it (`store/README.md`, section H). Most people have the extension from
   there: they get a version when Google has reviewed it, not when the release is published.
