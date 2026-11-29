#!/usr/bin/env bash
set -euo pipefail
developer="$(xcode-select -p)"
frameworks="$developer/Library/Developer/Frameworks"
interop="$developer/Library/Developer/usr/lib"
if [[ -d "$frameworks/Testing.framework" ]]; then
  printf '%s\n' -Xswiftc -F -Xswiftc "$frameworks" -Xlinker -F -Xlinker "$frameworks" \
    -Xlinker -rpath -Xlinker "$frameworks" -Xlinker -rpath -Xlinker "$interop"
fi
