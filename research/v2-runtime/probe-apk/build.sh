#!/usr/bin/env bash
# Builds the throwaway v2 probe APK by hand (aapt2 + javac + d8 + apksigner, no Gradle).
# Usage: build.sh <dl-dir> <out-dir>
#   <dl-dir> holds the downloads made by ../fetch.sh.
# Every executable goes in lib/arm64-v8a/ as lib*.so so the installer extracts it to
# nativeLibraryDir (the only place an app may exec from on targetSdk 29+).
set -euo pipefail
DL=$1; OUT=$2; HERE=$(cd "$(dirname "$0")" && pwd)
SDK=${ANDROID_HOME:-$HOME/Library/Android/sdk}
BT=$SDK/build-tools/36.0.0; JAR=$SDK/platforms/android-36/android.jar
export JAVA_HOME=${JAVA_HOME:-"/Applications/Android Studio.app/Contents/jbr/Contents/Home"}
rm -rf "$OUT"; mkdir -p "$OUT/classes" "$OUT/stage/lib/arm64-v8a"
L=$OUT/stage/lib/arm64-v8a
T=$DL/termux/root/data/data/com.termux/files/usr

# claude, both libc flavours
# glibc claude only on request: it dies with SIGSYS under the app seccomp filter (see FINDINGS)
[ "${INCLUDE_GLIBC:-0}" = 1 ] && cp "$DL/linux-arm64/claude" "$L/libclaude.so"
cp "$DL/linux-arm64-musl/claude" "$L/libclaudemusl.so"
# musl loader (also acts as libc.musl-aarch64.so.1)
cp "$DL/alpine/musl/lib/ld-musl-aarch64.so.1" "$L/libldmusl.so"
# glibc loader and libs, renamed; a symlink farm in app storage restores the sonames
G=$DL/debian/x/root/usr/lib/aarch64-linux-gnu
cp "$G/ld-linux-aarch64.so.1" "$L/libg_ld.so"
for n in c.so.6 m.so.6 pthread.so.0 dl.so.2 rt.so.1; do cp "$G/lib$n" "$L/libg_$n.so"; done
# the launcher that gives claude a PATH name (see ../launcher)
"$SDK/ndk/27.1.12297006/toolchains/llvm/prebuilt/darwin-x86_64/bin/aarch64-linux-android29-clang" \
  -O2 -s -Wl,-z,max-page-size=16384 -o "$L/libclaudelaunch.so" "$HERE/../launcher/claude-launch.c"
# readlink(/proc/self/exe) shim for the musl claude process (freestanding, no libc)
"$SDK/ndk/27.1.12297006/toolchains/llvm/prebuilt/darwin-x86_64/bin/clang" --target=aarch64-linux-musl \
  -O2 -fPIC -shared -nostdlib -ffreestanding -Wl,--hash-style=both -s \
  -o "$L/libexeshim.so" "$HERE/../launcher/exe-shim.c"
# patched musl loader that always runs claude (see ../musl-claude-exe); no shim needed
"$HERE/../musl-claude-exe/build.sh" "$OUT/musl" "$L/libclaudeexe.so" >/dev/null
# esbuild (Go, linked against bionic)
cp "$DL/esbuild/package/bin/esbuild" "$L/libesbuild.so"
# Bun's official Android build (bionic, needs only system libc/libm/libdl)
cp "$DL/bun/bun-linux-aarch64-android/bun" "$L/libbun.so"
# Termux (bionic) node, git, bash, rg and their libs
cp "$T/bin/node" "$L/libtnode.so"; cp "$T/bin/git" "$L/libtgit.so"
cp "$T/bin/bash" "$L/libtbash.so"; cp "$T/bin/rg" "$L/libtrg.so"
for n in libandroid-support.so libc++_shared.so libcares.so libcrypto.so.3 libiconv.so \
         libicudata.so.79 libicui18n.so.79 libicuuc.so.79 libncursesw.so.6 libpcre2-8.so \
         libreadline.so.8 libsqlite3.so libssl.so.3 libz.so.1; do
  case $n in *.so) dst=$n ;; *) dst=$n.so ;; esac
  cp -L "$T/lib/$n" "$L/$dst"
done

"$JAVA_HOME/bin/javac" -source 11 -target 11 -classpath "$JAR" -d "$OUT/classes" \
  $(find "$HERE/src" -name '*.java') 2>&1 | grep -v 'bootstrap\|warning' || true
"$BT/d8" --min-api 29 --lib "$JAR" --output "$OUT/stage" $(find "$OUT/classes" -name '*.class')
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$HERE/AndroidManifest.xml"
(cd "$OUT/stage" && zip -qr -1 "$OUT/base.apk" classes.dex lib)
"$BT/zipalign" -f -P 16 4 "$OUT/base.apk" "$OUT/aligned.apk"
[ -f "$OUT/../debug.jks" ] || "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$OUT/../debug.jks" \
  -storepass android -keypass android -alias probe -keyalg RSA -validity 3650 -dname CN=probe >/dev/null 2>&1
"$BT/apksigner" sign --ks "$OUT/../debug.jks" --ks-pass pass:android --out "$OUT/v2probe.apk" "$OUT/aligned.apk"
ls -l "$OUT/v2probe.apk"
