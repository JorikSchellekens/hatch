#!/usr/bin/env bash
# Builds libclaudeexe.so: musl 1.2.5's dynamic loader (MIT) with hatch-claude-exe.patch,
# cross-compiled on the Mac with the Android NDK's clang + lld + compiler-rt builtins.
# Usage: build.sh <work-dir> <out-file>
set -euo pipefail
W=$1; OUT=$2; HERE=$(cd "$(dirname "$0")" && pwd)
NDK=${NDK:-$HOME/Library/Android/sdk/ndk/27.1.12297006}
BIN=$NDK/toolchains/llvm/prebuilt/darwin-x86_64/bin
RT=$(find "$NDK/toolchains/llvm/prebuilt/darwin-x86_64/lib/clang" -name 'libclang_rt.builtins-aarch64-android.a' | head -1)
mkdir -p "$W" && cd "$W"
[ -f musl-1.2.5.tar.gz ] || curl -fsSLO https://musl.libc.org/releases/musl-1.2.5.tar.gz
rm -rf musl-1.2.5 && tar -xzf musl-1.2.5.tar.gz && cd musl-1.2.5
patch -p1 < "$HERE/hatch-claude-exe.patch"
grep -q HATCH_CLAUDE_EXE ldso/dynlink.c src/network/resolvconf.c
./configure --target=aarch64-linux-musl --disable-static \
  CC="$BIN/clang --target=aarch64-linux-musl" AR="$BIN/llvm-ar" RANLIB="$BIN/llvm-ranlib" \
  CFLAGS="-DHATCH_CLAUDE_EXE -O2" LDFLAGS="-fuse-ld=lld -Wl,-z,max-page-size=65536" LIBCC="$RT" >/dev/null
make -j8 lib/libc.so >/dev/null
"$BIN/llvm-strip" -o "$OUT" lib/libc.so
ls -l "$OUT"
