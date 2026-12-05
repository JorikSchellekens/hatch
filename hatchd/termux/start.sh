#!/data/data/com.termux/files/usr/bin/bash
# Starts hatchd, detached (SPEC 4.3). Hatch runs this through Termux's
# RUN_COMMAND: on first setup, when the ping fails, and after a Hatch update.
#   --restart   stop a running hatchd first
# Before starting, it syncs hatchd from /sdcard/Hatch/engine/hatchd (copied
# there from the APK on every Hatch start) and reinstalls dependencies only
# when package.json or the lockfile changed.
set -u
ENGINE=/sdcard/Hatch/engine
H="$HOME/hatchd"
LOGDIR=/sdcard/Hatch/logs
LOG="$LOGDIR/hatchd.log"
PATTERN='node .*hatchd/src/index.mjs'

if [ "${1:-}" = "--restart" ]; then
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
  if [ "$deps_changed" = 1 ]; then
    (cd "$H" && npm ci --omit=dev --no-audit --no-fund >> "$LOG" 2>&1) || echo "npm ci failed" >> "$LOG"
  fi
fi

# Keep the log short.
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv -f "$LOG.tmp" "$LOG"
fi

cd "$H" || exit 1
nohup setsid node "$H/src/index.mjs" >> "$LOG" 2>&1 < /dev/null &
exit 0
