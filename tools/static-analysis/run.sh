#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/pinned-tools.sh"
repository="$(cd "$here/../.." && pwd)"
cd "$repository" || exit 2

mode="${1:-gate}"
if [[ "$mode" != "gate" && "$mode" != "baseline" ]]; then
  echo "usage: tools/static-analysis/run.sh gate|baseline" >&2
  exit 2
fi

gitleaks_baseline="$here/gitleaks-baseline.json"
periphery_baseline="$here/periphery-baseline.json"
helper="native/helper"
reports="$(mktemp -d)"
failed=()

step() {
  local name="$1"
  shift
  local started=$SECONDS
  echo "== $name"
  if "$@"; then
    echo "-- $name: passed in $((SECONDS - started)) s"
  else
    echo "-- $name: FAILED in $((SECONDS - started)) s"
    failed+=("$name")
  fi
}

node_dependencies() {
  pnpm audit
}

lockfile_vulnerabilities() {
  local scanner
  scanner="$(pinned_tool osv-scanner)"
  export OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY="$repository/.local/osv-databases"
  "$scanner" scan source --offline-vulnerabilities --download-offline-databases \
    --lockfile pnpm-lock.yaml --lockfile voice/uv.lock >/dev/null 2>&1 || true
  "$scanner" scan source --offline --offline-vulnerabilities \
    --lockfile pnpm-lock.yaml --lockfile voice/uv.lock
}

python_dependencies() {
  local requirements="$reports/requirements.txt"
  (cd voice && uv export --frozen --no-hashes --no-emit-project --all-groups --output-file "$requirements" >/dev/null) &&
    uv tool run pip-audit@2.10.1 --requirement "$requirements" --no-deps --disable-pip --progress-spinner off
}

licences() {
  node packages/quality/src/main.ts licences
}

secrets() {
  local gitleaks report="$reports/gitleaks.json"
  gitleaks="$(pinned_tool gitleaks)"
  if [[ "$mode" == "baseline" ]]; then
    "$gitleaks" git . --no-banner --redact --log-level error --baseline-path "$gitleaks_baseline" --exit-code 1 &&
      "$gitleaks" git . --no-banner --redact --log-level error --report-format json --report-path "$report" --exit-code 0 &&
      cp "$report" "$gitleaks_baseline"
    return
  fi
  "$gitleaks" git . --no-banner --redact --log-level error --baseline-path "$gitleaks_baseline" --exit-code 1
}

unused_swift() {
  local periphery
  periphery="$(pinned_tool periphery)"
  local testing_flags=()
  while IFS= read -r flag; do testing_flags+=("$flag"); done < <(bash "$helper/scripts/testing-flags.sh")
  if [[ "$mode" == "baseline" ]]; then
    (cd "$helper" && "$periphery" scan --retain-public --quiet --relative-results --strict \
      --baseline "$periphery_baseline" -- --scratch-path .build/periphery ${testing_flags[@]+"${testing_flags[@]}"}) &&
      (cd "$helper" && "$periphery" scan --retain-public --quiet --relative-results \
        --write-baseline "$periphery_baseline" -- --scratch-path .build/periphery ${testing_flags[@]+"${testing_flags[@]}"})
    return
  fi
  (cd "$helper" && "$periphery" scan --retain-public --quiet --relative-results --strict \
    --baseline "$periphery_baseline" -- --scratch-path .build/periphery ${testing_flags[@]+"${testing_flags[@]}"})
}

swift_concurrency() {
  local log="$reports/strict-concurrency.log" count
  local testing_flags=()
  while IFS= read -r flag; do testing_flags+=("$flag"); done < <(bash "$helper/scripts/testing-flags.sh")
  rm -rf "$helper/.build/strict-concurrency"
  if ! swift build --package-path "$helper" --build-tests --scratch-path "$helper/.build/strict-concurrency" \
    ${testing_flags[@]+"${testing_flags[@]}"} -Xswiftc -strict-concurrency=complete >"$log" 2>&1; then
    cat "$log"
    return 1
  fi
  count="$(grep -E '^/.*: warning: ' "$log" | sort -u | wc -l | tr -d ' ')"
  if [[ "$mode" == "baseline" ]]; then
    node packages/quality/src/main.ts record swift-strict-concurrency-warnings "$count"
    return
  fi
  node packages/quality/src/main.ts ratchet swift-strict-concurrency-warnings "$count"
}

started=$SECONDS
step "npm dependencies (pnpm audit)" node_dependencies
step "lockfile vulnerabilities (osv-scanner)" lockfile_vulnerabilities
step "python dependencies (pip-audit)" python_dependencies
step "licences" licences
step "secrets in the history (gitleaks)" secrets
step "unused Swift code (periphery)" unused_swift
step "Swift strict concurrency" swift_concurrency
rm -rf "$reports"

echo
echo "static analysis ($mode): $((SECONDS - started)) s"
if [[ "${#failed[@]}" -gt 0 ]]; then
  printf 'failed: %s\n' "${failed[@]}"
  exit 1
fi
echo "verdict: passes"
