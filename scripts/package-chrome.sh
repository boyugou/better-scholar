#!/usr/bin/env bash
#
# Package the extension in src/ into a zip for the Chrome Web Store / Edge Add-ons,
# or for sharing as a GitHub release asset (unzip → chrome://extensions → Load unpacked).
# The same src/ folder also loads directly as an unpacked extension.
#
# Usage: scripts/package-chrome.sh
# Output: dist/better-scholar-chrome-<version>.zip (PACKAGE_DIR=<folder> writes it there instead: scripts/check.mjs only wants to know that it builds)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src"
DIST="${PACKAGE_DIR:-$ROOT/dist}"
VERSION="$(grep -o '"version"[^,]*' "$SRC/manifest.json" | head -1 | grep -o '[0-9][0-9.]*')"
OUT="$DIST/better-scholar-chrome-${VERSION}.zip"

# the bundled ranking data must match data/*.json
node "$ROOT/scripts/build-data.mjs" --check

mkdir -p "$DIST"
rm -f "$OUT"

# Zip the contents of src/ at the archive root (manifest.json must be top-level).
( cd "$SRC" && zip -r -q "$OUT" . -x '.*' '*/.*' )

echo "Built $OUT"
unzip -l "$OUT" | awk 'NR > 1 && NR <= 41'
