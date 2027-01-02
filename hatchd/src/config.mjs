// hatchd configuration. Paths default to the phone layout (SPEC 4.3, 6.1);
// HATCH_ROOT lets the Mac tests point it at a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Must match HATCHD_VERSION in app/src/engine/client.ts (bun run check): when the
// running hatchd is older, the app restarts it so a Hatch update takes effect.
export const VERSION = '0.8.75';

// esbuild walks every parent folder of a file, and Android does not let apps
// list /storage, so for any path under /storage/emulated/0 it reports "Could not
// resolve" for files that exist. The same folder spelled /sdcard works (both
// measured with esbuild 0.28.2 on the owner's phone, 2026-12-06). Every app
// failed to build until this.
export function bundlerSafe(p) {
  const m = /^\/storage\/emulated\/0(\/.*)?$/.exec(p);
  return m && fs.existsSync('/sdcard') ? '/sdcard' + (m[1] || '') : p;
}

// Read on every use, not once at import (root, apps, logs, tokenFile, claude, entry):
// tests in one bun process each point HATCH_ROOT and the rest at their own temp folder before they import hatchd's modules
// (gitLock.test and defaults.test shared the first one's repo, 2026-12-11).
const rootNow = () => bundlerSafe(process.env.HATCH_ROOT || '/sdcard/Hatch');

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

/**
 * Arguments for starting this runtime again. Bun reads bunfig.toml (its "preload"
 * runs a file) and .env from the working folder; that can be an app's folder, so
 * neither is ever read. Node reads no such files.
 */
export const bareRuntime = process.versions.bun ? ['--config=/dev/null', '--no-env-file'] : [];

// Files inside an app must not steer git: git runs as hatchd, and a turn or an app from
// someone else can put a whole repository in its folder, whose config names programs
// (core.fsmonitor, filters) that a plain `git status` outside it starts.
// safe.directory: the repo is owned by another uid on Android, and git refuses such a
// repo ("dubious ownership") unless command-scope config (-c, GIT_CONFIG_*) trusts it.
export const SAFE_GIT = { 'safe.directory': '*', 'core.fsmonitor': 'false', 'core.hooksPath': '/dev/null', 'diff.ignoreSubmodules': 'dirty', 'submodule.recurse': 'false' };

export const config = {
  get root() {
    return rootNow();
  },
  // hatchd's own entry file (one bundled file on the phone): the checks and Claude's
  // turn tools start it again with --check-app / --turn-tools. HATCHD_ENTRY: tests.
  get entry() {
    return process.env.HATCHD_ENTRY || process.argv[1];
  },
  get apps() {
    return path.join(rootNow(), 'apps');
  },
  get logs() {
    return path.join(rootNow(), 'logs');
  },
  // Written by termux/start.sh from the token Hatch passes in RUN_COMMAND. It sits
  // in Termux's private home, so other apps cannot read it (shared storage can be).
  get tokenFile() {
    return process.env.HATCH_TOKEN_FILE || path.join(os.homedir(), '.hatch', 'token');
  },
  host: '127.0.0.1',
  port: Number(process.env.HATCH_PORT || 7457),
  get claude() {
    return claudeCommand();
  },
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
  // Claude processes kept without a change to make (SPEC 4.2): the one last used or warmed.
  maxWarm: 1,
  idleCloseMs: 10 * 60 * 1000,
  // An update of a built-in app that was cut off: how long until it looks whether Hatch is at rest.
  updateRestMs: Number(process.env.HATCH_UPDATE_REST_MS || 30 * 1000),
  // How long Hatch must be off the screen before that one is closed too: a photo
  // picker, a permission question or the sign-in tab is not leaving.
  leaveCloseMs: Number(process.env.HATCH_LEAVE_CLOSE_MS || 20 * 1000),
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

/**
 * `env` with SAFE_GIT as environment config (GIT_CONFIG_COUNT: command scope, like -c), so it
 * also holds in the git a git starts and the git Claude runs. Unchanged when it is there already.
 */
export function gitSafeEnv(env) {
  let n = Number.parseInt(env.GIT_CONFIG_COUNT ?? '0', 10) || 0;
  const last = {}; // git takes the last value of a key
  for (let i = 0; i < n; i++) last[env[`GIT_CONFIG_KEY_${i}`]] = env[`GIT_CONFIG_VALUE_${i}`];
  const missing = Object.entries(SAFE_GIT).filter(([k, v]) => last[k] !== v);
  if (!missing.length) return env;
  const out = { ...env };
  for (const [k, v] of missing) {
    out[`GIT_CONFIG_KEY_${n}`] = k;
    out[`GIT_CONFIG_VALUE_${n}`] = v;
    n++;
  }
  out.GIT_CONFIG_COUNT = String(n);
  return out;
}

/** Environment for every claude child: no paid-API fallbacks (SPEC 4.1). */
export function claudeEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Drops ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_USE_BEDROCK,
    // CLAUDE_CODE_USE_VERTEX, and any variables of a parent Claude Code session.
    if (/^ANTHROPIC_/.test(k) || (/^CLAUDE/.test(k) && k !== 'CLAUDE_CONFIG_DIR')) continue;
    env[k] = v;
  }
  // "@/path" in a prompt opens no file: prompts quote text others wrote (claude.mjs).
  env.CLAUDE_CODE_DISABLE_ATTACHMENTS = '1';
  // Claude Code's auto memory stays on (owner 2026-12-08: memory across apps is useful). It sits
  // at the git root, <root>/apps, so all apps share one (measured 2026-12-08); Forget everything
  // leaves it alone.
  // The CLI runs git in the app's folder: a repository inside it must not name programs to run.
  return gitSafeEnv(env);
}

/** Full argv for a claude invocation in `cwd`. */
export function claudeArgv(cwd, args) {
  const usesCwd = config.claude.includes('{cwd}');
  const argv = config.claude.map((a) => (a === '{cwd}' ? cwd : a)).concat(args);
  return { cmd: argv[0], args: argv.slice(1), spawnCwd: usesCwd ? config.root : cwd };
}
