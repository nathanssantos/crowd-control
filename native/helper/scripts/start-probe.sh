#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
swift build --product crowd-control-helper
swift build --product crowd-control-helper-measure
bin="$(swift build --show-bin-path)"
exec "$bin/crowd-control-helper-measure" start --runs 6 --binary "$bin/crowd-control-helper"
