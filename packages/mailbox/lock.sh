#!/bin/sh
# Writes bun.lock for the container: this package's part of the repository's own lockfile. Run it after changing either.
set -e
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/packages/mailbox"
cp "$here/../../bun.lock" "$tmp/"
cp "$here/package.json" "$tmp/packages/mailbox/"
echo '{"name":"hatch-root","private":true,"workspaces":["packages/*"]}' > "$tmp/package.json"
(cd "$tmp" && bun install --lockfile-only)
cp "$tmp/bun.lock" "$here/bun.lock"
