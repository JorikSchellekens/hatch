// hatchd configuration. Paths default to the phone layout (SPEC 4.3, 6.1);
// HATCH_ROOT lets the Mac tests point it at a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Must match HATCHD_VERSION in app/src/engine/client.ts (bun run check): when the
// running hatchd is older, the app restarts it so a Hatch update takes effect.
export const VERSION = '0.7.3';

// esbuild walks every parent folder of a file, and Android does not let apps
// list /storage, so for any path under /storage/emulated/0 it reports "Could not
// resolve" for files that exist. The same folder spelled /sdcard works (both
// measured with esbuild 0.28.2 on the owner's phone, 2026-12-06). Every app
// failed to build until this.
export function bundlerSafe(p) {
  const m = /^\/storage\/emulated\/0(\/.*)?$/.exec(p);
  return m && fs.existsSync('/sdcard') ? '/sdcard' + (m[1] || '') : p;
}

const root = bundlerSafe(process.env.HATCH_ROOT || '/sdcard/Hatch');

/**
 * The claude command prefix. On the Mac it is just ["claude"]. On the phone
 * setup.sh writes ~/.hatch/claude.json, because the official CLI only runs
 * inside a Debian userland (proot-distro), see PROGRESS.md. A "{cwd}" element
 * is replaced by the working directory; without one, the process is spawned in
 * that directory instead.
 */
function claudeCommand() {
  if (process.env.HATCH_CLAUDE) return JSON.parse(process.env.HATCH_CLAUDE);
  const file = path.join(os.homedir(), '.hatch', 'claude.json');
  try {
    const cmd = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(cmd) && cmd.length) return cmd;
  } catch {}
  return ['claude'];
}

export const config = {
  root,
  apps: path.join(root, 'apps'),
  logs: path.join(root, 'logs'),
  // Written by termux/start.sh from the token Hatch passes in RUN_COMMAND. It sits
  // in Termux's private home, so other apps cannot read it (shared storage can be).
  tokenFile: process.env.HATCH_TOKEN_FILE || path.join(os.homedir(), '.hatch', 'token'),
  host: '127.0.0.1',
  port: Number(process.env.HATCH_PORT || 7457),
  claude: claudeCommand(),
  // Optional model override for turns (unset = the CLI default for the plan).
  model: process.env.HATCH_MODEL || null,
  classifyModel: process.env.HATCH_CLASSIFY_MODEL || 'haiku',
  maxWorking: 2, // SPEC 4.1: at most 2 apps working at once
  maxWarm: 3, // the app on screen plus up to 2 recently used (SPEC 4.2)
  idleCloseMs: 10 * 60 * 1000,
  renderWaitMs: Number(process.env.HATCH_RENDER_WAIT_MS || 6000),
};

/** Environment for every claude child: no paid-API fallbacks (SPEC 4.1). */
export function claudeEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Drops ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_USE_BEDROCK,
    // CLAUDE_CODE_USE_VERTEX, and any variables of a parent Claude Code session.
    if (/^ANTHROPIC_/.test(k) || (/^CLAUDE/.test(k) && k !== 'CLAUDE_CONFIG_DIR')) continue;
    env[k] = v;
  }
  return env;
}

/** Full argv for a claude invocation in `cwd`. */
export function claudeArgv(cwd, args) {
  const usesCwd = config.claude.includes('{cwd}');
  const argv = config.claude.map((a) => (a === '{cwd}' ? cwd : a)).concat(args);
  return { cmd: argv[0], args: argv.slice(1), spawnCwd: usesCwd ? config.root : cwd };
}
