#!/bin/sh
# What SQL an app's database refuses: patches/test/sqlite-authorizer.cpp, built with the app's own SQLite and flags.
set -e
repo=$(cd "$(dirname "$0")/.." && pwd)
lib="$repo/node_modules/expo-sqlite"
work=$(mktemp -d "${TMPDIR:-/tmp}/hatch-sqlite.XXXXXX")
trap 'rm -rf "$work"' EXIT
cd "$work"
flags="-DSQLITE_TEMP_STORE=2 -DSQLITE_ENABLE_BYTECODE_VTAB=1 -DSQLITE_ENABLE_SESSION=1 -DSQLITE_ENABLE_PREUPDATE_HOOK=1 -DSQLITE_ENABLE_API_ARMOR=1 -DSQLITE_ENABLE_FTS4=1 -DSQLITE_ENABLE_FTS5=1"
clang -w $flags -c "$lib/vendor/sqlite3/sqlite3.c" -o sqlite3.o
{ echo '#include <string.h>'; echo '#include "sqlite3.h"'; sed -n '/^\/\/ Hatch patch: SQL/,/^\/\/ Hatch patch ends/p' "$lib/android/src/main/cpp/NativeDatabaseBinding.cpp"; } > HatchAuthorizer.h
clang++ -std=c++20 -Wall $flags -I"$lib/vendor/sqlite3" -I. "$repo/patches/test/sqlite-authorizer.cpp" sqlite3.o -o try -lm -ldl -lpthread
./try
