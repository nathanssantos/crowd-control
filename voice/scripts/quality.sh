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
echo "python: lint"
"$uv_bin" tool run "$ruff" check .
echo "python: types"
"$uv_bin" tool run "$mypy"
echo "python: dependency audit"
requirements=$(mktemp)
"$uv_bin" export --frozen --no-hashes --no-emit-project --all-groups --output-file "$requirements" >/dev/null
"$uv_bin" tool run "$pip_audit" --requirement "$requirements" --no-deps --disable-pip --progress-spinner off
rm -f "$requirements"
