#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
swift run --package-path Tools -c release xcodegen generate --spec project.yml --project .
