#!/data/data/com.termux/files/usr/bin/bash
# Hatch engine bootstrap (SPEC 5, screen 3). Runs once inside Termux, started
# by the one line the person pastes. Safe to run again: every step checks
# whether it is already done.
#
# The official Claude Code CLI ships glibc/musl Linux binaries only (no
# Android build since the npm package became a native-binary wrapper), so it
# runs inside a Debian userland (proot-distro). hatchd, node, git and esbuild
# stay native in Termux. See PROGRESS.md, "Claude CLI on the phone".
#
# Progress for the Hatch app: /sdcard/Hatch/engine/status.json
#   {"step":1..4,"state":"running"|"done"|"failed","t":<unix s>}
set -uo pipefail

ENGINE=/sdcard/Hatch/engine
STATUS="$ENGINE/status.json"
LOG="$ENGINE/setup.log"
DISTRO=debian
# proot-distro 5.x installs OCI images; pinned tag (Debian 13, slim).
IMAGE=debian:trixie-slim
DEB_USER=hatch
START=$(date +%s)

status() {
  printf '{"step":%s,"state":"%s","t":%s,"elapsed":%s}\n' "$1" "$2" "$(date +%s)" "$(( $(date +%s) - START ))" > "$STATUS.tmp" && mv -f "$STATUS.tmp" "$STATUS"
}
fail() {
  echo "setup failed at step $STEP: $*"
  status "$STEP" failed
  exit 1
}
mark() { echo "[$(( $(date +%s) - START ))s] $*"; }

mkdir -p "$ENGINE"
exec > >(tee -a "$LOG") 2>&1
echo "=== Hatch engine setup $(date -u +%FT%TZ) ==="

# 1. Let Hatch send commands, then the Termux packages.
STEP=1; status 1 running
mkdir -p "$HOME/.termux"
touch "$HOME/.termux/termux.properties"
if ! grep -q '^allow-external-apps *= *true' "$HOME/.termux/termux.properties"; then
  echo 'allow-external-apps=true' >> "$HOME/.termux/termux.properties"
fi
termux-reload-settings 2>/dev/null || true
export DEBIAN_FRONTEND=noninteractive
APT_OPTS=(-y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confnew)
# A full upgrade, not just "pkg update": a new nodejs-lts needs the matching
# libc++, and without upgrading it node fails with "CANNOT LINK EXECUTABLE"
# (seen on the owner's S23, 2026-12-06).
pkg update "${APT_OPTS[@]}" || fail "pkg update"
pkg upgrade "${APT_OPTS[@]}" || fail "pkg upgrade"
pkg install "${APT_OPTS[@]}" nodejs-lts git proot-distro diffutils procps || fail "pkg install"
node --version >/dev/null 2>&1 || fail "node does not run: $(node --version 2>&1 | head -1)"
git config --global safe.directory '*'
mark "termux packages ready: node $(node --version), $(git --version)"

# 2. A Debian userland for the Claude CLI.
STEP=2; status 2 running
if ! proot-distro login "$DISTRO" -- true >/dev/null 2>&1; then
  proot-distro install "$IMAGE" --name "$DISTRO" || fail "proot-distro install $IMAGE"
fi
proot-distro login "$DISTRO" -- bash -c "
  set -e
  export DEBIAN_FRONTEND=noninteractive
  command -v curl >/dev/null || { apt-get update -qq && apt-get install -y -qq curl ca-certificates bash; }
  id $DEB_USER >/dev/null 2>&1 || useradd -m -s /bin/bash $DEB_USER
  cat > /usr/local/bin/hatch-claude <<'EOF'
#!/bin/bash
# hatchd runs: hatch-claude <working dir> <claude args...>
cd \"\$1\" || exit 1
shift
exec env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u CLAUDE_CODE_USE_BEDROCK -u CLAUDE_CODE_USE_VERTEX \
  /home/$DEB_USER/.local/bin/claude \"\$@\"
EOF
  chmod 755 /usr/local/bin/hatch-claude
" || fail "debian base"
mark "debian ready"

# 3. The official Claude Code CLI (native installer, stable channel; it keeps itself updated).
STEP=3; status 3 running
if ! proot-distro login "$DISTRO" --user "$DEB_USER" -- /home/$DEB_USER/.local/bin/claude --version >/dev/null 2>&1; then
  proot-distro login "$DISTRO" --user "$DEB_USER" -- bash -c 'curl -fsSL https://claude.ai/install.sh | bash -s stable' || fail "claude install"
fi
mark "claude: $(proot-distro login "$DISTRO" --user "$DEB_USER" -- /home/$DEB_USER/.local/bin/claude --version 2>&1)"

# 4. hatchd.
STEP=4; status 4 running
mkdir -p "$HOME/.hatch"
printf '["proot-distro","login","%s","--user","%s","--","/usr/local/bin/hatch-claude","{cwd}"]\n' "$DISTRO" "$DEB_USER" > "$HOME/.hatch/claude.json"
cp -f "$ENGINE/start.sh" "$HOME/.hatch/start.sh"
chmod 755 "$HOME/.hatch/start.sh"
# Setup cannot read Hatch's token (it is in Hatch's private storage). Drop any old
# token file so hatchd never runs on a stale one: Hatch's first hello then gets 4001
# and Hatch hands its token over at once (client.ts handOverToken -> start.sh --token).
rm -f "$HOME/.hatch/token"
bash "$HOME/.hatch/start.sh" --restart || fail "start hatchd"
for _ in $(seq 1 30); do
  pgrep -f 'hatchd/src/index.mjs' >/dev/null && break
  sleep 1
done
pgrep -f 'hatchd/src/index.mjs' >/dev/null || fail "hatchd did not start"
mark "hatchd running"

status 4 "done"
echo "=== Hatch engine ready in $(( $(date +%s) - START ))s ==="
# Bring Hatch back to the front.
am start -n dev.hatch/.MainActivity >/dev/null 2>&1 || true
