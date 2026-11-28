#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

configuration="${CROWD_CONTROL_HELPER_CONFIGURATION:-release}"
signing_identity="${CROWD_CONTROL_HELPER_SIGN_IDENTITY:--}"
bundle_identifier="local.crowd-control.helper"
app="build/Crowd Control.app"

swift build -c "$configuration" --product crowd-control-helper
binary="$(swift build -c "$configuration" --show-bin-path)/crowd-control-helper"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$binary" "$app/Contents/MacOS/crowd-control-helper"
cp bundle/Info.plist "$app/Contents/Info.plist"
if [[ -n "${CROWD_CONTROL_HELPER_BUNDLE_VERSION:-}" ]]; then
  plutil -replace CFBundleVersion -string "$CROWD_CONTROL_HELPER_BUNDLE_VERSION" "$app/Contents/Info.plist"
fi
plutil -lint "$app/Contents/Info.plist" >/dev/null

codesign --force --sign "$signing_identity" --identifier "$bundle_identifier" "$app"
codesign --verify --strict "$app"

echo "app: $PWD/$app"
echo "signature: $([[ "$signing_identity" == "-" ]] && echo "ad hoc" || echo "$signing_identity")"
codesign --display --requirements - "$app" 2>&1 | sed -n 's/^.*designated => /designated requirement: /p'
