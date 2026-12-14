// The checks before a change goes live (SPEC 4.4). Bundling, the smoke check
// and the render report live in engine.mjs; this file runs checks (a) the
// typecheck and (b) the UI-thread rule, in a child process
// (`hatchd --check-app <dir>`), because one TypeScript program over the type
// pack takes a few hundred MB (Mac: 300 to 600 MB RSS, 2026-12-06) that hatchd
// should not keep.
import { spawn } from 'node:child_process';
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
