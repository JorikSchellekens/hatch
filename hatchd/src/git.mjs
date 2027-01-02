// One git repo at <root>/apps (SPEC 4.3). Every git hatchd runs goes through
// git() below: the repo is owned by another uid on Android (/sdcard, or files an
// older engine wrote), and git refuses such a repo ("dubious ownership") unless
// safe.directory says otherwise. Files in the repo must not steer git either (hooks,
// filters, a nested repository's config). SAFE_GIT settles both, passed twice: -c for
// this git, and as environment config (gitSafeEnv) for every git that one starts.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config, SAFE_GIT, gitSafeEnv } from './config.mjs';

const safeArgs = Object.entries(SAFE_GIT).flatMap(([k, v]) => ['-c', `${k}=${v}`]);
// .git/info/attributes wins over every .gitattributes: none can rewrite files on the way in or out of a commit.
const ATTRIBUTES = '* !text !eol !crlf !ident !filter !working-tree-encoding !diff !merge\n';
const SET_ASIDE = '.git-set-aside';

const IGNORE = '.hatch/\ndist/\nnode_modules/\n';
// What history leaves out, and all of it: a .gitignore inside an app counts for nothing
// (it could hide the app's files from Changes and Undo, or put .hatch/ in a commit).
const NEVER_KEPT = new Set(IGNORE.split('\n').filter(Boolean).map((l) => l.slice(0, -1))); // no history, so no need to look inside
const HATCH_IGNORED = [...IGNORE.split('\n').filter(Boolean), `${SET_ASIDE}*`];

/** Files git does not have yet under `paths`, by Hatch's ignore rules alone. */
async function untracked(paths = []) {
  const r = await git(['ls-files', '-o', '-z', ...HATCH_IGNORED.flatMap((x) => ['-x', x]), '--', ...paths], { allowFail: true });
  return r.ok ? r.stdout.split('\0').filter(Boolean) : [];
}

/** Stages every change under one path: changed and deleted files, and new ones (`files`: untracked's answer). */
async function stage(p, files = null) {
  await git(['add', '-u', '--', p], { allowFail: true });
  files ??= await untracked([p]);
  for (let i = 0; i < files.length; i += 200) await git(['--literal-pathspecs', 'add', '-f', '--', ...files.slice(i, i + 200)], { allowFail: true });
}

/** Deletes the files git does not have under an app's folder (never Hatch's own there). */
const cleanApp = (appId) => {
  setAsideNestedGit(path.join(config.apps, appId), false);
  return git(['clean', '-ffdqx', ...HATCH_IGNORED.flatMap((x) => ['-e', x]), '--', `${appId}/`], { allowFail: true });
};

/**
 * Runs git. Resolves {ok, code, stdout, stderr}; rejects on failure unless allowFail.
 * buffer: stdout as a Buffer (file contents), not text. input: what it reads on stdin.
 */
export function git(args, { cwd = config.apps, allowFail = false, buffer = false, input, env } = {}) {
  return new Promise((resolve, reject) => {
    const p = execFile(
      'git',
      ['-c', 'core.fileMode=false', ...safeArgs, ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, encoding: buffer ? 'buffer' : 'utf8', env: gitSafeEnv({ ...process.env, GIT_TERMINAL_PROMPT: '0', ...env }) },
      (err, stdout, stderr) => {
        if (err && !allowFail) {
          err.message = `git ${args[0]}: ${(String(stderr) || err.message).trim()}`;
          return reject(err);
        }
        const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
        resolve({ ok: !err, code, stdout: buffer ? stdout : String(stdout), stderr: String(stderr) });
      }
    );
    if (input === undefined) return;
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}

/** git with `input` on stdin and bytes out; throws when it fails. */
export const gitBytes = (args, { input, env } = {}) => git(args, { input, env, buffer: true }).then((r) => r.stdout);

/**
 * Every write to a repo (add, commit, reset, checkout, clean, apply) runs inside
 * withRepo, one at a time per repo. Turns, built-in app updates and rule commits
 * run side by side since hatchd serves before its start-up work: without this one
 * commit could take another's staged files (and its message).
 */
const repoLocks = new Map(); // cwd -> tail promise
export function withRepo(fn, cwd = config.apps) {
  const prev = repoLocks.get(cwd) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  repoLocks.set(cwd, tail);
  tail.then(() => {
    if (repoLocks.get(cwd) === tail) repoLocks.delete(cwd);
  });
  return run;
}

/**
 * Renames a `.git` (folder or file) inside an app. Git would treat that folder as a
 * repository of its own: its files would be in no change, so Undo could not bring them back.
 */
export function setAsideNestedGit(dir = config.apps, top = true) {
  let names;
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of names) {
    const p = path.join(dir, e.name);
    // Shared storage does not tell .GIT from .git.
    if (e.name.toLowerCase() === '.git') {
      if (top) continue; // Hatch's own history
      let to = path.join(dir, SET_ASIDE);
      for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${SET_ASIDE}-${n}`);
      try {
        fs.renameSync(p, to);
      } catch {}
    } else if (e.isDirectory() && !NEVER_KEPT.has(e.name) && !e.name.startsWith(SET_ASIDE)) setAsideNestedGit(p, false);
  }
}

export function ensureRepo() {
  return withRepo(ensureRepoNow);
}

async function ensureRepoNow() {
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
  const info = path.join(config.apps, '.git', 'info');
  fs.mkdirSync(info, { recursive: true });
  fs.writeFileSync(path.join(info, 'attributes'), ATTRIBUTES);
  fs.writeFileSync(path.join(info, 'exclude'), `${SET_ASIDE}*\n`);
  const ignore = path.join(config.apps, '.gitignore');
  if (!fs.existsSync(ignore) || fs.readFileSync(ignore, 'utf8') !== IGNORE) fs.writeFileSync(ignore, IGNORE);
  const head = await git(['rev-parse', '--verify', 'HEAD'], { allowFail: true });
  if (!head.ok) {
    setAsideNestedGit();
    await stage('.');
    await git(['commit', '-q', '--allow-empty', '-m', 'Hatch apps']);
  }
}

/**
 * Commits changes under the given paths. Returns the short hash, or null when nothing changed.
 * `leaveOut`: files under those paths that stay uncommitted (unchangedSince: what was already
 * uncommitted before a turn and the turn left as it was, such as home/layout.json).
 */
export function commitPaths(paths, message, opts = {}) {
  return withRepo(() => commitPathsNow(paths, message, opts));
}

async function commitPathsNow(paths, message, { leaveOut = [] } = {}) {
  setAsideNestedGit();
  // Each git is a program to start, which is most of the time this takes on a phone: what only looks runs side by side.
  const [listed, fresh] = await Promise.all([git(['ls-files', '-s', '-z', '--', ...paths], { allowFail: true }), Promise.all(paths.map((p) => untracked([p])))]);
  // A folder recorded as a link to its own repository (before that was set aside) is recorded by its files from now on.
  const links = listed.stdout.split('\0').filter((l) => l.startsWith('160000 ')).map((l) => l.slice(l.indexOf('\t') + 1));
  if (links.length) await git(['rm', '-q', '--cached', '--', ...links], { allowFail: true });
  // One add per path: a path that matches nothing (never existed) must not
  // stop the others; deleted tracked files are staged as deletions.
  for (const [i, p] of paths.entries()) await stage(p, links.length ? null : fresh[i]);
  const out = leaveOut.filter((f) => paths.some((p) => f === p || f.startsWith(p)));
  if (out.length) await git(['reset', '-q', '--', ...out], { allowFail: true });
  const r = await git(['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', 'commit', '-m', message || '(no message)'], { allowFail: true });
  if (!r.ok) {
    if ((await git(['diff', '--cached', '--quiet'], { allowFail: true })).ok) return null;
    throw new Error(`git commit: ${(r.stderr || r.stdout).trim()}`);
  }
  tidy();
  // "[main 1a2b3c4] the message"
  return /^\[[^\]\n]* ([0-9a-f]{4,40})\]/.exec(r.stdout)?.[1] ?? (await git(['rev-parse', '--short', 'HEAD'])).stdout.trim();
}

/** Git's own housekeeping, which a commit would do before it answers: when nothing has been committed for a while. */
const TIDY_MS = 60_000;
let tidying = null;
function tidy(cwd = config.apps) {
  clearTimeout(tidying);
  tidying = setTimeout(() => withRepo(() => git(['maintenance', 'run', '--auto', '--quiet'], { cwd, allowFail: true }), cwd), TIDY_MS);
  tidying.unref();
}

/**
 * The lines of `file` (e.g. PREFERENCES.md) that turns of appId added, oldest first: commits
 * with "Hatch-From: <appId>", or, before that trailer (build 236), commits that also changed
 * <appId>/. Used by Forget everything to take back what a confused app wrote for all apps.
 */
export async function linesAddedBy(appId, file) {
  const list = await git(['log', '--reverse', '--format=%H', '--', file], { allowFail: true });
  if (!list.ok) return [];
  const out = [];
  for (const c of list.stdout.split('\n').filter(Boolean)) {
    const info = await git(['show', '--format=%B%x00', '--name-only', c], { allowFail: true });
    if (!info.ok) continue;
    const [body, names = ''] = info.stdout.split('\0');
    const from = body.match(/^Hatch-From:\s*(\S+)\s*$/m)?.[1];
    const mine = from ? from === appId : names.split('\n').some((n) => n.startsWith(`${appId}/`));
    if (!mine) continue;
    const diff = await git(['show', '--format=', '-U0', c, '--', file], { allowFail: true });
    for (const l of diff.stdout.split('\n')) if (l.startsWith('+') && !l.startsWith('+++') && l.slice(1).trim()) out.push(l.slice(1));
  }
  return out;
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
      // Hatch-Apps: a change that touched several apps at once (one request, one Go back).
      const linked = trailer('Hatch-Apps');
      return {
        commit: commit.trim(),
        time: Number(ts) * 1000,
        message,
        auto: trailer('Hatch-Auto') === 'overnight',
        why: trailer('Hatch-Why'),
        summary: trailer('Hatch-Summary'),
        ...(linked ? { apps: linked.split(/[,\s]+/).filter(Boolean) } : {}),
      };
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

/**
 * Whether the person had a say in the app's icon: it came from somebody else, the wish it was made
 * from names it, or it was drawn again since (not by a Hatch update, a reset, or overnight). When
 * history cannot say, yes: then nobody touches it.
 */
export async function iconAsked(appId) {
  try {
    if (JSON.parse(fs.readFileSync(path.join(config.apps, appId, 'app.json'), 'utf8')).origin === 'received') return true;
  } catch {
    return true;
  }
  const r = await git(['log', '--format=%x1e%B', '--', `${appId}/icon.svg`, `${appId}/icon.png`], { allowFail: true });
  const all = r.ok ? r.stdout.split('\x1e').map((x) => x.trim()).filter(Boolean) : [];
  if (!all.length) return true;
  const people = all.filter((m) => !/^Hatch-(Update|Reset|Auto):/m.test(m) && !/ before the (Hatch update|reset)$|^(Keep|Remove) /m.test(m));
  return people.length > 1 || /\b(icons?|ikon\w*|ic[oô]n\w*|ícone\w*|logos?)\b/i.test(people[0] ?? '');
}

/** Short hash of the newest commit that touched the app, or null. */
export async function lastCommit(appId) {
  const r = await git(['log', '-n1', '--format=%h', '--', `${appId}/`], { allowFail: true });
  return r.ok ? r.stdout.trim() || null : null;
}

export async function hasCommits(appId) {
  return (await history(appId, 1)).length > 0;
}

/** The commit a request landed as (trailer Hatch-Request), short, or null: it never did. */
export async function landed(requestId) {
  if (!requestId) return null;
  const r = await git(['log', '-n1', '--format=%h', '--fixed-strings', `--grep=Hatch-Request: ${requestId}`], { allowFail: true });
  return r.ok ? r.stdout.trim() || null : null;
}

/** Throws away uncommitted changes to one app that never worked or never was committed as it is. */
export function discard(appId) {
  return withRepo(() => discardNow(appId));
}

async function discardNow(appId) {
  if (!(await hasCommits(appId))) {
    fs.rmSync(path.join(config.apps, appId), { recursive: true, force: true });
    return;
  }
  await git(['checkout', '-q', 'HEAD', '--', `${appId}/`], { allowFail: true });
  await cleanApp(appId);
}

/**
 * Puts an app's files back to how they were at `commit` (SPEC 4.3:
 * checkout <commit> -- <id>/, then the caller rebundles and commits).
 * Files added after that commit are removed. If the app did not exist at
 * `commit`, the folder is removed.
 */
export function restoreTo(appId, commit) {
  return withRepo(() => restoreToNow(appId, commit));
}

async function restoreToNow(appId, commit) {
  const rev = (await git(['rev-parse', '--verify', `${commit}^{commit}`])).stdout.trim();
  const tree = await git(['ls-tree', '-r', '-z', '--name-only', rev, '--', `${appId}/`]);
  const then = new Set(tree.stdout.split('\0').filter(Boolean));
  const now = (await git(['ls-files', '-z', '--', `${appId}/`])).stdout.split('\0').filter(Boolean);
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

// ---- changes across apps (one request may change several apps) -------------

/**
 * Every uncommitted file in the apps repo (git status, untracked included) and
 * its content now: Map<path, Buffer|null> (null: deleted). Taken before a turn,
 * so the turn's changes to other apps can be told apart from what was already
 * uncommitted (home/layout.json, saved by home as the owner drags).
 */
export async function dirtyFiles() {
  setAsideNestedGit();
  const [r, fresh] = await Promise.all([git(['status', '--porcelain=v1', '-z', '--untracked-files=no', '--no-renames'], { allowFail: true }), untracked()]);
  const out = new Map();
  if (!r.ok) return out;
  const changed = r.stdout.split('\0').filter((rec) => rec.length >= 4).map((rec) => rec.slice(3));
  for (const f of new Set([...changed, ...fresh])) {
    let data = null;
    try {
      data = fs.readFileSync(path.join(config.apps, f));
    } catch {}
    out.set(f, data);
  }
  return out;
}

/**
 * Files that were uncommitted in `before` (dirtyFiles) and are exactly the same in `now`:
 * not this turn's change, so its commit leaves them out (an answer-only turn on home must
 * not commit the layout the owner dragged, build 222).
 */
export function unchangedSince(before, now) {
  const out = [];
  for (const [f, b] of before) {
    if (!now.has(f)) continue;
    const a = now.get(f);
    if ((a === null && b === null) || (a && b && a.equals(b))) out.push(f);
  }
  return out;
}

/** App folders whose files differ between two dirtyFiles() maps (top-level files such as PREFERENCES.md are not apps). */
export function appsChangedBetween(before, after) {
  const ids = new Set();
  const note = (f) => {
    const i = f.indexOf('/');
    if (i > 0) ids.add(f.slice(0, i));
  };
  for (const [f, b] of after) {
    const a = before.get(f);
    if (a === undefined || (a === null) !== (b === null) || (a && b && !a.equals(b))) note(f);
  }
  for (const f of before.keys()) if (!after.has(f)) note(f);
  return ids;
}

/**
 * Puts one app folder back exactly as it was when `before` (dirtyFiles) was
 * taken: committed files from HEAD, then the files that were uncommitted then.
 * Ignored files (.hatch/, dist/) stay. A folder that did not exist then is removed.
 */
export function revertToDirty(appId, before, existed = true, keep = []) {
  return withRepo(async () => {
    // `keep`: files under the app that are not the turn's to put back (the layout the person dragged meanwhile).
    const kept = keep.filter((f) => f.startsWith(`${appId}/`)).map((f) => path.join(config.apps, f)).filter((f) => fs.existsSync(f)).map((f) => [f, fs.readFileSync(f)]);
    await revertToDirtyNow(appId, before, existed);
    for (const [f, data] of kept) fs.writeFileSync(f, data);
  });
}

async function revertToDirtyNow(appId, before, existed) {
  const dir = path.join(config.apps, appId);
  if (!existed) {
    fs.rmSync(dir, { recursive: true, force: true });
    return;
  }
  await git(['checkout', '-q', 'HEAD', '--', `${appId}/`], { allowFail: true });
  await cleanApp(appId);
  for (const [f, data] of before) {
    if (!f.startsWith(`${appId}/`)) continue;
    const file = path.join(config.apps, f);
    if (data === null) fs.rmSync(file, { force: true });
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    }
  }
}

/**
 * {commit (short), apps: [ids from its Hatch-Apps trailer]} for each commit in
 * `range` whose Hatch-Apps names appId. That includes commits that did not touch
 * appId/ itself: "remove Gym" asked on home only removes gym/.
 */
export async function linkedCommits(appId, range) {
  const r = await git(['log', '--format=%x1e%h%x1f%b', range], { allowFail: true });
  if (!r.ok) return [];
  return r.stdout
    .split('\x1e')
    .filter((x) => x.trim())
    .map((rec) => {
      const [commit, body = ''] = rec.split('\x1f');
      const m = body.match(/^Hatch-Apps:\s*(.+)$/m);
      return { commit: commit.trim(), apps: m ? m[1].trim().split(/[,\s]+/).filter(Boolean) : [] };
    })
    .filter((c) => c.apps.includes(appId));
}

/**
 * Apps a commit removed that are not back since, newest first (home's "Bring
 * back"): {appId, name, color, commit (the removing commit), time}. Going back
 * to `${commit}^` brings one back.
 */
export async function removedApps(limit = 10) {
  const r = await git(['log', '-n400', '--diff-filter=D', '--format=%x1e%h%x1f%ct', '--name-only', '--', '*/app.json'], { allowFail: true });
  if (!r.ok) return [];
  const out = [];
  const seen = new Set();
  for (const rec of r.stdout.split('\x1e').filter((x) => x.trim())) {
    const [head, ...files] = rec.split('\n');
    const [commit, ts] = head.split('\x1f');
    for (const f of files) {
      const m = /^([a-z0-9][a-z0-9._-]{0,63})\/app\.json$/.exec(f.trim());
      if (!m || m[1] === 'home' || seen.has(m[1])) continue;
      seen.add(m[1]);
      if (fs.existsSync(path.join(config.apps, m[1]))) continue;
      let manifest = {};
      const shown = await git(['show', `${commit.trim()}^:${m[1]}/app.json`], { allowFail: true });
      try {
        manifest = JSON.parse(shown.stdout) || {};
      } catch {}
      out.push({ appId: m[1], name: typeof manifest.name === 'string' ? manifest.name : m[1], color: typeof manifest.color === 'string' ? manifest.color : null, commit: commit.trim(), time: Number(ts) * 1000 });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Every removed app in the whole history, with the origin its last app.json had (received.mjs noteOwnApps). */
export async function removedOrigins() {
  const r = await git(['log', '--diff-filter=D', '--format=%x1e%H', '--name-only', '--', '*/app.json'], { allowFail: true });
  const out = new Map();
  for (const rec of r.ok ? r.stdout.split('\x1e').filter((x) => x.trim()) : []) {
    const [commit, ...files] = rec.split('\n');
    for (const f of files) {
      const id = /^([a-z0-9][a-z0-9._-]{0,63})\/app\.json$/.exec(f.trim())?.[1];
      if (!id || out.has(id) || fs.existsSync(path.join(config.apps, id))) continue;
      const shown = await git(['show', `${commit.trim()}^:${id}/app.json`], { allowFail: true });
      let origin = 'received'; // cannot say: locked
      try {
        origin = JSON.parse(shown.stdout)?.origin ?? 'local';
      } catch {}
      out.set(id, origin);
    }
  }
  return [...out].map(([appId, origin]) => ({ appId, origin }));
}

/**
 * The newest change of appId's after `commit`, when it is the only one: {commit, look,
 * added, removed}, else null. `look`: the theme change that landed with it (Hatch-Look);
 * `added`/`removed`: the lines it changed in `file` (PREFERENCES.md). Undoing one change
 * takes these back with it; going back further leaves what every app shares as it is.
 */
export async function onlyChangeSince(appId, commit, file) {
  const r = await git(['log', '--format=%x1e%H%x1f%b%x1f', '--name-only', `${commit}..HEAD`], { allowFail: true });
  if (!r.ok) return null;
  const mine = r.stdout
    .split('\x1e')
    .filter((x) => x.trim())
    .map((rec) => {
      const [hash, body = '', names = ''] = rec.split('\x1f');
      const trailer = (k) => body.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.trim() ?? null;
      const linked = trailer('Hatch-Apps')?.split(/[,\s]+/) ?? [];
      const own = trailer('Hatch-From') === appId || linked.includes(appId) || names.split('\n').some((n) => n.startsWith(`${appId}/`));
      return own ? { commit: hash.trim(), look: trailer('Hatch-Look') } : null;
    })
    .filter(Boolean);
  if (mine.length !== 1) return null;
  const diff = (await git(['show', '--format=', '-U0', mine[0].commit, '--', file], { allowFail: true })).stdout.split('\n');
  const lines = (sign, head) => diff.filter((l) => l.startsWith(sign) && !l.startsWith(head) && l.slice(1).trim()).map((l) => l.slice(1));
  return { ...mine[0], added: lines('+', '+++'), removed: lines('-', '---') };
}

/** Short hashes of commits in `range` that touched appId/, newest first. */
export async function commitsIn(appId, range) {
  const r = await git(['log', '--format=%h', range, '--', `${appId}/`], { allowFail: true });
  return r.ok ? r.stdout.split('\n').map((x) => x.trim()).filter(Boolean) : [];
}

/** Undoes one commit's changes to appId/ only (a reverse patch). False when it no longer applies. */
export function reverseCommit(appId, commit) {
  return withRepo(() => reverseCommitNow(appId, commit));
}

async function reverseCommitNow(appId, commit) {
  const d = await git(['diff', '--binary', `${commit}^`, commit, '--', `${appId}/`], { allowFail: true });
  if (!d.ok) return false;
  if (!d.stdout.trim()) return true;
  const tmp = path.join(config.apps, '.git', `hatch-reverse-${process.pid}.patch`);
  fs.writeFileSync(tmp, d.stdout);
  try {
    const r = await git(['apply', '-R', '--whitespace=nowarn', tmp], { allowFail: true });
    return r.ok;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
