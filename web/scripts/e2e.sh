#!/bin/sh
# Playwright with nixpkgs' browsers (the design's 12.4). Arguments go to Playwright.
set -eu
cd "$(dirname "$0")/.."
browsers=$(nix build nixpkgs#playwright-driver.browsers --no-link --print-out-paths)
driver=$(nix eval --raw nixpkgs#playwright-driver.version)
if ! ls "$browsers" | grep -q '^webkit'; then
  echo "e2e: nixpkgs' playwright browsers at $browsers hold no WebKit build for this machine" >&2
  [ "${INBOX_E2E_NO_WEBKIT:-}" = 1 ] || exit 3
fi
export PLAYWRIGHT_BROWSERS_PATH="$browsers" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 INBOX_PLAYWRIGHT_DRIVER="$driver"
env -u TMUX npm run build
exec env -u TMUX node node_modules/@playwright/test/cli.js test "$@"
