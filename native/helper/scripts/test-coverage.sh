#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

minimum_line_coverage=80
minimum_function_coverage=80
build="$(swift build --show-bin-path)"
profiles="$build/codecov"

rm -f "$profiles"/*.profraw
test_status=0
bash scripts/test.sh --enable-code-coverage --no-parallel || test_status=$?

merged="$(mktemp)"
xcrun llvm-profdata merge -sparse "$profiles"/*.profraw -o "$merged"
report="$(xcrun llvm-cov report "$build/CrowdControlHelperPackageTests.xctest/Contents/MacOS/CrowdControlHelperPackageTests" \
  -object "$build/crowd-control-helper" -instr-profile "$merged" -ignore-filename-regex='(\.build|Tests)/')"
rm -f "$merged"
echo "$report"
totals="$(echo "$report" | awk '$1 == "TOTAL" { gsub("%", ""); print $7, $10 }')"
read -r functions lines <<<"$totals"
echo "helper coverage: lines $lines% (minimum $minimum_line_coverage%), functions $functions% (minimum $minimum_function_coverage%)"
below=0
awk -v value="$lines" -v minimum="$minimum_line_coverage" 'BEGIN { exit !(value < minimum) }' && below=1
awk -v value="$functions" -v minimum="$minimum_function_coverage" 'BEGIN { exit !(value < minimum) }' && below=1
if [[ "$below" -eq 1 ]]; then
  echo "helper coverage is below its minimum"
  exit 1
fi
exit "$test_status"
