#!/usr/bin/env bash
# Starts a fresh Reja instance (empty data dir) on :8099 for Playwright.
set -euo pipefail
export PATH="$HOME/sdk/go/bin:$HOME/go/bin:$PATH"
cd "$(dirname "$0")/.."
(cd web && npm run build)
exec go run ./cmd/reja --port 8099 --data "$(mktemp -d)"
