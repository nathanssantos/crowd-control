#!/bin/sh
set -eu
voice_dir=$(cd "$(dirname "$0")/.." && pwd)
cd "$voice_dir"
uv_bin=$(command -v uv || echo "$HOME/.local/bin/uv")
ruff="ruff@0.17.6"
mypy="mypy@2.4.1"
vulture="vulture@2.16"
root_dir=$(cd "$voice_dir/.." && pwd)
bridge_dir="$root_dir/apps/daemon/bridge"

echo "python: no comments"
"$uv_bin" run --no-project --python 3.12 python scripts/no_comments.py src tests scripts "$bridge_dir"
echo "python: format"
"$uv_bin" tool run "$ruff" format --check .
"$uv_bin" tool run "$ruff" format --check --config pyproject.toml "$bridge_dir"
reports=$(mktemp -d)
echo "python: lint"
"$uv_bin" tool run "$ruff" check --output-format json --exit-zero . >"$reports/ruff.json"
QUALITY_ROOT="$root_dir" node "$root_dir/packages/quality/src/main.ts" baseline-check python-ruff ruff voice "$reports/ruff.json"
"$uv_bin" tool run "$ruff" check --config pyproject.toml "$bridge_dir"
echo "python: unused code"
"$uv_bin" tool run "$vulture" src scripts tests --min-confidence 80
echo "python: types"
mypy_status=0
"$uv_bin" tool run "$mypy" >"$reports/mypy.txt" || mypy_status=$?
"$uv_bin" tool run "$mypy" --allow-untyped-defs --allow-incomplete-defs --allow-untyped-calls \
  --check-untyped-defs tests >>"$reports/mypy.txt" || tests_status=$?
if [ "$mypy_status" -gt 1 ] || [ "${tests_status:-0}" -gt 1 ]; then
  cat "$reports/mypy.txt"
  exit 1
fi
QUALITY_ROOT="$root_dir" node "$root_dir/packages/quality/src/main.ts" baseline-check python-mypy mypy voice "$reports/mypy.txt"
"$uv_bin" tool run "$mypy" --strict "$bridge_dir"
rm -rf "$reports"
