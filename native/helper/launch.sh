#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
app="${CROWD_CONTROL_HELPER_APP:-$here/build/Crowd Control.app}"

if [[ $# -lt 1 ]]; then
  echo "usage: launch.sh <data-dir> [--owner-pid <pid>] [other helper arguments]" >&2
  exit 64
fi
data_dir="$1"
shift

if [[ ! -x "$app/Contents/MacOS/crowd-control-helper" ]]; then
  echo "launch.sh: $app is missing; run pnpm helper:build first" >&2
  exit 66
fi

mkdir -p "$data_dir"
chmod 700 "$data_dir"
rm -f "$data_dir/helper.log"

open -n -g -j \
  --stdout "$data_dir/helper.log" \
  --stderr "$data_dir/helper.log" \
  "$app" --args --data-dir "$data_dir" "$@"

for _ in $(seq 1 200); do
  if [[ -S "$data_dir/playback.sock" ]]; then
    pid="$(head -n 1 "$data_dir/helper.lock")"
    echo "pid=$pid"
    echo "control=$data_dir/control.sock"
    exit 0
  fi
  sleep 0.05
done

echo "launch.sh: the helper did not open its sockets in 10 s" >&2
cat "$data_dir/helper.log" >&2 2>/dev/null || true
exit 69
