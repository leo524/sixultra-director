#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
top=$(cd .. && pwd)
py="$top/.venv-director/bin/python"
mods="$top/sixultra-studio/node_modules"
out=$1
[[ "$out" == /*.app && ! -e "$out" && ! -L "$out" ]] || { echo "Specify a new absolute .app path"; exit 1; }
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/SixUltra.app"
r="$app/Contents/Resources"
d="$r/director"
mkdir -p "$app/Contents/MacOS" "$d"/{assets,scripts,macos,references,node_modules} "$stage/AppIcon.iconset"
flags=(-swift-version 5 -target arm64-apple-macosx13.0)
# Some CLT upgrades leave two identical module maps. Mask one for this build only.
inc="$(dirname "$(xcrun -f swiftc)")/../include/swift"
if grep -q 'module SwiftBridging' "$inc/bridging.modulemap" && grep -q 'module SwiftBridging' "$inc/module.modulemap"; then
  mkdir -p "$stage/usr/lib/swift" "$stage/usr/include/swift"
  ln -s "$(dirname "$(xcrun -f swiftc)")"/../lib/swift/* "$stage/usr/lib/swift/"
  cp "$inc/bridging" "$inc/bridging.modulemap" "$stage/usr/include/swift/"
  flags+=(-resource-dir "$stage/usr/lib/swift")
fi
swiftc "${flags[@]}" -O macos/main.swift -o "$app/Contents/MacOS/SixUltra"
swiftc "${flags[@]}" macos/icon.swift -o "$stage/icon"
"$stage/icon" "$stage/AppIcon.iconset"
iconutil -c icns "$stage/AppIcon.iconset" -o "$r/AppIcon.icns"
cp macos/Info.plist "$app/Contents/"
cp SKILL.md "$d/"
cp references/*.md "$d/references/"
cp scripts/*.{py,mjs,cjs} "$d/scripts/"
cp macos/{agents.py,ear.py,desktop.py,desktop.js,desktop.css} "$d/macos/"
cp -R assets/review-ui "$d/assets/"
cp -R "$mods/playwright" "$mods/playwright-core" "$d/node_modules/"
"$py" -B macos/prepare.py "$d"
base=$("$py" -c 'import sys;assert sys.version_info[:2]==(3,12);print(sys.base_prefix)')
[[ "$base" == *"/uv/python/"* ]]
rsync -a --exclude=__pycache__ --exclude='*.pyc' --exclude='pip*' "$base/" "$r/python/"
rsync -a --exclude=__pycache__ --exclude='*.pyc' --exclude='_virtualenv*' --exclude=direct_url.json "$top/.venv-director/lib/python3.12/site-packages/" "$r/python/lib/python3.12/site-packages/"
"$r/python/bin/python3.12" -B -s -c 'import av, PIL, numpy, pyJianYingDraft, faster_whisper'
xattr -cr "$app"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
mkdir -p "$(dirname "$out")"
mv "$app" "$out"
echo "$out"
