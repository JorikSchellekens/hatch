#!/usr/bin/env bash
# Builds research/p2p-groups/phone-kit/out/hatch-p2p: the Bare runtime for
# android-arm64, the spike peer and its node_modules with android-arm64 addons only.
# Usage: make-kit.sh   (needs bun, npm; downloads bare-runtime-android-arm64)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); SPIKE=$HERE/../spike; OUT=$HERE/out/hatch-p2p
BARE_V=1.40.0
BARE_SHA=663fe2557119db70be5118aa627c252ffc92b45a108ba766f8cd1b0fd4b44654
(cd "$SPIKE" && bun install --frozen-lockfile >/dev/null)
rm -rf "$OUT"; mkdir -p "$OUT/tmp" "$HERE/out/dl"
T=$HERE/out/dl/bare-runtime-android-arm64-$BARE_V.tgz
if [ ! -f "$T" ]; then (cd "$HERE/out/dl" && npm pack --silent "bare-runtime-android-arm64@$BARE_V" >/dev/null); fi
got=$(shasum -a 256 "$T" | cut -d' ' -f1); [ "$got" = "$BARE_SHA" ] || { echo "bare checksum mismatch: $got" >&2; exit 1; }
tar -xzf "$T" -C "$HERE/out/dl" && cp "$HERE/out/dl/package/bin/bare" "$OUT/bare" && chmod 755 "$OUT/bare"
cp "$SPIKE/peer.mjs" "$SPIKE/compat.mjs" "$SPIKE/package.json" "$OUT/"
rsync -a --exclude 'bare' --exclude 'bare-runtime*' --exclude '.bin' "$SPIKE/node_modules/" "$OUT/node_modules/"
# Keep only android-arm64 prebuilds.
find "$OUT/node_modules" -type d -path '*/prebuilds/*' -maxdepth 4 ! -name 'android-arm64' -prune -exec rm -rf {} +
# Second layout, as the APK will have it: one bundle with linked addons, the addons
# renamed to their linked names in lib/ (LD_LIBRARY_PATH), like jniLibs.
L=$HERE/out/hatch-p2p-linked; rm -rf "$L"; mkdir -p "$L/lib" "$L/tmp"; cp "$OUT/bare" "$L/bare"
(cd "$SPIKE" && ./node_modules/.bin/bare-pack --linked --host android-arm64 --defer node:fs --defer node:os --defer node:path --out "$L/peer.bundle" peer.mjs)
for f in $(find "$SPIKE/node_modules" -path '*/prebuilds/android-arm64/*.bare'); do
  pkg=$(basename "$f" .bare); dir=${f%/prebuilds/*}
  ver=$(node -p "require('$dir/package.json').version")
  cp "$f" "$L/lib/lib$pkg.$ver.so"
done
du -sh "$OUT" "$OUT/node_modules" "$OUT/bare" "$L/peer.bundle" "$L/lib"
