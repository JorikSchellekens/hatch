#!/bin/sh
# Measures sharing between phones behind real NATs: separate processes, network namespaces in one
# container, a private DHT. Nothing leaves the container. Needs Docker.
#   harness/run.sh [--base <git ref>] [--server] [--only a,b] [--n 3] [--loss 20]
# --base: the engine as it was at that commit (same dependencies). --server: with the always-on server.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
docker build -q -t hatch-connect-net "$here" >/dev/null
src=$root/packages/bare
if [ "$1" = "--base" ]; then
  tmp=$(mktemp -d /tmp/hatch-base-XXXXXX)
  trap 'rm -rf "$tmp"' EXIT
  git -C "$root" archive "$2" packages/bare | tar -x -C "$tmp"
  src=$tmp/packages/bare
  shift 2
fi
trap 'docker stop -t 1 "hatch-connect-$$" >/dev/null 2>&1' TERM INT
docker run --rm -i --privileged --network none --name "hatch-connect-$$" \
  -v "$root":/repo:ro -v "$src":/under/packages/bare:ro -v "$root/node_modules":/under/node_modules:ro \
  hatch-connect-net node /repo/packages/bare/harness/run.mjs "$@"
