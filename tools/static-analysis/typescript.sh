#!/usr/bin/env bash
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../.."
reports="$(mktemp -d)"

echo "typescript: unused code (knip)"
knip_status=0
pnpm exec knip --no-progress --reporter json >"$reports/knip.json" || knip_status=$?
if [[ "$knip_status" -gt 1 ]]; then
  cat "$reports/knip.json"
  exit 1
fi
node packages/quality/src/main.ts baseline-check typescript-unused knip . "$reports/knip.json"

echo "typescript: duplication (jscpd)"
pnpm exec jscpd --silent --threshold 100 --reporters json --output "$reports/jscpd" >/dev/null
node packages/quality/src/main.ts baseline-check typescript-duplication jscpd . "$reports/jscpd/jscpd-report.json"

rm -rf "$reports"
