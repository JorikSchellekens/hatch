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

/**
 * An app's changes, newest first: {commit, time, message, auto, why, lines}.
 * `auto` marks an overnight change (trailer "Hatch-Auto: overnight", SPEC 4.4);
 * `why` is its "Hatch-Why" trailer. `lines` (newest LINES_FOR commits only) is
 * {file: [[first, last], ...]}: the lines the change touched in the new
 * version, so the visual history can zoom to the changed part.
 */
const LINES_FOR = 40;
export async function history(appId, limit = 100) {
  const r = await git(['log', `-n${limit}`, '--format=%x1e%h%x1f%ct%x1f%s%x1f%b%x1f', '--', `${appId}/`], { allowFail: true });
  if (!r.ok) return [];
  const items = r.stdout
    .split('\x1e')
    .filter((x) => x.trim())
    .map((rec) => {
      const [commit, ts, message, body = ''] = rec.split('\x1f');
      const trailer = (k) => body.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.trim() ?? null;
      return { commit: commit.trim(), time: Number(ts) * 1000, message, auto: trailer('Hatch-Auto') === 'overnight', why: trailer('Hatch-Why'), summary: trailer('Hatch-Summary') };
    });
  const lines = await changedLines(appId, Math.min(limit, LINES_FOR));
  // Card lines written after the commit (summary.mjs), when Claude gave none.
  let later = {};
  try {
    later = JSON.parse(fs.readFileSync(path.join(config.apps, appId, '.hatch', 'summaries.json'), 'utf8')) || {};
  } catch {}
  for (const it of items) {
    it.lines = lines.get(it.commit) ?? null;
    if (!it.summary && later[it.commit]) it.summary = later[it.commit];
  }
  return items;
}

/** One `git log -p -U0`: commit -> {file: [[first, last], ...]} in the new version. */
async function changedLines(appId, n) {
  const out = new Map();
  const r = await git(['log', `-n${n}`, '-p', '-U0', '--no-color', '--format=%x1e%h', '--', `${appId}/`], { allowFail: true });
  if (!r.ok) return out;
  for (const rec of r.stdout.split('\x1e')) {
    const nl = rec.indexOf('\n');
    const commit = (nl < 0 ? rec : rec.slice(0, nl)).trim();
    if (!commit) continue;
    const files = {};
    let file = null;
    for (const l of rec.slice(nl + 1).split('\n')) {
      if (l.startsWith('+++ ')) {
        const f = l.slice(4).trim();
        file = f === '/dev/null' ? null : f.replace(/^b\//, '').replace(`${appId}/`, '');
        continue;
      }
      const m = file && l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] == null ? 1 : Number(m[2]);
      // A pure deletion touches the line where it was.
      (files[file] ??= []).push([Math.max(1, start), Math.max(start, start + count - 1)]);
    }
    out.set(commit, files);
  }
  return out;
}

/** Short hash of the newest commit that touched the app, or null. */
export async function lastCommit(appId) {
  const r = await git(['log', '-n1', '--format=%h', '--', `${appId}/`], { allowFail: true });
  return r.ok ? r.stdout.trim() || null : null;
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
  // home/layout.json is the owner's arrangement, saved by the home app as they
  // move things and not committed on its own. Going back keeps it unless a
  // change in between touched it (a Hatch update never does).
  const layout = path.join(config.apps, 'home', 'layout.json');
  let keepLayout = null;
  if (appId === 'home' && then.size && fs.existsSync(layout)) {
    const same = await git(['diff', '--quiet', rev, 'HEAD', '--', 'home/layout.json'], { allowFail: true });
    if (same.ok) keepLayout = fs.readFileSync(layout);
  }
  for (const f of now) if (!then.has(f)) fs.rmSync(path.join(config.apps, f), { force: true });
  if (then.size) await git(['checkout', '-q', rev, '--', `${appId}/`]);
  else fs.rmSync(path.join(config.apps, appId), { recursive: true, force: true });
  if (keepLayout !== null) fs.writeFileSync(layout, keepLayout);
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
