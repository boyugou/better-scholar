# Package check

Part A is the procedure: anyone can repeat it, and it should be repeated for every upload. Part B is the record of one build; its
numbers belong to that build and nothing else. When `src/` changes, commit it, build again and run
`node scripts/package-record.mjs --write`, which makes the checks of part A on the zip and writes part B from it (earlier records are in the
history of this file).

## A. Procedure

1. Work on the commit you will submit. `git status` is clean and `npm test` passes.
2. Build: `bash scripts/package-chrome.sh`.
   - It reads the version from `src/manifest.json`, runs `node scripts/build-data.mjs --check` (is the bundled rank and award
     data what `data/*.json` generates; local, no network), then zips the contents of `src/` with `manifest.json` at the root
     and every dotfile left out (`zip -r -q "$OUT" . -x '.*' '*/.*'`).
   - Output: `dist/better-scholar-chrome-<version>.zip`. `dist/` is git-ignored. It needs neither a clean tree nor the network.
3. Check the file. Commands for macOS; on Linux use `stat -c%s` for `stat -f%z` and `sha256sum` for `shasum -a 256`.
   Replace `Z` by the zip's name.

   | Check | Command | Expect |
   |---|---|---|
   | The name carries the version | `grep '"version"' src/manifest.json` | the number in the zip's name |
   | Size | `stat -f%z Z` | about 2 MB; the store takes up to 2GB (limits table below) |
   | Not damaged | `unzip -t Z` | "No errors detected in compressed data" |
   | `manifest.json` at the top | `unzip -l Z \| grep ' manifest.json$'` | one line, no folder before the name |
   | The zip is `src/` and nothing else | `d=$(mktemp -d) && unzip -q Z -d "$d" && diff -rq "$d" src` | no output |
   | Files and folder entries | `unzip -Z1 Z \| grep -vc '/$'` and `unzip -Z1 Z \| grep -c '/$'` | the counts of part B (files; folders) |
   | No development files | `unzip -Z1 Z \| grep -E '(^\|/)\.\|\.(md\|mjs\|sh\|map)$\|test\|fixture'` | no output |
   | SHA-256 of the file | `shasum -a 256 Z` | write it down; the same checkout gives the same hash again |
   | Digest of the contents | `(cd "$d" && find . -type f \| LC_ALL=C sort \| xargs shasum -a 256 \| shasum -a 256)` | the digest of part B when `src/` is the same: it does not depend on file times |
   | The manifest against the store's limits | the table in part B | every row OK |

   The two rows that use `$d` (the unzipped folder) belong together: run them in one shell. `diff -rq` prints nothing when the
   zip holds exactly the files of `src/`.

4. Smoke test: unzip into a folder, load it with chrome://extensions → Developer mode → Load unpacked, open the test profile of
   `listing.md` §5, and check the panel, the popup and the settings page.
5. `node scripts/package-record.mjs --write` repeats step 3 and replaces the record in part B; it refuses a zip that is not `src/` as committed.

The SHA-256 of the zip file identifies the file you upload. The zip stores each file's time, so a checkout made at another time
gives another file hash from the same commit; the digest of the contents is what two builds of the same `src/` have in common.

<!-- record:start (written by scripts/package-record.mjs) -->
## B. Record: better-scholar-chrome-2.43.0.zip

Built from `src/` as of commit `f6b3907e`, version 2.43.0; written by `scripts/package-record.mjs` on 2026-12-24. When `src/` changes, build again and
replace this record (part A).

| | |
|---|---|
| File | `dist/better-scholar-chrome-2.43.0.zip` |
| Size | 1,921,607 bytes |
| SHA-256 of the file | `85b03be03dfc4fe5ab2769643ede4aaf4d36957db55e311864bbb472309d1898` |
| Digest of the contents | `689958302cf85956b65c7548f9a34ba19861e291ba85a299d94ff1891b69905b` |
| Entries | 116: 79 files and 37 folders |
| Uncompressed | 5,375,783 bytes |
| `unzip -t` | no errors |
| Against `src/` | the same files, byte for byte |
| Content script 1 | 30 JS files on 187 patterns |
| Content script 2 | 2 JS files on 187 patterns |
| Content script 3 | 20 JS files on 187 patterns |

By folder:

| Folder | Files | Uncompressed bytes |
|---|---|---|
| `data/` | 5 | 2,971,829 (55%) |
| `_locales/` | 30 | 1,383,610 (26%) |
| `lib/` | 17 | 469,807 (9%) |
| `content/` | 14 | 292,667 (5%) |
| `options/` | 4 | 185,227 (3%) |
| `popup/` | 3 | 33,833 (1%) |
| `(root)` | 2 | 29,718 (1%) |
| `icons/` | 4 | 9,092 (0%) |
| Total | 79 | 5,375,783 |

The files, with their sizes in bytes (the 30 files `_locales/<code>/messages.json` are 39,508 to 65,507 bytes each):

```text
    1252  background.js
    2197  content/bridge.js
    6566  content/chips.js
    6305  content/detail.js
   12737  content/dom.js
    5117  content/image.js
    2322  content/lang-redirect.js
   72046  content/main.js
    4252  content/pages.js
   80715  content/panel.js
   16351  content/results.js
    9662  content/scholar.js
    3701  content/semantic.js
   12006  content/store.js
   58690  content/styles.css
  122593  data/aliases.js
 1184972  data/awards.js
  147837  data/ccf.js
   82726  data/core.js
 1433701  data/links.js
    5696  icons/icon-128.png
     496  icons/icon-16.png
     755  icons/icon-32.png
    2145  icons/icon-48.png
   20083  lib/agent.js
    8215  lib/analysis.js
    7605  lib/awards.js
    4043  lib/duplicates.js
   54366  lib/formats.js
   12011  lib/history.js
    4035  lib/i18n.js
   25704  lib/links.js
   21027  lib/marks.js
   10865  lib/metrics.js
   30081  lib/names.js
    3629  lib/pages.js
    5433  lib/palette.js
   53183  lib/prefs.js
   21345  lib/query.js
    6776  lib/results.js
  181406  lib/venues.js
   28466  manifest.json
   14784  options/editor.js
   59938  options/options.css
    2323  options/options.html
  108182  options/options.js
   15387  popup/popup.css
     901  popup/popup.html
   17545  popup/popup.js
```

The description's length in characters, longest first (the store takes 132): es 131, ru 130, uk 129, en 128, vi 128, it 127, pt_BR 127, ro 127, da 126, fr 126, id 126, pt_PT 126, hu 125, hi 124, cs 123, fi 123, de 122, pl 122, tr 122, nl 121, no 120, el 118, sv 118, th 117, ar 110, he 105, ko 82, ja 81, zh_CN 78, zh_TW 76.
<!-- record:end -->

### Anything that should not ship?

Nothing found.

- No tests, scripts, docs, fixtures, Markdown, shell or `.mjs` files, no dotfiles (`.DS_Store` included), no source maps. `src/`
  holds none either.
- No unused file: every file is loaded by something. The scripts and the stylesheet of the main content script and the 2
  scripts of the second one are listed in `manifest.json`; `popup/popup.html` and `options/options.html` load the rest of
  `lib/`, `content/` and `data/` that they use (and `options/editor.js`); the four icons are named in the manifest;
  `background.js` is the service worker; `test/extension.test.js` checks that every script on disk is loaded somewhere.
- The large file is `data/awards.js` (its size is in the table above): the bundled award list behind the award chips. It is
  used. `data/ccf.js` contains 679 dblp and publisher URLs from the CCF list; they are data, never requested.
- Code is not minified or obfuscated (the policy allows minification but not obfuscation; readable code helps the review).

Not a store issue, for the record: the whole main content script, data included, and its stylesheet are injected on every
`/citations*` page, including author search and paper pages, where `content/main.js` returns at once (`isProfile()`).

### Manifest against the store's requirements

The limits were read on 2026-10-15 in developer.chrome.com's manifest reference ("name", "short_name", "description") and
in "Prepare your extension" and "Publish in the Chrome Web Store".

| Item | Value in the package | Requirement | Result |
|---|---|---|---|
| Zip layout | `manifest.json` at the root | "Make sure you place the manifest file in the root directory, not in a folder." | OK |
| Size | in the record above | "The maximum supported file size for an extension package is 2GB." | OK |
| `manifest_version` | 3 | MV3 | OK |
| `name` | `__MSG_extName__` → en "Better Scholar" (14 characters; the same in all 30 locales) | "maximum of 75 characters" | OK |
| `short_name` | `__MSG_extShortName__` → "Better Scholar" (14) | "maximum of 12 characters recommended" | Over the recommendation; not enforced |
| `description` | `__MSG_extDescription__` (lengths in the record above) | "no more than 132 characters" | OK |
| Longest description of the 30 locales | in the record above | 132 | OK, at the limit |
| `version` | in the record above | higher than any version uploaded before | OK for a first upload |
| `default_locale` | `en`, and `_locales/en/messages.json` exists | needed when `_locales` exists | OK |
| `minimum_chrome_version` | 111 | none (111 is for CSS `color-mix`: `CHANGELOG.md` 2.11.0, "Chrome 111 or newer, for `color-mix`") | OK |
| `icons` | 16, 32, 48, 128; measured 16×16, 32×32, 48×48, 128×128 PNG with alpha | 128×128 required; 48×48 for the extensions page; 16×16 favicon | OK |
| `action` | `popup/popup.html`; `default_icon` 16, 32 | none | OK |
| `options_ui` | `options/options.html`, `open_in_tab: true` | none | OK |
| `permissions` | `["storage"]` | only what is used | OK (used by `content/store.js`, `content/dom.js`, `content/lang-redirect.js`, the settings page) |
| `host_permissions`, `optional_permissions`, `web_accessible_resources`, `externally_connectable`, `content_security_policy` | absent | | OK (default MV3 CSP) |
| `background` | `{ "service_worker": "background.js" }` | | OK |
| Content script 1 | 187 patterns `https://scholar.google.<domain>/citations*`; the JS files of `src/manifest.json` and `content/styles.css`; `document_idle` | | OK |
| Content script 2 | 187 patterns `https://scholar.google.<domain>/*`; `lib/i18n.js` and `content/lang-redirect.js`; `document_start` | | OK; needs the justification in `listing.md` |
| Match patterns overall | 374, all `https://scholar.google.…`; no `http:`, no `<all_urls>`, no wildcard host (counted by `scripts/package-record.mjs`) | | OK |

The 187 domains are the 187 entries of https://www.google.com/supported_domains (fetched 2026-10-15; the same set).

The description's length in every locale is in the record above; `test/i18n.test.js` checks the limit of 132 (and the
75 of the name) on every run.
