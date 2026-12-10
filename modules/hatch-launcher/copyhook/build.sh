#!/usr/bin/env bash
# Rebuilds the prebuilt "Ask Hatch" hook (AskHatchProvider.java) as smali in the
# launcher's assets. Hatch copies these files into every app copy it builds
# (ApkCopyHook.kt). Run after changing the Java source and commit the output.
# Needs: JDK 17, the Android SDK (ANDROID_HOME, platform 35, build-tools 35+),
# and the pinned APKEditor jar (./gradlew :hatch-launcher:fetchApkEditor, or
# pass its path as $1).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
sdk="${ANDROID_HOME:?set ANDROID_HOME}"
jar="${1:-$here/../android/build/apk-editor/APKEditor-1.4.3.jar}"
d8="$(ls -d "$sdk"/build-tools/*/ | sort -V | tail -1)d8"
out="$here/../android/src/main/assets/copyhook"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$tmp/dex" "$tmp/apk"
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$sdk/platforms/android-35/android.jar" \
  -d "$tmp/classes" "$here"/src/dev/hatch/copyhook/*.java
"$d8" --release --min-api 29 --output "$tmp/dex" $(find "$tmp/classes" -name '*.class')
# APKEditor turns dex into smali from an APK: a stub APK with only the hook's dex.
aapt2="$(ls -d "$sdk"/build-tools/*/ | sort -V | tail -1)aapt2"
printf '%s' '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="dev.hatch.copyhook.stub"><application/></manifest>' > "$tmp/apk/AndroidManifest.xml"
mkdir -p "$tmp/res/values"
printf '%s' '<resources><string name="stub">stub</string></resources>' > "$tmp/res/values/strings.xml"
"$aapt2" compile -o "$tmp/res.zip" --dir "$tmp/res"
"$aapt2" link -o "$tmp/stub.apk" -I "$sdk/platforms/android-35/android.jar" --manifest "$tmp/apk/AndroidManifest.xml" "$tmp/res.zip"
(cd "$tmp/dex" && zip -qX "$tmp/stub.apk" classes.dex)
java -jar "$jar" d -i "$tmp/stub.apk" -o "$tmp/decoded" -t xml -dex-lib internal >"$tmp/decode.log" 2>&1 || { cat "$tmp/decode.log"; exit 1; }
rm -rf "$out" && mkdir -p "$out"
for f in "$tmp"/decoded/smali/classes/dev/hatch/copyhook/*.smali; do
  cp "$f" "$out/$(basename "$f")"
done
ls "$out"
