#!/usr/bin/env bash
# Runs a shell command inside the probe app's own process (real app context) and prints
# its output. Usage: probe.sh <tag> '<command>' [timeout-seconds]
set -euo pipefail
TAG=$1; CMD=$2; TO=${3:-60}; S=${ANDROID_SERIAL:-emulator-5554}
A="adb -s $S"
$A shell run-as dev.hatch.v2probe rm -f files/$TAG.out files/$TAG.done
$A shell am force-stop dev.hatch.v2probe
# am start wants the command as one quoted argument for the device shell
Q=$(printf '%s' "$CMD" | sed "s/'/'\\\\''/g")
$A shell "am start -W -n dev.hatch.v2probe/.Run --es tag $TAG --es cmd '$Q'" >/dev/null
for _ in $(seq 1 "$TO"); do
  if $A shell run-as dev.hatch.v2probe test -f files/$TAG.done; then break; fi; sleep 1
done
$A shell run-as dev.hatch.v2probe cat files/$TAG.out
echo "[exit $($A shell run-as dev.hatch.v2probe cat files/$TAG.done 2>/dev/null || echo timeout)]"
