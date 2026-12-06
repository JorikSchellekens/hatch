#!/usr/bin/env bash
# Renders sheet.html to PNGs with chrome-headless-shell (never the desktop Chrome).
# Usage: design/logo/render.sh   (after: uv run design/logo/gen.py)
set -euo pipefail
cd "$(dirname "$0")"
SHELL_BIN=$(ls -d "$HOME"/.cache/puppeteer/chrome-headless-shell/*/chrome-headless-shell-*/chrome-headless-shell | sort | tail -1)
mkdir -p png
URL="file://$PWD/sheet.html"
run() { "$SHELL_BIN" --no-sandbox --hide-scrollbars --allow-file-access-from-files --disable-gpu \
          --virtual-time-budget=4000 --force-device-scale-factor=2 "$@" 2>/dev/null; }
shot() { # $1 hash, $2 out
  local h
  h=$(run --window-size=1720,800 --dump-dom "$URL#$1" | sed -n 's/.*data-height="\([0-9]*\)".*/\1/p' | head -1)
  run --window-size=1720,"${h:-3000}" --screenshot="png/$2" "$URL#$1" >/dev/null
  echo "png/$2 (${h} css px tall)"
}
shot "" sheet.png
shot overview overview.png
for d in $(sed -n 's/.*"key": "\([^"]*\)".*/\1/p' directions.js); do shot "$d" "$d.png"; done
