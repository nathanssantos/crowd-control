#!/bin/sh
set -eu
voice_dir=$(cd "$(dirname "$0")/.." && pwd)
cd "$voice_dir"
uv_bin=$(command -v uv || echo "$HOME/.local/bin/uv")
ruff="ruff@0.17.6"
mypy="mypy@2.4.1"
pip_audit="pip-audit@2.10.1"

echo "python: no comments"
"$uv_bin" run --no-project --python 3.12 python scripts/no_comments.py src tests scripts
echo "python: format"
"$uv_bin" tool run "$ruff" format --check .
root_dir=$(cd "$voice_dir/.." && pwd)
reports=$(mktemp -d)
echo "python: lint"
"$uv_bin" tool run "$ruff" check --output-format json --exit-zero . >"$reports/ruff.json"
QUALITY_ROOT="$root_dir" node "$root_dir/packages/quality/src/main.ts" baseline-check python-ruff ruff voice "$reports/ruff.json"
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
echo "python: dependency audit"
requirements=$(mktemp)
"$uv_bin" export --frozen --no-hashes --no-emit-project --all-groups --output-file "$requirements" >/dev/null
"$uv_bin" tool run "$pip_audit" --requirement "$requirements" --no-deps --disable-pip --progress-spinner off
rm -f "$requirements"
rm -rf "$reports"
