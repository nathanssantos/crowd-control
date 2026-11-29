#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/pinned-tools.sh"
cd "$here/../.."
scripts=()
while IFS= read -r script; do scripts+=("$script"); done < <(git ls-files '*.sh' bin/crowd-control)
"$(pinned_tool shellcheck)" --format gcc "${scripts[@]}"
echo "shell: ${#scripts[@]} scripts pass ShellCheck"
