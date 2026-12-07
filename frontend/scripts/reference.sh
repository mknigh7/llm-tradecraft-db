#!/usr/bin/env bash
# Makes the reference pictures of the design canvas in frontend/.reference/
# (ignored by git), from the export in docs/. Runs in Playwright's
# container with no network: the export is opened there and nowhere else.
#
#   scripts/reference.sh [Artboard ...]
set -euo pipefail

frontend="$(cd "$(dirname "$0")/.." && pwd)"
root="$(dirname "$frontend")"
version="$(node -p "require('$frontend/package.json').devDependencies['@playwright/test']")"
mkdir -p "$frontend/.reference"

exec docker run --rm --network none --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$frontend":/work:ro \
  -v "$root/docs":/docs:ro \
  -v "$frontend/.reference":/out \
  -w /work \
  "mcr.microsoft.com/playwright:v${version}-noble" \
  node scripts/reference/make.mjs "/docs/Tradecraft DB frontend.html" /docs/design-canvas/v49 /out "$@"
