#!/bin/sh
# Playwright's two engines from nixpkgs, with no gateway: the look layer's CSS spike. Arguments go to Playwright.
set -eu
cd "$(dirname "$0")/.."
browsers=$(nix build nixpkgs#playwright-driver.browsers --no-link --print-out-paths)
export PLAYWRIGHT_BROWSERS_PATH="$browsers" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
exec env -u TMUX node node_modules/@playwright/test/cli.js test --config e2e/spikes/engines.config.ts "$@"
