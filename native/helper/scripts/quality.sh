#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(cd ../.. && pwd)"
source scripts/testing-flags.sh

swiftlint_version="0.65.1"
swiftlint_checksum="c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0"
swiftlint_folder="$root/.local/tools/swiftlint-$swiftlint_version"
strict_build=".build/strict-concurrency"

echo "swift: compiler warnings are errors"
swift build --build-tests --scratch-path .build/quality "${testing_flags[@]}" -Xswiftc -warnings-as-errors

echo "swift: format"
swift format lint --strict --recursive Sources Tests

if [[ ! -x "$swiftlint_folder/swiftlint" ]]; then
  download="$(mktemp -d)"
  curl --fail --silent --show-error --location --output "$download/swiftlint.zip" \
    "https://github.com/realm/SwiftLint/releases/download/$swiftlint_version/portable_swiftlint.zip"
  echo "$swiftlint_checksum  $download/swiftlint.zip" | shasum -a 256 --check --status
  mkdir -p "$swiftlint_folder"
  unzip -q -o "$download/swiftlint.zip" -d "$swiftlint_folder"
  rm -rf "$download"
fi
sourcekit="$(find "$(xcode-select -p)" -maxdepth 6 -type d -name sourcekitdInProc.framework -path '*usr/lib*' | head -n 1)"
echo "swift: lint"
lint_report="$(mktemp)"
lint_status=0
DYLD_FRAMEWORK_PATH="$(dirname "$sourcekit")" "$swiftlint_folder/swiftlint" lint --quiet --reporter json >"$lint_report" || lint_status=$?
if [[ "$lint_status" -gt 2 ]]; then
  cat "$lint_report"
  exit 1
fi
QUALITY_ROOT="$root" node "$root/packages/quality/src/main.ts" baseline-check swift-lint swiftlint native/helper "$lint_report"
rm -f "$lint_report"

echo "swift: strict concurrency"
rm -rf "$strict_build"
log="$(mktemp)"
swift build --build-tests --scratch-path "$strict_build" "${testing_flags[@]}" -Xswiftc -strict-concurrency=complete >"$log" 2>&1 || {
  cat "$log"
  exit 1
}
count="$(grep -E '^/.*: warning: ' "$log" | sort -u | wc -l | tr -d ' ')"
rm -f "$log"
QUALITY_ROOT="$root" node "$root/packages/quality/src/main.ts" ratchet swift-strict-concurrency-warnings "$count"
