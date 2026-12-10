#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(grep -o '"version"[[:space:]]*:[[:space:]]*"[^"]*"' "$ROOT/manifest.json" | head -n 1 | sed -E 's/.*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/')"
RELEASE="$ROOT/release"
ARCHIVE="$RELEASE/compare-shot-v${VERSION}.zip"

mkdir -p "$RELEASE"
rm -f "$ARCHIVE"
(
  cd "$ROOT"
  zip -r "$ARCHIVE" . \
    -x '.git/*' 'release/*' 'README.md' 'PRIVACY.md' \
       '.DS_Store' '*/.DS_Store' 'Thumbs.db' '*/Thumbs.db' \
       'desktop.ini' '*/desktop.ini'
)
printf 'Created %s\n' "$ARCHIVE"
