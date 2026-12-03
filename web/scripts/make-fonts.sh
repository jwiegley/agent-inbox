#!/bin/sh
# The page's bundled font, made again from nixpkgs (scripts/make-fonts.py says what it is):
#
#     sh scripts/make-fonts.sh            writes fonts/inbox-sans.woff2, fonts/LICENSE.txt and fonts/fonts.json
#     sh scripts/make-fonts.sh --check    writes nothing; fails unless those files are what it would write
#
# Both the font's source and the tools are nixpkgs' own, as the flake registry's `nixpkgs` gives them, or as
# NIXPKGS names another (fonts/README.md records the revision the committed files were made at). The two Python
# packages are asked for as one environment: as two packages of `nix shell` they share no module path, and
# fonttools then cannot write WOFF2.
set -eu
cd "$(dirname "$0")/.."
nixpkgs=${NIXPKGS:-nixpkgs}
source=$(nix build --no-link --print-out-paths "$nixpkgs#ibm-plex.sans-variable.src")
exec nix shell --impure --expr "(builtins.getFlake \"$nixpkgs\").legacyPackages.\${builtins.currentSystem}.python3.withPackages (p: [ p.fonttools p.brotli ])" \
  -c python3 scripts/make-fonts.py "$source" fonts "$@"
