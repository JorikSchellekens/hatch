// Hatch's repo is owned by another uid on the phone, and git refuses such a repo
// ("dubious ownership") unless safe.directory says otherwise (build 264: a built-in
// app update failed at git commit). Every git hatchd runs goes through git.mjs git(),
// which trusts the repo, and so does every git those start (gitSafeEnv), Claude's
// included. GIT_TEST_ASSUME_DIFFERENT_OWNER makes git act as if another uid owned it.
// `bun test hatchd/test/gitOwner.test.mjs`.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-gitowner-'));
process.env.HATCH_ROOT = root;
const git = await import('../src/git.mjs');
const { SAFE_GIT, claudeEnv, gitSafeEnv } = await import('../src/config.mjs');
const apps = path.join(root, 'apps');

test('git refuses the repo without the setting (the test sees what the phone sees)', async () => {
  await git.ensureRepo();
  process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = '1';
  let refused = '';
  try {
    execFileSync('git', ['status'], { cwd: apps, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  } catch (e) {
    refused = String(e.stderr);
  }
  expect(refused).toContain('dubious ownership');
});

test('commits, reads and merges work in a repo another uid owns', async () => {
  process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = '1';
  fs.mkdirSync(path.join(apps, 'home'), { recursive: true });
  fs.writeFileSync(path.join(apps, 'home', 'index.tsx'), '// home\n');
  const made = await git.commitPaths(['home/'], 'home before the Hatch update');
  expect(made).toBeTruthy();
  const show = await git.git(['show', `${made}:home/index.tsx`], { buffer: true });
  expect(Buffer.isBuffer(show.stdout) && show.stdout.toString()).toBe('// home\n');
  expect((await git.lastCommit('home'))?.length).toBeGreaterThan(0);
});

test('a git started by something hatchd starts (Claude, a hook) trusts the repo too', () => {
  const env = { ...claudeEnv(), GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  expect(execFileSync('git', ['status', '--porcelain'], { cwd: apps, encoding: 'utf8', env })).toBe('');
});

test('gitSafeEnv sets every safe value once, after config already in the environment', () => {
  // EngineV2.kt gives hatchd safe.directory already; a later value of a key wins.
  const once = gitSafeEnv({ GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*', GIT_CONFIG_KEY_1: 'core.hooksPath', GIT_CONFIG_VALUE_1: '/evil' });
  const n = Number(once.GIT_CONFIG_COUNT);
  const pairs = Array.from({ length: n }, (_, i) => [once[`GIT_CONFIG_KEY_${i}`], once[`GIT_CONFIG_VALUE_${i}`]]);
  expect(Object.fromEntries(pairs)).toEqual(SAFE_GIT);
  expect(pairs.filter(([k]) => k === 'safe.directory')).toHaveLength(1);
  expect(gitSafeEnv(once)).toBe(once);
});

test('one wrapper: a repo another uid owns is trusted, and its hooks and fsmonitor still do not run', async () => {
  const mark = path.join(root, 'ran');
  for (const [key, file] of [['core.fsmonitor', 'fs'], ['core.hooksPath', null]]) {
    const value = file ? `touch '${mark}'; false` : path.join(root, 'hooks');
    execFileSync('git', ['-c', 'safe.directory=*', 'config', key, value], { cwd: apps });
  }
  fs.mkdirSync(path.join(root, 'hooks'));
  fs.writeFileSync(path.join(root, 'hooks', 'post-commit'), `#!/bin/sh\ntouch '${mark}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(apps, 'home', 'index.tsx'), '// home 2\n');
  expect(await git.commitPaths(['home/'], 'again')).toBeTruthy();
  execFileSync('git', ['status'], { cwd: apps, env: claudeEnv() });
  expect(fs.existsSync(mark)).toBe(false);
});

test('no hatchd source runs git except through git.mjs', () => {
  const src = path.join(import.meta.dir, '..', 'src');
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => String(f).endsWith('.mjs') && f !== 'git.mjs');
  const direct = files.filter((f) => /(execFile|execFileSync|spawn|spawnSync|exec|execSync)\(\s*['"`]git['"`]/.test(fs.readFileSync(path.join(src, String(f)), 'utf8')));
  expect(direct).toEqual([]);
});

test('whether the person had a say in an icon: the wish, a new drawing, or somebody else made it', async () => {
  const save = (id, message, svg, app = { origin: 'local' }) => {
    fs.mkdirSync(path.join(apps, id), { recursive: true });
    fs.writeFileSync(path.join(apps, id, 'app.json'), JSON.stringify(app));
    fs.writeFileSync(path.join(apps, id, 'icon.svg'), svg);
    return git.commitPaths([`${id}/`], message);
  };
  await save('plain', 'a shopping list', '<svg>1</svg>');
  expect(await git.iconAsked('plain')).toBe(false);
  await save('plain', 'Hatch update\n\nHatch-Update: 1.2', '<svg>2</svg>');
  expect(await git.iconAsked('plain')).toBe(false);
  await save('plain', 'a red cat please', '<svg>3</svg>');
  expect(await git.iconAsked('plain')).toBe(true);
  await save('wish', 'a cat diary with a cat as its icon', '<svg>1</svg>');
  expect(await git.iconAsked('wish')).toBe(true);
  await save('sent', 'Keep Cats', '<svg>1</svg>', { origin: 'received' });
  expect(await git.iconAsked('sent')).toBe(true);
  expect(await git.iconAsked('nobody')).toBe(true);
});
