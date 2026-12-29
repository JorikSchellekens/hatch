// The checks before a change goes live (SPEC 4.4). Bundling, the smoke check
// and the render report live in engine.mjs; this file runs checks (a) the
// typecheck and (b) the UI-thread rule, in a child process
// (`hatchd --check-app <dir>`), because one TypeScript program over the type
// pack takes a few hundred MB (Mac: 300 to 600 MB RSS, 2026-12-06) that hatchd
// should not keep.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { bareRuntime, config } from './config.mjs';

const TIMEOUT_MS = Number(process.env.HATCH_CHECK_TIMEOUT_MS || 180000);

/** Child side: prints one JSON line and exits. */
export async function runCheckAppCli(dir) {
  try {
    const { checkAppSources } = await import('./typecheck.mjs');
    const r = checkAppSources(dir);
    process.stdout.write(JSON.stringify(r) + '\n');
    process.exit(0);
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: String(e?.message || e) }) + '\n');
    process.exit(1);
  }
}

/**
 * Child side of Checker (`hatchd --check-apps`): one app folder a line on stdin
 * (a JSON string), one JSON line back for each. The parsed library types are
 * kept between apps. Ends with its stdin, so also when hatchd stops.
 */
export async function runCheckAppsCli() {
  const { checkAppSources } = await import('./typecheck.mjs');
  for await (const line of readline.createInterface({ input: process.stdin })) {
    let r;
    try {
      r = checkAppSources(JSON.parse(line));
    } catch (e) {
      r = { error: String(e?.message || e) };
    }
    globalThis.Bun?.gc(true);
    process.stdout.write(JSON.stringify({ ...r, rss: process.memoryUsage.rss() }) + '\n');
  }
  process.exit(0);
}

/**
 * Parent side: the static checks on many apps, one after another, in one child
 * process (after an update every app is checked). The child starts with the
 * first app, starts again once it has grown to GROWTH times its size after that
 * app, and ends with close(). Same answers as staticChecks; an app the child
 * died on is checked in a process of its own.
 */
const GROWTH = 1.5;
export class Checker {
  /** `idleMs`: the child ends when nothing was asked of it for this long; the next check starts another. */
  constructor({ entry = config.entry, timeoutMs = TIMEOUT_MS, idleMs = 0 } = {}) {
    this.entry = entry;
    this.timeoutMs = timeoutMs;
    this.idleMs = idleMs;
    this.idle = null;
    this.child = null;
    this.last = Promise.resolve();
    this.closed = false;
    this.starts = 0;
  }

  check(appDir) {
    const r = this.last.then(() => (this.closed ? staticChecks(appDir, { entry: this.entry }) : this.#one(appDir)));
    this.last = r;
    return r;
  }

  #start() {
    this.starts++;
    const p = spawn(process.execPath, [...bareRuntime, this.entry, '--check-apps'], { stdio: ['pipe', 'pipe', 'ignore'], env: process.env });
    const c = { p, first: 0, answer: () => {} };
    const gone = () => {
      if (this.child === c) this.child = null;
      c.answer(null);
    };
    p.on('error', gone);
    p.on('exit', gone);
    p.stdin.on('error', () => {}); // it died: 'exit' says so
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      try {
        c.answer(JSON.parse(line));
      } catch {}
    });
    return c;
  }

  /** Never rejects. */
  async #one(appDir) {
    const t0 = Date.now();
    let c;
    let timer;
    let late = false;
    let r = null;
    clearTimeout(this.idle);
    try {
      c = this.child ??= this.#start();
      r = await new Promise((resolve) => {
        c.answer = resolve;
        timer = setTimeout(() => {
          late = true;
          c.p.kill('SIGKILL');
        }, this.timeoutMs);
        c.p.stdin.write(JSON.stringify(appDir) + '\n');
      });
    } catch {}
    clearTimeout(timer);
    if (late && !r) return { error: 'check process gave no result' };
    if (!r) return this.closed ? { error: 'stopped' } : staticChecks(appDir, { entry: this.entry });
    const { rss, ...rest } = r;
    c.first ||= rss;
    if (rss > c.first * GROWTH) this.#end();
    else if (this.idleMs && !this.closed) (this.idle = setTimeout(() => this.#end(), this.idleMs)).unref();
    return { ...rest, wallMs: Date.now() - t0 };
  }

  #end() {
    clearTimeout(this.idle);
    this.child?.p.kill('SIGKILL');
    this.child = null;
  }

  close() {
    this.closed = true;
    this.#end();
  }
}

/**
 * Parent side: runs the static checks on an app folder.
 * Resolves {typecheck, worklets, ms} (each {ok, text} or {skipped}), or
 * {error} when the child could not run. Never rejects.
 */
export function staticChecks(appDir, { entry = config.entry } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '';
    let err = '';
    let p;
    try {
      p = spawn(process.execPath, [...bareRuntime, entry, '--check-app', appDir], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    } catch (e) {
      return resolve({ error: String(e?.message || e) });
    }
    const timer = setTimeout(() => p.kill('SIGKILL'), TIMEOUT_MS);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ error: String(e?.message || e) });
    });
    p.on('exit', () => {
      clearTimeout(timer);
      const line = out.trim().split('\n').pop();
      try {
        const r = JSON.parse(line);
        r.wallMs = Date.now() - t0;
        resolve(r);
      } catch {
        resolve({ error: `check process gave no result${err ? ': ' + err.trim().slice(-300) : ''}` });
      }
    });
  });
}

/**
 * A failed check as one line for logs, stamps and Changes: every non-empty
 * line joined, so a heading such as "The app could not be built:" keeps the
 * error after it (the first line alone was just the heading, 2026-12-10).
 */
export function failureLine(text, max = 300) {
  const line = String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
  if (!line) return 'no details were given';
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}
