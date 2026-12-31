#!/usr/bin/env bash
set -euo pipefail
version=$(node -p 'require("./package.json").version')
image="${1:-dist}/Snail-$version-mac-arm64.dmg"
hdiutil verify "$image"
mountpoint=$(mktemp -d)
hdiutil attach -readonly -nobrowse -mountpoint "$mountpoint" "$image"
trap 'hdiutil detach "$mountpoint" && rmdir "$mountpoint"' EXIT
bundle="$mountpoint/Snail.app/Contents"
codesign --verify --deep --strict "$mountpoint/Snail.app"
test "$(plutil -extract CFBundleIdentifier raw "$bundle/Info.plist")" = com.snail.app
test "$(plutil -extract CFBundleShortVersionString raw "$bundle/Info.plist")" = "$version"
cmp resources/snail.icns "$bundle/Resources/$(plutil -extract CFBundleIconFile raw "$bundle/Info.plist")"
for file in "$bundle"/Resources/native/*.{node,dylib}; do
  codesign --verify "$file"
  if otool -L "$file" | grep -E '^[[:space:]]+/(opt|usr/local|Users)/'; then
    echo "External library reference in $file" >&2
    exit 1
  fi
done
"$bundle/MacOS/Snail" --smoke-test | grep -Fx "Snail package verified $version"
