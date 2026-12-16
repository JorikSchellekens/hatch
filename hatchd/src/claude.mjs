// The claude CLI, driven headless (SPEC 4.1, 4.2). Flags verified against
// Claude Code 2.1.337 (see PROGRESS.md):
//   claude -p --input-format stream-json --output-format stream-json --verbose
//          (--session-id <uuid> | --resume <uuid>) <turnPolicy(): the walls>
// One warm process per app reads user messages (one JSON line each) from
// stdin and answers each with a stream of events ending in a "result" event.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bareRuntime, config, claudeArgv, claudeEnv, turnModel } from './config.mjs';

// ---- the walls (design/BLANK_SLATE.md, disagreement 1) ----------------------------------------
// Claude runs as the same Linux user that owns the grants, the person key, the
// engine token and the Claude sign-in, so what a turn may touch is set here by
// the CLI's own permission rules, which the CLI enforces whatever the model was
// told (hatchd/test/walls.test.mjs runs a fooled model against the real CLI):
// - no shell and no web: the only tools are Read, Edit, Write, Glob, Grep and
//   Hatch's check tool (checkTool.mjs), so no command can run;
// - dontAsk: anything not allowed below is refused as a tool error Claude sees,
//   never a prompt, so a headless turn cannot hang on one;
// - --setting-sources '': no settings file on disk can widen this;
// - writes only to the apps tree and theme.json (an app from someone else: its own
//   folder, and not Claude's memory, which every app's turns read); reads only in Hatch's folder; never Hatch's private storage
//   (grants, person key), the engine token, the Claude sign-in or settings, git
//   internals, any app's .hatch/ or the engine's own code.
// - every start of the CLI in hatchd goes through start() below, with arguments made by
//   walls(): no settings from disk, no MCP server but Hatch's, the private paths denied,
//   no shared memory but in a turn on one of the person's own apps;
// - a prompt is only words: the CLI opens the file behind "@/path", "@../x", "@~/x" or
//   @"x y" in a prompt without any tool, and a prompt often quotes text others wrote (a
//   check error, a notification, a diff). CLAUDE_CODE_DISABLE_ATTACHMENTS turns that off
//   (measured, CLI 2.1.349); the deny rules hold without it too. Text that
//   starts with "/" is never a command (asWords).
// What this cannot stop: a bug in the CLI's rules. The strong wall is a second
// Linux user for Claude (the maintainer APK, BLANK_SLATE Phase 1 bet 1).

/** The path with its links resolved, also when its last parts are not there yet (a record or key written later). */
function realSpelling(p, hops = 0) {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync(abs);
  } catch {}
  const up = path.dirname(abs);
  if (up === abs || hops > 40) return abs;
  let target = null; // a link to something that is not there yet
  try {
    target = fs.readlinkSync(abs);
  } catch {}
  return target === null ? path.join(realSpelling(up, hops), path.basename(abs)) : realSpelling(path.resolve(realSpelling(up, hops), target), hops + 1);
}

/** Every spelling of a path the CLI might compare: as given, resolved, and /sdcard vs /storage/emulated/0. */
function spellings(p) {
  const out = new Set([path.resolve(p), realSpelling(p)]);
  for (const q of [...out]) {
    const m = /^\/sdcard(\/.*)?$/.exec(q);
    if (m) out.add('/storage/emulated/0' + (m[1] || ''));
    const n = /^\/storage\/emulated\/0(\/.*)?$/.exec(q);
    if (n) out.add('/sdcard' + (n[1] || ''));
  }
  return [...out];
}

/** Permission rules for absolute paths ("//" + the path, gitignore-style patterns). */
const rule = (tool, p, tail = '') => spellings(p).map((q) => `${tool}(/${q}${tail})`);

/** The tools a turn has; Bash, WebFetch, WebSearch, agents and the rest are not offered at all. */
export const TURN_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep'];
export const CHECK_TOOL_NAME = 'mcp__hatch__check';

const SHARED_REFUSED =
  'This app came from someone else, so it cannot change what all apps share (PREFERENCES.md, theme.json). ' +
  'Change only files in this app. If the person wants this for every app, tell them to ask for it on the home screen.';

/** Hatch's private storage, the engine token and the Claude sign-in: no start of the CLI reads or writes them. */
function secretPaths() {
  const home = os.homedir();
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  return [process.env.HATCH_PRIVATE || path.join(home, '.hatch'), config.tokenFile, path.join(claudeDir, '.credentials.json'), path.join(home, '.claude.json')];
}

/** The private paths, less the one folder a call may read: a deny wins over an allow, so what is beside it is named. */
function secretsBeside(open) {
  if (!open) return secretPaths();
  const at = spellings(open);
  const split = (p) => {
    const own = spellings(p);
    if (own.some((q) => at.includes(q))) return [];
    if (!own.some((q) => at.some((d) => d.startsWith(q + path.sep)))) return [p];
    try {
      return fs.readdirSync(p).flatMap((n) => split(path.join(p, n)));
    } catch {
      return [];
    }
  };
  return secretPaths().flatMap(split);
}

const made = new WeakSet();

/**
 * The arguments every start of the CLI carries; start() takes no others. `open`: the one
 * folder inside Hatch's private storage this call may read. `memory`: Claude's memory,
 * which all the person's apps share, so only for a turn on one of those.
 */
function walls({ tools = [], allow = [], deny = [], open = null, memory = false, hooks = null, mcpServers = {}, addDir = null }) {
  const secrets = secretsBeside(open).flatMap((p) => [...rule('Read', p), ...rule('Edit', p), ...rule('Read', p, '/**'), ...rule('Edit', p, '/**')]);
  const settings = {
    permissions: { allow, deny: ['Bash', 'WebFetch', 'WebSearch', ...secrets, ...deny], defaultMode: 'dontAsk' },
    ...(memory ? null : { autoMemoryEnabled: false }),
    ...(hooks ? { hooks } : null),
  };
  const args = [
    '--permission-mode', 'dontAsk',
    '--tools', tools.join(','),
    '--setting-sources', '',
    '--settings', JSON.stringify(settings),
    '--strict-mcp-config',
    ...(Object.keys(mcpServers).length ? ['--mcp-config', JSON.stringify({ mcpServers })] : []),
    ...(addDir ? ['--add-dir', addDir] : []),
    // Last: it also ends the lists before it, so a prompt after it is never one of them.
    '--disable-slash-commands',
  ];
  made.add(args);
  return args;
}

/** The folders of every app but this one. */
function othersOf(appId) {
  try {
    return fs.readdirSync(config.apps, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== appId).map((e) => path.join(config.apps, e.name));
  } catch {
    return [];
  }
}

/** The CLI arguments that set what one app's turn may do. */
export function turnPolicy({ appId, dir, received = false }) {
  const root = config.root;
  const apps = config.apps;
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const engineCode = config.entry ? path.dirname(path.resolve(config.entry)) : null;
  const allow = [
    CHECK_TOOL_NAME,
    // Reads: Hatch's folder (the apps, sdk types, logs, theme, shipped home). An app
    // from someone else reads only its folder and what CLAUDE.md sends it to.
    ...(received
      ? [
          ...rule('Read', dir, '/**'),
          ...rule('Read', path.join(apps, 'CLAUDE.md')),
          ...rule('Read', path.join(apps, 'PREFERENCES.md')),
          ...rule('Read', path.join(root, 'theme.json')),
          ...rule('Read', path.join(root, 'sdk'), '/**'),
          ...rule('Read', path.join(config.logs, `${appId}.log`)),
        ]
      : rule('Read', root, '/**')),
    // Writes: the owner's apps (a request may change several, SPEC "Changing other
    // apps") and the look, or only its own folder for an app from someone else: what is
    // in PREFERENCES.md and theme.json reaches every other app. Nothing else beside the
    // apps: CLAUDE.md there steers every turn, and no commit or Undo covers it. ("*/*" is
    // everything inside an app; the CLI reads "*/**" as the files beside them too, measured.)
    ...(received
      ? rule('Edit', dir, '/**')
      : [...rule('Edit', apps, '/*/*'), ...rule('Edit', path.join(apps, 'PREFERENCES.md')), ...rule('Edit', path.join(root, 'theme.json'))]),
  ];
  const deny = [
    // Settings Claude could widen its own permissions with, at any level.
    ...rule('Edit', claudeDir, '/settings*.json'),
    ...rule('Edit', root, '/**/.claude/**'),
    // git internals (a hook runs as hatchd at the next commit) and Hatch's own files in every app.
    ...rule('Edit', root, '/**/.git/**'),
    ...rule('Edit', apps, '/**/.hatch/**'),
    // Hatch's rules for every turn (the APK puts them there, Engine.kt installFiles).
    ...rule('Edit', path.join(apps, 'CLAUDE.md')),
    // What git leaves out (git.mjs HATCH_IGNORED) no check sees and no Undo takes back: the built bundle the phone runs, packages, and folders that are no app.
    ...rule('Edit', apps, '/**/dist/**'),
    ...rule('Edit', apps, '/**/node_modules/**'),
    ...rule('Edit', apps, '/.*/**'),
    ...(engineCode ? rule('Edit', engineCode, '/**') : []),
    // Claude Code lets a turn write its memory whatever is allowed above (measured, CLI 2.1.346); all apps share one.
    ...(received ? [...rule('Read', claudeDir, '/**'), ...rule('Edit', claudeDir, '/**'), ...othersOf(appId).flatMap((p) => rule('Read', p, '/**'))] : []),
  ];
  let hooks = null;
  if (received) {
    // The rules above refuse these writes; this only says why, in words Claude can pass on.
    const shared = [path.join(apps, 'PREFERENCES.md'), path.join(root, 'theme.json')];
    const say = { type: 'command', command: `echo '${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: SHARED_REFUSED } })}'` };
    hooks = { PreToolUse: [{ matcher: 'Write|Edit', hooks: shared.flatMap((p) => [...rule('Edit', p), ...rule('Write', p)]).map((r) => ({ ...say, if: r })) }] };
  }
  return walls({
    tools: TURN_TOOLS,
    allow,
    deny,
    memory: !received,
    hooks,
    mcpServers: { hatch: { type: 'stdio', command: process.execPath, args: [...bareRuntime, config.entry, '--check-mcp', dir] } },
    addDir: received ? null : root,
  });
}

const SYSTEM_APPEND = (appId, { received = false } = {}) =>
  `You are building and changing the Hatch mini-app "${appId}". Your working directory is its folder. ` +
  `Follow ../CLAUDE.md exactly. ` +
  // Owner 2026-12-07: a request may change the owner's other apps too (a home
  // screen button for this app); hatchd checks, commits and undoes them together.
  // An app from someone else stays locked to its own folder.
  (received
    ? `This app came from someone else: write only in this folder. ../CLAUDE.md also tells you to save to ../PREFERENCES.md and ../../theme.json; ` +
      `not for this app: those belong to all of the person's apps, and a write there is refused. Keep what the person likes about this app in NOTES.md. ` +
      `If they want something for every app, or another app changed, tell them to ask for it on the home screen. `
    : `Never write outside this folder except ../PREFERENCES.md, ../../theme.json, and the person's other apps in ../<id>/ when the request needs them (see "Changing other apps" in ../CLAUDE.md). `) +
  // Owner 2026-12-07: Claude removes an app when asked ("Delete it please"), never the owner by hand.
  `When the person asks to remove or delete ${received ? 'this app' : 'this app or another of their apps'}, do it: end your reply with a line "REMOVE APP: <app id>" ("this" for this app, see "Removing apps" in ../CLAUDE.md); never tell them to do it by hand. ` +
  // The visual history shows this line on the change's card (SPEC 4.4).
  `When you changed the app, end your reply with one last line "SUMMARY: <what changed, in under 8 plain words>", e.g. "SUMMARY: Weekly chart of your glasses".`;

/** Classifies a stream-json event into what hatchd cares about. */
export function interpret(m) {
  const out = [];
  if (m.type === 'assistant' && m.message) {
    if (m.error === 'authentication_failed') out.push({ kind: 'login' });
    if (m.error === 'rate_limit') out.push({ kind: 'limit', resetsAt: null });
    for (const b of m.message.content || []) {
      if (b.type === 'text' && b.text) out.push({ kind: 'text', text: b.text });
      if (b.type === 'tool_use') out.push({ kind: 'tool', name: b.name, input: b.input || {}, id: b.id });
    }
  } else if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
    for (const b of m.message.content) {
      if (b.type === 'tool_result') out.push({ kind: 'toolResult', id: b.tool_use_id, isError: !!b.is_error });
    }
  } else if (m.type === 'rate_limit_event') {
    const info = m.rate_limit_info || {};
    if (info.status === 'rejected') out.push({ kind: 'limit', resetsAt: info.resetsAt ? info.resetsAt * 1000 : null });
  } else if (m.type === 'result') {
    out.push({ kind: 'result', isError: !!m.is_error, text: m.result || '', sessionId: m.session_id });
  }
  return out;
}

/**
 * The walls for a one-shot call that may only read one folder (a rule's background
 * question reads the pictures in rules/media; its prompt carries notification text
 * anyone can send, so it is the most exposed call hatchd makes).
 */
export const readOnlyPolicy = (dir) => walls({ tools: ['Read'], allow: rule('Read', dir, '/**'), open: dir });

/** The walls for a one-shot call that only answers from its prompt (a card line, drafting a rule): no tool, and no file at all. */
export const noToolsPolicy = () => walls({ deny: ['Read', 'Edit', 'Read(//**)', 'Edit(//**)'] });

/** A prompt is words for Claude, never a command of the CLI's ("/clear", "/context" answer without Claude). */
const asWords = (text) => (/^\s*\//.test(text) ? `The person wrote: ${text}` : text);

// The only place hatchd starts the CLI (walls.test.mjs looks for any other).
function launch(cwd, args, env = {}) {
  const { cmd, args: argv, spawnCwd } = claudeArgv(cwd, args);
  return spawn(cmd, argv, { cwd: spawnCwd, env: { ...claudeEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
}

/** Starts Claude on a prompt. `policy`: from turnPolicy and the others above; anything else is refused. */
function start(cwd, policy, args) {
  if (!made.has(policy)) throw new Error('claude started without its walls');
  return launch(cwd, ['-p', ...policy, ...args]);
}

/** `claude auth ...`: the CLI's own sign-in commands, which take no prompt. */
export const startAuth = (args, env) => launch(config.root, ['auth', ...args], env);

/** A warm streaming claude process for one app. */
export class ClaudeProcess {
  constructor({ appId, dir, sessionId, resume, received = false }) {
    this.appId = appId;
    this.received = received;
    this.dir = dir;
    this.sessionId = sessionId;
    this.resume = resume;
    this.proc = null;
    this.turn = null; // { onEvent, resolve, reject }
    this.lastUsed = Date.now();
    this.startedAt = 0;
    this.stderr = '';
    this.asked = null; // the model asked for (--model), null = CLI default
    this.model = null; // the model the CLI reports it runs (system init)
  }

  get alive() {
    return !!this.proc && this.proc.exitCode === null && !this.proc.killed;
  }

  start() {
    const args = [
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      this.resume ? '--resume' : '--session-id', this.sessionId,
      '--append-system-prompt', SYSTEM_APPEND(this.appId, { received: this.received }),
    ];
    const { model, effort } = turnModel();
    this.asked = model;
    this.model = null;
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    this.startedAt = Date.now();
    this.proc = start(this.dir, turnPolicy({ appId: this.appId, dir: this.dir, received: this.received }), args);
    let buf = '';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        this.#onMessage(m);
      }
    });
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (d) => {
      this.stderr = (this.stderr + d).slice(-4000);
    });
    this.proc.stdin.on('error', () => {});
    this.proc.on('error', (e) => this.#fail(e));
    this.proc.on('exit', (code, signal) => {
      this.#fail(new Error(`claude exited (${signal || code})${this.stderr ? ': ' + this.stderr.trim().slice(-300) : ''}`));
    });
  }

  #onMessage(m) {
    // Once the CLI has written the session, later processes must --resume it.
    if (m.type === 'system' && m.subtype === 'init') {
      this.resume = true;
      if (typeof m.model === 'string') this.model = m.model;
    }
    if (m.type === 'assistant' && typeof m.message?.model === 'string' && m.message.model !== '<synthetic>') this.model = m.message.model;
    const t = this.turn;
    if (!t) return;
    for (const ev of interpret(m)) {
      if (ev.kind === 'result') {
        this.turn = null;
        this.lastUsed = Date.now();
        t.resolve(ev);
      } else {
        t.onEvent(ev);
      }
    }
  }

  #fail(err) {
    const t = this.turn;
    this.turn = null;
    if (t) t.reject(err);
  }

  /** Sends one prompt; resolves with the result event. */
  run(text, onEvent) {
    if (this.turn) return Promise.reject(new Error('turn already running'));
    if (!this.alive) this.start();
    this.lastUsed = Date.now();
    return new Promise((resolve, reject) => {
      this.turn = { onEvent, resolve, reject };
      const msg = { type: 'user', message: { role: 'user', content: asWords(text) } };
      this.proc.stdin.write(JSON.stringify(msg) + '\n');
    });
  }

  stop() {
    if (this.proc && this.proc.exitCode === null) {
      try {
        this.proc.stdin.end();
      } catch {}
      this.proc.kill('SIGTERM');
      const p = this.proc;
      setTimeout(() => p.exitCode === null && p.kill('SIGKILL'), 3000).unref();
    }
  }
}

/** Keeps at most config.maxWarm processes; closes idle ones. */
export class WarmPool {
  constructor() {
    this.procs = new Map();
    this.timer = setInterval(() => this.reap(), 60 * 1000);
    this.timer.unref();
  }

  get(appId, dir, session, { received = false } = {}) {
    let p = this.procs.get(appId);
    if (p && (p.sessionId !== session.sessionId || !p.alive || p.received !== received)) {
      p.stop();
      p = null;
    }
    if (!p) {
      p = new ClaudeProcess({ appId, dir, sessionId: session.sessionId, resume: session.started, received });
      this.procs.set(appId, p);
    }
    this.trim(appId);
    return p;
  }

  trim(keep) {
    const idle = [...this.procs.values()]
      .filter((p) => p.appId !== keep && !p.turn)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    while (this.procs.size > config.maxWarm && idle.length) {
      const p = idle.shift();
      p.stop();
      this.procs.delete(p.appId);
    }
  }

  reap() {
    const now = Date.now();
    for (const [id, p] of this.procs) {
      if (!p.turn && now - p.lastUsed > config.idleCloseMs) {
        p.stop();
        this.procs.delete(id);
      }
    }
  }

  drop(appId) {
    const p = this.procs.get(appId);
    if (p) p.stop();
    this.procs.delete(appId);
  }

  stopAll() {
    for (const p of this.procs.values()) p.stop();
    this.procs.clear();
  }
}

/** Collects a short run. Resolves {code, stdout, stderr}. */
function collect(p, { input, timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e) });
    });
    p.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    p.stdin.on('error', () => {});
    if (input != null) p.stdin.write(input);
    p.stdin.end();
  });
}

/** One-shot claude call with a prompt (`prompt`, or on stdin as `input`). Resolves {code, stdout, stderr}. */
export function claudeOnce(cwd, policy, args, { prompt, input, ...opts } = {}) {
  const p = start(cwd, policy, [...args, '--no-session-persistence', ...(prompt == null ? [] : [asWords(prompt)])]);
  return collect(p, { ...opts, input: input == null ? null : asWords(input) });
}

/** `claude auth status --json` (no usage cost). */
export async function authStatus() {
  const r = await collect(startAuth(['status', '--json']), { timeoutMs: 30000 });
  try {
    const j = JSON.parse(r.stdout);
    return { loggedIn: !!j.loggedIn && j.authMethod !== 'api_key', authMethod: j.authMethod, expiresAt: j.loginExpiresAt ?? null };
  } catch {
    return { loggedIn: false, authMethod: 'unknown', error: (r.stderr || r.stdout).trim().slice(-300) };
  }
}
