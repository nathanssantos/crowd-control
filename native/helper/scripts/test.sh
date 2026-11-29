#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/testing-flags.sh
swift build --product crowd-control-helper
swift test "${testing_flags[@]}" "$@"
