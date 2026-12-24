# Scholar Roles & Ranks

Chrome (Manifest V3) extension for Google Scholar profiles: authorship roles × CCF / CORE
venue ranks, as row colours, venue chips and a role × rank summary. See `README.md` and
`docs/ARCHITECTURE.md`.

## Platform policy — Chrome first

Chrome is the primary and only fully supported target. Make feature, API and UI/UX decisions
for Chrome. **Never trade Chrome functionality or UX for Safari (or any other browser's)
compatibility** — no polyfills, shims or reduced behaviour for another engine. Other Chromium
browsers should simply work.

Safari lives in `contrib/safari/` as a best-effort wrapper generated from `src/`. If a
Chrome-first change breaks it, that is acceptable: note it, don't contort the Chrome code.

## Principles

- **Precision over recall in venue matching.** A missing badge is fine; a wrong one is not. No
  substring/fuzzy fallbacks. Every result carries the rule that produced it.
- **Develop against real data.** The matcher and name logic are tuned on real Scholar strings
  (`test/fixtures`). When changing them, run `npm test`, *review* any snapshot diff in
  `test/venues.test.js`, and only then `npm run test:update`. Add new real strings to the corpora.
- Ranks are the current lists, not the rank at publication — keep saying so in the UI.
- No network access of its own beyond the user-triggered reads on Scholar itself (a paper's page, a paper's citation on a result page) and, only when
  the user switches it on (`semanticScholar`, off by default), a title lookup at Semantic Scholar's public API (titles only,
  no cookies, no referrer). Sensible further Scholar / Semantic Scholar features are welcome; keep them opt-in and keep the
  privacy text (PRIVACY.md) true.
  The one other thing it does on Scholar is press Scholar's own "Show more" button for you (the
  `autoLoad` setting, on by default; Scholar's page makes that request, about one a second, and
  the loader gives up at the first stall). No analytics, no remote code, no new permissions
  without a very good reason.
- Keep `lib/` pure (no DOM, no `chrome.*`) so it stays unit-testable in Node.
- Naming: user-visible names are plain and descriptive (no coined words). In code the shared
  namespace is `globalThis.RolesRanks`, and everything the extension adds to Scholar's DOM is
  prefixed `rr-` (ids, classes, `data-rr-*`) so it cannot collide with Scholar's `gs_` / `gsc_`.

## Layout and commands

- `src/` is the extension. No build step, no dependencies. Load it via `chrome://extensions` →
  Developer mode → Load unpacked → `src/`.
- Work is done on the branch `next` with an entry under `## Unreleased` in `CHANGELOG.md`, and goes to `main` when it is finished and `npm run check:all` passes; no version for a single fix (CONTRIBUTING.md, "Working on it for a long time").
- `npm run check` — the checks that the changes touch, side by side as far as the machine has room; `npm run check:all` before a push.
- `npm test` — unit tests (`node --test`, no dependencies).
- `npm run test:e2e` — loads the extension in Chromium (Playwright's bundled build; branded Chrome
  ≥137 ignores `--load-extension`) against `test/e2e/fixture-server.js`; `node test/e2e/results.mjs` does the result pages in a few seconds.
- `npm run data` — regenerate `src/data/{ccf,core,awards,links}.js` from `data/*.json` (a test fails if stale).
  `data/ccf-2026.json` comes from the CCF PDF via `scripts/ccf/` (see `data/README.md`);
  `data/core-2026.json` from the ICORE export via `scripts/core/build-core.mjs`.
- `src/data/aliases.js` is hand-curated: names Scholar prints that differ from the official titles.
  Every alias must point at a real dataset row (tested).
- `scripts/package-chrome.sh` → `dist/better-scholar-chrome-<version>.zip` (`dist/` is git-ignored).
- `scripts/update-scholar-domains.sh` regenerates the Scholar domain list in `src/manifest.json` —
  don't edit that list by hand.
- User-visible strings live in `src/_locales/*/messages.json` (30 languages); keep all in sync (tested).
