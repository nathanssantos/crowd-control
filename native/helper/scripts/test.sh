#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
testing_flags=()
while IFS= read -r flag; do testing_flags+=("$flag"); done < <(bash scripts/testing-flags.sh)
swift build --product crowd-control-helper
swift test ${testing_flags[@]+"${testing_flags[@]}"} "$@"
