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
const { claudeEnv, gitSafeEnv } = await import('../src/config.mjs');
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

test('gitSafeEnv adds safe.directory once, after config already in the environment', () => {
  const once = gitSafeEnv({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.x', GIT_CONFIG_VALUE_0: 'y' });
  expect(once.GIT_CONFIG_COUNT).toBe('2');
  expect([once.GIT_CONFIG_KEY_1, once.GIT_CONFIG_VALUE_1]).toEqual(['safe.directory', '*']);
  expect(gitSafeEnv(once)).toBe(once);
});

test('no hatchd source runs git except through git.mjs', () => {
  const src = path.join(import.meta.dir, '..', 'src');
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => String(f).endsWith('.mjs') && f !== 'git.mjs');
  const direct = files.filter((f) => /(execFile|execFileSync|spawn|spawnSync|exec|execSync)\(\s*['"`]git['"`]/.test(fs.readFileSync(path.join(src, String(f)), 'utf8')));
  expect(direct).toEqual([]);
});
