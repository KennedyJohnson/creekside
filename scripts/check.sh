#!/usr/bin/env bash
# Fast checks; CI runs this on every PR. Keep in sync with .github/workflows/ci.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run build
