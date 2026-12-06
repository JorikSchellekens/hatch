#!/usr/bin/env bash
# Ships the chosen logo (gen.py CHOSEN, 01-crack) to the app and the site.
# Usage: uv run design/logo/gen.py && design/logo/export.sh
# Needs rsvg-convert (librsvg). Rewrites only the files listed below.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SRC="$ROOT/design/logo/01-crack"
APP="$ROOT/app/assets"
SITE="$ROOT/site/assets"
r() { rsvg-convert -w "$2" -h "$2" "$SRC/$1" -o "$3"; echo "$3"; }

# Android: adaptive layers on the 108 dp grid, Android 13 monochrome, legacy square
# (Expo derives ic_launcher and ic_launcher_round from icon.png).
r icon-foreground.svg 1024 "$APP/android-icon-foreground.png"
r icon-background.svg 1024 "$APP/android-icon-background.png"
r icon-monochrome.svg 1024 "$APP/android-icon-monochrome.png"
r icon-square.svg 1024 "$APP/icon.png"
r icon.svg 48 "$APP/favicon.png"
r icon-foreground.svg 720 "$APP/splash-icon.png"  # withHatchSplash: 240 dp at 3x

# Site: svg favicon, png fallbacks, apple touch icon (full bleed: iOS rounds it).
cp "$SRC/icon.svg" "$SITE/favicon.svg"; echo "$SITE/favicon.svg"
r icon.svg 32 "$SITE/favicon-32.png"
r icon.svg 16 "$SITE/favicon-16.png"
r icon-square.svg 180 "$SITE/apple-touch-icon.png"
