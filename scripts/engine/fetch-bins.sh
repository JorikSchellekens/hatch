#!/usr/bin/env bash
# Downloads the v2 engine's native files (scripts/engine/bins.lock) into
# build/engine-bins/ for app/plugins/withHatchEngine.js. Uses gh (the repo is
# private; CI passes GH_TOKEN). Skips the download when the right tarball is cached.
set -euo pipefail
REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
eval "$(grep -E '^(tag|asset|sha256)=' "$REPO_ROOT/scripts/engine/bins.lock")"
OUT=$REPO_ROOT/build/engine-bins
CACHE=$REPO_ROOT/build/cache; mkdir -p "$CACHE"
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
if [ ! -f "$CACHE/$asset" ] || [ "$(sum "$CACHE/$asset")" != "$sha256" ]; then
  rm -f "$CACHE/$asset"
  gh release download "$tag" -p "$asset" -D "$CACHE" --clobber
fi
got=$(sum "$CACHE/$asset")
[ "$got" = "$sha256" ] || { echo "engine bins checksum mismatch: $got" >&2; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT"
tar -xzf "$CACHE/$asset" -C "$OUT"
(cd "$OUT/lib/arm64-v8a" && if command -v sha256sum >/dev/null; then sha256sum -c --quiet ../../SHA256SUMS; else shasum -a 256 -c --quiet ../../SHA256SUMS; fi)
echo "engine bins $tag in $OUT: $(ls "$OUT/lib/arm64-v8a" | wc -l | tr -d ' ') files"
