#!/usr/bin/env bash
# Builds the v2 engine's native files (SPEC 11 "Then" item 6) from pinned upstream
# sources into one tarball: lib/arm64-v8a/lib*.so plus SOURCES.txt.
# Every executable ships as a lib*.so in jniLibs: Android only lets an app execute
# files from its nativeLibraryDir (research/v2-runtime, spike on API 36).
#
# Usage: build-bins.sh <work-dir> <out.tar.gz>
# Needs: curl, tar (bsdtar) or ar, tar, xz, unzip, shasum or sha256sum, openssl, an Android NDK
# (NDK=..., default ~/Library/Android/sdk/ndk/27.1.12297006).
#
# Termux deletes old package versions from its repo, so this script stops working
# once a pin is gone. The built tarball is kept as a GitHub release asset
# (scripts/engine/bins.lock) and CI only downloads that. To update: change the
# pins, run this, upload the tarball to a new engine-bins-N release, update bins.lock.
#
# Claude Code is NOT in here: it is never bundled. The phone downloads it from
# downloads.claude.ai and checks it against the release manifest.
set -euo pipefail
W=$1; OUT=$2
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd)
mkdir -p "$W"; W=$(cd "$W" && pwd)
case "$OUT" in /*) ;; *) OUT=$PWD/$OUT ;; esac
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
get() { # url sha256 file
  [ -f "$W/dl/$3" ] && [ "$(sha256 "$W/dl/$3")" = "$2" ] && return 0
  mkdir -p "$W/dl"; curl -fsSL "$1" -o "$W/dl/$3"
  local got; got=$(sha256 "$W/dl/$3")
  [ "$got" = "$2" ] || { echo "checksum mismatch for $3: $got" >&2; exit 1; }
}

TERMUX=https://packages.termux.dev/apt/termux-main
# name|version|pool path|sha256 (from the Termux Packages index, 2026-12-05)
DEBS='git|2.56.1-1|pool/main/g/git/git_2.56.1-1_aarch64.deb|511a3bc1ea4798601cfe486a72fb92c05b02554a8934d8aac9f541563d3c4f56
bash|5.3.20|pool/main/b/bash/bash_5.3.20_aarch64.deb|26b5b3ab5b0ac0e3b372ac1e7ddd89270519c1eb25b88fe4175485c2de8086b2
pcre2|10.49|pool/main/p/pcre2/pcre2_10.49_aarch64.deb|c27995e5f52b8ecc9b8b3e662eb08e49f82a18bfd3f34343936acc7b23964724
libiconv|1.19.1|pool/main/libi/libiconv/libiconv_1.19.1_aarch64.deb|a1c6323eff4f660e16ae6f5832356444b3269c19a4f61146355a49e7c4be5ed1
zlib|1.4|pool/main/z/zlib/zlib_1.4_aarch64.deb|e3027565ae50bcd8ba5113c988b589754ae192c9cc3e6afbe3e4ed7c06b2598e
libandroid-support|29-1|pool/main/liba/libandroid-support/libandroid-support_29-1_aarch64.deb|f2f145d6135ad4843ac9670153be3e3944dc1e6f1736d46d2306c28f2b86f517
readline|8.3.6|pool/main/r/readline/readline_8.3.6_aarch64.deb|616cc73009bc0223f61caed8dd09455714455aa5ea5e180126e2f69c4c775136
ncurses|6.6.20260307+really6.5.20250830|pool/main/n/ncurses/ncurses_6.6.20260307+really6.5.20250830_aarch64.deb|f44bbfdc3d42ec0217bffa978309390e59cea5a48a9a83226d4a496c42ad0b99
openssl|3.6.5|pool/main/o/openssl/openssl_1:3.6.5_aarch64.deb|a2fb7856875e63ef6b90442752e05974813372c3ca86d2513a78ea43c67a0f8b'
BUN_V=1.4.5
BUN_SHA=587471d26c8cc685debc5655cd5bf6d95d052a3b4a4956bdc922f8c6f1779396
# Must equal hatchd's esbuild npm version (the JS API checks the binary's version).
ESBUILD_V=0.28.2
ESBUILD_SHA512=5YfKeeI8qWfBZIX+u2xZC3Zlb3Os/gLS2sbEKM+I4ZOcsWmHS2WLysCcQZDAFRslDUU5Oiq44gf6PYN1vGwG5A==
MUSL_V=1.2.5
MUSL_SHA=a9a118bbe84d8764da0ea0d28b3ab3fae8477fc7e4085d90102b8596fc7c75e4

want_esb=$(node -p "require('$REPO/hatchd/package.json').dependencies.esbuild")
[ "$want_esb" = "$ESBUILD_V" ] || { echo "hatchd uses esbuild $want_esb, pin is $ESBUILD_V" >&2; exit 1; }

STAGE=$W/stage; L=$STAGE/lib/arm64-v8a
rm -rf "$STAGE"; mkdir -p "$L"
SRC=$STAGE/SOURCES.txt
: > "$SRC"

# Termux packages (bionic builds: git, bash and their libraries)
R=$W/termux-root; rm -rf "$R"; mkdir -p "$R"
while IFS='|' read -r name ver pool sha; do
  f=$(basename "$pool" | tr ':' '_')
  get "$TERMUX/$pool" "$sha" "$f"
  t=$W/deb-$name; rm -rf "$t"; mkdir -p "$t"
  (cd "$t" && { tar -xf "$W/dl/$f" 2>/dev/null || ar x "$W/dl/$f"; } && tar -xf data.tar.* -C "$R")
  echo "termux $name $ver $TERMUX/$pool sha256=$sha" >> "$SRC"
done <<< "$DEBS"
T=$R/data/data/com.termux/files/usr
cp "$T/bin/git" "$L/libtgit.so"
cp "$T/bin/bash" "$L/libtbash.so"
# Libraries keep their soname; names that do not end in .so get ".so" added
# (jniLibs only takes lib*.so) and the app links them back (EngineV2.links).
for n in libpcre2-8.so libiconv.so libz.so.1 libandroid-support.so libreadline.so.8 libncursesw.so.6 libcrypto.so.3; do
  case $n in *.so) dst=$n ;; *) dst=$n.so ;; esac
  cp -L "$T/lib/$n" "$L/$dst"
done

# Bun (official Android build; needs only the system libc, libm and libdl)
get "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_V/bun-linux-aarch64-android.zip" "$BUN_SHA" "bun-$BUN_V-android.zip"
rm -rf "$W/bun" && mkdir -p "$W/bun" && unzip -oq "$W/dl/bun-$BUN_V-android.zip" -d "$W/bun"
cp "$W/bun/bun-linux-aarch64-android/bun" "$L/libbun.so"
echo "bun $BUN_V https://github.com/oven-sh/bun/releases/tag/bun-v$BUN_V sha256=$BUN_SHA" >> "$SRC"

# esbuild (Go, Android build from npm)
curl -fsSL "https://registry.npmjs.org/@esbuild/android-arm64/-/android-arm64-$ESBUILD_V.tgz" -o "$W/dl/esbuild.tgz"
got=$(openssl dgst -sha512 -binary "$W/dl/esbuild.tgz" | openssl base64 -A)
[ "$got" = "$ESBUILD_SHA512" ] || { echo "esbuild checksum mismatch" >&2; exit 1; }
rm -rf "$W/esbuild" && mkdir -p "$W/esbuild" && tar -xzf "$W/dl/esbuild.tgz" -C "$W/esbuild"
cp "$W/esbuild/package/bin/esbuild" "$L/libesbuild.so"
echo "esbuild $ESBUILD_V https://registry.npmjs.org/@esbuild/android-arm64/-/android-arm64-$ESBUILD_V.tgz sha512=$ESBUILD_SHA512" >> "$SRC"

# libclaudeexe.so: musl's dynamic loader with research/v2-runtime/musl-claude-exe/hatch-claude-exe.patch.
# It runs the downloaded claude (HATCH_CLAUDE_BIN) unmodified and reads HATCH_RESOLV_CONF.
get "https://musl.libc.org/releases/musl-$MUSL_V.tar.gz" "$MUSL_SHA" "musl-$MUSL_V.tar.gz"
NDK=${NDK:-$HOME/Library/Android/sdk/ndk/27.1.12297006}
HOST=$(ls "$NDK/toolchains/llvm/prebuilt" | head -1)
BIN=$NDK/toolchains/llvm/prebuilt/$HOST/bin
RT=$(find "$NDK/toolchains/llvm/prebuilt/$HOST/lib/clang" -name 'libclang_rt.builtins-aarch64-android.a' | head -1)
rm -rf "$W/musl-$MUSL_V" && tar -xzf "$W/dl/musl-$MUSL_V.tar.gz" -C "$W"
(cd "$W/musl-$MUSL_V" && patch -p1 -s < "$REPO/research/v2-runtime/musl-claude-exe/hatch-claude-exe.patch" \
  && ./configure --target=aarch64-linux-musl --disable-static \
    CC="$BIN/clang --target=aarch64-linux-musl" AR="$BIN/llvm-ar" RANLIB="$BIN/llvm-ranlib" \
    CFLAGS="-DHATCH_CLAUDE_EXE -O2" LDFLAGS="-fuse-ld=lld -Wl,-z,max-page-size=65536" LIBCC="$RT" >/dev/null \
  && make -j8 lib/libc.so >/dev/null)
"$BIN/llvm-strip" -o "$L/libclaudeexe.so" "$W/musl-$MUSL_V/lib/libc.so"
echo "musl $MUSL_V https://musl.libc.org/releases/musl-$MUSL_V.tar.gz sha256=$MUSL_SHA patch=research/v2-runtime/musl-claude-exe/hatch-claude-exe.patch" >> "$SRC"

chmod 755 "$L"/*.so
(cd "$L" && for f in *.so; do echo "$(sha256 "$f")  $f"; done) > "$STAGE/SHA256SUMS"
# Reproducible-ish tarball: fixed order, no owner.
(cd "$STAGE" && tar -czf "$OUT" --owner=0 --group=0 SOURCES.txt SHA256SUMS lib 2>/dev/null || tar -czf "$OUT" SOURCES.txt SHA256SUMS lib)
ls -l "$OUT"; echo "sha256 $(sha256 "$OUT")"
