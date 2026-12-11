// hatchd configuration. Paths default to the phone layout (SPEC 4.3, 6.1);
// HATCH_ROOT lets the Mac tests point it at a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Must match HATCHD_VERSION in app/src/engine/client.ts (bun run check): when the
// running hatchd is older, the app restarts it so a Hatch update takes effect.
export const VERSION = '0.8.24';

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
  // The model for app turns. Hatch picks it explicitly rather than taking whatever
  // the CLI defaults to, so a CLI update cannot quietly change how apps are made.
  // 'opus' is Claude Code's alias for the latest Opus, which is also the CLI default
  // on every subscription plan (Pro, Max, Team: code.claude.com/docs/en/model-config,
  // checked 2026-12-06 with Claude Code 2.1.337). 'fable' is not the default because
  // on some plans it bills usage credits instead of the plan's included use.
  // Override: HATCH_MODEL, or {"model": "..."} in <root>/engine.json; "default" = no flag.
  model: process.env.HATCH_MODEL || 'opus',
  // Effort for app turns (low, medium, high, xhigh, max); null = the model's default.
  effort: process.env.HATCH_EFFORT || null,
  classifyModel: process.env.HATCH_CLASSIFY_MODEL || 'haiku',
  maxWorking: 2, // SPEC 4.1: at most 2 apps working at once
  maxWarm: 3, // the app on screen plus up to 2 recently used (SPEC 4.2)
  idleCloseMs: 10 * 60 * 1000,
  renderWaitMs: Number(process.env.HATCH_RENDER_WAIT_MS || 6000),
};

/**
 * The model and effort for the next app turn: <root>/engine.json wins over the
 * environment, read at each process start so a change needs no engine restart.
 */
export function turnModel() {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(config.root, 'engine.json'), 'utf8')) || {};
  } catch {}
  const ok = (v) => typeof v === 'string' && /^[\w.\[\]-]{1,60}$/.test(v);
  const model = ok(file.model) ? file.model : config.model;
  const effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(file.effort) ? file.effort : config.effort;
  return { model: model === 'default' ? null : model, effort: effort || null };
}

/** Environment for every claude child: no paid-API fallbacks (SPEC 4.1). */
/**
 * `env` with safe.directory=* as environment config (GIT_CONFIG_COUNT: command scope, like
 * -c), so git trusts Hatch's repos whoever owns them, also in the git a git starts and the
 * git Claude runs. Unchanged when it is there already.
 */
export function gitSafeEnv(env) {
  const n = Number.parseInt(env.GIT_CONFIG_COUNT ?? '0', 10) || 0;
  for (let i = 0; i < n; i++) if (env[`GIT_CONFIG_KEY_${i}`] === 'safe.directory' && env[`GIT_CONFIG_VALUE_${i}`] === '*') return env;
  return { ...env, GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: 'safe.directory', [`GIT_CONFIG_VALUE_${n}`]: '*' };
}

export function claudeEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Drops ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_USE_BEDROCK,
    // CLAUDE_CODE_USE_VERTEX, and any variables of a parent Claude Code session.
    if (/^ANTHROPIC_/.test(k) || (/^CLAUDE/.test(k) && k !== 'CLAUDE_CONFIG_DIR')) continue;
    env[k] = v;
  }
  // Claude Code's auto memory stays on (owner 2026-12-08: memory across apps is useful). It sits
  // at the git root, <root>/apps, so all apps share one (measured 2026-12-08); Forget everything
  // leaves it alone.
  return gitSafeEnv(env);
}

/** Full argv for a claude invocation in `cwd`. */
export function claudeArgv(cwd, args) {
  const usesCwd = config.claude.includes('{cwd}');
  const argv = config.claude.map((a) => (a === '{cwd}' ? cwd : a)).concat(args);
  return { cmd: argv[0], args: argv.slice(1), spawnCwd: usesCwd ? config.root : cwd };
}
