#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(cd ../.. && pwd)"
testing_flags=()
while IFS= read -r flag; do testing_flags+=("$flag"); done < <(bash scripts/testing-flags.sh)
source "$root/tools/static-analysis/pinned-tools.sh"

echo "swift: compiler warnings are errors"
swift build --build-tests --scratch-path .build/quality ${testing_flags[@]+"${testing_flags[@]}"} -Xswiftc -warnings-as-errors

echo "swift: format"
swift format lint --strict --recursive Sources Tests

echo "swift: lint"
swiftlint="$(pinned_tool swiftlint)"
sourcekit="$(find "$(xcode-select -p)" -maxdepth 6 -type d -name sourcekitdInProc.framework -path '*usr/lib*' | head -n 1)"
lint_report="$(mktemp)"
lint_status=0
DYLD_FRAMEWORK_PATH="$(dirname "$sourcekit")" "$swiftlint" lint --quiet --reporter json >"$lint_report" || lint_status=$?
if [[ "$lint_status" -gt 2 ]]; then
  cat "$lint_report"
  exit 1
fi
QUALITY_ROOT="$root" node "$root/packages/quality/src/main.ts" baseline-check swift-lint swiftlint native/helper "$lint_report"
rm -f "$lint_report"
