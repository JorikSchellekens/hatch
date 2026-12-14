// A cheap check that a fresh bundle at least evaluates: run it with stand-ins
// for every host module, the way the host loader calls it
// (new Function(require, module, exports, console, global)). It catches
// syntax errors, top-level ReferenceErrors, imports of modules Hatch does not
// have, endless loops while loading, and a missing default export. It does not
// render anything; real render errors come from the phone ("rendered" messages).
//
// A bundle is code Hatch does not trust: Claude wrote it, perhaps after reading
// something hostile, or someone else did. So it is never evaluated here, where
// grants and keys are in reach (node:vm is no boundary), but in an interpreter
// with no way out (smokeRun.mjs), in a process of its own that can be stopped.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { externals } from '../bundler/bundle.mjs';
import { bareRuntime, config } from './config.mjs';

const known = [...externals, 'hatch'];

/** Time a bundle has to load; the process is stopped STOP_MS later if it still runs (one long built-in call cannot be interrupted). */
const TIMEOUT_MS = Number(process.env.HATCH_SMOKE_TIMEOUT_MS || 5000);
const STOP_MS = 2000;
/** Starting the interpreter, before any of the bundle runs. */
const START_MS = 20000;
const MEMORY_MB = 128;

/** smokeRun.js next to the one-file hatchd (the v2 engine), else the source file. */
function runner() {
  const built = path.join(path.dirname(config.entry || '.'), 'smokeRun.js');
  return fs.existsSync(built) ? built : fileURLToPath(new URL('./smokeRun.mjs', import.meta.url));
}

/** Runs the bundle in the interpreter: {ok, error?, actions?}, or {skipped: why} when the interpreter did not start. */
function evaluate(code) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let ready = false;
    let timer;
    const file = runner();
    const env = {};
    for (const k of ['HOME', 'TMPDIR', 'PATH', 'LD_LIBRARY_PATH', 'LANG']) if (process.env[k]) env[k] = process.env[k];
    const p = spawn(process.execPath, [...bareRuntime, file, String(TIMEOUT_MS), String(MEMORY_MB)], { cwd: path.dirname(file), env, stdio: ['pipe', 'pipe', 'pipe'] });
    const stopIn = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => p.kill('SIGKILL'), ms);
    };
    stopIn(START_MS);
    p.stdin.on('error', () => {});
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      out += d;
      if (!ready && out.startsWith('ready\n')) {
        ready = true;
        stopIn(TIMEOUT_MS + STOP_MS);
      }
    });
    p.stderr.on('data', (d) => (err = (err + d).slice(-500)));
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ skipped: String(e?.message || e) });
    });
    p.on('close', (status, signal) => {
      clearTimeout(timer);
      if (!ready) return resolve({ skipped: `exit ${signal || status}: ${err.trim()}` });
      try {
        resolve(JSON.parse(out.split('\n')[1]));
      } catch {
        resolve({ ok: false, error: `Error: the app's code stopped the check while loading (an endless loop outside a component?)` });
      }
    });
    p.stdin.end(JSON.stringify({ code, known }));
  });
}

/**
 * `declared`: the app.json actions check ({ids, errors}, SPEC 6.8). Every
 * declared action must be a function in `export const actions`, so a change to
 * the app never leaves "add a glass" broken. Resolves {ok, error?}.
 */
export async function smokeCheck(code, declared = null) {
  const r = await evaluate(code);
  // Without the interpreter the bundle is not evaluated at all: the phone's render check still decides.
  if (r.skipped) {
    console.error(new Date().toISOString(), `smoke check skipped, the interpreter did not start: ${r.skipped}`);
    return { ok: true, skipped: r.skipped };
  }
  if (!r.ok) return { ok: false, error: String(r.error) };
  if (declared) {
    const problems = [...(declared.errors || [])];
    for (const id of declared.ids || []) {
      if (!r.actions.includes(id)) problems.push(`app.json declares the action "${id}", but index.tsx does not export it as a function in \`export const actions = { ${id}: async (params) => ... }\``);
    }
    if (problems.length) return { ok: false, error: `Actions (SPEC 6.8): ${problems.join('; ')}` };
  }
  return { ok: true };
}
