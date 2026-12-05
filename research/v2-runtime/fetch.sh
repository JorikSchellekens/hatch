#!/usr/bin/env bash
# Downloads every third-party binary the spike used, into <dl-dir>, and checks the
# claude checksums against Anthropic's manifest. Usage: fetch.sh <dl-dir>
set -euo pipefail
DL=$1; mkdir -p "$DL" && cd "$DL"
V=2.1.337; B=https://downloads.claude.ai/claude-code-releases/$V
curl -fsSL "$B/manifest.json" -o manifest.json
for p in linux-arm64 linux-arm64-musl; do
  mkdir -p $p; curl -fsSL "$B/$p/claude.zst" -o $p/claude.zst; zstd -dqf $p/claude.zst -o $p/claude
  want=$(jq -r ".platforms[\"$p\"].checksum" manifest.json)
  got=$(shasum -a 256 $p/claude | cut -d' ' -f1); [ "$want" = "$got" ] || { echo "checksum $p"; exit 1; }
done
mkdir -p alpine/musl && curl -fsSL https://dl-cdn.alpinelinux.org/alpine/v3.25/main/aarch64/musl-1.2.6-r7.apk | tar -xz -C alpine/musl 2>/dev/null || true
mkdir -p debian/x/root && curl -fsSL https://deb.debian.org/debian/pool/main/g/glibc/libc6_2.41-12+deb13u5_arm64.deb -o debian/libc6.deb \
  && (cd debian && rm -rf t && mkdir t && tar -xf libc6.deb -C t && tar -xf t/data.tar.* -C x/root)
mkdir -p esbuild && curl -fsSL https://registry.npmjs.org/@esbuild/android-arm64/-/android-arm64-0.28.2.tgz | tar -xz -C esbuild
mkdir -p bun && (cd bun && gh release download bun-v1.4.5 -R oven-sh/bun -p bun-linux-aarch64-android.zip --clobber && unzip -oq bun-linux-aarch64-android.zip)
mkdir -p termux/root && cd termux
curl -fsSL https://packages.termux.dev/apt/termux-main/dists/stable/main/binary-aarch64/Packages -o Packages
for p in nodejs-lts libc++ openssl c-ares libicu libsqlite zlib git libcurl libexpat libiconv pcre2 libnghttp2 \
         libnghttp3 libngtcp2 libssh2 bash libandroid-support readline ncurses ripgrep; do
  f=$(awk -v P="$p" '$0=="Package: "P{f=1} f&&/^Filename:/{print $2; exit}' Packages)
  curl -fsSL "https://packages.termux.dev/apt/termux-main/$f" -o "$p.deb"
  rm -rf t && mkdir t && tar -xf "$p.deb" -C t && tar -xf t/data.tar.* -C root
done
rm -rf t; echo done
