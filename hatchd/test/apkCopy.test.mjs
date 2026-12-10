import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isHookPath, jobDirs, projectTools } from '../src/apkCopyTools.mjs';
import { SYSTEM, toolsScript } from '../src/apkCopy.mjs';

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-apk-copy-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const work = path.join(dir, 'work');
  const projects = path.join(dir, 'projects');
  const id = 'a'.repeat(32);
  const job = path.join(work, id);
  const tree = path.join(projects, 'org.example.app', 'tree');
  fs.mkdirSync(job, { recursive: true });
  fs.mkdirSync(tree, { recursive: true });
  fs.writeFileSync(path.join(job, 'original'), 'org.example.app');
  return { dir, work, projects, id, job, tree };
}

const strings = 'resources/res/values/strings.xml';

test('edits go to the overlay; the project tree is never written', (t) => {
  const { dir, job, tree } = fixture(t);
  fs.mkdirSync(path.dirname(path.join(tree, strings)), { recursive: true });
  fs.writeFileSync(path.join(tree, strings), '<string name="title">Old title</string>');
  const outside = path.join(dir, 'outside.xml');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(tree, 'linked.xml'));

  const call = projectTools(job, tree);
  assert.match(call('search', { query: 'Old title' }), new RegExp(strings));
  assert.match(call('read', { path: strings }), /Old title/);
  assert.throws(() => call('read', { path: outside }), /relative/);
  assert.throws(() => call('read', { path: 'linked.xml' }), /Symbolic/);
  assert.throws(() => call('create', { path: '../other.xml', text: 'no' }), /relative/);
  assert.throws(() => call('replace', { path: strings, old: 'unknown', text: 'no' }), /exactly once/);
  assert.equal(fs.existsSync(path.join(job, 'changed')), false);

  call('replace', { path: strings, old: 'Old title', text: 'New title' });
  assert.match(fs.readFileSync(path.join(job, 'overlay', strings), 'utf8'), /New title/);
  assert.match(fs.readFileSync(path.join(tree, strings), 'utf8'), /Old title/);
  assert.match(call('read', { path: strings }), /New title/);
  assert.match(call('search', { query: 'New title' }), new RegExp(strings));
  assert.equal(call('search', { query: 'Old title' }), 'No matches.');
  assert.equal(fs.existsSync(path.join(job, 'changed')), true);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside');

  call('create', { path: 'resources/res/values/extra.xml', text: '<resources/>' });
  assert.deepEqual(JSON.parse(call('list', { path: 'resources/res/values' })).entries, ['extra.xml', 'strings.xml']);
  assert.throws(() => call('create', { path: strings, text: 'x' }), /already exists/);
});

test('the Ask Hatch hook can be read but never changed', (t) => {
  const { job, tree } = fixture(t);
  const hook = 'smali/classes2/dev/hatch/copyhook/AskHatchProvider.smali';
  fs.mkdirSync(path.dirname(path.join(tree, hook)), { recursive: true });
  fs.writeFileSync(path.join(tree, hook), '.class public final Ldev/hatch/copyhook/AskHatchProvider;');
  const call = projectTools(job, tree);
  assert.match(call('read', { path: hook }), /AskHatchProvider/);
  assert.throws(() => call('replace', { path: hook, old: 'public', text: 'private' }), /Ask Hatch/);
  assert.throws(() => call('create', { path: 'smali/classes/dev/hatch/copyhook/Other.smali', text: 'x' }), /Ask Hatch/);
  assert.equal(isHookPath('smali/classes/dev/hatch/copyhookish/A.smali'), false);
  assert.equal(fs.existsSync(path.join(job, 'overlay')), false);
});

test('job folders resolve only inside the configured roots', (t) => {
  const { work, projects, id, job, tree } = fixture(t);
  const env = { HATCH_APK_COPY_WORK: work, HATCH_APK_COPY_PROJECTS: projects };
  assert.deepEqual(jobDirs(id, env), { job, tree });
  assert.throws(() => jobDirs('../' + id, env), /unavailable/);
  fs.writeFileSync(path.join(job, 'original'), '../../etc');
  assert.throws(() => jobDirs(id, env), /unavailable/);
});

test('the tools run from their own file, and the prompt never claims authorization', () => {
  assert.equal(toolsScript('/x/engine-v2/hatchd/hatchd.js'), '/x/engine-v2/hatchd/apkCopyTools.mjs');
  assert.doesNotMatch(SYSTEM, /authori[sz]ed/i);
  assert.match(SYSTEM, /Never remove, weaken or work around licence checks/);
  const src = fs.readFileSync(new URL('../src/apkCopyTools.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from '\.\//, 'apkCopyTools.mjs imports only Node built-ins');
});
