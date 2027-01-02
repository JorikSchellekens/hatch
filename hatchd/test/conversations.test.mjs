// The sheet's conversation list (apps.conversations): `bun test hatchd/test/conversations.test.mjs`.
// Each app's grouped chat is kept until its chat.jsonl changes.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-conv-'));
process.env.HATCH_ROOT = root;
const apps = await import('../src/apps.mjs');

const chat = (id) => path.join(root, 'apps', id, '.hatch', 'chat.jsonl');
function write(id, lines) {
  fs.mkdirSync(path.dirname(chat(id)), { recursive: true });
  fs.writeFileSync(path.join(root, 'apps', id, 'app.json'), JSON.stringify({ id, name: 'Notes' }));
  fs.writeFileSync(chat(id), lines.map((l) => JSON.stringify(l) + '\n').join(''));
}

test('a changed chat shows at once; marking one running does not stick', () => {
  const t = Date.now() - 60_000;
  write('notes', [
    { t, role: 'user', text: 'sort by date', requestId: 'a', sid: 's1' },
    { t: t + 1000, role: 'assistant', text: 'Done.', requestId: 'a', commit: 'c1', sid: 's1' },
  ]);
  const first = apps.conversations({ busy: new Set(['notes']) });
  expect(first.map((c) => [c.title, c.turns, c.running])).toEqual([['sort by date', 1, true]]);
  // Not busy now: the copy that was marked running is not what comes back.
  expect(apps.conversations({}).map((c) => c.running)).toEqual([false]);

  fs.appendFileSync(chat('notes'), JSON.stringify({ t: t + 2000, role: 'user', text: 'and a badge', requestId: 'b', sid: 's1' }) + '\n');
  expect(apps.conversations({}).map((c) => c.turns)).toEqual([2]);

  // A renamed app: the new name, from the same chat.
  fs.writeFileSync(path.join(root, 'apps', 'notes', 'app.json'), JSON.stringify({ id: 'notes', name: 'To do' }));
  expect(apps.conversations({}).map((c) => c.name)).toEqual(['To do']);
});

test('a conversation this engine does not have starts fresh under its id', () => {
  const sid = '11111111-2222-4333-8444-555555555555';
  process.env.CLAUDE_CONFIG_DIR = path.join(root, 'claude');
  write('moved', []);
  apps.saveSession('moved', { sessionId: sid, started: true });
  expect(apps.session('moved')).toEqual({ sessionId: sid, started: false });

  const dir = path.join(root, 'claude', 'projects', apps.projectKey(path.join(root, 'apps', 'moved')));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sid}.jsonl`), '{}\n');
  expect(apps.session('moved')).toEqual({ sessionId: sid, started: true });
});

test('a picture goes with the words it was sent with, and only one the bar put there counts', () => {
  const name = 'pictures/m1a-2.jpg';
  write('notes', [{ t: Date.now(), role: 'user', text: 'like this', requestId: 'p', sid: 's1', picture: name }]);
  expect(apps.readTurns('notes')[0].picture).toBe(name);
  expect(apps.hasPicture('notes', name)).toBe(false);
  const file = path.join(root, 'apps', 'notes', '.hatch', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  expect(apps.hasPicture('notes', name)).toBe(true);
  for (const other of [undefined, 'chat.jsonl', 'pictures/../chat.jsonl', 'pictures/a.png']) expect(apps.hasPicture('notes', other)).toBe(false);
});
