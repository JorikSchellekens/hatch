import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { projectTools } from '../src/apkCopy.mjs';

test('APK agent can find and edit only files in its staged project', (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-apk-copy-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const job = path.join(dir, 'attempt');
  const project = path.join(job, 'project');
  const strings = 'resources/res/values/strings.xml';
  fs.mkdirSync(path.dirname(path.join(project, strings)), { recursive: true });
  fs.writeFileSync(path.join(project, strings), '<string name="title">Old title</string>');
  const outside = path.join(dir, 'outside.xml');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(project, 'linked.xml'));

  const call = projectTools(job);
  assert.match(call('search', { query: 'Old title' }), new RegExp(strings));
  assert.match(call('read', { path: strings }), /Old title/);
  assert.throws(() => call('read', { path: outside }), /relative/);
  assert.throws(() => call('read', { path: 'linked.xml' }), /Symbolic/);
  assert.throws(() => call('create', { path: '../other.xml', text: 'no' }), /relative/);
  assert.throws(() => call('replace', { path: strings, old: 'unknown', text: 'no' }), /exactly once/);
  assert.equal(fs.existsSync(path.join(job, 'changed')), false);

  call('replace', { path: strings, old: 'Old title', text: 'New title' });
  assert.match(fs.readFileSync(path.join(project, strings), 'utf8'), /New title/);
  assert.equal(fs.existsSync(path.join(job, 'changed')), true);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside');
});
