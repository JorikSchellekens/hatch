// A phone right after a Hatch update (249 -> 258), for start-time.mjs and
// startup-race.mjs: the built-in apps (home, automations, swapshop) installed at
// an older commit and committed, this checkout's copies staged in .shipped the
// way DefaultApps.kt does it, and HATCH_APK_VERSION new. `merge` (below) makes
// home's update a merge.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const { appVersion } = createRequire(import.meta.url)('../../app/plugins/shippedVersions.js');
export const OWNER_LINE = '// the owner asked for this line';

/** The newest commit in which none of these built-in apps is as it is now: a number of commits back has no change in it once they rest a while. */
function beforeLastChange(ids) {
  const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const tree = (ref, id) => git(['rev-parse', `${ref}:apps-default/${id}`]);
  const now = ids.map((id) => tree('HEAD', id));
  for (const ref of git(['rev-list', '--first-parent', 'HEAD', '--', ...ids.map((id) => `apps-default/${id}`)]).split('\n')) {
    if (ids.every((id, i) => tree(`${ref}~1`, id) !== now[i])) return `${ref}~1`;
  }
  throw new Error('no older version of the built-in apps in this history');
}

export async function updatedPhone({ merge = false, oldRef = process.env.OLD || beforeLastChange(['home', 'automations']) } = {}) {
  const ids = ['home', 'automations', 'swapshop'];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-start-'));
  const port = 7900 + Math.floor(Math.random() * 90);
  const tokenFile = path.join(root, 'private-token');
  fs.writeFileSync(tokenFile, 'test-token');
  fs.mkdirSync(path.join(root, 'private'), { recursive: true });
  const sh = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const { bundleApp } = await import('../bundler/bundle.mjs');

  // The old install: each built-in app as it was at oldRef, with its bundle.
  for (const id of ids) {
    const rel = `apps-default/${id}`;
    if (!sh(['ls-tree', '--name-only', oldRef, '--', rel]).trim()) continue;
    const dest = path.join(root, 'apps', id);
    fs.mkdirSync(dest, { recursive: true });
    const tar = path.join(root, `${id}.tar`);
    sh(['archive', '-o', tar, oldRef, rel]);
    execFileSync('tar', ['-xf', tar, '-C', dest, '--strip-components=2']);
    fs.rmSync(tar);
    await bundleApp(dest);
  }
  // merge 'clean': the owner's own code file in home, so its update is a three-way merge.
  // merge 'conflict': the owner's line at the end of index.tsx, where the update changed it too,
  // so a Claude turn resolves it (fake claude keeps the update's side).
  if (merge === 'clean') fs.writeFileSync(path.join(root, 'apps', 'home', 'mine.ts'), `${OWNER_LINE}\nexport const mine = 1;\n`);
  if (merge === 'conflict') fs.appendFileSync(path.join(root, 'apps', 'home', 'index.tsx'), `\n${OWNER_LINE}\n`);
  const apps = path.join(root, 'apps');
  // As git.mjs ensureRepo: bundles and Hatch's own files are never committed.
  fs.writeFileSync(path.join(apps, '.gitignore'), '.hatch/\ndist/\nnode_modules/\n');
  execFileSync('git', ['init', '-q'], { cwd: apps });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: apps });
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'old install'], { cwd: apps });

  // This APK's copies, staged the way DefaultApps.kt does it (dist included, versions.json last).
  const versions = {};
  for (const id of ids) {
    const src = path.join(repo, 'apps-default', id);
    const dest = path.join(root, '.shipped', id);
    fs.cpSync(src, dest, { recursive: true, filter: (p) => !p.includes(`${path.sep}node_modules`) });
    await bundleApp(dest);
    versions[id] = appVersion(src, repo, `apps-default/${id}`);
  }
  fs.writeFileSync(path.join(root, '.shipped', 'versions.json'), JSON.stringify(versions));
  // The previous APK already ran once here.
  fs.writeFileSync(path.join(root, 'private', 'after-update.json'), JSON.stringify({ key: 'apk:249:1', version: '249', apps: {} }));

  const env = {
    ...process.env,
    HATCH_ROOT: root,
    HATCH_TOKEN_FILE: tokenFile,
    HATCH_PORT: String(port),
    HATCH_PRIVATE: path.join(root, 'private'),
    HATCH_DATA_FILE: path.join(root, 'private-collections.json'),
    HATCH_APK_VERSION: '258',
    HATCH_APK_STAMP: '2',
    HATCH_RENDER_WAIT_MS: '1500',
    HATCH_REVIEW: 'off',
    CLAUDE_CONFIG_DIR: path.join(root, 'claude-config'),
    HATCH_CLAUDE: JSON.stringify(['node', path.join(here, 'fake-claude.mjs')]),
    FAKE_PROMPTS: path.join(root, 'prompts.jsonl'),
  };
  const cmd = process.env.HATCHD_CMD ? JSON.parse(process.env.HATCHD_CMD) : ['node', path.join(here, '..', 'src', 'index.mjs')];
  return { root, port, env, cmd };
}
