# Sourced inside the app process (probe or, later, hatchd's launcher). Expects NLD (the
# app's nativeLibraryDir) and FILES (the app's files dir). Builds the symlink farms that
# give the bundled lib*.so executables their normal names, then sets the engine env.
# Symlinks live in app storage but point into nativeLibraryDir, and SELinux checks the
# target, so exec through them is allowed (measured on API 36, targetSdk 35).
B=$FILES/engine/bin; L=$FILES/engine/lib; mkdir -p "$B" "$L"
ln -sf "$NLD/libtbash.so"   "$B/bash"
ln -sf "$NLD/libtgit.so"    "$B/git"
ln -sf "$NLD/libtnode.so"   "$B/node"
ln -sf "$NLD/libtrg.so"     "$B/rg"
ln -sf "$NLD/libesbuild.so" "$B/esbuild"
ln -sf "$NLD/libbun.so"     "$B/bun"
# claude runs through libclaudeexe.so, a patched musl loader that always loads claude
# (bundled libclaudemusl.so, or $HATCH_CLAUDE_BIN when set to a downloaded copy).
# A script wrapper would not work: W^X applies to scripts in app storage too.
# Alternative kept for reference: libclaudelaunch.so (stock loader + libexeshim.so).
ln -sf "$NLD/libclaudeexe.so" "$B/claude"
# Android has no /etc/resolv.conf; the patched musl reads this file instead. Hatch would
# write it from ConnectivityManager LinkProperties.getDnsServers(). 10.0.2.3 = emulator.
[ -f "$FILES/engine/resolv.conf" ] || echo "nameserver 10.0.2.3" > "$FILES/engine/resolv.conf"
export HATCH_RESOLV_CONF="$FILES/engine/resolv.conf"
# Sonames that are not lib*.so ship as <soname>.so and get their real name back here.
for f in "$NLD"/*.so.*.so; do b=${f##*/}; ln -sf "$f" "$L/${b%.so}"; done
export PATH="$B:/system/bin"
export LD_LIBRARY_PATH="$L:$NLD"
export SHELL="$B/bash"
export TMPDIR=${TMPDIR:-$FILES/tmp}; mkdir -p "$TMPDIR"
export GIT_EXEC_PATH="$B" GIT_TEMPLATE_DIR="$FILES/engine/git-templates" GIT_CONFIG_NOSYSTEM=1
mkdir -p "$GIT_TEMPLATE_DIR"
