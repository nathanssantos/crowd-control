#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tools_folder="$repository_root/.local/tools"

release_of() {
  case "$1" in
    swiftlint) echo "realm/SwiftLint 0.65.1 portable_swiftlint.zip c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0 swiftlint" ;;
    gitleaks) echo "gitleaks/gitleaks v8.30.1 gitleaks_8.30.1_darwin_arm64.tar.gz b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 gitleaks" ;;
    shellcheck) echo "koalaman/shellcheck v0.11.0 shellcheck-v0.11.0.darwin.aarch64.tar.gz 339b930feb1ea764467013cc1f72d09cd6b869ebf1013296ba9055ab2ffbd26f shellcheck-v0.11.0/shellcheck" ;;
    periphery) echo "peripheryapp/periphery 3.8.0 periphery-3.8.0.zip 07d4e286e31dd79164df39097e0b59f533c94badbe18158464a455ea88a166d7 periphery" ;;
    osv-scanner) echo "google/osv-scanner v2.7.1 osv-scanner_darwin_arm64 b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3 osv-scanner_darwin_arm64" ;;
    *)
      echo "unknown tool: $1" >&2
      return 1
      ;;
  esac
}

pinned_tool() {
  local project version asset checksum binary folder download
  read -r project version asset checksum binary <<<"$(release_of "$1")"
  folder="$tools_folder/$1-$version"
  if [[ ! -x "$folder/$binary" ]]; then
    download="$(mktemp -d)"
    curl --fail --silent --show-error --location --output "$download/$asset" \
      "https://github.com/$project/releases/download/$version/$asset"
    echo "$checksum  $download/$asset" | shasum -a 256 --check --status
    mkdir -p "$folder"
    case "$asset" in
      *.zip) unzip -q -o "$download/$asset" -d "$folder" ;;
      *.tar.gz) tar -xzf "$download/$asset" -C "$folder" ;;
      *) cp "$download/$asset" "$folder/$binary" && chmod +x "$folder/$binary" ;;
    esac
    rm -rf "$download"
  fi
  echo "$folder/$binary"
}
