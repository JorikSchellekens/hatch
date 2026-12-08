#!/usr/bin/env bash
# Builds what the APK needs for Hatch's Bare processes into build/bare/:
#   lib/libbare.so                 the Bare runtime for android-arm64 (npm bare-runtime-android-arm64)
#   lib/lib<addon>.<version>.so    every native addon the bundle links (from node_modules prebuilds)
#   hatch-bare.bundle              src/main.js and everything it imports, addons linked by name
#   libs/<name>.cjs                libraries app workers can require (scripts/build-libs.mjs)
# app/plugins/withHatchBare.js copies lib/ into jniLibs and the bundle into assets.
# Needs: bun install done, npm, node. Usage: pack-android.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); PKG=$(cd "$HERE/.." && pwd); REPO=$(cd "$PKG/../.." && pwd)
OUT=$REPO/build/bare
BARE_V=1.40.0
BARE_SHA=663fe2557119db70be5118aa627c252ffc92b45a108ba766f8cd1b0fd4b44654
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
rm -rf "$OUT"; mkdir -p "$OUT/lib" "$REPO/build/cache"
T=$REPO/build/cache/bare-runtime-android-arm64-$BARE_V.tgz
if [ ! -f "$T" ] || [ "$(sum "$T")" != "$BARE_SHA" ]; then
  rm -f "$T"; (cd "$REPO/build/cache" && npm pack --silent "bare-runtime-android-arm64@$BARE_V" >/dev/null)
fi
[ "$(sum "$T")" = "$BARE_SHA" ] || { echo "bare runtime checksum mismatch" >&2; exit 1; }
X=$(mktemp -d); tar -xzf "$T" -C "$X"; cp "$X/package/bin/bare" "$OUT/lib/libbare.so"; rm -rf "$X"
# lib0 (yjs, for the one-time import in legacy.js) takes webcrypto from node:crypto; Bare has none.
IMPORTS="$(mktemp -d)/imports.json"; echo "{\"node:crypto\": \"$PKG/src/node-crypto.js\"}" > "$IMPORTS"
"$REPO/node_modules/.bin/bare-pack" --linked --host android-arm64 --defer module --imports "$IMPORTS" --out "$OUT/hatch-bare.bundle" "$PKG/src/main.js"
rm -f "$IMPORTS"
# Addons the bundle links: linked:lib<name>.<version>.so
missing=0
for l in $(LC_ALL=C grep -ao 'linked:lib[A-Za-z0-9._-]*\.so' "$OUT/hatch-bare.bundle" | sort -u | sed 's/^linked://'); do
  name=$(echo "$l" | sed -E 's/^lib(.*)\.[0-9]+\.[0-9]+\.[0-9]+\.so$/\1/'); ver=$(echo "$l" | sed -E 's/^lib.*\.([0-9]+\.[0-9]+\.[0-9]+)\.so$/\1/')
  src=""
  while IFS= read -r p; do
    d=${p%/prebuilds/*}
    if [ "$(node -p "require('$d/package.json').version")" = "$ver" ]; then src=$p; break; fi
  done < <(find "$REPO/node_modules" -path "*/$name/prebuilds/android-arm64/$name.bare" 2>/dev/null)
  if [ -z "$src" ]; then echo "missing android-arm64 build of $name $ver" >&2; missing=1; continue; fi
  cp "$src" "$OUT/lib/$l"
done
[ "$missing" = 0 ] || exit 1
# Libraries workers load on first require (webtorrent), prebuilt as CommonJS.
node "$PKG/scripts/build-libs.mjs" "$OUT/libs"
chmod 755 "$OUT/lib"/*.so
(cd "$OUT/lib" && for f in *.so; do echo "$(sum "$f")  $f"; done) > "$OUT/SHA256SUMS"
echo "bare: $(ls "$OUT/lib" | wc -l | tr -d ' ') libs, $(du -sh "$OUT/lib" | cut -f1) in lib, bundle $(wc -c < "$OUT/hatch-bare.bundle" | tr -d ' ') bytes"
