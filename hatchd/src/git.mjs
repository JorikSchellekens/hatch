// One git repo at <root>/apps (SPEC 4.3). Every call passes
// safe.directory=* because /sdcard is owned by another uid on Android.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';

const IGNORE = '.hatch/\ndist/\nnode_modules/\n';

export function git(args, { cwd = config.apps, allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'safe.directory=*', '-c', 'core.fileMode=false', ...args],
      { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout, stderr) => {
        if (err && !allowFail) {
          err.message = `git ${args[0]}: ${(stderr || err.message).trim()}`;
          return reject(err);
        }
        resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

export async function ensureRepo() {
  fs.mkdirSync(config.apps, { recursive: true });
  if (!fs.existsSync(path.join(config.apps, '.git'))) {
    await git(['init', '-q']);
  }
  // Repo-local settings: the phone repo is private history for Undo, not a
  // shared project, so it carries its own identity and never signs.
  await git(['config', 'core.fileMode', 'false']);
  await git(['config', 'core.symlinks', 'false']);
  await git(['config', 'user.name', 'Hatch']);
  await git(['config', 'user.email', 'hatch@localhost']);
  await git(['config', 'commit.gpgsign', 'false']);
  const ignore = path.join(config.apps, '.gitignore');
  if (!fs.existsSync(ignore) || fs.readFileSync(ignore, 'utf8') !== IGNORE) fs.writeFileSync(ignore, IGNORE);
  const head = await git(['rev-parse', '--verify', 'HEAD'], { allowFail: true });
  if (!head.ok) {
    await git(['add', '-A']);
    await git(['commit', '-q', '--allow-empty', '-m', 'Hatch apps']);
  }
}

/** Commits changes under the given paths. Returns the short hash, or null when nothing changed. */
export async function commitPaths(paths, message) {
  // One add per path: a path that matches nothing (never existed) must not
  // stop the others; deleted tracked files are staged as deletions.
  for (const p of paths) await git(['add', '-A', '--', p], { allowFail: true });
  const staged = await git(['diff', '--cached', '--quiet'], { allowFail: true });
  if (staged.ok) return null;
  await git(['commit', '-q', '-m', message || '(no message)']);
  return (await git(['rev-parse', '--short', 'HEAD'])).stdout.trim();
}

export async function history(appId, limit = 100) {
  const r = await git(['log', `-n${limit}`, '--format=%h%x1f%ct%x1f%s', '--', `${appId}/`], { allowFail: true });
  if (!r.ok) return [];
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [commit, ts, message] = l.split('\x1f');
      return { commit, time: Number(ts) * 1000, message };
    });
}

export async function hasCommits(appId) {
  return (await history(appId, 1)).length > 0;
}

/** Throws away uncommitted changes to one app (used when a turn is stopped). */
export async function discard(appId) {
  if (!(await hasCommits(appId))) {
    fs.rmSync(path.join(config.apps, appId), { recursive: true, force: true });
    return;
  }
  await git(['checkout', '-q', 'HEAD', '--', `${appId}/`], { allowFail: true });
  await git(['clean', '-fdq', '--', `${appId}/`], { allowFail: true });
}

/**
 * Puts an app's files back to how they were at `commit` (SPEC 4.3:
 * checkout <commit> -- <id>/, then the caller rebundles and commits).
 * Files added after that commit are removed. If the app did not exist at
 * `commit`, the folder is removed.
 */
export async function restoreTo(appId, commit) {
  const rev = (await git(['rev-parse', '--verify', `${commit}^{commit}`])).stdout.trim();
  const tree = await git(['ls-tree', '-r', '--name-only', rev, '--', `${appId}/`]);
  const then = new Set(tree.stdout.split('\n').filter(Boolean));
  const now = (await git(['ls-files', '--', `${appId}/`])).stdout.split('\n').filter(Boolean);
  for (const f of now) if (!then.has(f)) fs.rmSync(path.join(config.apps, f), { force: true });
  if (then.size) await git(['checkout', '-q', rev, '--', `${appId}/`]);
  else fs.rmSync(path.join(config.apps, appId), { recursive: true, force: true });
  return { existed: then.size > 0 };
}

/** Newest commit time (ms) and message per app folder, from one git log. */
export async function lastChanges(limit = 400) {
  const r = await git(['log', `-n${limit}`, '--format=%x1e%h%x1f%ct%x1f%s', '--name-only'], { allowFail: true });
  const out = new Map();
  if (!r.ok) return out;
  for (const rec of r.stdout.split('\x1e').filter((x) => x.trim())) {
    const [head, ...files] = rec.split('\n');
    const [commit, ts, message] = head.split('\x1f');
    for (const f of files) {
      const id = f.split('/')[0];
      if (f.includes('/') && !out.has(id)) out.set(id, { commit, time: Number(ts) * 1000, message });
    }
  }
  return out;
}
