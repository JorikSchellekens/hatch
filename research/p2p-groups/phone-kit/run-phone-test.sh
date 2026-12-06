#!/usr/bin/env bash
# Phase 1 phone test (manager runs this; it touches the phone over adb).
# Mac = host peer (Bare, darwin). Phone = joiner (Bare, android-arm64, run from adb shell).
# Put the phone on MOBILE DATA (Wi-Fi off) so the two peers are on different networks.
# During the run, toggle the phone's network (mobile data -> Wi-Fi -> mobile data) to
# measure reconnects. Ctrl-C to stop. Logs: out/host.log, out/phone.log; summary at the end.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); SPIKE=$HERE/../spike; KIT=$HERE/out/hatch-p2p
MB=${MB:-8}; DUR=${DUR:-180}
# LINKED=1 runs the APK-style layout (one bundle, addons by linked name from lib/).
[ -x "$KIT/bare" ] || "$HERE/make-kit.sh"
if [ "${LINKED:-0}" = 1 ]; then KIT=$HERE/out/hatch-p2p-linked; RUN='LD_LIBRARY_PATH=/data/local/tmp/hatch-p2p-linked/lib ./bare peer.bundle'; DIR=/data/local/tmp/hatch-p2p-linked; else RUN='./bare peer.mjs'; DIR=/data/local/tmp/hatch-p2p; fi
adb get-state >/dev/null
adb shell rm -rf "$DIR"
adb push -q "$KIT" /data/local/tmp/ >/dev/null 2>&1 || adb push "$KIT" /data/local/tmp/ >/dev/null
echo "pushed kit; phone network: $(adb shell dumpsys connectivity | grep -m1 -o 'NetworkAgentInfo{[^}]*type: [A-Z_]*' | grep -o 'type: [A-Z_]*' || echo unknown)"
(cd "$SPIKE" && ./node_modules/.bin/bare peer.mjs host "$MB" > "$HERE/out/host.log" 2>&1) &
HOST=$!
trap 'kill $HOST 2>/dev/null || true; adb shell pkill -f 'hatch-p2p.*bare' >/dev/null 2>&1 || true' EXIT
for i in $(seq 1 100); do INV=$(grep -o '"invite":"[0-9a-f]*"' "$HERE/out/host.log" | cut -d'"' -f4 || true); [ -n "$INV" ] && break; sleep 0.1; done
[ -n "$INV" ] || { echo "host did not print an invite"; cat "$HERE/out/host.log"; exit 1; }
echo "host up; phone joining for ${DUR}s (toggle the phone's network now and then)"
timeout "$DUR" adb shell "cd $DIR && TMPDIR=$DIR/tmp $RUN join $INV" | tee "$HERE/out/phone.log" || true
echo; echo "== summary"
grep -E '"ev":"(nat|paired|first-connection|writable|blob)"' "$HERE/out/phone.log" || true
grep -E '"ev":"nat"' "$HERE/out/host.log" | sed 's/^/host /' || true
grep -E '"ev":"rtt"' "$HERE/out/phone.log" | awk -F'"rttMs":' '{split($2,a,","); n++; s+=a[1]; if(a[1]>m)m=a[1]} END{if(n) printf "rtt: %d round trips, mean %d ms, max %d ms\n", n, s/n, m}'
echo "reconnect gaps (sinceLastPongMs > 4000 after a network change):"
grep -E '"ev":"rtt"' "$HERE/out/phone.log" | grep -o '"sinceLastPongMs":[0-9]*' | cut -d: -f2 | awk '$1>4000{print "  " $1 " ms"}'
grep -c '"ev":"rtt-timeout"' "$HERE/out/phone.log" | sed 's/^/rtt timeouts: /'
grep -o '"remote":"[^"]*"' "$HERE/out/phone.log" | sort | uniq -c | sed 's/^/phone saw /'
