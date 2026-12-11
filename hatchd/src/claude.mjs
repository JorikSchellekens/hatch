// The claude CLI, driven headless (SPEC 4.1, 4.2). Flags verified against
// Claude Code 2.1.337 on 2026-12-05 (see PROGRESS.md):
//   claude -p --input-format stream-json --output-format stream-json --verbose
//          (--session-id <uuid> | --resume <uuid>) --dangerously-skip-permissions
// One warm process per app reads user messages (one JSON line each) from
// stdin and answers each with a stream of events ending in a "result" event.
import { spawn } from 'node:child_process';
import { config, claudeArgv, claudeEnv, turnModel } from './config.mjs';

const SYSTEM_APPEND = (appId, { received = false } = {}) =>
  `You are building and changing the Hatch mini-app "${appId}". Your working directory is its folder. ` +
  `Follow ../CLAUDE.md exactly. ` +
  // Owner 2026-12-07: a request may change the owner's other apps too (a home
  // screen button for this app); hatchd checks, commits and undoes them together.
  // An app from someone else stays locked to its own folder.
  (received
    ? `This app came from someone else: never write outside this folder except ../PREFERENCES.md and ../../theme.json. `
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
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      this.resume ? '--resume' : '--session-id', this.sessionId,
      '--dangerously-skip-permissions',
      '--append-system-prompt', SYSTEM_APPEND(this.appId, { received: this.received }),
    ];
    const { model, effort } = turnModel();
    this.asked = model;
    this.model = null;
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    const { cmd, args: argv, spawnCwd } = claudeArgv(this.dir, args);
    this.startedAt = Date.now();
    this.proc = spawn(cmd, argv, { cwd: spawnCwd, env: claudeEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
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
      const msg = { type: 'user', message: { role: 'user', content: text } };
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

/** One-shot claude call (classification, auth status). Resolves {code, stdout, stderr}. */
export function claudeOnce(cwd, args, { input, timeoutMs = 60000, signal } = {}) {
  const { cmd, args: argv, spawnCwd } = claudeArgv(cwd, args);
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: spawnCwd, env: claudeEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    // Stop: the run ends now (androidTurns.mjs cancel).
    if (signal) {
      if (signal.aborted) p.kill('SIGKILL');
      else signal.addEventListener('abort', () => p.kill('SIGKILL'), { once: true });
    }
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e) });
    });
    p.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (input != null) p.stdin.write(input);
    p.stdin.end();
  });
}

/** `claude auth status --json` (no usage cost). */
export async function authStatus() {
  const r = await claudeOnce(config.root, ['auth', 'status', '--json'], { timeoutMs: 30000 });
  try {
    const j = JSON.parse(r.stdout);
    return { loggedIn: !!j.loggedIn && j.authMethod !== 'api_key', authMethod: j.authMethod, expiresAt: j.loginExpiresAt ?? null };
  } catch {
    return { loggedIn: false, authMethod: 'unknown', error: (r.stderr || r.stdout).trim().slice(-300) };
  }
}
