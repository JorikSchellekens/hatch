#!/data/data/com.termux/files/usr/bin/bash
# Starts hatchd, detached (SPEC 4.3). Hatch runs this through Termux's
# RUN_COMMAND: on first setup, when the ping fails, and after a Hatch update.
#   --restart        stop a running hatchd first
#   --token <hex>    the connection token, from Hatch's private storage. It is
#                    kept in ~/.hatch/token (Termux's private home, mode 600),
#                    never on shared storage. A changed token restarts hatchd.
# Before starting, it syncs hatchd from /sdcard/Hatch/engine/hatchd (copied
# there from the APK on every Hatch start) and reinstalls dependencies only
# when package.json or the lockfile changed.
set -u
ENGINE=/sdcard/Hatch/engine
H="$HOME/hatchd"
LOGDIR=/sdcard/Hatch/logs
LOG="$LOGDIR/hatchd.log"
PATTERN='node .*hatchd/src/index.mjs'

restart=0
token=""
while [ $# -gt 0 ]; do
  case "$1" in
    --restart) restart=1 ;;
    --token) token="${2:-}"; shift ;;
  esac
  shift
done

TOKEN_FILE="$HOME/.hatch/token"
if [ -n "$token" ] && [ "$token" != "$(cat "$TOKEN_FILE" 2>/dev/null)" ]; then
  mkdir -p "$HOME/.hatch"
  (umask 077 && printf '%s\n' "$token" > "$TOKEN_FILE.tmp" && mv -f "$TOKEN_FILE.tmp" "$TOKEN_FILE")
  # A hatchd from before 0.3.0 reads the old shared-storage token; restart it.
  restart=1
fi
# The pre-0.3.0 token on shared storage is never used again.
rm -f /sdcard/Hatch/.token

if [ "$restart" = 1 ]; then
  pkill -f "$PATTERN" 2>/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "$PATTERN" >/dev/null || break; sleep 0.3; done
fi
if pgrep -f "$PATTERN" >/dev/null; then
  exit 0
fi

mkdir -p "$H" "$LOGDIR"
if [ -d "$ENGINE/hatchd" ] && ! diff -rq -x node_modules "$ENGINE/hatchd" "$H" >/dev/null 2>&1; then
  deps_changed=1
  if cmp -s "$ENGINE/hatchd/package.json" "$H/package.json" && cmp -s "$ENGINE/hatchd/package-lock.json" "$H/package-lock.json" && [ -d "$H/node_modules" ]; then
    deps_changed=0
  fi
  find "$H" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
  cp -r "$ENGINE/hatchd/." "$H/"
  rm -rf "$H/node_modules.tmp"
  [ "$deps_changed" = 1 ] && rm -f "$H/node_modules/.hatch-deps-ok"
fi
# Install dependencies until one install succeeds. The marker is written only on
# success, so a failed install (e.g. node broken by a partial Termux upgrade,
# seen on the S23 2026-12-06) is retried on the next start instead of leaving
# hatchd without node_modules forever.
if [ ! -f "$H/node_modules/.hatch-deps-ok" ] || [ ! -d "$H/node_modules" ]; then
  if (cd "$H" && npm ci --omit=dev --no-audit --no-fund >> "$LOG" 2>&1); then
    touch "$H/node_modules/.hatch-deps-ok"
  else
    echo "npm ci failed; will retry on next start" >> "$LOG"
  fi
fi

# Keep the log short.
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv -f "$LOG.tmp" "$LOG"
fi

cd "$H" || exit 1
if ! node --version >/dev/null 2>&1; then
  echo "node does not run ($(node --version 2>&1 | head -1)); run: pkg upgrade -y" >> "$LOG"
  exit 1
fi
nohup setsid node "$H/src/index.mjs" >> "$LOG" 2>&1 < /dev/null &
exit 0
