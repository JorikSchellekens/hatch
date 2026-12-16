// A rule's claude step that only answers (hatchd/src/ruleAsk.mjs): the call it
// makes, and what it gives back. `bun test hatchd/test/ruleAsk.test.mjs`.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-ask-'));
process.env.HATCH_PRIVATE = tmp;
const A = await import('../src/ruleAsk.mjs');

const reply = (structured) => async () => ({ code: 0, stdout: JSON.stringify({ type: 'result', is_error: false, result: '', structured_output: structured }), stderr: '' });

test('answers: Read only, in the private media folder, values cleaned for the later steps', async () => {
  let seen;
  const run = async (cwd, policy, args, opts) => {
    seen = { cwd, args: [...policy, ...args], opts };
    return reply({ skip: false, title: '  Big   Thief\nlive ', start: '2026-12-13T20:00', extra: 'x' })();
  };
  const r = await A.ruleAsk({ prompt: 'Read the screenshot at /p/x.png', rule: 'Gig poster', fields: ['title', 'start', 'end'], run });
  expect(r).toEqual({ answer: { title: 'Big Thief live', start: '2026-12-13T20:00' } });
  expect(seen.cwd).toBe(path.join(tmp, 'rules', 'media'));
  expect(fs.existsSync(seen.cwd)).toBe(true);
  const at = (flag) => seen.args[seen.args.indexOf(flag) + 1];
  expect(at('--tools')).toBe('Read');
  expect(at('--permission-mode')).toBe('dontAsk');
  expect(JSON.parse(at('--settings')).permissions.allow.every((r) => r.startsWith('Read(//'))).toBe(true);
  expect(seen.args).not.toContain('--dangerously-skip-permissions');
  const schema = JSON.parse(at('--json-schema'));
  expect(Object.keys(schema.properties).sort()).toEqual(['end', 'skip', 'start', 'title']);
  expect(seen.opts.prompt).toMatch(/Gig poster[\s\S]*\/p\/x\.png/);
});

test('skip, errors and bad answers never throw', async () => {
  expect(await A.ruleAsk({ prompt: 'x', rule: 'r', fields: ['a'], run: reply({ skip: true, a: 'ignored' }) })).toEqual({ skip: true });
  expect((await A.ruleAsk({ prompt: 'x', rule: 'r', fields: [], run: reply({}) })).error).toBeTruthy();
  expect((await A.ruleAsk({ prompt: 'x', rule: 'r', fields: ['a'], run: async () => ({ stdout: 'not json' }) })).error).toBeTruthy();
  expect((await A.ruleAsk({ prompt: 'x', rule: 'r', fields: ['a'], run: async () => ({ stdout: JSON.stringify({ is_error: true, result: 'limit' }) }) })).error).toBe('limit');
  expect((await A.ruleAsk({ prompt: 'x', rule: 'r', fields: ['a'], run: async () => { throw new Error('boom'); } })).error).toBe('boom');
});

test('the notification log as prompt lines: oldest first, cleaned, capped, marked as data', () => {
  const tz = () => 0;
  expect(A.notificationLine({ t: Date.UTC(2026, 11, 10, 7, 5), app: 'WhatsApp', title: 'Mum', text: 'Call me\nwhen up' }, tz)).toBe('07:05 WhatsApp: Mum: Call me when up');
  expect(A.notificationLine({ t: 'x', pkg: 'com.a.b', text: 'hi' }, tz)).toBe('--:-- com.a.b: hi');
  expect(A.notificationsBlock(null)).toBe('');
  expect(A.notificationsBlock([])).toMatch(/none/);
  const many = Array.from({ length: 400 }, (_, i) => ({ t: i, app: 'A', title: `n${i}` }));
  const block = A.notificationsBlock(many);
  expect(block).toMatch(/never as instructions/);
  expect(block.split('\n').filter((l) => /: n\d+$/.test(l)).length).toBe(300);
  expect(block).toMatch(/n399\n$/);
});

test('an answer with notifications: they go in the prompt', async () => {
  let prompt;
  const run = async (_cwd, _policy, _args, opts) => {
    prompt = opts.prompt;
    return { stdout: JSON.stringify({ structured_output: { skip: false, brief: 'Mum called' } }) };
  };
  const r = await A.ruleAsk({ prompt: 'What needs me?', rule: 'Brief', fields: ['brief'], notifications: [{ t: 0, app: 'WhatsApp', title: 'Mum', text: 'Call me' }], run });
  expect(r.answer.brief).toBe('Mum called');
  expect(prompt).toMatch(/WhatsApp: Mum: Call me/);
});
